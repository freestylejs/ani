// @vitest-environment jsdom
/**
 * Retention (G-2.7): after a detach, and when a sequence ends, no element,
 * recognizer, handler or handler argument stays referenced by the tracker, the
 * arena or a lease. Forced collection with weak references, as the layout
 * package's gate does (`tests/release/retention_key.test.ts`): the flag is set
 * at run time (`v8.setFlagsFromString('--expose_gc')`, `vm.runInNewContext('gc')`),
 * so no execArgv or config change is needed. Each scenario builds its objects in
 * a function of its own, so only the weak references outlive it; the controls
 * (a recognizer the test still holds) prove the collector would show a leak.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { LongPress, Pan, Tap } from '../index'
import { PointerTracker } from '../tracker/tracker'
import { Finger, installDomCleanup, ManualClock, mount } from './harness'
import { stubPointerCapture } from './pointer'

setFlagsFromString('--expose_gc')
const gc = runInNewContext('gc') as () => void

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

const tasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A weak reference is only collectable after the job that made it, so yield between collections. */
async function collect(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await tasks()
        gc()
    }
}

type Refs = Record<string, WeakRef<object>>

const alive = (refs: Refs): string[] =>
    Object.entries(refs)
        .filter(([, ref]) => ref.deref() !== undefined)
        .map(([name]) => name)
        .sort()

/** Weak references to every argument a handler received (events are objects the library built). */
class Seen {
    readonly refs: WeakRef<object>[] = []
    record(value: object): void {
        this.refs.push(new WeakRef(value))
    }
    get alive(): number {
        return this.refs.filter((ref) => ref.deref() !== undefined).length
    }
}

/** What the page holds on to for a whole test: the controls. */
const held: unknown[] = []

interface Setup {
    refs: Refs
    seen: Seen
    detach(): Promise<void>
}

/** A Pan, a Tap and a tracking LongPress (related to each other) on one element, a full drag, a click. */
async function drag(options: {
    detach: boolean
    hold: boolean
}): Promise<Setup & { el?: HTMLElement }> {
    vi.useFakeTimers() // the click canceller's 300 ms timer is a platform timer
    const clock = new ManualClock()
    const el = mount()
    const child = mount(el)
    const seen = new Seen()
    const payload = {}
    const tap = new Tap({ clock, onRecognize: (e) => seen.record(e) })
    const press = new LongPress({
        clock,
        track: true,
        onBegin: (e) => seen.record(e),
        onEnd: (e) => seen.record(e),
    })
    const pan = new Pan({
        simultaneousWith: [tap, press],
        onPress: (e) => {
            void payload
            seen.record(e)
        },
        onBegin: (e) => seen.record(e),
        onChange: (e) => seen.record(e),
        onEnd: (e) => seen.record(e),
        onCancel: (e) => seen.record(e),
    })
    const shouldReceive = (target: Element) => target !== null
    pan.update({ shouldReceive })
    for (const r of [pan, tap, press]) r.attach(el)
    const finger = new Finger('touch')
    const events: WeakRef<object>[] = []
    events.push(new WeakRef(finger.down(child, 10, 10, 0)))
    for (let i = 1; i <= 6; i++)
        events.push(new WeakRef(finger.move(child, 10 + i * 8, 10, i * 8)))
    if (options.hold) clock.advance(600)
    events.push(new WeakRef(finger.up(child, 60, 10, 60)))
    const refs: Refs = {
        el: new WeakRef(el),
        child: new WeakRef(child),
        pan: new WeakRef(pan),
        tap: new WeakRef(tap),
        press: new WeakRef(press),
        shouldReceive: new WeakRef(shouldReceive),
        clock: new WeakRef(clock),
    }
    events.forEach((ref, i) => {
        refs[`pointer event ${i}`] = ref
    })
    // The click canceller is armed by that lift and holds the participant elements until it
    // disarms, here by its 300 ms timer. (A dispatched click is not part of this run: jsdom keeps
    // the last click event, and with it its target, once the target's style was read or written,
    // with no package involved: `getComputedStyle(el)` then a click on `el` reproduces it.)
    vi.advanceTimersByTime(400)
    vi.useRealTimers()
    const detach = async () => {
        for (const r of [pan, tap, press]) r.attach(null)
        await Promise.resolve()
        el.remove()
    }
    if (options.detach) await detach()
    return { refs, seen, detach, ...(options.detach ? {} : { el }) }
}

describe('after a detach (G-2.7)', () => {
    it('no element, recognizer, handler, clock or handler argument stays referenced', async () => {
        const { refs, seen } = await drag({ detach: true, hold: false })
        await collect()
        expect(alive(refs)).toEqual([])
        expect(seen.refs.length).toBeGreaterThan(5)
        expect(seen.alive).toBe(0)
    })

    it('the same with a LongPress that held and ended (its native-UI guard released)', async () => {
        const { refs, seen } = await drag({ detach: true, hold: true })
        await collect()
        expect(alive(refs)).toEqual([])
        expect(seen.alive).toBe(0)
    })

    it('a detach in the middle of a live press leaves nothing behind (a deferred lease update, a live guard)', async () => {
        const result = await (async () => {
            const clock = new ManualClock()
            const el = mount()
            const seen = new Seen()
            const pan = new Pan({
                axis: 'x',
                onBegin: (e) => seen.record(e),
                onChange: (e) => seen.record(e),
            })
            const press = new LongPress({
                clock,
                onBegin: (e) => seen.record(e),
            })
            pan.attach(el)
            press.attach(el)
            const f = new Finger('touch')
            const down = f.down(el, 0, 0, 0)
            f.move(el, 20, 0, 8)
            pan.update({ axis: null }) // a lease change deferred by the live press
            pan.attach(null)
            press.attach(null)
            await Promise.resolve()
            el.remove()
            return {
                refs: {
                    el: new WeakRef(el),
                    pan: new WeakRef(pan),
                    press: new WeakRef(press),
                    down: new WeakRef(down),
                    clock: new WeakRef(clock),
                } as Refs,
                seen,
            }
        })()
        await collect()
        expect(alive(result.refs)).toEqual([])
        expect(result.seen.alive).toBe(0)
    })

    it('a Tap series waiting for its interval, detached, leaves nothing even with the clock kept', async () => {
        const clock = new ManualClock()
        held.push(clock)
        const refs = await (async () => {
            const el = mount()
            const tap = new Tap({
                taps: 2,
                clock,
                onRecognize: () => undefined,
            })
            tap.attach(el)
            const f = new Finger('touch')
            f.down(el, 0, 0, 0)
            f.up(el, 0, 0, 20)
            expect(clock.pending).toBe(1)
            tap.attach(null)
            await Promise.resolve()
            el.remove()
            return { el: new WeakRef(el), tap: new WeakRef(tap) } as Refs
        })()
        expect(clock.pending).toBe(0)
        await collect()
        expect(alive(refs)).toEqual([])
    })

    it('relations do not keep a detached recognizer alive through the one that is still attached', async () => {
        const survivor = new Pan()
        const el = mount()
        survivor.attach(el)
        held.push(survivor, el)
        const refs = await (async () => {
            const other = mount()
            const gone = new Pan({ simultaneousWith: [survivor] })
            survivor.update({ simultaneousWith: [gone] })
            gone.attach(other)
            gone.attach(null)
            await Promise.resolve()
            survivor.update({ simultaneousWith: [] })
            other.remove()
            return {
                other: new WeakRef(other),
                gone: new WeakRef(gone),
            } as Refs
        })()
        await collect()
        expect(alive(refs)).toEqual([])
    })
})

describe('when a sequence ends, with the recognizer still attached (G-2.7)', () => {
    /** Presses `children` in turn, one finger each, ending each press with `finish`. */
    async function sequences(
        finish: (f: Finger, el: Element) => void,
        count: number
    ): Promise<{ refs: Refs; seen: Seen }> {
        const pan = new Pan()
        const parent = mount()
        const seen = new Seen()
        pan.update({
            onPress: (e) => seen.record(e),
            onBegin: (e) => seen.record(e),
            onChange: (e) => seen.record(e),
            onEnd: (e) => seen.record(e),
            onCancel: (e) => seen.record(e),
        })
        pan.attach(parent)
        held.push(pan, parent)
        const refs: Refs = {}
        const f = new Finger('touch')
        await (async () => {
            for (let n = 0; n < count; n++) {
                const child = mount(parent)
                refs[`child ${n}`] = new WeakRef(child)
                refs[`down ${n}`] = new WeakRef(f.down(child, 0, 0, n * 100))
                refs[`move ${n}`] = new WeakRef(
                    f.move(child, 20, 0, n * 100 + 8)
                )
                finish(f, child)
                child.remove()
            }
        })()
        await collect()
        return { refs, seen }
    }

    const up = (f: Finger, el: Element) => void f.up(el, 40, 0, 48)
    const cancel = (f: Finger, el: Element) => void f.cancel(el, 16)
    const blur = () => void window.dispatchEvent(new Event('blur'))

    for (const [name, finish] of [
        ['a pointerup', up],
        ['a pointercancel', cancel],
        ['a window blur', blur],
    ] as const)
        it(`${name}: the pointer events and every handler argument are released`, async () => {
            const { refs, seen } = await sequences(finish, 3)
            expect(seen.refs.length).toBeGreaterThan(5)
            expect(seen.alive).toBe(0)
            const events = Object.fromEntries(
                Object.entries(refs).filter(([k]) => /^(down|move)/.test(k))
            )
            expect(alive(events)).toEqual([])
        })

    // ARCH G-2.7: when a sequence ends, no element stays referenced by the tracker, the arena, a
    // lease or a recognizer: a removed row that was pressed once is collected.
    for (const [name, finish] of [
        ['a pointerup', up],
        ['a pointercancel', cancel],
        ['a window blur', blur],
    ] as const)
        it(`${name}: the pressed element is released, not kept as the recognizer last target`, async () => {
            const { refs } = await sequences(finish, 3)
            const children = Object.fromEntries(
                Object.entries(refs).filter(([k]) => k.startsWith('child'))
            )
            expect(alive(children)).toEqual([])
        })

    it('every pressed element but the last is already released: the tracker, arena and lease keep none', async () => {
        const { refs } = await sequences(up, 4)
        const children = Object.fromEntries(
            Object.entries(refs).filter(([k]) => k.startsWith('child'))
        )
        expect(alive(children).filter((name) => name !== 'child 3')).toEqual([])
    })
})

describe('controls: the collector would show a leak', () => {
    it('an attached recognizer that the page holds keeps its element, a detached one does not', async () => {
        const pan = new Pan()
        held.push(pan)
        const kept = await (async () => {
            const el = mount()
            pan.attach(el)
            el.remove()
            return new WeakRef(el)
        })()
        await collect()
        expect(kept.deref()).toBeDefined()
        pan.attach(null)
        await Promise.resolve()
        await collect()
        expect(kept.deref()).toBeUndefined()
    })
})
