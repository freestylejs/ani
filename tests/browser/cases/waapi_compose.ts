import { physics, type WaapiFollower, waapiFollow } from '@freestylejs/ani-core'
import {
    createContainer,
    expectClose,
    expectEqual,
    nextFrame,
    waitFor,
} from './assert'

/**
 * `waapiFollow` with `retarget: 'compose'` (core ARCHITECTURE §11.15 to
 * §11.19) on the real document timeline: a retarget keeps the flying leg and
 * adds a from-rest step on the individual `translate` property, so the drawn
 * value is the sum of the two legs' native keyframe chords at their own
 * current times, and the step's τ = 0 is a frame that began after the `set`
 * and is at most 1/60 s old when its callback runs (C-11.17), whatever the
 * main thread did after the `set`.
 */

/** The research spring: a 0.35 s, bounce 0.3 reversal (core §11.17). */
const SPRING = { duration: 0.35, bounce: 0.3 }
const FRAME_MS = 1000 / 60
/** Native readback while running: WebKit times are whole microseconds. */
const DRAWN_EPS = 0.05
/** Key values against the independent oracle (F5's native readback level). */
const KEY_EPS = 1e-3
const TIMEOUT_MS = 5000
const BLOCKS = [0, 50, 120] as const
/** C-11.6's acceptance level for a chord against its Channel, px. */
const CHORD_PX = 0.5
/** A bound on the composed acceleration of these springs, px/s² (F1's). */
const ACCEL = 100_000

/**
 * FC1 and FC1b each fly six reversals (three blocks, `'compose'` and
 * `'replace'`), each landing about 1.2 s after its last start: about 9 s of
 * real time, against the runner's 10 s hang guard.
 */
export const caseTimeouts: Record<string, number> = {
    FC1: 30_000,
    FC1b: 30_000,
}

type Slot = 'transform' | 'translate'
type Follower = WaapiFollower<{ translateX: number }>

// Both keep every 1/120 s keyframe (`keyframeTolerance: 0`): the cases
// below read the legs' keyframes against the closed form.
function composer(): Follower {
    return waapiFollow(
        { translateX: 0 },
        {
            spring: SPRING,
            reducedMotion: 'ignore',
            retarget: 'compose',
            keyframeTolerance: 0,
        }
    )
}

function replacer(): Follower {
    return waapiFollow(
        { translateX: 0 },
        { spring: SPRING, reducedMotion: 'ignore', keyframeTolerance: 0 }
    )
}

function ms(time: CSSNumberish | null, label: string): number {
    if (typeof time !== 'number' || !Number.isFinite(time))
        throw new Error(
            `${label}: expected a finite number, got ${String(time)}`
        )
    return time
}

/** Runs `read` inside the next frame callback: one timeline sample. */
function onFrame<T>(read: (ts: number) => T): Promise<T> {
    return new Promise((resolve, reject) =>
        requestAnimationFrame((ts) => {
            try {
                resolve(read(ts))
            } catch (error) {
                reject(error)
            }
        })
    )
}

function block(span: number): number {
    const start = performance.now()
    while (performance.now() - start < span) {
        // Deliberately occupy the main thread, never simulate the frame clock.
    }
    return performance.now() - start
}

/**
 * One leg's native animation on one element and what it draws: its keyframes
 * as the engine reports them, interpolated linearly at its current time, the
 * end held by its forward fill (C-11.6).
 */
class LegView {
    readonly slot: Slot
    readonly times: readonly number[]
    readonly values: readonly number[]

    constructor(readonly animation: Animation) {
        const effect = animation.effect
        if (!(effect instanceof KeyframeEffect))
            throw new Error('leg animation without a keyframe effect')
        const keyframes = effect.getKeyframes()
        const first = keyframes[0]
        if (first === undefined) throw new Error('leg without keyframes')
        if ('translate' in first) this.slot = 'translate'
        else if ('transform' in first) this.slot = 'transform'
        else throw new Error(`unexpected leg keys ${Object.keys(first)}`)
        const span = LegView.#duration(animation)
        this.times = keyframes.map((k) => (k.computedOffset ?? 0) * span)
        this.values = keyframes.map((k) => LegView.#x(this.slot, k))
    }

    get horizon(): number {
        return this.times.at(-1)!
    }

    get start(): number {
        return this.values[0]!
    }

    get end(): number {
        return this.values.at(-1)!
    }

    /** The drawn x of this leg at its own current time. */
    drawn(): number {
        return this.chordAt(ms(this.animation.currentTime, `${this.slot} time`))
    }

    /** The chord the engine draws at leg time `time` (ms). */
    chordAt(time: number): number {
        const t = Math.min(Math.max(0, time), this.horizon)
        for (let i = 1; i < this.times.length; i++) {
            const t1 = this.times[i]!
            if (t <= t1) {
                const t0 = this.times[i - 1]!
                const u = t1 === t0 ? 1 : (t - t0) / (t1 - t0)
                const v0 = this.values[i - 1]!
                return v0 + (this.values[i]! - v0) * u
            }
        }
        return this.end
    }

    /** Every key against `path` (ms → px); the terminal key exactly `end`. */
    assertKeys(path: (time: number) => number, end: number, label: string) {
        const last = this.times.length - 1
        for (let i = 0; i < last; i++)
            expectClose(
                this.values[i]!,
                path(this.times[i]!),
                KEY_EPS,
                `${label} key ${i}`
            )
        expectClose(this.values[last]!, end, 1e-9, `${label} terminal key`)
    }

    static #duration(animation: Animation): number {
        const value = animation.effect!.getComputedTiming().duration
        if (typeof value !== 'number' || !Number.isFinite(value))
            throw new Error(`invalid duration: ${String(value)}`)
        return value
    }

    static #x(slot: Slot, keyframe: ComputedKeyframe): number {
        if (slot === 'transform')
            return new DOMMatrixReadOnly(String(keyframe.transform)).m41
        const x = Number.parseFloat(String(keyframe.translate))
        if (!Number.isFinite(x))
            throw new Error(`unreadable translate ${keyframe.translate}`)
        return x
    }
}

/** The element's legs by slot: at most one animation per slot (C-11.16). */
function legsOf(element: Element): Map<Slot, LegView> {
    const legs = new Map<Slot, LegView>()
    for (const animation of element.getAnimations()) {
        const leg = new LegView(animation)
        if (legs.has(leg.slot))
            throw new Error(`two animations on the ${leg.slot} slot`)
        legs.set(leg.slot, leg)
    }
    return legs
}

function leg(element: Element, slot: Slot): LegView {
    const found = legsOf(element).get(slot)
    if (found === undefined) throw new Error(`no ${slot} leg`)
    return found
}

/**
 * How far apart, in ms, the time a readback (`getBoundingClientRect`) was
 * drawn at and the animations' reported `currentTime` may be. Chromium's
 * readback is the reported time (every Chromium run checked it exactly), so
 * there it is 0 and every drawn check is exact. WebKit can resolve style at
 * a time other than the one `currentTime` reads (F6); a skew moves every leg
 * of one element by the same time. The WebKit runs that failed the exact
 * check needed about 1 ms (a launch frame read 40.114 px against 37.575 px
 * at about 2,440 px/s); 4 ms keeps a fourfold margin and is a quarter of the
 * 1/60 s frame-clock lag C-11.17 already allows in a step's τ. The computed
 * checks (start times, τ = 0 at play, the kept leg on its own clock, the
 * waiting step held at 0) stay exact on every engine.
 */
const SKEW_MS = /Chrome\//.test(navigator.userAgent) ? 0 : 4
/** The largest skew a drawn check needed, ms (evidence; 0 where none). */
let worstSkew = 0

/**
 * The drawn value against `at(δ)`, what the legs draw at their reported
 * times shifted by one common δ: passes when some |δ| ≤ SKEW_MS brings them
 * within DRAWN_EPS, and records the smallest such |δ|. Superposition, not the
 * readback's timing, is what this checks.
 */
function expectDrawn(
    drawn: number,
    at: (delta: number) => number,
    label: string
): void {
    let best = Number.POSITIVE_INFINITY
    let bestDelta = 0
    for (let i = 0; i <= 2 * SKEW_MS * 20; i++) {
        const delta = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 0.05
        const error = Math.abs(drawn - at(delta))
        if (error <= DRAWN_EPS) {
            worstSkew = Math.max(worstSkew, Math.abs(delta))
            return
        }
        if (error < best) {
            best = error
            bestDelta = delta
        }
    }
    throw new Error(
        `${label}: ${drawn} is not within ${DRAWN_EPS} of the legs at any common skew ≤ ${SKEW_MS} ms (closest ${at(bestDelta)} at ${bestDelta.toFixed(2)} ms; unskewed ${at(0)})`
    )
}

/** What the element's legs draw at their current times shifted by δ ms. */
function composedAt(element: Element): (delta: number) => number {
    const legs = [...legsOf(element).values()].map((view) => ({
        view,
        time: ms(view.animation.currentTime, `${view.slot} time`),
    }))
    return (delta) =>
        legs.reduce(
            (sum, { view, time }) => sum + view.chordAt(time + delta),
            0
        )
}

/** The element's drawn x, translate and transform together, from layout. */
function drawnX(element: Element, origin: number): number {
    return element.getBoundingClientRect().left - origin
}

/** The sum of the legs' chords at their own current times (C-11.18). */
function composed(element: Element): number {
    let sum = 0
    for (const view of legsOf(element).values()) sum += view.drawn()
    return sum
}

/** Launch leg oracle from rest: x(t ms) of a from → to spring. */
function launchPath(from: number, to: number) {
    const s = physics.spring(SPRING)
    return (time: number) => to + s.at(time / 1000, from - to, 0)
}

/** Step leg oracle (C-11.16): from rest at `held`, by `delta`. */
function stepPath(held: number, delta: number) {
    const s = physics.spring(SPRING)
    return (time: number) => held + delta + s.at(time / 1000, -delta, 0)
}

function assertLanded(f: Follower, element: HTMLElement, target: number) {
    expectEqual(
        element.style.transform,
        `translateX(${target}px)`,
        'inline target'
    )
    expectEqual(element.style.translate, '', 'translate never inline')
    expectEqual(element.getAnimations().length, 0, 'no animation or fill')
    expectEqual(f.status, 'IDLE', 'landed status')
    expectEqual(f.value.translateX, target, 'exact landed value')
}

/**
 * Follows every frame until the follower lands: the drawn value equals the
 * sum of the legs' chords each frame. Returns the frames checked.
 */
async function followToLanding(
    f: Follower,
    elements: readonly { element: HTMLElement; origin: number }[]
): Promise<number> {
    let frames = 0
    const start = performance.now()
    while (f.status === 'PLAYING') {
        if (performance.now() - start > TIMEOUT_MS)
            throw new Error('composition did not land')
        await onFrame(() => {
            if (f.status !== 'PLAYING') return
            for (const { element, origin } of elements)
                expectDrawn(
                    drawnX(element, origin),
                    composedAt(element),
                    `frame ${frames}: drawn = Σ leg chords`
                )
        })
        frames++
    }
    return frames
}

/**
 * C-11.16/17: a reversal made inside a frame and followed by a 0, 50 or
 * 120 ms main-thread block keeps the flying leg (same animation, same
 * startTime, still running) and starts the step at τ = 0 in a frame after
 * the block: until then every frame draws the old path at its full elapsed
 * time and no step, and the step's start is no earlier than the block's end
 * less the frame clock's lag. `'replace'`'s distance from the old path in
 * the first frame after the block is reported as evidence (it relaunches
 * from the state at `set`, its hold capped at a frame).
 */
export async function FC1(): Promise<string> {
    return reversals('inFrame')
}

/**
 * C-11.17: the same reversals made between frames (a task of their own, as
 * a click's or a timer's), where a frame delayed by the block keeps the time
 * of a vsync inside it: the step lets that frame pass and starts after the
 * block all the same.
 */
export async function FC1b(): Promise<string> {
    return reversals('betweenFrames')
}

type Command = 'inFrame' | 'betweenFrames'

async function reversals(command: Command): Promise<string> {
    const evidence: string[] = []
    worstSkew = 0
    for (const stall of BLOCKS) {
        const compose = await reversal(composer(), stall, true, command)
        const replace = await reversal(replacer(), stall, false, command)
        evidence.push(
            `block ${compose.blocked.toFixed(1)} ms: compose step τ=${compose.tau.toFixed(3)} ms at its first frame (${compose.waited} frame(s) after the block), start ${compose.lag.toFixed(3)} ms from the block's end, ${compose.frames} frames Σ-checked; replace off old path ${replace.off.toFixed(3)} px`
        )
    }
    evidence.push(
        `drawn = Σ chords at a common readback skew of at most ${worstSkew.toFixed(2)} ms (allowed ${SKEW_MS} ms)`
    )
    return evidence.join('; ')
}

async function reversal(
    f: Follower,
    stall: number,
    compose: boolean,
    command: Command
): Promise<{
    blocked: number
    tau: number
    off: number
    lag: number
    waited: number
    frames: number
}> {
    const element = createContainer()
    let flying = 0
    let landed = 0
    const record = (records: MutationRecord[]) => {
        if (f.status === 'PLAYING') flying += records.length
        else landed += records.length
    }
    const observer = new MutationObserver(record)
    try {
        const origin = element.getBoundingClientRect().left
        f.bind(element)
        // the reversal lands where `bind` wrote: CSSOM leaves a declaration
        // set to its own value unchanged and the DOM records no mutation
        const bound = element.style.transform
        observer.observe(element, {
            attributes: true,
            attributeFilter: ['style'],
        })
        await nextFrame()
        const first = f.set({ translateX: 400 })
        const launch = leg(element, 'transform')
        launch.assertKeys(launchPath(0, 400), 400, 'launch')
        // the follower's first frame (registered first) plays the leg; the
        // ready promise read before it is the pause's, which setting the
        // hold resolves with no start time (C-11.7)
        await nextFrame()
        await launch.animation.ready
        const launchStart = ms(launch.animation.startTime, 'launch start')
        for (let i = 0; i < 6; i++)
            await onFrame(() =>
                expectDrawn(
                    drawnX(element, origin),
                    composedAt(element),
                    `launch frame ${i}`
                )
            )

        // in frame: this continuation runs in a microtask after the frame's
        // rAF callbacks; between frames: in a task of its own
        if (command === 'betweenFrames')
            await new Promise((resolve) => setTimeout(resolve, 0))
        // no later than the follower's command instant (C-11.4)
        const commandAt = performance.now()
        const second = f.set({ translateX: 0 })
        let tau = 0
        let lag = 0
        let waited = 0
        let frames = 0
        if (compose) {
            const after = legsOf(element)
            expectEqual(after.size, 2, 'two legs after the reversal')
            const kept = after.get('transform')!
            const step = after.get('translate')!
            expectEqual(
                kept.animation === launch.animation,
                true,
                'flying leg kept'
            )
            expectEqual(kept.animation.playState, 'running', 'still running')
            expectEqual(
                kept.animation.startTime,
                launchStart,
                'flying leg startTime untouched'
            )
            // the step waits, paused at τ = 0, for its first frame (C-11.17)
            expectEqual(step.animation.playState, 'paused', 'step waits')
            step.assertKeys(stepPath(0, -400), -400, 'step')
            expectClose(step.start, 0, 1e-9, 'step from its held value')
        }
        const blocked = block(stall)
        const blockEnd = performance.now()
        /** One frame: what it draws, Σ-checked against the legs (compose). */
        const sample = () =>
            onFrame((ts) => {
                const drawn = drawnX(element, origin)
                // what the first leg draws at this frame, kept or not
                const old = launch.chordAt(ts - launchStart)
                if (!compose) return { drawn, old, ts, played: false }
                const step = leg(element, 'translate')
                const kept = leg(element, 'transform')
                expectClose(
                    kept.drawn(),
                    old,
                    DRAWN_EPS,
                    'kept leg on its own clock'
                )
                expectDrawn(
                    drawn,
                    composedAt(element),
                    'after the block: drawn = Σ leg chords'
                )
                // until it plays, and in the frame it plays at τ = 0, the
                // step draws nothing: the old path alone
                expectDrawn(
                    drawn,
                    (delta) => launch.chordAt(ts - launchStart + delta),
                    'no step drawn yet'
                )
                // what the engine reports for the step, exactly: held at
                // τ = 0 while it waits, and at τ = 0 in the frame it plays
                const played = step.animation.playState === 'running'
                expectEqual(
                    ms(step.animation.currentTime, 'step time'),
                    0,
                    played ? 'step played at τ = 0' : 'step held at τ = 0'
                )
                return { drawn, old, ts, played }
            })
        let read = await sample()
        const off = Math.abs(read.drawn - read.old)
        if (compose) {
            // a frame stamped at or before the command waits; of the frames
            // that began after it, a stale one (stamped inside the block) and
            // then one stamped at or before the moved origin wait at most
            // (C-11.17): two, then the step plays
            let early = 0
            while (!read.played) {
                waited++
                if (read.ts <= commandAt) early++
                expectEqual(
                    waited - early <= 2,
                    true,
                    `step plays within two frames that began after the command (${waited} waited, ${early} stamped before it)`
                )
                read = await sample()
            }
            // the start the browser gives the step: the block is not in its
            // τ (C-11.17), only the frame clock's own lag
            const step = leg(element, 'translate')
            await step.animation.ready
            const start = ms(step.animation.startTime, 'step start')
            tau = read.ts - start
            lag = start - blockEnd
            expectEqual(
                tau <= 1 && -lag <= 2 * FRAME_MS + 1,
                true,
                `step τ ${tau} ms at its first frame, start ${lag.toFixed(3)} ms from the end of a ${blocked.toFixed(1)} ms block`
            )
            frames = await followToLanding(f, [{ element, origin }])
        }
        expectEqual(await first, 'interrupted', 'first set interrupted')
        expectEqual(await second, 'ended', 'reversal lands')
        record(observer.takeRecords())
        assertLanded(f, element, 0)
        if (compose) {
            expectEqual(flying, 0, 'no inline style write while flying')
            expectEqual(
                landed,
                element.style.transform === bound ? 0 : 1,
                'one write at landing, none when it rewrites the bound text'
            )
        }
        return { blocked, tau, off, lag, waited, frames }
    } finally {
        observer.disconnect()
        f.dispose()
        element.remove()
    }
}

/**
 * C-11.16: a set while the step flies and the launch leg has settled folds
 * onto `transform` (from its held end, the translate leg untouched); a set
 * while both fly re-launches from the composed state on `transform` alone;
 * a set to the same target keeps every animation.
 */
export async function FC2(): Promise<string> {
    const f = composer()
    const element = createContainer()
    try {
        const origin = element.getBoundingClientRect().left
        f.bind(element)
        await nextFrame()
        const launched = f.set({ translateX: 100 })
        const launch = leg(element, 'transform')
        for (let i = 0; i < 6; i++) await nextFrame()
        const stepped = f.set({ translateX: 200 })
        const step = leg(element, 'translate')
        step.assertKeys(stepPath(0, 100), 100, 'step')
        await waitFor(
            () => launch.animation.playState === 'finished',
            TIMEOUT_MS,
            'launch leg to finish'
        )
        expectEqual(step.animation.playState, 'running', 'step still flying')

        // fold: read and set in one frame callback, one timeline sample
        const fold = await onFrame(() => {
            const before = composed(element)
            const drawn = drawnX(element, origin)
            const folded = f.set({ translateX: 300 })
            const legs = legsOf(element)
            const onTransform = legs.get('transform')!
            // the new leg holds the settled leg's end until its first
            // frame (C-11.17): the same sample draws the same value
            const after = drawnX(element, origin)
            return { before, drawn, after, folded, legs, onTransform }
        })
        expectClose(fold.drawn, fold.before, DRAWN_EPS, 'drawn before fold')
        expectClose(fold.after, fold.drawn, DRAWN_EPS, 'the fold draws no step')
        expectEqual(fold.legs.size, 2, 'two legs after the fold')
        expectEqual(
            fold.legs.get('translate')!.animation === step.animation,
            true,
            'flying step untouched by the fold'
        )
        expectEqual(
            fold.onTransform.animation === launch.animation,
            false,
            'settled launch leg replaced'
        )
        expectEqual(launch.animation.playState, 'idle', 'settled leg cancelled')
        fold.onTransform.assertKeys(stepPath(100, 100), 200, 'fold')
        expectClose(fold.onTransform.start, launch.end, 1e-9, 'held end')
        expectEqual(await stepped, 'interrupted', 'fold interrupts')

        // keep: Δ = 0 for every key, no leg, a new promise
        const kept = f.set({ translateX: 300 })
        const keptLegs = legsOf(element)
        expectEqual(keptLegs.size, 2, 'keep adds no leg')
        for (const slot of ['transform', 'translate'] as const)
            expectEqual(
                keptLegs.get(slot)!.animation ===
                    fold.legs.get(slot)!.animation,
                true,
                `keep leaves the ${slot} leg`
            )
        expectEqual(await fold.folded, 'interrupted', 'keep interrupts')

        // fallback: both slots fly, so a launch from the composed state
        const fallback = await onFrame((ts) => {
            const before = composed(element)
            const speed = Math.abs(f.velocity.translateX)
            const again = f.set({ translateX: 0 })
            // wall time from this sample past the command instant, s
            const gap = (performance.now() - ts) / 1000
            const value = f.value.translateX
            const slack = CHORD_PX + DRAWN_EPS + (speed + ACCEL * gap) * gap
            return { before, again, value, slack, legs: legsOf(element) }
        })
        expectEqual(fallback.legs.size, 1, 'one leg after the fallback')
        const relaunch = fallback.legs.get('transform')!
        expectEqual(element.style.translate, '', 'translate never inline')
        for (const slot of ['transform', 'translate'] as const)
            expectEqual(
                fold.legs.get(slot)!.animation.playState,
                'idle',
                `fallback cancels the ${slot} leg`
            )
        expectClose(relaunch.start, fallback.value, KEY_EPS, 'launch key 0')
        // the state at the command instant against this frame's chords:
        // within the chord error and the motion from the sample to the command
        expectClose(
            relaunch.start,
            fallback.before,
            fallback.slack,
            'fallback continuity'
        )
        expectEqual(await kept, 'interrupted', 'fallback interrupts')
        const frames = await followToLanding(f, [{ element, origin }])
        expectEqual(await fallback.again, 'ended', 'fallback lands')
        expectEqual(await launched, 'interrupted', 'launch interrupted')
        assertLanded(f, element, 0)
        return `fold from held ${launch.end}px onto transform with the step kept; keep left both legs; fallback re-launched at ${relaunch.start.toFixed(3)}px (Σ chords ${fallback.before.toFixed(3)}px); ${frames} frames Σ-checked to landing`
    } finally {
        f.dispose()
        element.remove()
    }
}

/**
 * C-11.11/18: a binding joined mid-composition joins every leg with their
 * start times and draws what the first draws; unbinding writes the composed
 * value inline; `jump` and `dispose` end every leg on every binding.
 */
export async function FC3(): Promise<string> {
    const f = composer()
    const a = createContainer()
    const b = createContainer()
    try {
        const originA = a.getBoundingClientRect().left
        const originB = b.getBoundingClientRect().left
        f.bind(a)
        await nextFrame()
        const first = f.set({ translateX: 400 })
        for (let i = 0; i < 4; i++) await nextFrame()
        const second = f.set({ translateX: 0 })
        // a join to a step still waiting for its first frame (C-11.17)
        const unbind = f.bind(b)
        const legsA = legsOf(a)
        const legsB = legsOf(b)
        expectEqual(legsB.size, 2, 'joined binding has both legs')
        // evidence (C-11.7 lets a pending join lag until the clock's ready
        // callback): what the two bindings draw apart in the next frame
        const lag = await onFrame(() =>
            Math.abs(drawnX(b, originB) - drawnX(a, originA))
        )
        await Promise.all(
            [...legsA.values(), ...legsB.values()].map(
                (view) => view.animation.ready
            )
        )
        const joined = legsB.get('translate')!.animation
        await waitFor(
            () => joined.startTime !== null && !joined.pending,
            TIMEOUT_MS,
            'joined step to adopt the clock start'
        )
        for (const slot of ['transform', 'translate'] as const)
            expectEqual(
                legsB.get(slot)!.animation.startTime,
                legsA.get(slot)!.animation.startTime,
                `joined ${slot} leg shares the start time`
            )
        for (let i = 0; i < 4; i++)
            await onFrame(() =>
                expectClose(
                    drawnX(b, originB),
                    drawnX(a, originA),
                    DRAWN_EPS,
                    `frame ${i}: joined binding draws the same`
                )
            )
        const atUnbind = await onFrame(() => {
            const before = f.value.translateX
            unbind()
            return { before, after: f.value.translateX }
        })
        expectEqual(b.getAnimations().length, 0, 'unbind cancels both legs')
        expectEqual(b.style.translate, '', 'unbind writes no translate')
        // the value at the unbind's own instant, between two reads around
        // it; inline style serializes to six significant digits (Chromium)
        const unbound = new DOMMatrixReadOnly(b.style.transform).m41
        expectEqual(
            unbound >= Math.min(atUnbind.before, atUnbind.after) - KEY_EPS &&
                unbound <= Math.max(atUnbind.before, atUnbind.after) + KEY_EPS,
            true,
            `unbind writes the composed value inline (${unbound} px)`
        )
        expectEqual(legsOf(a).size, 2, 'the other binding keeps both legs')

        f.jump({ translateX: 50 })
        expectEqual(await second, 'interrupted', 'jump interrupts')
        expectEqual(await first, 'interrupted', 'launch interrupted')
        assertLanded(f, a, 50)

        const third = f.set({ translateX: 300 })
        for (let i = 0; i < 4; i++) await nextFrame()
        void f.set({ translateX: 100 })
        expectEqual(legsOf(a).size, 2, 'composing again')
        const readAt = performance.now()
        const before = f.value.translateX
        const speed = Math.abs(f.velocity.translateX)
        f.dispose()
        const span = (performance.now() - readAt) / 1000
        const after = f.value.translateX
        expectEqual(await third, 'interrupted', 'step interrupted the third')
        expectEqual(a.getAnimations().length, 0, 'dispose cancels every leg')
        expectEqual(a.style.translate, '', 'dispose writes no translate')
        const disposed = new DOMMatrixReadOnly(a.style.transform).m41
        expectClose(disposed, after, KEY_EPS, 'dispose holds what it wrote')
        // the composed value of its instant, which is at most `span` after
        // `before` was read (a slow engine moves the legs between the
        // reads); `after` is the value dispose wrote, so it bounds nothing.
        // From rest a leg accelerates at most |Δ|·ω²: 250 and 200 px here
        const accel = (250 + 200) * physics.spring(SPRING).omega ** 2
        expectClose(
            disposed,
            before,
            (speed + accel * span) * span + KEY_EPS,
            `dispose writes the composed value of its instant (${disposed} px, ${before} px read ${(span * 1000).toFixed(3)} ms before)`
        )
        return `pending-step join shared both start times and drew the same (${lag.toFixed(3)} px apart in its first frame); unbind wrote the composed value; jump landed 50px; dispose cancelled both legs`
    } finally {
        f.dispose()
        a.remove()
        b.remove()
    }
}

/** C-11.15: the real DOM's refusals, thrown, never degraded. */
export async function FC4(): Promise<string> {
    const f = composer()
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    svg.append(rect)
    document.body.append(svg)
    const element = createContainer()
    try {
        const code = (run: () => unknown): string => {
            try {
                run()
            } catch (error) {
                return (error as { code?: string }).code ?? String(error)
            }
            return 'no throw'
        }
        expectEqual(
            code(() => f.bind(rect as unknown as HTMLElement)),
            'ANI_INVALID_OPTIONS',
            'SVG element refused'
        )
        expectEqual(
            code(() =>
                f.bind(element, {
                    resolver: {
                        translateX: (x) => ({ key: 'opacity', value: x }),
                    },
                })
            ),
            'ANI_INVALID_OPTIONS',
            'resolver refused'
        )
        expectEqual(element.getAnimations().length, 0, 'nothing bound')
        expectEqual(element.style.transform, '', 'nothing written')
        expectEqual(
            code(() =>
                waapiFollow(
                    { opacity: 1 } as unknown as { translateX: number },
                    { retarget: 'compose' }
                )
            ),
            'ANI_INVALID_OPTIONS',
            'a non-translation key refused at construction'
        )
        return 'SVG, resolver and opacity key refused with ANI_INVALID_OPTIONS; nothing written'
    } finally {
        f.dispose()
        svg.remove()
        element.remove()
    }
}
