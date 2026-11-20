// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type ArenaMember, GestureArena } from '../arena/arena'
import { LongPress, Pan, Tap } from '../index'
import type { PointerSample } from '../kinematics/velocity'
import type { TouchActionNeed } from '../lease/touch_action'
import type { PointerEnd, TrackedPointer } from '../tracker/pointer'
import { PointerTracker } from '../tracker/tracker'
import type { PointerKind } from '../types'
import {
    Finger,
    handlers,
    installDomCleanup,
    ManualClock,
    mount,
    use,
} from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
const reports: { code: string; detail: Readonly<Record<string, unknown>> }[] =
    []
const watch = () =>
    PointerTracker.for(document).setDiagnostic((code, detail) =>
        reports.push({ code, detail })
    )
const fakes: { element: Element; member: Fake }[] = []
installDomCleanup(() => {
    const arena = GestureArena.for(document)
    for (const { element, member } of fakes.splice(0))
        arena.unregister(element, member)
    PointerTracker.for(document).setDiagnostic(null)
    reports.length = 0
})

/** A scripted arena member: every call it gets is logged, every answer is a field. */
class Fake implements ArenaMember {
    enabled = true
    receivesTarget = true
    dragging = false
    accepts = true
    arms = false
    pending = true
    live = false
    simultaneous: Fake[] = []
    waits: Fake[] = []
    readonly held = new Set<number>()

    constructor(
        readonly name: string,
        readonly element: Element | null,
        readonly log: string[]
    ) {}

    isEnabled(): boolean {
        return this.enabled && this.element !== null
    }
    receives(): boolean {
        this.log.push(`${this.name}.receives`)
        return this.receivesTarget
    }
    isDragging(): boolean {
        return this.dragging
    }
    holds(pointer: TrackedPointer): boolean {
        return this.held.has(pointer.id)
    }
    pointerDown(pointer: TrackedPointer): boolean {
        if (!this.accepts) return false
        this.held.add(pointer.id)
        this.log.push(`${this.name}.down${pointer.id}`)
        return true
    }
    pointerMove(
        pointer: TrackedPointer,
        samples: readonly PointerSample[]
    ): void {
        this.log.push(`${this.name}.move${pointer.id}x${samples.length}`)
    }
    pointerEnd(pointer: TrackedPointer, reason: PointerEnd): void {
        this.held.delete(pointer.id)
        this.log.push(`${this.name}.end${pointer.id}:${reason}`)
    }
    armsClickFor(): boolean {
        return this.arms
    }
    granted(): void {
        this.log.push(`${this.name}.granted`)
    }
    excluded(): void {
        this.log.push(`${this.name}.excluded`)
    }
    isPending(): boolean {
        return this.pending
    }
    isLive(): boolean {
        return this.live
    }
    isSimultaneousWith(other: ArenaMember): boolean {
        return this.simultaneous.includes(other as Fake)
    }
    awaited(): readonly ArenaMember[] {
        return this.waits
    }
    slopFor(_kind: PointerKind): null {
        return null
    }
    touchActionNeed(): TouchActionNeed | null {
        return null
    }
    touchActionInForce(): string {
        return 'auto'
    }
}

function fake(name: string, element: Element | null, log: string[]): Fake {
    const member = new Fake(name, element, log)
    if (element) {
        GestureArena.for(document).register(element, member)
        fakes.push({ element, member })
    }
    return member
}

/** A tracked pointer for calling the arena directly. */
function pointer(
    id: number,
    target: Element,
    kind: PointerKind = 'touch'
): TrackedPointer {
    const path: Element[] = []
    for (let e: Element | null = target; e; e = e.parentElement) path.push(e)
    return {
        id,
        kind,
        target,
        path,
        down: { x: 0, y: 0, time: 0 },
        x: 0,
        y: 0,
        time: 0,
        ended: false,
    }
}

describe('participation (G-5.1)', () => {
    it('lists the recognizers of the composed path innermost first, then attach order on one element', () => {
        const log: string[] = []
        const outer = mount()
        const inner = mount(outer)
        const a = fake('a', outer, log)
        const b = fake('b', inner, log)
        const c = fake('c', inner, log)
        const d = fake('d', outer, log)
        expect([a, b, c, d]).toHaveLength(4)
        new Finger('touch').down(inner, 1, 1, 0)
        expect(log.filter((l) => l.includes('.down'))).toEqual([
            'b.down1',
            'c.down1',
            'a.down1',
            'd.down1',
        ])
    })

    it('asks shouldReceive once per participant at the pointerdown, with the pressed target', () => {
        const log: string[] = []
        const el = mount()
        fake('a', el, log)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 5, 5, 8)
        expect(log.filter((l) => l.endsWith('.receives'))).toEqual([
            'a.receives',
        ])
    })

    it('a refusing member never joins; with nobody joined the tracker forgets the pointer', () => {
        const log: string[] = []
        const el = mount()
        const a = fake('a', el, log)
        a.receivesTarget = false
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 5, 5, 8)
        f.up(el, 5, 5, 16)
        expect(log).toEqual(['a.receives'])
    })

    it('a disabled or detached member takes no pointer', () => {
        const log: string[] = []
        const el = mount()
        const off = fake('off', el, log)
        off.enabled = false
        fake('on', el, log)
        new Finger('touch').down(el, 0, 0, 0)
        expect(log.filter((l) => l.includes('.down'))).toEqual(['on.down1'])
    })

    it('a member that is on several elements of the path joins once', () => {
        const log: string[] = []
        const outer = mount()
        const inner = mount(outer)
        const m = new Fake('m', outer, log)
        const arena = GestureArena.for(document)
        arena.register(outer, m)
        arena.register(inner, m)
        fakes.push({ element: outer, member: m }, { element: inner, member: m })
        new Finger('touch').down(inner, 0, 0, 0)
        expect(log.filter((l) => l.includes('.down'))).toEqual(['m.down1'])
    })

    it('a member that does not accept a further pointer does not join it', () => {
        const log: string[] = []
        const el = mount()
        const m = fake('m', el, log)
        new Finger('touch', 1).down(el, 0, 0, 0)
        m.accepts = false
        new Finger('touch', 2, false).down(el, 9, 9, 8)
        expect(log.filter((l) => l.includes('.down'))).toEqual(['m.down1'])
    })

    it('a throwing shouldReceive is a refusal; its error reaches the host once', () => {
        const errors: unknown[] = []
        const onError = (event: ErrorEvent) => {
            event.preventDefault()
            errors.push(event.error)
        }
        window.addEventListener('error', onError)
        const el = mount()
        const pan = use(
            new Pan({
                shouldReceive: () => {
                    throw new Error('refusal broke')
                },
            })
        )
        const log: string[] = []
        const other = use(new Pan({ ...handlers(log) }))
        pan.attach(el)
        other.attach(el)
        new Finger('touch').down(el, 0, 0, 0)
        window.removeEventListener('error', onError)
        expect(log).toEqual(['press'])
        expect(errors.map((e) => (e as Error).message)).toEqual([
            'refusal broke',
        ])
    })

    it('delivers moves to the participants of that pointer and its end once, with the reason', () => {
        const log: string[] = []
        const el = mount()
        fake('a', el, log)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 5, 5, 8, { coalesced: [{ x: 3, y: 3, time: 4 }] })
        f.up(el, 6, 6, 16)
        f.up(el, 6, 6, 17)
        expect(log.filter((l) => !l.endsWith('.receives'))).toEqual([
            'a.down1',
            'a.move1x2',
            'a.end1:up',
        ])
    })

    it('a member removed mid-press stops receiving that pointer', () => {
        const log: string[] = []
        const el = mount()
        const a = fake('a', el, log)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        GestureArena.for(document).unregister(el, a)
        fakes.splice(0)
        f.move(el, 5, 5, 8)
        f.up(el, 5, 5, 16)
        expect(log.filter((l) => !l.endsWith('.receives'))).toEqual(['a.down1'])
    })

    it('ends the pointer with unmount when every participant left the document (checked at every move)', () => {
        const log: string[] = []
        const el = mount()
        const other = mount()
        fake('a', el, log)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        el.remove()
        f.move(other, 5, 5, 8)
        expect(log.filter((l) => !l.endsWith('.receives'))).toEqual([
            'a.down1',
            'a.move1x1',
            'a.end1:unmount',
        ])
    })

    it('arms the click canceller for the dragging participants only after a pointerup', () => {
        const el = mount()
        const log: string[] = []
        const a = fake('a', el, log)
        a.arms = true
        const f = new Finger('mouse')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 10)
        const click = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
        })
        el.dispatchEvent(click)
        expect(click.defaultPrevented).toBe(true)
        // a cancel arms nothing
        const f2 = new Finger('touch', 2)
        f2.down(el, 0, 0, 20)
        f2.cancel(el, 30)
        const click2 = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
        })
        el.dispatchEvent(click2)
        expect(click2.defaultPrevented).toBe(false)
    })
})

describe('grants, exclusion and held requests (G-5.2, G-5.3) with scripted members', () => {
    function two(simultaneous = false) {
        const log: string[] = []
        const el = mount()
        const a = fake('a', el, log)
        const b = fake('b', el, log)
        if (simultaneous) a.simultaneous = [b]
        const arena = GestureArena.for(document)
        arena.down(pointer(1, el))
        log.length = 0
        return { a, b, arena, log }
    }

    it('grants the first request and excludes the other participant that shares the pointer', () => {
        const { a, b, arena, log } = two()
        expect(arena.request(a)).toBe('granted')
        expect(log).toEqual(['b.excluded'])
        a.live = true
        arena.markLive(a)
        // a live member blocks the other's request
        expect(arena.request(b)).toBe('denied')
    })

    it('simultaneous members never block or exclude each other, declared on either side', () => {
        for (const declare of ['a', 'b'] as const) {
            const { a, b, arena, log } = two()
            if (declare === 'a') a.simultaneous = [b]
            else b.simultaneous = [a]
            expect(arena.request(a)).toBe('granted')
            a.live = true
            arena.markLive(a)
            expect(arena.request(b)).toBe('granted')
            expect(log).toEqual([])
            arena.settle(a, true)
            arena.settle(b, true)
            a.live = false
        }
    })

    it('members that share no pointer do not exclude each other', () => {
        const log: string[] = []
        const x = mount()
        const y = mount()
        const a = fake('a', x, log)
        const b = fake('b', y, log)
        const arena = GestureArena.for(document)
        arena.down(pointer(1, x))
        arena.down(pointer(2, y))
        log.length = 0
        expect(arena.request(a)).toBe('granted')
        a.live = true
        arena.markLive(a)
        expect(arena.request(b)).toBe('granted')
        expect(log).toEqual([])
    })

    it('holds a request while an awaited member is pending, and grants it when that member fails', () => {
        const { a, b, arena, log } = two(true)
        a.waits = [b]
        expect(arena.request(a)).toBe('held')
        expect(arena.request(a)).toBe('held') // idempotent
        b.pending = false
        arena.settle(b, false)
        expect(log).toEqual(['a.granted'])
    })

    it('fails (excludes) a held request when the awaited member succeeds', () => {
        const { a, b, arena, log } = two(true)
        a.waits = [b]
        expect(arena.request(a)).toBe('held')
        arena.settle(b, true)
        expect(log).toEqual(['a.excluded'])
    })

    it('denies a request whose awaited member is live', () => {
        const { a, b, arena } = two(true)
        a.waits = [b]
        b.live = true
        expect(arena.request(a)).toBe('denied')
    })

    it('a held member that is removed is forgotten; a related member that is disabled holds nobody', () => {
        const { a, b, arena, log } = two(true)
        a.waits = [b]
        arena.request(a)
        arena.unregister(a.element!, a)
        fakes.splice(
            fakes.findIndex((f) => f.member === a),
            1
        )
        b.pending = false
        arena.settle(b, false)
        expect(log).toEqual([])
    })

    it('resolves a held request as excluded when it became blocked meanwhile', () => {
        const log: string[] = []
        const el = mount()
        const a = fake('a', el, log)
        const b = fake('b', el, log)
        const c = fake('c', el, log)
        a.simultaneous = [b, c]
        a.waits = [b]
        const arena = GestureArena.for(document)
        arena.down(pointer(1, el))
        log.length = 0
        expect(arena.request(a)).toBe('held')
        // c, not simultaneous with... c is simultaneous with a; make a different blocker
        const d = fake('d', el, log)
        arena.down(pointer(2, el))
        log.length = 0
        d.live = true
        arena.markLive(d)
        b.pending = false
        arena.settle(b, false)
        expect(log).toEqual(['a.excluded'])
    })

    it('is a pure function of participation order, relations and event order', () => {
        const run = () => {
            const log: string[] = []
            const el = mount()
            const members = ['a', 'b', 'c'].map((n) => fake(n, el, log))
            const arena = GestureArena.for(document)
            arena.down(pointer(1, el))
            log.length = 0
            const results = members.map((m) => arena.request(m))
            const out = [results.join(','), ...log]
            for (const { element, member } of fakes.splice(0))
                arena.unregister(element, member)
            el.remove()
            return out
        }
        const first = run()
        expect(run()).toEqual(first)
        expect(first[0]).toBe('granted,granted,granted')
    })
})

describe('real recognizers: exclusive by default, relations, cycles', () => {
    const drag = (f: Finger, el: Element, to = 20) => {
        f.down(el, 100, 100, 0)
        f.move(el, 100 + to, 100, 16)
        f.move(el, 100 + to + 8, 100, 24)
        f.up(el, 100 + to + 8, 100, 32)
    }

    it('two Pans on one element: the first in attach order begins, the other fails with arbitration', () => {
        const el = mount()
        const logA: string[] = []
        const logB: string[] = []
        use(new Pan({ ...handlers(logA, 'A') })).attach(el)
        use(new Pan({ ...handlers(logB, 'B') })).attach(el)
        drag(new Finger('touch'), el)
        expect(logA).toEqual([
            'A.press',
            'A.begin 20,0',
            'A.change 28,0',
            'A.end 28,0',
        ])
        expect(logB).toEqual(['B.press', 'B.fail arbitration'])
    })

    it('nested Pans: the innermost wins and the enclosing one fails', () => {
        const outer = mount()
        const inner = mount(outer)
        const logO: string[] = []
        const logI: string[] = []
        use(new Pan({ ...handlers(logO, 'O') })).attach(outer)
        use(new Pan({ ...handlers(logI, 'I') })).attach(inner)
        drag(new Finger('touch'), inner)
        expect(logI).toContain('I.begin 20,0')
        expect(logO).toEqual(['O.press', 'O.fail arbitration'])
    })

    it('simultaneousWith is symmetric: declaring one side lets both begin and end', () => {
        for (const side of ['first', 'second'] as const) {
            const el = mount()
            const logA: string[] = []
            const logB: string[] = []
            const b = use(new Pan({ ...handlers(logB, 'B') }))
            const a = use(
                new Pan({
                    ...handlers(logA, 'A'),
                    simultaneousWith: side === 'first' ? [b] : [],
                })
            )
            if (side === 'second') b.update({ simultaneousWith: [a] })
            a.attach(el)
            b.attach(el)
            drag(new Finger('touch'), el)
            expect(logA).toEqual([
                'A.press',
                'A.begin 20,0',
                'A.change 28,0',
                'A.end 28,0',
            ])
            expect(logB).toEqual([
                'B.press',
                'B.begin 20,0',
                'B.change 28,0',
                'B.end 28,0',
            ])
            a.attach(null)
            b.attach(null)
        }
    })

    describe('requireFailureOf: a single tap waits for the double (G-5.3)', () => {
        function setup() {
            const clock = new ManualClock()
            const el = mount()
            const log: string[] = []
            const double = use(
                new Tap({
                    taps: 2,
                    timers: clock,
                    onRecognize: () => log.push('double'),
                    onFail: (r) => log.push(`double.fail ${r}`),
                })
            )
            const single = use(
                new Tap({
                    timers: clock,
                    requireFailureOf: [double],
                    onRecognize: () => log.push('single'),
                    onFail: (r) => log.push(`single.fail ${r}`),
                })
            )
            return { clock, el, log, double, single }
        }

        for (const order of ['double first', 'single first'] as const)
            it(`granted when the double fails by timeout (${order})`, () => {
                const { clock, el, log, double, single } = setup()
                if (order === 'double first') {
                    double.attach(el)
                    single.attach(el)
                } else {
                    single.attach(el)
                    double.attach(el)
                }
                const f = new Finger('touch')
                f.down(el, 0, 0, 0)
                f.up(el, 0, 0, 40)
                expect(log).toEqual([])
                clock.advance(299)
                expect(log).toEqual([])
                clock.advance(1)
                // (the order of the two callbacks is not part of the contract)
                expect([...log].sort()).toEqual([
                    'double.fail timeout',
                    'single',
                ])
                expect(single.state).toBe('possible')
            })

        for (const order of ['double first', 'single first'] as const)
            it(`fails with arbitration when the double recognizes (${order})`, () => {
                const { clock, el, log, double, single } = setup()
                if (order === 'double first') {
                    double.attach(el)
                    single.attach(el)
                } else {
                    single.attach(el)
                    double.attach(el)
                }
                const f = new Finger('touch')
                f.down(el, 0, 0, 0)
                f.up(el, 0, 0, 40)
                clock.advance(100)
                f.down(el, 0, 0, 140)
                f.up(el, 0, 0, 180)
                expect(
                    log.filter(
                        (l) =>
                            l !== 'single.fail arbitration' ||
                            order === 'single first'
                    )
                ).toContain('double')
                expect(log).toContain('single.fail arbitration')
                expect(log).not.toContain('single')
                clock.advance(1000)
                expect(log).not.toContain('single')
            })
    })

    it('a related recognizer that is detached or disabled does not hold anyone', () => {
        const clock = new ManualClock()
        const el = mount()
        const log: string[] = []
        const double = use(new Tap({ taps: 2, timers: clock }))
        const single = use(
            new Tap({
                timers: clock,
                requireFailureOf: [double],
                onRecognize: () => log.push('single'),
            })
        )
        single.attach(el)
        // double never attached
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 20)
        expect(log).toEqual(['single'])
        log.length = 0
        double.attach(el)
        double.update({ enabled: false })
        f.down(el, 0, 0, 100)
        f.up(el, 0, 0, 120)
        expect(log).toEqual(['single'])
    })

    it('a held Pan keeps sampling, so its translation and velocity are intact at the grant', () => {
        const el = mount()
        const log: string[] = []
        const vx: number[] = []
        const tap = use(new Tap({ slop: 12, timers: new ManualClock() }))
        const pan = use(
            new Pan({
                requireFailureOf: [tap],
                onBegin: (e) => {
                    log.push(
                        `begin ${e.translation.x} ${e.translation.x - e.travel.x}`
                    )
                    vx.push(e.velocity.x)
                },
                onChange: (e) => log.push(`change ${e.translation.x}`),
            })
        )
        pan.attach(el) // the Pan samples before the Tap in each event
        tap.attach(el)
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 108, 100, 8) // Pan criteria met (slop 4): held behind the Tap
        expect(log).toEqual([])
        f.move(el, 111, 100, 12)
        expect(log).toEqual([])
        f.move(el, 116, 100, 16) // 16 px > Tap slop 12: the Tap fails, the held Pan is granted
        // the Pan kept sampling while held: translation and velocity are those of this event
        expect(log[0]).toBe('begin 16 16')
        expect(vx[0]).toBeCloseTo(1000, 6)
        f.move(el, 124, 100, 24)
        expect(log).toContain('change 24')
    })

    it('a held Pan granted inside an event begins at that event, whatever the attach order', () => {
        const el = mount()
        const log: string[] = []
        const tap = use(new Tap({ slop: 12, timers: new ManualClock() }))
        const pan = use(
            new Pan({
                requireFailureOf: [tap],
                onBegin: (e) =>
                    log.push(`begin ${e.translation.x} ${e.velocity.x}`),
                onChange: (e) => log.push(`change ${e.translation.x}`),
            })
        )
        tap.attach(el) // the Tap sees each event first: it fails before the Pan samples
        pan.attach(el)
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 108, 100, 8)
        f.move(el, 111, 100, 12)
        f.move(el, 116, 100, 16)
        // one onBegin with this event's translation and velocity; no catch-up change
        expect(log).toEqual(['begin 16 1000'])
        f.move(el, 124, 100, 24)
        expect(log).toEqual(['begin 16 1000', 'change 24'])
    })

    it('a Pan waiting for another Pan fails with arbitration when that one begins', () => {
        const el = mount()
        const logA: string[] = []
        const logB: string[] = []
        const b = use(new Pan({ ...handlers(logB, 'B'), slop: 20 }))
        const a = use(
            new Pan({ ...handlers(logA, 'A'), requireFailureOf: [b] })
        )
        a.attach(el)
        b.attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 6, 0, 8)
        expect(logA).toEqual(['A.press'])
        f.move(el, 25, 0, 16)
        expect(logA).toEqual(['A.press', 'A.fail arbitration'])
        expect(logB).toContain('B.begin 25,0')
    })

    describe('a requireFailureOf cycle is a programmer error (ANI_GESTURE_RELATION_CYCLE)', () => {
        const caught = (call: () => void) => {
            try {
                call()
            } catch (error) {
                return error as RangeError & { code: string }
            }
            throw new Error('expected a throw')
        }

        it('a recognizer cannot wait for itself', () => {
            const a = use(new Pan())
            const error = caught(() => a.update({ requireFailureOf: [a] }))
            expect(error).toBeInstanceOf(RangeError)
            expect(error.code).toBe('ANI_GESTURE_RELATION_CYCLE')
        })

        it('two and three recognizers in a ring', () => {
            const a = use(new Pan())
            const b = use(new Pan())
            const c = use(new Pan())
            a.update({ requireFailureOf: [b] })
            expect(caught(() => b.update({ requireFailureOf: [a] })).code).toBe(
                'ANI_GESTURE_RELATION_CYCLE'
            )
            b.update({ requireFailureOf: [c] })
            expect(caught(() => c.update({ requireFailureOf: [a] })).code).toBe(
                'ANI_GESTURE_RELATION_CYCLE'
            )
        })

        it('a rejected update changes nothing, and an acyclic chain is fine', () => {
            const a = use(new Pan())
            const b = use(new Pan())
            const c = use(new Pan())
            a.update({ requireFailureOf: [b] })
            b.update({ requireFailureOf: [c] })
            expect(() => c.update({ requireFailureOf: [a] })).toThrow(
                RangeError
            )
            // still valid: c waits for nobody, so a -> b -> c is not extended
            expect(() => c.update({ requireFailureOf: [] })).not.toThrow()
            expect(() => a.update({ requireFailureOf: [b, c] })).not.toThrow()
        })

        it('simultaneousWith may form any graph', () => {
            const a = use(new Pan())
            const b = use(new Pan())
            expect(() => {
                a.update({ simultaneousWith: [b] })
                b.update({ simultaneousWith: [a] })
            }).not.toThrow()
        })
    })

    // ARCH G-3.2 "One terminal per press" and G-5.2: the Pan, processed before the
    // winning Tap at the same pointerup, keeps its one terminal ('lifted').
    it('a Pan attached before a recognizing Tap gets one terminal (lifted), not two', () => {
        const el = mount()
        const log: string[] = []
        use(new Pan({ ...handlers(log, 'pan') })).attach(el)
        use(new Tap({ onRecognize: () => log.push('tap') })).attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 20)
        expect(log).toEqual(['pan.press', 'pan.fail lifted', 'tap'])
    })

    it('the same press, with the Tap attached first, gives the Pan one terminal (arbitration)', () => {
        const el = mount()
        const log: string[] = []
        use(new Tap({ onRecognize: () => log.push('tap') })).attach(el)
        use(new Pan({ ...handlers(log, 'pan') })).attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 20)
        expect(log).toEqual(['pan.press', 'pan.fail arbitration', 'tap'])
    })
})

describe('diagnostics from the arena (G-8.1)', () => {
    afterEach(() => vi.restoreAllMocks())

    describe('ANI_DEV_GESTURE_SLOP_ORDER (G-5.1)', () => {
        it('reports a Tap slop smaller than a Pan slop of the same pointer type, with the Tap element', () => {
            watch()
            const el = mount()
            el.id = 'target'
            use(new Tap({ slop: 3 })).attach(el)
            use(new Pan()).attach(el)
            new Finger('touch').down(el, 0, 0, 0)
            expect(reports).toEqual([
                {
                    code: 'ANI_DEV_GESTURE_SLOP_ORDER',
                    detail: {
                        participant: 'div#target',
                        pointerType: 'touch',
                        tap: 3,
                        pan: 4,
                    },
                },
            ])
        })

        it('depends on the pointer type: Tap 5 against Pan 4 (touch) and 6 (mouse)', () => {
            watch()
            const el = mount()
            use(new Tap({ slop: 5 })).attach(el)
            use(new Pan()).attach(el)
            const touch = new Finger('touch', 1)
            touch.down(el, 0, 0, 0)
            expect(reports).toEqual([])
            touch.up(el, 0, 0, 5)
            new Finger('mouse', 2).down(el, 0, 0, 10)
            expect(reports.map((r) => r.detail)).toEqual([
                { participant: 'div', pointerType: 'mouse', tap: 5, pan: 6 },
            ])
        })

        it('is silent for the default order (Tap 10 >= Pan), a Tap alone, and without a sink', () => {
            watch()
            const el = mount()
            use(new Tap()).attach(el)
            use(new Pan()).attach(el)
            new Finger('touch').down(el, 0, 0, 0)
            const alone = mount()
            use(new Tap({ slop: 1 })).attach(alone)
            new Finger('touch', 2).down(alone, 0, 0, 5)
            expect(reports).toEqual([])
            PointerTracker.for(document).setDiagnostic(null)
            const small = mount()
            use(new Tap({ slop: 1 })).attach(small)
            use(new Pan()).attach(small)
            expect(() =>
                new Finger('touch', 3).down(small, 0, 0, 9)
            ).not.toThrow()
        })
    })

    describe('ANI_DEV_GESTURE_TOUCH_ACTION on the path at pointerdown (G-5.4)', () => {
        function tree(scrollerCss: string) {
            const style = document.createElement('style')
            style.textContent = `.outer { } .sc { overflow-y: auto; ${scrollerCss} }`
            document.head.appendChild(style)
            const outer = mount()
            outer.className = 'outer'
            const scroller = mount(outer)
            scroller.className = 'sc'
            const target = mount(scroller)
            return { outer, scroller, target }
        }

        it('reports a scroll container between the target and a participant that is less restrictive', () => {
            watch()
            const { outer, target } = tree('')
            use(new Pan()).attach(outer)
            const f = new Finger('touch')
            f.down(target, 0, 0, 0)
            expect(reports).toEqual([
                {
                    code: 'ANI_DEV_GESTURE_TOUCH_ACTION',
                    detail: {
                        participant: 'div.outer',
                        scroller: 'div.sc',
                        declared: '',
                        needed: 'none',
                    },
                },
            ])
            // once per participant and scroller
            f.up(target, 0, 0, 10)
            f.down(target, 0, 0, 20)
            expect(reports).toHaveLength(1)
        })

        it('is silent when the scroller declares a value at least as restrictive', () => {
            watch()
            const { outer, target } = tree('touch-action: none;')
            use(new Pan()).attach(outer)
            new Finger('touch').down(target, 0, 0, 0)
            expect(reports).toEqual([])
        })

        it('is silent when the participant itself is the scroller, or a recognizer opted out', () => {
            watch()
            const { scroller, outer, target } = tree('')
            use(new Pan()).attach(scroller)
            use(new Pan({ touchAction: false })).attach(outer)
            new Finger('touch').down(target, 0, 0, 0)
            expect(
                reports.filter((r) => r.detail.participant === 'div.outer')
            ).toEqual([])
        })

        it('reads computed style at the pointerdown only, never on a move', () => {
            watch()
            const { outer, target } = tree('')
            use(new Pan()).attach(outer)
            const read = vi.spyOn(document.defaultView!, 'getComputedStyle')
            const f = new Finger('touch')
            f.down(target, 0, 0, 0)
            const afterDown = read.mock.calls.length
            expect(afterDown).toBeGreaterThan(0)
            f.move(target, 10, 0, 8)
            f.move(target, 20, 0, 16)
            f.up(target, 20, 0, 24)
            expect(read.mock.calls.length).toBe(afterDown)
        })

        it('reads no style at the pointerdown without a sink', () => {
            const { outer, target } = tree('')
            use(new Pan()).attach(outer)
            const read = vi.spyOn(document.defaultView!, 'getComputedStyle')
            new Finger('touch').down(target, 0, 0, 0)
            expect(read).not.toHaveBeenCalled()
        })
    })

    describe('ANI_DEV_GESTURE_BROWSER_CANCEL only when the touch-action in force reserved the moved axis (G-5.7)', () => {
        function cancelAfter(
            options: ConstructorParameters<typeof Pan>[0],
            to: { x: number; y: number },
            css = '',
            kind: 'touch' | 'pen' | 'mouse' = 'touch'
        ) {
            watch()
            if (css) {
                const style = document.createElement('style')
                style.textContent = css
                document.head.appendChild(style)
            }
            const el = mount()
            el.id = 'p'
            el.className = 'c'
            const pan = use(new Pan(options))
            pan.attach(el)
            const f = new Finger(kind)
            f.down(el, 100, 100, 0)
            f.move(el, 100 + to.x, 100 + to.y, 8)
            f.cancel(el, 16)
            return reports
        }

        it('reports touch and pen cancels only: a native pan never takes a mouse', () => {
            expect(cancelAfter({}, { x: 3, y: 4 }, '', 'mouse')).toEqual([])
            reports.length = 0
            document.body.innerHTML = ''
            expect(
                cancelAfter({}, { x: 3, y: 4 }, '', 'pen').map((r) => r.code)
            ).toEqual(['ANI_DEV_GESTURE_BROWSER_CANCEL'])
        })

        it('reports a Pan without axis (touch-action none) with the moved distance', () => {
            expect(cancelAfter({}, { x: 3, y: 4 })).toEqual([
                {
                    code: 'ANI_DEV_GESTURE_BROWSER_CANCEL',
                    detail: {
                        participant: 'div#p.c',
                        touchAction: 'none',
                        movedPx: 5,
                    },
                },
            ])
        })

        it('a horizontal Pan (pan-y) that loses a vertical scroll reports nothing; a horizontal loss reports', () => {
            expect(cancelAfter({ axis: 'x' }, { x: 1, y: 30 })).toEqual([])
            reports.length = 0
            document.body.innerHTML = ''
            const out = cancelAfter({ axis: 'x' }, { x: 30, y: 1 })
            expect(out.map((r) => r.detail.touchAction)).toEqual(['pan-y'])
        })

        it('an author touch-action that leaves the axis to the browser reports nothing (false-positive corpus)', () => {
            // the recorded cancels are touches on a touch-action auto surface in a native scroller
            for (const value of [
                'manipulation',
                'pan-y',
                'pan-x pan-y',
                'pan-y pinch-zoom',
            ]) {
                document.body.innerHTML = ''
                document.head.innerHTML = ''
                reports.length = 0
                const out = cancelAfter(
                    { axis: 'x' },
                    { x: 2, y: 33.5 },
                    `.c { touch-action: ${value} }`
                )
                expect(
                    out.filter(
                        (r) => r.code === 'ANI_DEV_GESTURE_BROWSER_CANCEL'
                    ),
                    value
                ).toEqual([])
            }
        })

        it('a Tap, a plain LongPress and a pointer that ended another way report nothing', () => {
            watch()
            const clock = new ManualClock()
            const el = mount()
            use(new Tap({ timers: clock })).attach(el)
            use(new LongPress({ timers: clock })).attach(el)
            const f = new Finger('touch')
            f.down(el, 0, 0, 0)
            f.move(el, 0, 30, 8)
            f.cancel(el, 16)
            expect(reports).toEqual([])
            const live = mount()
            use(new Pan()).attach(live)
            f.down(live, 0, 0, 100)
            f.move(live, 20, 0, 108)
            f.up(live, 20, 0, 116)
            expect(reports).toEqual([])
        })

        it('is silent without a sink', () => {
            const el = mount()
            use(new Pan()).attach(el)
            const f = new Finger('touch')
            f.down(el, 0, 0, 0)
            f.move(el, 0, 30, 8)
            expect(() => f.cancel(el, 16)).not.toThrow()
        })
    })
})
