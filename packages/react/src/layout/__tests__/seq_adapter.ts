// Test-only: the K5 sequences of an adapter (seq_react.test.tsx, and
// `packages/solid/src/__tests__/sequence.test.tsx`): a tree of a LayoutGroup, an
// AnimatePresence before the first participant, useLayout and useLayoutDrive, on
// the real engine and the manual clock (ARCHITECTURE §11.3, P2 task 2.A). The
// framework gives the page; what is done to it and what must hold is here.
// Invariants I3–I9 and the presence channels of I2; geometry is certified by the
// vanilla and browser tiers.
import { ani, type Clock } from '@freestylejs/ani-core'
import {
    type LayoutDiagnostic,
    type LayoutDrive,
    type LayoutDriveHandle,
    layoutRuntime,
} from '@freestylejs/ani-layout'
import { createManualClock } from '../../../../core/src/testing/index'
import { unexplained } from '../../../../layout/src/__tests__/sequence/findings'
import {
    type Case,
    printRow,
    shrink,
} from '../../../../layout/src/__tests__/sequence/generate'
import { createJsdomPlatform } from '../../../../layout/src/__tests__/sequence/jsdom'
import {
    createWorld,
    type PSpec,
    step,
    type World,
} from '../../../../layout/src/__tests__/sequence/model'
import {
    type Box,
    FRAME_MS,
    FRAME_OPS,
    type Op,
    RELEASE_V,
    type Violation,
} from '../../../../layout/src/__tests__/sequence/types'
import { watchdog } from '../../../../layout/src/__tests__/sequence/watchdog'

export const MOTION = ani.curve({ duration: 0.25, ease: 'linear' })
export const DRAW = ({ opacity, blur }: { opacity: number; blur: number }) => ({
    opacity,
    filter: `blur(${blur}px)`,
})
export const ROW_MOTION = {
    initial: { opacity: 0, blur: 8 },
    enter: ani.to(
        { opacity: 1, blur: 0 },
        ani.curve({ duration: 0.2, ease: 'linear' })
    ),
    exit: ani.to(
        { opacity: 0, blur: 8 },
        ani.curve({ duration: 0.2, ease: 'linear' })
    ),
}

export interface RItem {
    readonly spec: PSpec
    w: number
    h: number
    centred: boolean
    tall: boolean
    filter: number
    strict: boolean
}

export interface State {
    readonly order: readonly string[]
    readonly items: ReadonlyMap<string, RItem>
    readonly version: number
}

const ORIGIN_TOL = 1
const TOL = 0.5

export function layoutOf(state: State): Map<string, Box> {
    const out = new Map<string, Box>()
    let y = 0
    for (const name of state.order) {
        const it = state.items.get(name)!
        if (it.spec.row) continue
        const h = it.tall ? it.h + 30 : it.h
        out.set(name, { x: it.centred ? (800 - it.w) / 2 : 0, y, w: it.w, h })
        y += h + 10
    }
    return out
}

export function styleOf(it: RItem, box: Box) {
    return {
        position: 'absolute' as const,
        boxSizing: 'border-box' as const,
        transformOrigin: '50% 50%',
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        ...(it.filter ? { filter: `blur(${it.filter}px)` } : {}),
    }
}

function hash(text: string): string {
    let h = 0x811c9dc5
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(16)
}

/** What an element is painted with. */
export interface Look {
    readonly filter: string
    readonly opacity: string
}

/** What a page of the sequences is made of. */
export interface PageOptions {
    readonly container: HTMLElement
    /** The rect model follows the state before the engine reads it. */
    readonly place: (element: HTMLElement, box: Box) => void
    readonly clock: Clock
    readonly world: World
    /** The first look of each row, for the page to write down. */
    readonly rendered: Map<string, Look>
    readonly initial: State
}

/** A page of one framework, with `initial` in it. */
export interface SequencePage {
    readonly drive: LayoutDrive
    show(next: State): Promise<void>
    /** Runs `fn`, and what the framework does of it. */
    act(fn: () => void): Promise<void>
    unmount(): Promise<void>
}
export type OpenPage = (options: PageOptions) => Promise<SequencePage>

/** Runs one K5 sequence; returns its violations and its log hash (I9). */
export async function runSequence(
    open: OpenPage,
    ops: readonly Op[],
    firstOnly = false
): Promise<{ violations: Violation[]; hash: string }> {
    watchdog().begin(`row("K5", ${JSON.stringify(ops)})`)
    try {
        return await runCase(open, ops, firstOnly)
    } finally {
        watchdog().end()
    }
}

async function runCase(
    open: OpenPage,
    ops: readonly Op[],
    firstOnly: boolean
): Promise<{ violations: Violation[]; hash: string }> {
    const platform = createJsdomPlatform()
    const violations: Violation[] = []
    const log: string[] = []
    let at = -1
    let stop = false
    const fail = (invariant: string, subject: string, detail: string) => {
        violations.push({ invariant, subject, at, detail })
        if (firstOnly) stop = true
    }
    const mc = createManualClock()
    const world = createWorld('K5')
    const diagnostics: LayoutDiagnostic[] = []
    const off = layoutRuntime.onDiagnostic((e) => diagnostics.push(e))
    let allowRuntime = false
    const drain = (context: string) => {
        for (const m of platform.messages()) {
            log.push(`warn ${m.slice(0, 60)}`)
            fail('I7', '-', `${context}: warning ${m.slice(0, 200)}`)
        }
        for (const e of diagnostics.splice(0)) {
            const subject = e.element?.getAttribute('data-seq') ?? '-'
            log.push(`diag ${e.code} ${subject}`)
            if (e.code === 'runtime-disabled' && allowRuntime) continue
            if (e.code === 'capture-less-flush' || e.code === 'capture-aged')
                fail('I4', subject, `${context}: ${e.code}`)
            fail('I7', subject, `${context}: diagnostic ${e.code}`)
        }
    }

    const initial: State = {
        order: [...world.ps.keys()],
        items: new Map(
            [...world.ps.values()].map((p) => [
                p.spec.name,
                {
                    spec: p.spec,
                    w: p.spec.w,
                    h: p.spec.h,
                    centred: false,
                    tall: false,
                    filter: 0,
                    strict: false,
                },
            ])
        ),
        version: 0,
    }
    let state = initial
    let page: SequencePage | null = null
    const container = platform.host
    // the row's style as the framework rendered it, read when its ref attaches
    // (before any effect writes over it): the enter's first paint (L6)
    const rendered = new Map<string, Look>()
    const commit = async (next: State) => {
        // a commit re-plans every node whose box it moves, so each one's size
        // track runs its 250 ms again (5.A: K5 3168, a sibling's commit
        // retargets a resizing node, whose take keeps that track, §5.10)
        const was = layoutOf(state)
        const now = layoutOf(next)
        for (const [name, box] of now) {
            const old = was.get(name)
            if (
                old &&
                Math.max(
                    Math.abs(old.x - box.x),
                    Math.abs(old.y - box.y),
                    Math.abs(old.w - box.w),
                    Math.abs(old.h - box.h)
                ) > 1e-9
            )
                busy.add(name)
        }
        state = next
        await page!.show(next)
        await platform.settle()
    }
    const update = (
        fn: (items: Map<string, RItem>, order: string[]) => void
    ): State => {
        const items = new Map([...state.items].map(([k, v]) => [k, { ...v }]))
        const order = [...state.order]
        fn(items, order)
        return { items, order, version: state.version + 1 }
    }
    const el = (name: string) =>
        container.querySelector<HTMLElement>(`[data-seq="${name}"]`)!
    const drives = new Map<
        string,
        {
            handle: LayoutDriveHandle
            origin: { x: number; y: number }
            offset: { x: number; y: number }
            expect: 'held' | 'terminal' | 'invalidated'
        }
    >()
    let strictNext = false

    const observe = () => {
        const line: string[] = [`f ${mc.now}`]
        for (const [name, it] of state.items) {
            const e = el(name)
            if (!e || it.spec.row) continue
            const r = platform.painted(e, container)
            line.push(
                `${name}:${r.x.toFixed(6)},${r.y.toFixed(6)},${r.w.toFixed(6)},${r.h.toFixed(6)},${e.style.opacity},${e.style.filter}`
            )
        }
        log.push(line.join(' '))
        const animate = world.mode === 'animate' && !world.reduced
        const boxes = layoutOf(state)
        // I8
        for (const [name, d] of drives) {
            if (d.expect !== 'held' || !animate) continue
            const e = el(name)
            if (!e) continue
            const r = platform.painted(e, container)
            const o = { x: r.x + r.w / 2, y: r.y + r.h / 2 }
            const err = Math.max(
                Math.abs(o.x - d.origin.x - d.offset.x),
                Math.abs(o.y - d.origin.y - d.offset.y)
            )
            if (!(err <= ORIGIN_TOL))
                fail('I8', name, `held origin off by ${err.toFixed(3)} px`)
            const b = boxes.get(name)
            if (
                b &&
                !(Math.max(Math.abs(r.w - b.w), Math.abs(r.h - b.h)) <= TOL) &&
                !busy.has(name)
            )
                fail(
                    'I8',
                    name,
                    `held size ${r.w}×${r.h} ≠ presented ${b.w}×${b.h}`
                )
        }
        // I3: one visible non-follower per layoutId
        const shown = [...state.items.values()].filter(
            (it) =>
                it.spec.layoutId === 'pill' &&
                el(it.spec.name) &&
                !world.ps.get(it.spec.name)?.departing &&
                Number(el(it.spec.name).style.opacity || '1') > 0.001
        )
        if (shown.length > 1)
            fail('I3', 'pill', `${shown.length} visible pills`)
        // I6 (handle states; the hold count is checked by the vanilla tiers)
        for (const [name, d] of drives) {
            const s = d.handle.state
            if (d.expect === 'held') {
                if (s !== 'held') fail('I6', name, `handle ${s}, model held`)
            } else if (d.expect === 'invalidated' && s !== 'invalidated')
                fail('I6', name, `handle ${s}, model invalidated`)
            else if (d.expect === 'terminal' && s === 'held')
                fail('I6', name, 'still held after its terminal op')
        }
    }
    // a commit's size track runs 250 ms of clock time, its first frame capped
    // at one ordinary frame (§4.5): a node is busy until that time has run
    const busyLeft = new Map<string, { left: number; fresh: boolean }>()
    const busy = {
        add: (n: string) => void busyLeft.set(n, { left: 300, fresh: true }),
        has: (n: string) => busyLeft.has(n),
        frame(ms: number) {
            for (const [n, b] of busyLeft) {
                b.left -= b.fresh ? Math.min(ms, 1000 / 60) : ms
                b.fresh = false
                if (b.left <= 0) busyLeft.delete(n)
            }
        },
    }

    try {
        page = await open({
            container,
            place: platform.place,
            clock: mc.clock,
            world,
            rendered,
            initial,
        })
        await platform.settle()
        drain('mount')
        for (let i = 0; i < ops.length && !stop; i++) {
            at = i
            const op = ops[i]!
            const [name, target, arg] = op
            if (!step(world, op)) {
                fail('I7', '-', `disabled op ${JSON.stringify(op)}`)
                break
            }
            log.push(`op ${JSON.stringify(op)}`)
            try {
                switch (name) {
                    case 'capture':
                    case 'flush':
                        // the adapter captures and flushes through its commits (§7.3)
                        break
                    case 'c.style':
                        await commit(
                            update((items) => {
                                const it = items.get(target!)!
                                it.filter = (it.filter + 1) % 3
                            })
                        )
                        break
                    case 'c.class':
                        await commit(
                            update((items) => {
                                const it = items.get(target!)!
                                it.tall = !it.tall
                            })
                        )
                        busy.add(target!)
                        break
                    case 'c.resize':
                        await commit(
                            update((items) => {
                                const it = items.get(target!)!
                                it.w =
                                    it.w === it.spec.w
                                        ? Math.round(it.spec.w * 0.75)
                                        : it.spec.w
                            })
                        )
                        // a commit is a flush: a held node's size target moves (§5.10)
                        busy.add(target!)
                        break
                    case 'c.centred':
                        await commit(
                            update((items) => {
                                const it = items.get(target!)!
                                it.centred = !it.centred
                                it.w =
                                    it.w === it.spec.w
                                        ? Math.round(it.spec.w * 0.6)
                                        : it.spec.w
                            })
                        )
                        busy.add(target!)
                        break
                    case 'c.move':
                        await commit(
                            update((_items, order) => {
                                order.splice(order.indexOf(target!), 1)
                                order.push(target!)
                            })
                        )
                        for (const n of state.order) busy.add(n)
                        break
                    case 'take': {
                        const e = el(target!)
                        const r = platform.painted(e, container)
                        const handle = page!.drive.take(e)
                        drives.set(target!, {
                            handle,
                            origin: { x: r.x + r.w / 2, y: r.y + r.h / 2 },
                            offset: { x: 0, y: 0 },
                            expect:
                                world.mode === 'snap' ? 'invalidated' : 'held',
                        })
                        if (world.mode === 'snap') allowRuntime = true
                        break
                    }
                    case 'move': {
                        const d = drives.get(target!)!
                        const k = world.ps.get(target!)!.moves
                        d.offset = {
                            x: 7 * k,
                            y: 4 * k * (k % 2 === 0 ? 1 : -1),
                        }
                        d.handle.move(d.offset)
                        break
                    }
                    case 'release':
                    case 'cancel': {
                        const d = drives.get(target!)!
                        if (name === 'cancel') d.handle.cancel()
                        else d.handle.release(RELEASE_V[arg ?? 0]!)
                        d.expect = 'terminal'
                        break
                    }
                    case 'enter': {
                        const n = `e${world.serial}`
                        const spec = world.ps.get(n)!.spec
                        await commit(
                            update((items, order) => {
                                items.set(n, {
                                    spec,
                                    w: spec.w,
                                    h: spec.h,
                                    centred: false,
                                    tall: false,
                                    filter: 0,
                                    strict: strictNext,
                                })
                                order.splice(0, 0, n)
                            })
                        )
                        // I2 (presence channels): the first painted frame is the
                        // enter's t = 0 through the presence resolver (L6)
                        const e = el(n)
                        const first = rendered.get(n)
                        if (e && world.mode === 'animate' && !world.reduced) {
                            for (const [when, s] of [
                                ['rendered', first],
                                [
                                    'committed',
                                    {
                                        filter: e.style.filter,
                                        opacity: e.style.opacity,
                                    },
                                ],
                            ] as const)
                                if (
                                    s &&
                                    (s.filter !== 'blur(8px)' ||
                                        s.opacity !== '0')
                                )
                                    fail(
                                        'I2',
                                        n,
                                        `${when} style of the enter is opacity "${s.opacity}" filter "${s.filter}", not its t = 0 (opacity 0, blur(8px))`
                                    )
                        }
                        break
                    }
                    case 'exit':
                        await commit(update(() => undefined))
                        break
                    case 'mount': {
                        const n = `x${world.serial}`
                        const spec = world.ps.get(n)!.spec
                        await commit(
                            update((items, order) => {
                                items.set(n, {
                                    spec,
                                    w: spec.w,
                                    h: spec.h,
                                    centred: false,
                                    tall: false,
                                    filter: 0,
                                    strict: strictNext,
                                })
                                order.push(n)
                            })
                        )
                        busy.add(n)
                        break
                    }
                    case 'unmount':
                        await commit(
                            update((items) => {
                                items.get(target!)!.w += 0
                            })
                        )
                        break
                    case 'strict':
                        strictNext = true
                        break
                    case 'reduced':
                        mc.setReducedMotion(world.reduced)
                        break
                    case 'kill':
                        layoutRuntime.setMode(world.mode)
                        if (world.mode === 'snap') {
                            allowRuntime = true
                            for (const d of drives.values())
                                if (d.expect === 'held')
                                    d.expect = 'invalidated'
                        }
                        break
                    case 'hidden':
                        mc.setHidden(world.hidden)
                        break
                    default:
                        if (FRAME_OPS.has(name)) {
                            await page.act(() =>
                                mc.frame(FRAME_MS[name as 'f60'])
                            )
                            busy.frame(FRAME_MS[name as 'f60'])
                            await platform.settle()
                            observe()
                        }
                }
            } catch (error) {
                fail(
                    'I7',
                    target ?? '-',
                    `op ${JSON.stringify(op)} threw: ${String(error).slice(0, 160)}`
                )
                break
            }
            await platform.settle()
            drain(`op ${i} ${JSON.stringify(op)}`)
            if (world.mode === 'animate' && name !== 'kill' && name !== 'take')
                allowRuntime = false
        }
        // settle to idle
        at = ops.length
        for (const d of drives.values())
            if (d.expect === 'held' && d.handle.state === 'held') {
                d.handle.cancel()
                d.expect = 'terminal'
            }
        for (let k = 0; k < 240 && !stop; k++) {
            await page.act(() => mc.frame(FRAME_MS.f60))
            await platform.settle()
            drain('settle')
            if (mc.pending === 0) break
        }
        for (const [name, d] of drives)
            if (d.handle.state === 'held') fail('I6', name, 'held at idle')
        // dispose: unmount the tree; I5: every participant restored to its props
        const kept = [...state.items.values()]
            .filter((it) => !it.spec.row && el(it.spec.name))
            .map((it) => ({
                it,
                e: el(it.spec.name),
                box: layoutOf(state).get(it.spec.name)!,
            }))
        const scratch = document.createElement('div')
        for (const { it, e, box } of kept) {
            scratch.removeAttribute('style')
            Object.assign(
                scratch.style,
                Object.fromEntries(
                    Object.entries(styleOf(it, box)).map(([k, v]) => [
                        k,
                        typeof v === 'number' ? `${v}px` : v,
                    ])
                )
            )
            const want = new Map<string, string>()
            for (let j = 0; j < scratch.style.length; j++)
                want.set(
                    scratch.style.item(j),
                    scratch.style.getPropertyValue(scratch.style.item(j))
                )
            const got = new Map<string, string>()
            for (let j = 0; j < e.style.length; j++)
                got.set(
                    e.style.item(j),
                    e.style.getPropertyValue(e.style.item(j))
                )
            const a1 = JSON.stringify([...want].sort())
            const a2 = JSON.stringify([...got].sort())
            if (a1 !== a2 && !stop && mc.pending === 0)
                fail('I5', it.spec.name, `idle style ${a2} ≠ props ${a1}`)
            if (e.hasAttribute('inert'))
                fail('I5', it.spec.name, 'inert at idle')
        }
        await page.unmount()
        await platform.settle()
        drain('unmount')
    } finally {
        off()
        layoutRuntime.setMode('animate')
        platform.dispose()
    }
    return { violations, hash: hash(log.join('\n')) }
}

export async function runCases(
    open: OpenPage,
    cases: readonly Case[],
    replay: boolean
) {
    const rows: string[] = []
    const known = new Map<string, number>()
    let failures = 0
    const started = performance.now()
    for (const c of cases) {
        const result = await runSequence(open, c.ops)
        let violations = unexplained(c.ops, result.violations, known)
        if (replay && result.violations.length === 0) {
            const again = await runSequence(open, c.ops)
            if (again.hash !== result.hash)
                violations = [
                    {
                        invariant: 'I9',
                        subject: '-',
                        at: -1,
                        detail: `replay hash ${again.hash} ≠ ${result.hash}`,
                    },
                ]
        }
        if (violations.length === 0) continue
        failures += 1
        const v = violations[0]!
        if (rows.length >= 4) {
            rows.push(
                `${c.id}: ${v.invariant} ${v.subject} @${v.at}: ${v.detail}`
            )
            continue
        }
        const minimal =
            v.invariant === 'I9'
                ? c.ops
                : await shrink(
                      'K5',
                      c.ops,
                      v,
                      async (ops) =>
                          (await runSequence(open, ops, true)).violations,
                      150
                  )
        rows.push(printRow(c, minimal, v))
        if (process.env.ANI_SEQUENCE_GATE) {
            const out = process.env.ANI_SEQUENCE_GATE_OUT
            if (out) {
                const { appendFileSync } = await import('node:fs')
                appendFileSync(
                    out,
                    `${JSON.stringify({ case: c.id, invariant: v.invariant, subject: v.subject, detail: v.detail, ops: minimal })}\n`
                )
            }
            break
        }
    }
    return { rows, failures, known, ms: performance.now() - started }
}
