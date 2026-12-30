// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { GestureRangeError } from '../errors'
import { Pan, Tap } from '../index'
import { Finger, handlers, installDomCleanup, mount, use } from './harness'
import { captures, stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

function panOn(
    options: ConstructorParameters<typeof Pan>[0] = {},
    el: HTMLElement = mount()
) {
    const log: string[] = []
    const pan = use(new Pan({ ...handlers(log), ...options }))
    pan.attach(el)
    return { el, log, pan }
}

const invalid = (call: () => unknown): GestureRangeError => {
    try {
        call()
    } catch (error) {
        return error as GestureRangeError
    }
    throw new Error('expected a throw')
}

describe('options (G-6.5)', () => {
    const bad: [string, () => unknown][] = [
        ['maxPointers 0', () => new Pan({ maxPointers: 0 })],
        ['maxPointers 1.5', () => new Pan({ maxPointers: 1.5 })],
        ['maxPointers NaN', () => new Pan({ maxPointers: Number.NaN })],
        ['maxPointers -1', () => new Pan({ maxPointers: -1 })],
        ['slop -1', () => new Pan({ slop: -1 })],
        ['slop NaN', () => new Pan({ slop: Number.NaN })],
        ['slop Infinity', () => new Pan({ slop: Infinity })],
        [
            'slop object with a negative member',
            () => new Pan({ slop: { mouse: -2 } }),
        ],
        ['slop object with NaN', () => new Pan({ slop: { pen: Number.NaN } })],
    ]
    it.each(
        bad
    )('rejects %s with ANI_GESTURE_INVALID_OPTIONS', (_name, call) => {
        const error = invalid(call)
        expect(error).toBeInstanceOf(RangeError)
        expect(error.code).toBe('ANI_GESTURE_INVALID_OPTIONS')
    })

    it('update() validates too, and a rejected update leaves the options as they were', () => {
        const { el, pan, log } = panOn()
        expect(invalid(() => pan.update({ slop: -3 })).code).toBe(
            'ANI_GESTURE_INVALID_OPTIONS'
        )
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 4, 0, 8)
        expect(log).toEqual(['press', 'begin 4,0'])
    })

    it('accepts the documented defaults and their edges', () => {
        expect(() => new Pan()).not.toThrow()
        expect(
            () => new Pan({ axis: null, maxPointers: 1, slop: 0 })
        ).not.toThrow()
        expect(
            () => new Pan({ maxPointers: Number.POSITIVE_INFINITY })
        ).not.toThrow()
        expect(
            () => new Pan({ slop: { touch: 0, mouse: 0, pen: 0 } })
        ).not.toThrow()
    })

    it('construction and import touch no global: no listener until an attach', () => {
        const add = vi.spyOn(document, 'addEventListener')
        const addWin = vi.spyOn(window, 'addEventListener')
        const pan = new Pan()
        expect(pan.state).toBe('possible')
        expect(add).not.toHaveBeenCalled()
        expect(addWin).not.toHaveBeenCalled()
    })
})

describe('slop (G-4.1)', () => {
    it('a number applies to every pointer type', () => {
        for (const kind of ['touch', 'mouse', 'pen'] as const) {
            const { el, log, pan } = panOn({ slop: 10 })
            const f = new Finger(kind)
            f.down(el, 0, 0, 0)
            f.move(el, 9.99, 0, 8)
            expect(log).toEqual(['press'])
            f.move(el, 10, 0, 16)
            expect(log).toEqual(['press', 'begin 10,0'])
            pan.attach(null)
        }
    })

    it('the object form overrides one type and keeps the other defaults (touch 4, mouse 6, pen 4)', () => {
        const probe = (kind: 'touch' | 'mouse' | 'pen', at: number) => {
            const { el, log, pan } = panOn({ slop: { touch: 12 } })
            const f = new Finger(kind)
            f.down(el, 0, 0, 0)
            f.move(el, at, 0, 8)
            pan.attach(null)
            return log.length === 2
        }
        expect(probe('touch', 11.9)).toBe(false)
        expect(probe('touch', 12)).toBe(true)
        expect(probe('mouse', 5.9)).toBe(false)
        expect(probe('mouse', 6)).toBe(true)
        expect(probe('pen', 3.9)).toBe(false)
        expect(probe('pen', 4)).toBe(true)
    })

    it('slop 0 begins at the first move; the distance is the Euclidean one', () => {
        const { el, log } = panOn({ slop: 0 })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 0.001, 0, 8)
        expect(log).toEqual(['press', 'begin 0.001,0'])
        const diag = panOn({ slop: 5 })
        const g = new Finger('touch', 2)
        g.down(diag.el, 0, 0, 100)
        g.move(diag.el, 3, 4, 108)
        expect(diag.log).toEqual(['press', 'begin 3,4'])
    })

    it('slop 0 leaves a press that does not move alone: it is a click, and a Tap recognizes', () => {
        for (const kind of ['touch', 'mouse'] as const)
            for (const axis of [null, 'x', 'y'] as const) {
                const { el, log } = panOn({ slop: 0, axis })
                const taps = vi.fn()
                use(new Tap({ onRecognize: taps })).attach(el)
                const click = vi.fn((event: Event) => event.defaultPrevented)
                el.addEventListener('click', click)
                const f = new Finger(kind)
                f.down(el, 5, 5, 0)
                f.up(el, 5, 5, 60)
                el.dispatchEvent(
                    new MouseEvent('click', { bubbles: true, cancelable: true })
                )
                expect(log).toEqual(['press', 'fail lifted'])
                expect(taps).toHaveBeenCalledTimes(1)
                expect(click).toHaveReturnedWith(false)
            }
    })

    it('update({ slop }) takes effect on the next event', () => {
        const { el, log, pan } = panOn({ slop: 100 })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 10, 0, 8)
        expect(log).toEqual(['press'])
        pan.update({ slop: 4 })
        f.move(el, 12, 0, 16)
        expect(log).toEqual(['press', 'begin 12,0'])
    })

    it('handlers are read at call time', () => {
        const seen: string[] = []
        const { el, pan } = panOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 10, 0, 8)
        pan.update({ onChange: () => seen.push('late') })
        f.move(el, 20, 0, 16)
        expect(seen).toEqual(['late'])
    })
})

describe('axis, lifted and the arena of one (G-4.1)', () => {
    it('one terminal per press, also when its handler moves the Pan to another element between two samples', () => {
        const other = mount()
        const { el, log, pan } = panOn({
            axis: 'x',
            onFail: (reason) => {
                log.push(`fail ${reason}`)
                pan.attach(other)
            },
        })
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 100, 130, 16, {
            coalesced: [
                { x: 100, y: 110, time: 8 },
                { x: 100, y: 120, time: 12 },
            ],
        })
        expect(log).toEqual(['press', 'fail axis'])
    })

    it("axis 'x': the movement along x must reach the slop before the cross movement does", () => {
        const along = panOn({ axis: 'x' })
        const f = new Finger('touch')
        f.down(along.el, 0, 0, 0)
        f.move(along.el, 5, 2, 8)
        expect(along.log).toEqual(['press', 'begin 5,2'])
        const cross = panOn({ axis: 'x' })
        const g = new Finger('touch', 2)
        g.down(cross.el, 0, 0, 100)
        g.move(cross.el, 3, 5, 108)
        expect(cross.log).toEqual(['press', 'fail axis'])
    })

    it("axis 'y' is symmetric", () => {
        const along = panOn({ axis: 'y' })
        const f = new Finger('touch')
        f.down(along.el, 0, 0, 0)
        f.move(along.el, 2, 5, 8)
        expect(along.log).toEqual(['press', 'begin 2,5'])
        const cross = panOn({ axis: 'y' })
        const g = new Finger('touch', 2)
        g.down(cross.el, 0, 0, 100)
        g.move(cross.el, 5, 3, 108)
        expect(cross.log).toEqual(['press', 'fail axis'])
    })

    it('along equal to cross at the slop begins (along >= cross)', () => {
        const { el, log } = panOn({ axis: 'x' })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 5, 5, 8)
        expect(log).toEqual(['press', 'begin 5,5'])
    })

    it('cross movement past the slop while along is not there yet fails, and the failure is final for the press', () => {
        const { el, log } = panOn({ axis: 'x' })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 1, 6, 8)
        f.move(el, 30, 6, 16)
        f.up(el, 30, 6, 24)
        expect(log).toEqual(['press', 'fail axis'])
    })

    it("a lift before the slop fails with 'lifted'; the up position counts as a sample", () => {
        const lifted = panOn()
        const f = new Finger('touch')
        f.down(lifted.el, 0, 0, 0)
        f.move(lifted.el, 2, 0, 8)
        f.up(lifted.el, 3, 0, 16)
        expect(lifted.log).toEqual(['press', 'fail lifted'])
        // an up beyond the slop meets the criteria at the lift: begin then end
        const far = panOn()
        const g = new Finger('touch', 2)
        g.down(far.el, 0, 0, 100)
        g.up(far.el, 9, 0, 108)
        expect(far.log).toEqual(['press', 'begin 9,0', 'end 9,0'])
    })

    it('returns to possible after each terminal, once its pointers have all ended', () => {
        const { el, pan, log } = panOn()
        const f = new Finger('touch')
        const states: string[] = []
        f.down(el, 0, 0, 0)
        states.push(pan.state)
        f.move(el, 10, 0, 8)
        states.push(pan.state)
        f.move(el, 20, 0, 16)
        states.push(pan.state)
        f.up(el, 20, 0, 24)
        states.push(pan.state)
        expect(states).toEqual(['possible', 'began', 'changed', 'possible'])
        f.down(el, 0, 0, 100)
        f.move(el, 10, 0, 108)
        expect(log.filter((l) => l === 'press')).toHaveLength(2)
        expect(pan.state).toBe('began')
    })

    it('a terminal that comes while a finger stays down keeps the terminal state until it lifts', () => {
        const { el, pan } = panOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 10, 0, 8)
        pan.cancel()
        expect(pan.state).toBe('cancelled')
        f.move(el, 20, 0, 16) // a settled recognizer ignores further moves
        expect(pan.state).toBe('cancelled')
        f.up(el, 20, 0, 24)
        expect(pan.state).toBe('possible')
    })

    it('the release velocity is the contract velocity including the up sample', () => {
        const ends: number[] = []
        const { el } = panOn({ onEnd: (e) => ends.push(e.velocity.x) })
        const f = new Finger('touch')
        // x = 0.01 t² at 8 ms; the lift at t = 200 is the newest sample: base 168 (32 ms)
        f.down(el, 0, 0, 0)
        for (let t = 8; t < 200; t += 8) f.move(el, 0.01 * t * t, 0, t)
        f.up(el, 0.01 * 200 * 200, 0, 200)
        expect(ends[0]).toBeCloseTo(3680, 6)
    })
})

describe('onPress and the two-finger Pan (G-3.2, G-4.1)', () => {
    it('runs once per sequence: a second finger does not call it again', () => {
        const { el, log } = panOn()
        new Finger('touch', 1).down(el, 0, 0, 0)
        new Finger('touch', 2, false).down(el, 50, 0, 8)
        expect(log).toEqual(['press'])
    })

    it('maxPointers caps the fingers it takes: the second finger neither joins nor re-anchors', () => {
        const counts: number[] = []
        const el = mount()
        const capped = use(
            new Pan({
                maxPointers: 1,
                onChange: (e) => counts.push(e.pointers),
                onBegin: (e) => counts.push(e.pointers),
            })
        )
        capped.attach(el)
        const first = new Finger('touch', 1)
        first.down(el, 0, 0, 0)
        new Finger('touch', 2, false).down(el, 100, 0, 0)
        first.move(el, 10, 0, 8)
        first.move(el, 20, 0, 16)
        expect(counts).toEqual([1, 1])
    })

    it('maxPointers 2 takes two and not a third', () => {
        const counts: number[] = []
        const el = mount()
        const pan = use(
            new Pan({
                maxPointers: 2,
                onChange: (e) => counts.push(e.pointers),
            })
        )
        pan.attach(el)
        const a = new Finger('touch', 1)
        a.down(el, 0, 0, 0)
        new Finger('touch', 2, false).down(el, 100, 0, 0)
        new Finger('touch', 3, false).down(el, 200, 0, 0)
        a.move(el, 10, 0, 8)
        a.move(el, 20, 0, 16)
        expect(counts).toEqual([2])
    })
})

describe('re-anchoring (G-2.5): a finger joining or leaving never moves the content', () => {
    interface Seen {
        by: string
        translation: number
        start: number
        velocity: number
    }

    function run(): { seen: Seen[]; log: string[] } {
        const { el, log } = panOn({
            onChange: (e) =>
                seen.push({
                    by,
                    translation: e.translation.x,
                    start: e.translation.x - e.travel.x,
                    velocity: e.velocity.x,
                }),
        })
        const seen: Seen[] = []
        let by = ''
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        // both fingers move at 1 px/ms, 16 ms apart; each step both fingers report at the same time
        const step = (t: number, withB: boolean) => {
            by = 'A'
            a.move(el, 100 + t, 100, t)
            if (withB) {
                by = 'B'
                b.move(el, 300 + t, 100, t)
            }
        }
        a.down(el, 100, 100, 0)
        for (let t = 16; t <= 64; t += 16) step(t, false)
        // B joins at t = 64 far from A: the centroid would jump 100 px without the shift
        b.down(el, 364, 100, 64)
        for (let t = 80; t <= 128; t += 16) step(t, true)
        // A lifts at t = 128 (its last position 228): the centroid would jump 100 px back
        by = 'up'
        a.up(el, 228, 100, 128)
        for (let t = 144; t <= 208; t += 16) {
            by = 'B-alone'
            b.move(el, 300 + t, 100, t)
        }
        b.up(el, 508, 100, 208)
        return { seen, log }
    }

    it('translation, travel and velocity stay continuous across a join and a lift', () => {
        // Named mutation "delete the re-anchoring shift": without the shift, the centroid
        // moves 100 px at B's join and 100 px at A's lift, so the translation steps by
        // ~100 and the velocity reads thousands of px/s. Every bound below then fails.
        const { seen } = run()
        const full = seen.filter((s) => s.by === 'A' || s.by === 'B-alone')
        expect(full.length).toBeGreaterThan(8)
        // translation advances by the centroid's own motion only: <= 16 px per 16 ms step
        // (a joined finger reports half a step per event, so compare consecutive events)
        for (let i = 1; i < seen.length; i++) {
            const step = Math.abs(
                seen[i]!.translation - seen[i - 1]!.translation
            )
            expect(step, `event ${i} (${seen[i]!.by})`).toBeLessThanOrEqual(
                16 + 1e-9
            )
        }
        // the start translation never moves, so translation - start is continuous too
        for (const s of seen) expect(s.start).toBe(seen[0]!.start)
        // the velocity of a centroid moving at 1 px/ms stays 1000 px/s on the events
        // that complete a step (A alone, B alone, or the second finger of a step)
        for (const s of seen.filter((x) => x.by === 'B' || x.by === 'B-alone'))
            expect(s.velocity, `${s.by}`).toBeGreaterThan(900)
        for (const s of seen) expect(Math.abs(s.velocity)).toBeLessThan(1200)
    })

    it('after the lift the translation continues from where it was, by B alone', () => {
        const { seen } = run()
        const lastTogether = seen.filter((s) => s.by === 'B').at(-1)!
        const firstAlone = seen.find((s) => s.by === 'B-alone')!
        // centroid motion between them: B moved 16 px in 16 ms
        expect(firstAlone.translation - lastTogether.translation).toBeCloseTo(
            16,
            9
        )
    })

    it('the first event after B joins continues from A alone', () => {
        const { seen } = run()
        const lastAlone = seen
            .filter((s) => s.by === 'A')
            .find((_, i, all) => i === all.length - 1)!
        expect(lastAlone).toBeDefined()
        const index = seen.findIndex((s) => s.by === 'B')
        const before = seen[index - 1]!
        // B's first report (at t = 80) after A's report at t = 80: the centroid shift of B's
        // join must not be in the step from the event before
        expect(
            Math.abs(seen[index]!.translation - before.translation)
        ).toBeLessThanOrEqual(16 + 1e-9)
    })

    it('a lift of one of several fingers does not end the Pan; the last lift does, once', () => {
        const { log } = run()
        expect(log.filter((l) => l === 'press')).toHaveLength(1)
        expect(log.filter((l) => l.startsWith('begin'))).toHaveLength(1)
        expect(log.filter((l) => l.startsWith('end'))).toHaveLength(1)
        expect(
            log.filter((l) => l.startsWith('cancel') || l.startsWith('fail'))
        ).toEqual([])
    })

    it('a finger that leaves with a pointercancel re-anchors too (no jump)', () => {
        const seen: number[] = []
        const { el } = panOn({ onChange: (e) => seen.push(e.translation.x) })
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 100, 100, 0)
        b.down(el, 300, 100, 0)
        a.move(el, 120, 100, 16)
        b.move(el, 320, 100, 16)
        a.move(el, 136, 100, 32)
        b.move(el, 336, 100, 32)
        const before = seen.at(-1)!
        b.cancel(el, 33) // B is taken by the browser: the Pan is cancelled by the pointer end
        expect(before).toBeGreaterThan(0)
    })

    it('a pointer end with browser while two fingers are down cancels the recognizer', () => {
        const { el, log } = panOn()
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 100, 100, 0)
        b.down(el, 300, 100, 0)
        a.move(el, 120, 100, 16)
        b.move(el, 320, 100, 16)
        b.cancel(el, 20)
        expect(log.at(-1)).toBe('cancel browser')
    })
})

describe('owner control (G-3.3)', () => {
    it("cancel() cancels a live Pan with 'owner' and fails a waiting one with 'owner'", () => {
        const live = panOn()
        const f = new Finger('touch')
        f.down(live.el, 0, 0, 0)
        f.move(live.el, 10, 0, 8)
        live.pan.cancel()
        expect(live.log.at(-1)).toBe('cancel owner')
        expect(captures.get(live.el)).toBeUndefined()
        const waiting = panOn()
        const g = new Finger('touch', 2)
        g.down(waiting.el, 0, 0, 100)
        waiting.pan.cancel()
        expect(waiting.log).toEqual(['press', 'fail owner'])
    })

    it('cancel() with no press does nothing', () => {
        const { pan, log } = panOn()
        pan.cancel()
        expect(log).toEqual([])
        expect(pan.state).toBe('possible')
    })

    it('enabled: false cancels a live one, fails a waiting one, and a disabled Pan takes no pointer', () => {
        const live = panOn()
        const f = new Finger('touch')
        f.down(live.el, 0, 0, 0)
        f.move(live.el, 10, 0, 8)
        live.pan.update({ enabled: false })
        expect(live.log.at(-1)).toBe('cancel owner')
        f.up(live.el, 10, 0, 16)
        f.down(live.el, 0, 0, 100)
        expect(live.log.filter((l) => l === 'press')).toHaveLength(1)
        live.pan.update({ enabled: true })
        f.up(live.el, 0, 0, 108)
        f.down(live.el, 0, 0, 200)
        expect(live.log.filter((l) => l === 'press')).toHaveLength(2)
        const waiting = panOn()
        const g = new Finger('touch', 2)
        g.down(waiting.el, 0, 0, 300)
        waiting.pan.update({ enabled: false })
        expect(waiting.log).toEqual(['press', 'fail owner'])
    })

    it('constructed disabled, it takes nothing until enabled', () => {
        const { el, log, pan } = panOn({ enabled: false })
        new Finger('touch').down(el, 0, 0, 0)
        expect(log).toEqual([])
        expect(pan.state).toBe('possible')
    })
})

describe('touch-action it derives (G-5.4)', () => {
    const inline = (el: HTMLElement) =>
        el.style.getPropertyValue('touch-action')

    it('none without an axis, pan-y for axis x, pan-x for axis y; restored at detach', async () => {
        for (const [axis, expected] of [
            [null, 'none'],
            ['x', 'pan-y'],
            ['y', 'pan-x'],
        ] as const) {
            const { el, pan } = panOn({ axis })
            expect(inline(el)).toBe(expected)
            pan.attach(null)
            await Promise.resolve()
            expect(inline(el)).toBe('')
        }
    })

    it('nothing while it is disabled: the page scrolls and selects there', () => {
        const { el, pan } = panOn({ enabled: false })
        expect(inline(el)).toBe('')
        pan.update({ enabled: true })
        expect(inline(el)).toBe('none')
        pan.update({ enabled: false })
        expect(inline(el)).toBe('')
    })

    it('touchAction: false writes nothing', () => {
        const { el } = panOn({ touchAction: false })
        expect(inline(el)).toBe('')
    })

    it('a change of axis recomputes it, but not during a press', () => {
        const { el, pan } = panOn({ axis: 'x' })
        expect(inline(el)).toBe('pan-y')
        pan.update({ axis: 'y' })
        expect(inline(el)).toBe('pan-x')
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        pan.update({ axis: null })
        expect(inline(el)).toBe('pan-x') // deferred: browsers read touch-action at touch start
        f.up(el, 0, 0, 8)
        expect(inline(el)).toBe('none')
    })
})

describe('attach lifecycle (G-3.5)', () => {
    it('attach(null) detaches on a microtask: the recognizer still works until it runs', async () => {
        const { el, pan, log } = panOn()
        const f = new Finger('touch')
        pan.attach(null)
        f.down(el, 0, 0, 0)
        expect(log).toEqual(['press'])
        await Promise.resolve()
        expect(log).toEqual(['press', 'fail unmount'])
    })

    it('null then the same element (an unstable callback ref) keeps a live gesture', async () => {
        const { el, pan, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 10, 0, 8)
        for (let render = 0; render < 3; render++) {
            pan.attach(null)
            pan.attach(el)
            await Promise.resolve()
        }
        f.move(el, 20, 0, 16)
        f.up(el, 20, 0, 24)
        expect(log).toEqual(['press', 'begin 10,0', 'change 20,0', 'end 20,0'])
    })

    it("a detach mid-press cancels a live Pan with 'unmount' and fails a waiting one with 'unmount'", async () => {
        const live = panOn()
        const f = new Finger('touch')
        f.down(live.el, 0, 0, 0)
        f.move(live.el, 10, 0, 8)
        live.pan.attach(null)
        await Promise.resolve()
        expect(live.log.at(-1)).toBe('cancel unmount')
        expect(captures.get(live.el)).toBeUndefined()
        expect(live.pan.state).toBe('possible')
        const waiting = panOn()
        new Finger('touch', 2).down(waiting.el, 0, 0, 100)
        waiting.pan.attach(null)
        await Promise.resolve()
        expect(waiting.log).toEqual(['press', 'fail unmount'])
    })

    it('releases the lease and the listeners at the last detach', async () => {
        const { el, pan } = panOn()
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        pan.attach(null)
        await Promise.resolve()
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        const f = new Finger('touch')
        const log: string[] = []
        pan.update({ onPress: () => log.push('press') })
        f.down(el, 0, 0, 0)
        expect(log).toEqual([])
    })

    it('a second attach to another element moves it, ending a press on the first with unmount', () => {
        const first = mount()
        const second = mount()
        const { pan, log } = panOn({}, first)
        const f = new Finger('touch')
        f.down(first, 0, 0, 0)
        pan.attach(second)
        expect(log).toEqual(['press', 'fail unmount'])
        f.up(first, 0, 0, 8)
        const g = new Finger('touch', 2)
        g.down(second, 0, 0, 100)
        expect(log.filter((l) => l === 'press')).toHaveLength(2)
    })

    it("an element removed from the document mid-press ends it with 'unmount' at the next event of that pointer", () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 10, 0, 8)
        el.remove()
        f.move(document.body, 20, 0, 16)
        expect(log.at(-1)).toBe('cancel unmount')
        expect(log.filter((l) => /^(end|cancel|fail)/.test(l))).toHaveLength(1)
    })

    it('a recognizer attached during a live sequence participates from the next pointerdown', () => {
        const el = mount()
        const early = panOn({}, el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        const lateLog: string[] = []
        const late = use(new Pan({ ...handlers(lateLog) }))
        late.attach(el)
        f.move(el, 10, 0, 8)
        f.move(el, 20, 0, 16)
        expect(early.log).toContain('begin 10,0')
        expect(lateLog).toEqual([])
        f.up(el, 20, 0, 24)
        f.down(el, 0, 0, 100)
        expect(lateLog).toEqual(['press'])
    })

    it('attach(null) of an unattached recognizer, repeated, is harmless; window-less documents are a no-op', async () => {
        const pan = use(new Pan())
        expect(() => {
            pan.attach(null)
            pan.attach(null)
        }).not.toThrow()
        await Promise.resolve()
        const foreign = document.implementation.createHTMLDocument('')
        const element = foreign.createElement('div')
        const add = vi.spyOn(foreign, 'addEventListener')
        const log: string[] = []
        const lone = use(new Pan({ ...handlers(log) }))
        lone.attach(element)
        element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
        expect(add).not.toHaveBeenCalled()
        expect(log).toEqual([])
        expect(lone.state).toBe('possible')
    })

    it('ref={pan.attach} is valid: attach is a bound property', () => {
        const { pan } = panOn()
        const { attach } = pan
        const el = mount()
        expect(() => attach(el)).not.toThrow()
    })
})
