import type * as core from '@freestylejs/ani-core'
import type * as testing from '@freestylejs/ani-core/testing'
import {
    createFakeElement,
    type FakeElement,
    parseWritten,
} from './fake_element.ts'
import { OP_KINDS, type Op, type OpKind } from './ops.ts'
import { hash32 } from './rng.ts'
import {
    type Ani,
    buildMotion,
    buildWay,
    type SubjectSpec,
    type SubjectType,
    type Values,
} from './spec.ts'

/** Thrown on purpose by a listener; every one must surface exactly once. */
export class SoakListenerError extends Error {}

export interface CoreModules {
    ani: Ani
    createManualClock: typeof testing.createManualClock
    /** What a frame writes for `key` (ARCHITECTURE C-7.1). */
    frameWritten: (key: string, value: number) => number
}

export interface Violation {
    invariant: string
    message: string
}

const FRAME_MS = 16
const LISTENER_THROW_ONE_IN = 50
const RECENT = 20
const SETTLE_CAP = 100
/** The timelines of a subject that ops go on naming. */
const LINES = 4
const RESULTS: readonly string[] = ['ended', 'interrupted', 'disposed']

type SubjectOp = Exclude<
    Op,
    { k: 'create' | 'frame' | 'advance' | 'hidden' | 'rm' }
>

interface Rec {
    sid: number
    line: core.Timeline
    kind: OpKind
    createdSeq: number
    result: core.RunResult | null
    settledSeq: number
}

interface ListenerRec {
    id: number
    seed: number
    frameCalls: number
    n: number
    probe: boolean
    dead: boolean
    off: () => void
}

interface Binding {
    id: number
    targets: FakeElement[]
    at: number
    off: () => void
}

export interface Subject {
    id: number
    type: SubjectType
    obj: core.AniValue<Values> | core.AniList<Values>
    props: string[]
    /** Its timelines, and the item each is of. */
    lines: Map<number, { readonly at: number; readonly line: core.Timeline }>
    bindings: Map<number, Binding>
    listeners: Map<number, ListenerRec>
    pending: Set<Rec>
    /** Its value before the frame; what changes tells the listeners. */
    before: readonly Values[]
    /** The last op that named it. */
    touched: number
    slot: number
}

function isFiniteRecord(value: Values): boolean {
    for (const key in value) if (!Number.isFinite(value[key])) return false
    return true
}

function describeError(error: unknown): string {
    return error instanceof Error
        ? (error.stack ?? error.message)
        : String(error)
}

export class World {
    readonly core: CoreModules
    readonly manual: testing.ManualClock

    readonly byType: Record<SubjectType, Subject[]> = { value: [], list: [] }
    readonly subjects = new Map<number, Subject>()
    population = 0
    peak = 0
    /** Ops executed, by kind. */
    readonly stats: Record<string, number> = {}
    seq = 0
    frameNo = 0
    reducedMotion = false
    violation: Violation | null = null
    nextId = 1

    private readonly recent: Array<{ seq: number; frame: number; op: Op }> = []
    private openRecs = 0
    private readonly settled: Rec[] = []
    private disposedSubject: Subject | null = null
    private inFrame = false
    private thrown = 0
    private surfaced = 0

    constructor(options: { core: CoreModules }) {
        this.core = options.core
        this.manual = options.core.createManualClock({
            onError: (error) =>
                this.fail(
                    'I4 containment',
                    `the clock reported an error: ${describeError(error)}`
                ),
        })
        for (const kind of OP_KINDS) this.stats[kind] = 0
    }

    fail(invariant: string, message: string): void {
        if (this.violation === null) this.violation = { invariant, message }
    }

    onUncaught(error: unknown): void {
        if (error instanceof SoakListenerError) this.surfaced++
        else this.fail('uncaught', describeError(error))
    }

    recentOps(): string[] {
        return this.recent.map(({ seq, frame, op }) => {
            const text = JSON.stringify(op)
            return `#${seq} f${frame} ${text.length > 400 ? `${text.slice(0, 400)}...` : text}`
        })
    }

    // ---- subjects

    *all(): Generator<Subject> {
        yield* this.byType.value
        yield* this.byType.list
    }

    /** The values of a subject, an item each. */
    valuesOf({ type, obj }: Subject): readonly Values[] {
        return type === 'value'
            ? [(obj as core.AniValue<Values>).value]
            : (obj as core.AniList<Values>).value
    }

    private create(id: number, spec: SubjectSpec, watched: boolean): void {
        if (this.subjects.has(id)) return
        const { ani } = this.core
        const { clock } = this.manual
        const options = {
            clock,
            ...(spec.way && { transition: buildWay(ani, spec.way) }),
        }
        const obj =
            spec.type === 'value'
                ? ani.value({ ...spec.initial }, options)
                : ani.list(
                      { ...spec.initial },
                      { ...options, count: spec.count }
                  )
        const list = this.byType[spec.type]
        const sub: Subject = {
            id,
            type: spec.type,
            obj: obj as Subject['obj'],
            props: Object.keys(spec.initial),
            lines: new Map(),
            bindings: new Map(),
            listeners: new Map(),
            pending: new Set(),
            before: [],
            touched: this.seq,
            slot: list.length,
        }
        list.push(sub)
        this.subjects.set(id, sub)
        this.population++
        this.peak = Math.max(this.peak, this.population)
        if (watched) this.addListener(sub, 0, 0, true)
    }

    private addListener(
        sub: Subject,
        id: number,
        seed: number,
        probe: boolean
    ): void {
        if (sub.listeners.has(id)) return
        const l: ListenerRec = {
            id,
            seed,
            frameCalls: 0,
            n: 0,
            probe,
            dead: false,
            off: () => undefined,
        }
        const name = `listener ${id} of #${sub.id} (${sub.type})`
        l.off = sub.obj.onUpdate(() => {
            if (this.inFrame && ++l.frameCalls > 1)
                this.fail(
                    'I4 containment',
                    `${name} was called a second time in frame ${this.frameNo}`
                )
            if (l.dead)
                this.fail(
                    'I5 disposal',
                    `${name} was called after it was removed or its object disposed`
                )
            if (
                !l.probe &&
                hash32(l.seed, l.n++) % LISTENER_THROW_ONE_IN === 0
            ) {
                this.thrown++
                throw new SoakListenerError(`${name} threw on purpose`)
            }
        })
        sub.listeners.set(id, l)
    }

    private track(sub: Subject, kind: OpKind, line: core.Timeline): void {
        const rec: Rec = {
            sid: sub.id,
            line,
            kind,
            createdSeq: this.seq,
            result: null,
            settledSeq: -1,
        }
        sub.pending.add(rec)
        this.openRecs++
        void line.finished.then((result) => {
            if (rec.result !== null)
                this.fail(
                    'I1 settle once',
                    `the ${kind} promise of #${sub.id} settled twice`
                )
            rec.result = result
            rec.settledSeq = this.seq
            sub.pending.delete(rec)
            this.openRecs--
            this.settled.push(rec)
        })
    }

    // ---- operations

    /** Runs one op synchronously; any throw is a violation (inputs are valid). */
    exec(op: Op): void {
        this.seq++
        this.stats[op.k] = (this.stats[op.k] ?? 0) + 1
        this.recent.push({ seq: this.seq, frame: this.frameNo, op })
        if (this.recent.length > RECENT) this.recent.shift()
        this.disposedSubject = null
        try {
            this.run(op)
        } catch (error) {
            this.fail(
                'op',
                `${op.k} threw instead of completing: ${describeError(error)}`
            )
        }
    }

    private run(op: Op): void {
        switch (op.k) {
            case 'create':
                return this.create(op.id, op.spec, op.watched)
            case 'frame':
                return this.runFrame()
            case 'advance':
                return void this.manual.advance(op.ms)
            case 'hidden':
                return this.manual.setHidden(op.on)
            case 'rm':
                this.reducedMotion = op.on
                return this.manual.setReducedMotion(op.on)
            default: {
                const sub = this.subjects.get(op.s)
                if (sub === undefined) return
                sub.touched = this.seq
                this.runOnSubject(sub, op)
            }
        }
    }

    private runOnSubject(sub: Subject, op: SubjectOp): void {
        const { obj } = sub
        const list = obj as core.AniList<Values>
        switch (op.k) {
            case 'to':
                return this.to(sub, op)
            case 'set':
                if (op.at === null) obj.set({ ...op.to })
                else if (op.at < list.count) list.at(op.at).set({ ...op.to })
                return
            case 'stop':
                return obj.stop()
            case 'pause':
            case 'finish':
            case 'play':
            case 'seek': {
                const known = sub.lines.get(op.line)
                if (known === undefined) return
                // the list shrank past its item
                if (known.at > 0 && known.at >= list.count) return
                const { line } = known
                if (op.k === 'seek') return void line.seek(op.time)
                const goesOn = line.status !== 'ENDED' && line.status !== 'IDLE'
                line[op.k]()
                // one that starts again ends once more
                if (op.k === 'play' && !goesOn) this.track(sub, op.k, line)
                return
            }
            case 'resize':
                if (sub.type === 'list') list.resize(op.count)
                return
            case 'bind':
                return this.bind(sub, op)
            case 'unbind':
                return this.unbind(sub, op.b)
            case 'sub':
                return this.addListener(sub, op.l, op.seed, false)
            case 'unsub':
                return this.removeListener(sub, op.l)
            default:
                return this.dispose(sub)
        }
    }

    private to(sub: Subject, op: Extract<Op, { k: 'to' }>): void {
        const { ani } = this.core
        const motion = buildMotion(ani, op.motion)
        const how = op.velocity ? { velocity: { ...op.velocity } } : undefined
        const list = sub.obj as core.AniList<Values>
        let line: core.Timeline
        if (sub.type === 'value')
            line = (sub.obj as core.AniValue<Values>).to(motion, how)
        else if (op.at === null)
            line = list.to(
                op.stagger === null ? motion : ani.stagger(motion, op.stagger),
                how
            )
        else {
            if (op.at >= list.count) return
            line = list.at(op.at).to(motion, how)
        }
        sub.lines.set(op.line, { at: op.at ?? 0, line })
        if (sub.lines.size > LINES)
            sub.lines.delete(sub.lines.keys().next().value!)
        this.track(sub, op.k, line)
    }

    private bind(sub: Subject, op: Extract<Op, { k: 'bind' }>): void {
        if (sub.bindings.has(op.b)) return
        const dead = (element: FakeElement): void =>
            this.fail(
                'I5 disposal',
                `target ${element.id} of #${sub.id} (${sub.type}) was written after it was unbound or its object disposed`
            )
        const targets = Array.from({ length: op.many ?? 1 }, (_, i) =>
            createFakeElement(op.b * 100 + i, dead)
        )
        const list = sub.obj as core.AniList<Values>
        const off =
            sub.type === 'value'
                ? (sub.obj as core.AniValue<Values>).bind(targets[0]!)
                : op.many === null
                  ? list.bindAt(op.at, targets[0]!)
                  : list.bind(targets)
        sub.bindings.set(op.b, { id: op.b, targets, at: op.at, off })
    }

    private unbind(sub: Subject, id: number): void {
        const binding = sub.bindings.get(id)
        if (binding === undefined) return
        binding.off()
        // idempotent
        binding.off()
        for (const element of binding.targets) element.dead = true
        sub.bindings.delete(id)
    }

    private removeListener(sub: Subject, id: number): void {
        const l = sub.listeners.get(id)
        if (l === undefined) return
        l.off()
        l.off()
        l.dead = true
        sub.listeners.delete(id)
    }

    private dispose(sub: Subject): void {
        sub.obj.dispose()
        // idempotent
        sub.obj.dispose()
        for (const l of sub.listeners.values()) l.dead = true
        for (const { targets } of sub.bindings.values())
            for (const element of targets) element.dead = true
        const list = this.byType[sub.type]
        const last = list.pop()!
        if (last !== sub) {
            list[sub.slot] = last
            last.slot = sub.slot
        }
        this.subjects.delete(sub.id)
        this.population--
        this.disposedSubject = sub
    }

    private runFrame(): void {
        this.frameNo++
        for (const sub of this.all()) {
            sub.before = this.valuesOf(sub).slice()
            for (const l of sub.listeners.values()) l.frameCalls = 0
        }
        this.inFrame = true
        try {
            this.manual.frame(FRAME_MS)
        } finally {
            this.inFrame = false
        }
    }

    // ---- after an op

    /**
     * Lets the promises of the op settle (a macrotask drains every microtask),
     * then checks them against the op, and the frame invariants after a frame.
     */
    async settleAfter(op: Op): Promise<void> {
        if (this.openRecs > 0 || op.k === 'frame' || this.settled.length > 0)
            await new Promise<void>((resolve) => setImmediate(resolve))
        for (const rec of this.settled) this.checkSettled(rec, op)
        this.settled.length = 0
        const gone = this.disposedSubject
        if (gone !== null && gone.pending.size > 0)
            this.fail(
                'I1 settle once',
                `#${gone.id} (${gone.type}) still has ${gone.pending.size} pending promise(s) after dispose()`
            )
        if (op.k === 'frame') this.checkFrame()
    }

    private checkSettled(rec: Rec, op: Op): void {
        const { result } = rec
        const where = `the ${rec.kind} promise of #${rec.sid} settled '${result}' during op #${this.seq} (${op.k})`
        if (result === null || !RESULTS.includes(result))
            return this.fail('I1 settle once', `${where}: no RunResult`)
        const mine = 's' in op && op.s === rec.sid
        const legal =
            result === 'disposed'
                ? mine && op.k === 'dispose'
                : result === 'ended'
                  ? // one that takes no time tells in a task of its own
                    mine || op.k === 'frame' || rec.line.status === 'ENDED'
                  : // something was said of it since
                    (mine && op.k !== 'dispose') ||
                    (op.k === 'frame' &&
                        (this.subjects.get(rec.sid)?.touched ?? -1) >
                            rec.createdSeq)
        if (!legal)
            this.fail(
                'I1 settle once',
                `${where}, but nothing in that op ends it that way`
            )
    }

    // ---- invariants checked after every frame

    private checkFrame(): void {
        let playing = 0
        for (const sub of this.all()) {
            if (sub.obj.status === 'PLAYING') playing++
            const values = this.valuesOf(sub)
            this.checkValues(sub, values)
            this.checkTargets(sub, values)
            this.checkListeners(sub, values)
        }
        const { size } = this.manual.clock
        if (size !== playing)
            this.fail(
                'I2 subscription accounting',
                `clock.size is ${size} but ${playing} live objects are PLAYING`
            )
    }

    private checkValues(sub: Subject, values: readonly Values[]): void {
        const { velocity } = sub.obj
        const speeds =
            sub.type === 'value' ? [velocity] : (velocity as readonly unknown[])
        for (const all of [values, speeds as readonly Values[]]) {
            const at = all.findIndex((one) => !isFiniteRecord(one))
            if (at >= 0)
                this.fail(
                    'I3 values',
                    `#${sub.id} (${sub.type}) has a non-finite ${all === values ? 'value' : 'velocity'} at ${at}: ${JSON.stringify(all[at])}`
                )
        }
    }

    private checkTargets(sub: Subject, values: readonly Values[]): void {
        for (const { targets, at } of sub.bindings.values())
            for (let j = 0; j < targets.length; j++) {
                const element = targets[j]!
                const value = values[at + j]
                // the list shrank past it
                if (value === undefined) continue
                const written = parseWritten(element)
                const keys = Object.keys(value)
                const same =
                    Object.keys(written).length === keys.length &&
                    keys.every(
                        (key) =>
                            written[key] ===
                            this.core.frameWritten(key, value[key]!)
                    )
                if (!same)
                    return this.fail(
                        'I3 values',
                        `target ${element.id} bound to #${sub.id} (${sub.type}, item ${at + j}) holds ${JSON.stringify(Object.fromEntries(element.last))} but the value is ${JSON.stringify(value)}`
                    )
            }
    }

    private checkListeners(sub: Subject, values: readonly Values[]): void {
        const { before } = sub
        const moved =
            values.length === before.length &&
            values.some((value, i) =>
                sub.props.some((key) => value[key] !== before[i]![key])
            )
        if (!moved) return
        for (const l of sub.listeners.values())
            if (l.frameCalls === 0)
                this.fail(
                    'I4 containment',
                    `listener ${l.id} of #${sub.id} (${sub.type}) was not called in frame ${this.frameNo}, which moved it`
                )
    }

    // ---- teardown

    /** Disposes everything, lets the clock go idle, then checks I1, I2 and I5. */
    async teardown(step: (op: Op) => Promise<void>): Promise<void> {
        const { manual } = this
        for (const { id } of [...this.all()]) {
            await step({ k: 'dispose', s: id })
            if (this.violation) return
        }
        for (
            let frames = 0;
            manual.clock.size > 0 || manual.pending > 0;
            frames++
        ) {
            if (frames >= SETTLE_CAP)
                return this.fail(
                    'I2 subscription accounting',
                    `the clock is not idle ${SETTLE_CAP} frames after everything was disposed (size ${manual.clock.size}, pending frames ${manual.pending})`
                )
            await step({ k: 'frame' })
            if (this.violation) return
        }
        await new Promise<void>((resolve) => setImmediate(resolve))
        if (this.openRecs !== 0)
            this.fail(
                'I1 settle once',
                `${this.openRecs} promise(s) are still pending after teardown`
            )
        if (this.thrown !== this.surfaced)
            this.fail(
                'I4 containment',
                `listeners threw ${this.thrown} time(s) but ${this.surfaced} error(s) surfaced`
            )
    }
}
