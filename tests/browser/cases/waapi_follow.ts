import { physics, type WaapiFollower, waapiFollow } from '@freestylejs/ani-core'
import {
    computedTranslateX,
    createContainer,
    expectClose,
    expectEqual,
    nextFrame,
    waitFor,
} from './assert'

const SPRING = { duration: 0.5, bounce: 0 }
const FRAME_MS = 1000 / 60
const FLOAT_EPS = 1e-7
const TIMEOUT_MS = 5000

type Follower = WaapiFollower<{ translateX: number }>

/**
 * A follower that keeps every 1/120 s keyframe (`keyframeTolerance: 0`), so
 * the grid cases below check the full run; F5T checks the default thinning,
 * its chords and curves.
 */
function follower(spring = SPRING, keyframeTolerance = 0): Follower {
    return waapiFollow(
        { translateX: 0 },
        { spring, reducedMotion: 'ignore', keyframeTolerance }
    )
}

/** Independent displacement/velocity oracle, not a read of a Channel or follower. */
function oracle(from: number, to: number, velocity = 0, spring = SPRING) {
    const s = physics.spring(spring)
    return {
        x: (t: number) => to + s.at(t, from - to, velocity),
        v: (t: number) => s.velocity(t, from - to, velocity),
    }
}

function ms(time: CSSNumberish | null, label: string): number {
    if (typeof time !== 'number' || !Number.isFinite(time))
        throw new Error(
            `${label}: expected a finite number, got ${String(time)}`
        )
    return time
}

function duration(animation: Animation): number {
    if (!animation.effect) throw new Error('missing animation effect')
    const value = animation.effect.getComputedTiming().duration
    if (typeof value !== 'number' || !Number.isFinite(value))
        throw new Error(`invalid duration: ${String(value)}`)
    return value
}

function only(element: Element): Animation {
    const animations = element.getAnimations()
    expectEqual(animations.length, 1, 'one element animation')
    return animations[0]!
}

function isClock(animation: Animation): boolean {
    return (
        animation.effect instanceof KeyframeEffect &&
        animation.effect.target === null
    )
}

/**
 * The run's timer (C-11.5): the first element animation when the follower is
 * bound, else the targetless clock. Document.getAnimations() only enumerates
 * effects targeting the document's elements on both tested engines, so
 * construction is observed during the synchronous set. These are actual
 * native Animations, with no timing methods replaced or faked.
 */
function launch(f: Follower, to: number, velocity = 0) {
    const NativeAnimation = window.Animation
    const clocks: Animation[] = []
    const bound: Animation[] = []
    window.Animation = new Proxy(NativeAnimation, {
        construct(target, args) {
            const animation = Reflect.construct(target, args) as Animation
            if (isClock(animation)) clocks.push(animation)
            else bound.push(animation)
            return animation
        },
    })
    try {
        const before = performance.now()
        const run = f.set(
            { translateX: to },
            { velocity: { translateX: velocity } }
        )
        const after = performance.now()
        if (bound.length > 0) {
            // bound: the first element animation is the timer, no clock runs
            expectEqual(clocks.length, 0, 'no targetless clock beside elements')
            return { run, clock: bound[0]!, before, after }
        }
        expectEqual(clocks.length, 1, 'one native targetless clock constructed')
        const listed = document.getAnimations().find(isClock)
        if (listed)
            expectEqual(listed === clocks[0], true, 'document clock identity')
        return { run, clock: listed ?? clocks[0]!, before, after }
    } finally {
        window.Animation = NativeAnimation
    }
}

function block(ms: number): number {
    const start = performance.now()
    while (performance.now() - start < ms) {
        // Deliberately occupy the main thread, never simulate the frame clock.
    }
    return performance.now() - start
}

function clampHold(elapsed: number): number {
    return Math.min(Math.max(0, elapsed), FRAME_MS)
}

function assertStarted(
    animation: Animation,
    start: number,
    label: string
): void {
    expectEqual(animation.startTime, start, `${label} startTime`)
    expectEqual(animation.pending, false, `${label} not pending`)
    expectEqual(animation.playState, 'running', `${label} running`)
}

function assertLanded(f: Follower, element: HTMLElement, target: number): void {
    expectEqual(
        element.style.transform,
        `translateX(${target}px)`,
        'inline target'
    )
    expectEqual(
        element.getAnimations().length,
        0,
        'no element animation or fill'
    )
    expectEqual(f.status, 'IDLE', 'landed status')
    expectEqual(f.value.translateX, target, 'exact landed value')
}

/** C-11.5: Prepared, Pending, Running and Settled on the real timeline. */
export async function F1(): Promise<string> {
    const f = follower()
    const element = createContainer()
    try {
        f.bind(element)
        const path = oracle(0, 400, 1000)
        await nextFrame()
        const { run, clock, before, after } = launch(f, 400, 1000)
        const visual = only(element)
        const horizon = duration(clock)
        expectEqual(f.value.translateX, path.x(0), 'Prepared value')
        expectEqual(f.velocity.translateX, path.v(0), 'Prepared velocity')
        expectEqual(visual.playState, 'paused', 'Prepared visual paused')
        expectEqual(visual.currentTime, 0, 'Prepared visual hold')
        expectEqual(clock.currentTime, 0, 'Prepared clock hold')
        // Exercise a nonzero hold even when the normal first frame is stamped
        // before set. The next frame must advance after this measured stall.
        block(50)
        expectEqual(f.value.translateX, path.x(0), 'Prepared value after stall')
        expectEqual(
            f.velocity.translateX,
            path.v(0),
            'Prepared velocity after stall'
        )
        expectClose(
            computedTranslateX(element),
            path.x(0),
            1e-3,
            'Prepared visual after stall'
        )

        const ts = await nextFrame()
        expectEqual(clock.pending, true, 'first frame play pending')
        expectEqual(clock.startTime, null, 'pending startTime')
        const hold = ms(clock.currentTime, 'pending hold')
        expectClose(
            ms(visual.currentTime, 'pending visual hold'),
            hold,
            1e-3,
            'same pending hold'
        )
        expectEqual(hold > 0, true, 'nonzero pending hold')
        // The origin is a performance.now() read inside set, bracketed here.
        const min = clampHold(ts - after)
        const max = clampHold(ts - before)
        // WebKit serializes native Animation times to whole microseconds.
        expectClose(
            hold,
            Math.max(min, Math.min(max, hold)),
            1e-3,
            'first-frame hold'
        )
        expectClose(
            f.value.translateX,
            path.x(hold / 1000),
            FLOAT_EPS,
            'Pending value'
        )
        expectClose(
            f.velocity.translateX,
            path.v(hold / 1000),
            FLOAT_EPS,
            'Pending velocity'
        )

        await clock.ready
        const start = ms(clock.startTime, 'running startTime')
        assertStarted(clock, start, 'clock')
        assertStarted(visual, start, 'visual')
        // Deliberately separate wall time from the frame-stamped timeline.
        // The bracket is only the actual time spent taking the value reading.
        block(25)
        const timeline = ms(document.timeline.currentTime, 'timeline time')
        const wallBefore = performance.now()
        const actual = f.value.translateX
        const wallAfter = performance.now()
        const gap = wallBefore - timeline
        expectEqual(gap >= 20, true, `wall and timeline separated by ${gap} ms`)
        const xBefore = path.x(Math.max(0, wallBefore - start) / 1000)
        const xAfter = path.x(Math.max(0, wallAfter - start) / 1000)
        expectClose(
            actual,
            xBefore,
            FLOAT_EPS + Math.abs(xAfter - xBefore),
            'Running value at performance.now()'
        )
        const velocityBefore = performance.now()
        const actualVelocity = f.velocity.translateX
        const velocityAfter = performance.now()
        // The canonical critical spring's acceleration is bounded by
        // 100,000 px/s². The read bracket accounts for clock quantization
        // and preemption without assuming the velocity is monotone.
        expectClose(
            actualVelocity,
            path.v(Math.max(0, velocityBefore - start) / 1000),
            FLOAT_EPS + (100_000 * (velocityAfter - velocityBefore)) / 1000,
            'Running velocity at performance.now()'
        )

        // Cross the horizon inside one JS task: the landing callback cannot
        // have executed yet, so this checks Settled, not merely IDLE.
        while (performance.now() < start + horizon + 1) {
            // The native timeline is not advanced by a fake.
        }
        expectEqual(f.status, 'PLAYING', 'before landing callback')
        expectEqual(f.value.translateX, 400, 'Settled exact target')
        expectEqual(f.velocity.translateX, 0, 'Settled exact zero velocity')
        // A binding can join even after wall time crosses the horizon but
        // before the browser delivers the clock's finished callback.
        const late = createContainer()
        try {
            f.bind(late)
            expectEqual(
                late.style.transform,
                'translateX(400px)',
                'Settled join inline target'
            )
            expectEqual(
                only(late).startTime,
                start,
                'Settled join takes clock start'
            )
            expectEqual(await run, 'ended', 'landing result')
            assertLanded(f, late, 400)
        } finally {
            late.remove()
        }
        return `Prepared=0; Pending hold=${hold.toFixed(3)} ms; Running value+velocity at wall−timeline gap=${gap.toFixed(3)} ms (read bracket ${(wallAfter - wallBefore).toFixed(3)} ms); Settled=400 before landing, late join lands too`
    } finally {
        f.dispose()
        element.remove()
    }
}

/** C-11.5/7: one startTime, with and without a stalled first frame. */
export async function F2(): Promise<string> {
    const evidence: string[] = []
    for (const stall of [0, 120]) {
        const f = follower({ duration: 1, bounce: 0 })
        const a = createContainer()
        const b = createContainer()
        try {
            f.bind(a)
            f.bind(b)
            const { clock, before, after } = launch(f, 400)
            const first = only(a)
            const second = only(b)
            // Registered after set: this runs in the follower's first frame,
            // after it has set the hold and called play on all three.
            const { ts, hold, elapsed } = await new Promise<{
                ts: number
                hold: CSSNumberish | null
                elapsed: number
            }>((resolve) => {
                requestAnimationFrame((ts) => {
                    const hold = clock.currentTime
                    const elapsed = stall === 0 ? 0 : block(stall)
                    resolve({ ts, hold, elapsed })
                })
            })
            await Promise.all([clock.ready, first.ready, second.ready])
            const start = ms(clock.startTime, 'clock startTime')
            expectEqual(first.startTime, start, 'first binding startTime')
            expectEqual(second.startTime, start, 'second binding startTime')
            const held = ms(hold, 'first-frame hold')
            const minHold = clampHold(ts - after)
            const maxHold = clampHold(ts - before)
            expectClose(
                held,
                Math.max(minHold, Math.min(maxHold, held)),
                1e-3,
                'ordinary first-frame origin bracket'
            )
            const advance = start + held - ts
            const readyTime = ms(clock.currentTime, 'clock time at ready')
            const readyTimeline = ms(
                document.timeline.currentTime,
                'timeline at ready'
            )
            expectClose(
                readyTime,
                readyTimeline - start,
                1e-3,
                'resolved startTime on document timeline axis'
            )
            expectEqual(
                start + held >= ts - 1e-3 &&
                    start + held <= readyTimeline + 1e-3,
                true,
                'resolved start plus hold lies between callback and ready timeline'
            )
            // Evidence only: a browser may choose either pending-play
            // convention (or change it). Equality, not policy, is the gate.
            const policy =
                Math.abs(advance - elapsed) < Math.abs(advance)
                    ? 'absorbs'
                    : 'counts'
            evidence.push(
                stall === 0
                    ? `ordinary startTime=${start.toFixed(3)} ms (all three)`
                    : `blocked ${elapsed.toFixed(1)} ms: ${policy} block (start+hold−rAF=${advance.toFixed(3)} ms, ready currentTime−hold=${(readyTime - held).toFixed(3)} ms, ready timeline−rAF=${(readyTimeline - ts).toFixed(3)} ms); all three startTime=${start.toFixed(3)} ms`
            )
        } finally {
            f.dispose()
            a.remove()
            b.remove()
        }
    }
    return evidence.join('; ')
}

/** C-11.7: a pending join and a running join both adopt the run clock. */
export async function F3(): Promise<string> {
    const f = follower({ duration: 1, bounce: 0 })
    const first = createContainer()
    const prepared = createContainer()
    const pending = createContainer()
    const detached = createContainer()
    const running = createContainer()
    try {
        f.bind(first)
        await nextFrame()
        const { clock } = launch(f, 400)
        f.bind(prepared)
        const joinedPrepared = only(prepared)
        expectEqual(joinedPrepared.playState, 'paused', 'Prepared join paused')
        expectEqual(joinedPrepared.currentTime, 0, 'Prepared join hold')
        block(50)
        await nextFrame()
        expectEqual(clock.pending, true, 'clock pending before join')
        expectEqual(clock.startTime, null, 'unresolved clock startTime')
        const hold = ms(clock.currentTime, 'pending clock hold')
        expectEqual(hold > 0, true, 'nonzero hold for pending join')
        f.bind(pending)
        const joinedPending = only(pending)
        expectClose(
            ms(joinedPending.currentTime, 'pending join hold'),
            hold,
            FLOAT_EPS,
            'same hold while pending'
        )
        expectEqual(
            joinedPending.playState,
            'paused',
            'pending join held paused'
        )
        const unbind = f.bind(detached)
        const detachedAnimation = only(detached)
        const heldValue = f.value.translateX
        unbind()
        expectClose(
            computedTranslateX(detached),
            heldValue,
            1e-3,
            'Pending unbind scheduled value inline'
        )
        expectEqual(
            detachedAnimation.playState,
            'idle',
            'Pending unbind cancels'
        )

        await clock.ready
        const start = ms(clock.startTime, 'resolved clock startTime')
        await waitFor(
            () => joinedPending.startTime !== null && !joinedPending.pending,
            TIMEOUT_MS,
            'pending join to adopt clock start'
        )
        assertStarted(only(first), start, 'original binding')
        assertStarted(joinedPrepared, start, 'Prepared join')
        assertStarted(joinedPending, start, 'pending join')
        expectEqual(
            detachedAnimation.playState,
            'idle',
            'unbound pending join never restarts'
        )
        expectEqual(
            detached.getAnimations().length,
            0,
            'unbound element has no native effect'
        )
        f.bind(running)
        assertStarted(only(running), start, 'running join')
        // Replace a pending run with an outstanding join callback. Native
        // cancellation rejects ready/finished; the old join must stay dead.
        const replaced = launch(f, 100)
        await nextFrame()
        expectEqual(replaced.clock.pending, true, 'retarget pending')
        f.bind(detached)
        const oldJoin = only(detached)
        const replacement = launch(f, 200)
        expectEqual(
            await replaced.run,
            'interrupted',
            'pending run interrupted'
        )
        await nextFrame()
        await replacement.clock.ready
        expectEqual(oldJoin.playState, 'idle', 'replaced join stays idle')
        expectEqual(oldJoin.startTime, null, 'replaced join never restarted')
        assertStarted(
            only(detached),
            ms(replacement.clock.startTime, 'replacement start'),
            'replacement binding'
        )
        const caught = f.value.translateX
        f.jump({ translateX: caught })
        expectEqual(f.status, 'IDLE', 'catch returns to held state')
        expectEqual(f.value.translateX, caught, 'catch keeps scheduled value')
        expectEqual(f.velocity.translateX, 0, 'catch clears velocity')
        for (const el of [first, prepared, pending, detached, running]) {
            expectEqual(el.getAnimations().length, 0, 'catch clears effects')
            expectClose(
                computedTranslateX(el),
                caught,
                1e-3,
                'catch writes the scheduled value inline'
            )
        }
        expectEqual(await replacement.run, 'interrupted', 'catch interrupts')
        return `pending join held at ${hold.toFixed(3)} ms; original + Prepared/Pending/Running joins share startTime=${start.toFixed(3)} ms; unbound and replaced pending joins stay idle; catch writes scheduled value on all five bindings`
    } finally {
        f.dispose()
        first.remove()
        prepared.remove()
        pending.remove()
        detached.remove()
        running.remove()
    }
}

/** C-11.8/9: natural finish commits the inline target and clears every fill. */
export async function F4(): Promise<string> {
    const f = follower()
    const element = createContainer()
    try {
        const unbind = f.bind(element)
        // Target equals the last inline value. A deduplicated landing would
        // expose the foreign inline replacement when the forward fill ends.
        const { run, clock } = launch(f, 0, 800)
        const visual = only(element)
        expectEqual(
            visual.effect!.getTiming().fill,
            'forwards',
            'end held until landing'
        )
        await nextFrame()
        await clock.ready
        element.style.transform = 'translateX(99px)'
        expectEqual(await run, 'ended', 'run result')
        assertLanded(f, element, 0)
        expectEqual(clock.playState, 'idle', 'clock cancelled')
        expectEqual(visual.playState, 'idle', 'binding animation cancelled')
        expectClose(computedTranslateX(element), 0, 1e-3, 'landed drawn x')
        unbind()
        const alone = launch(f, 400)
        expectEqual(
            element.getAnimations().length,
            0,
            'clock-only run has no element effect'
        )
        expectEqual(await alone.run, 'ended', 'targetless clock alone finishes')
        expectEqual(
            alone.clock.playState,
            'idle',
            'clock-only run cancelled at landing'
        )
        expectEqual(f.value.translateX, 400, 'clock-only final value')
        expectEqual(f.status, 'IDLE', 'clock-only final status')
        return 'same-target landing overwrote foreign inline style; no fill; targetless clock alone finished at 400'
    } finally {
        f.dispose()
        element.remove()
    }
}

/** C-11.6: native paused-seek geometry for all three canonical releases. */
export async function F5(): Promise<string> {
    const evidence: string[] = []
    for (const { to, spring, velocity } of [
        { to: 400, spring: SPRING, velocity: 0 },
        { to: 400, spring: { duration: 0.5, bounce: 0.2 }, velocity: 2000 },
        { to: 120, spring: { duration: 0.35, bounce: 0.3 }, velocity: 0 },
    ]) {
        const f = follower(spring)
        const element = createContainer()
        const fade = createContainer()
        try {
            const origin = element.getBoundingClientRect().left
            const opacityAt = (x: number) => 0.2 + (0.5 * x) / to
            f.bind(element)
            f.bind(fade, {
                resolver: {
                    translateX: (x) => ({
                        key: 'opacity',
                        value: opacityAt(x),
                    }),
                },
            })
            const { clock } = launch(f, to, velocity)
            const visual = only(element)
            const faded = only(fade)
            await nextFrame()
            const animations = [clock, visual, faded]
            await Promise.all(animations.map((animation) => animation.ready))
            for (const animation of animations) animation.pause()
            await Promise.all(animations.map((animation) => animation.ready))
            for (const animation of animations)
                expectEqual(animation.playState, 'paused', 'paused for seeks')

            const path = oracle(0, to, velocity, spring)
            const horizon = duration(clock)
            const settle =
                physics.spring(spring).settleTime(-to, velocity, {
                    position: 1e-3,
                    speed: 1e-3,
                }) * 1000
            expectClose(horizon, settle, 1e-3, 'exact physical horizon (ms)')
            const step = 1000 / 120
            const times: number[] = []
            for (let k = 0; k * step < settle - 1e-6; k++) times.push(k * step)
            times.push(horizon)
            for (const animation of [visual, faded]) {
                const offsets = (animation.effect as KeyframeEffect)
                    .getKeyframes()
                    .map((frame) => frame.computedOffset)
                expectEqual(
                    offsets.length,
                    times.length,
                    'full grid including terminal sample'
                )
                for (let i = 0; i < times.length; i++)
                    expectClose(
                        offsets[i]! * horizon,
                        times[i]!,
                        1e-3,
                        `offset ${i}`
                    )
            }
            let keyError = 0
            let chordError = 0
            const seek = (
                time: number,
                expected: number,
                eps: number
            ): number => {
                for (const animation of animations) animation.currentTime = time
                const drawn = element.getBoundingClientRect().left - origin
                expectClose(drawn, expected, eps, `geometry at ${time} ms`)
                expectClose(
                    Number(getComputedStyle(fade).opacity),
                    opacityAt(expected),
                    (0.5 * eps) / to + 1e-5,
                    `opacity at ${time} ms`
                )
                return Math.abs(drawn - expected)
            }
            // Keep the native readback tolerance distinct from the pure
            // sampler's 1e-9 gate. Do not loosen either acceptance level.
            for (let i = 0; i < times.length; i++) {
                const t = times[i]!
                const terminal = i === times.length - 1
                keyError = Math.max(
                    keyError,
                    seek(t, terminal ? to : path.x(t / 1000), 1e-3)
                )
                if (!terminal) {
                    const mid = (t + times[i + 1]!) / 2
                    chordError = Math.max(
                        chordError,
                        seek(mid, path.x(mid / 1000), 0.5)
                    )
                }
            }
            evidence.push(
                `${to}px/${spring.duration}s/bounce=${spring.bounce}/v=${velocity}: ${times.length} geometry+opacity keys (max ${keyError.toFixed(6)} px), ${times.length - 1} mid-chords (max ${chordError.toFixed(6)} px)`
            )
        } finally {
            f.dispose()
            element.remove()
            fade.remove()
        }
    }
    return evidence.join('; ')
}

/**
 * The default `keyframeTolerance` (0.1 px): every kept keyframe sits on the
 * 1/120 s grid at its closed-form value, and the drawn path stays within
 * 0.1 px of the closed form at every grid instant, natively.
 */
export async function F5T(): Promise<string> {
    const evidence: string[] = []
    for (const { to, spring, velocity } of [
        { to: 400, spring: SPRING, velocity: 0 },
        { to: 400, spring: { duration: 0.5, bounce: 0.2 }, velocity: 2000 },
        { to: 300, spring: { duration: 1, bounce: 0.6 }, velocity: 0 },
    ]) {
        const f = waapiFollow(
            { translateX: 0 },
            { spring, reducedMotion: 'ignore' }
        )
        const element = createContainer()
        try {
            const origin = element.getBoundingClientRect().left
            f.bind(element)
            const { clock } = launch(f, to, velocity)
            const visual = only(element)
            await nextFrame()
            const animations = [clock, visual]
            await Promise.all(animations.map((animation) => animation.ready))
            for (const animation of animations) animation.pause()
            await Promise.all(animations.map((animation) => animation.ready))
            const path = oracle(0, to, velocity, spring)
            const horizon = duration(clock)
            const step = 1000 / 120
            const grid = Math.ceil(horizon / step - 1e-6)
            const frames = (visual.effect as KeyframeEffect).getKeyframes()
            const offsets = frames.map((frame) => frame.computedOffset)
            // a segment is curved where its first keyframe has an easing (C-11.6)
            const curved = (t: number): boolean => {
                let i = 0
                while (i < offsets.length - 2 && offsets[i + 1]! * horizon <= t)
                    i++
                return frames[i]!.easing !== 'linear'
            }
            const curves = frames.filter((f) => f.easing !== 'linear').length
            if (curves === 0)
                throw new Error(
                    'no curved segment on a run launched along its move'
                )
            if (offsets.length >= grid / 2)
                throw new Error(
                    `${offsets.length} keyframes for a ${grid}-step grid: not thinned`
                )
            const seek = (time: number): number => {
                for (const animation of animations) animation.currentTime = time
                return element.getBoundingClientRect().left - origin
            }
            let keyError = 0
            for (const offset of offsets) {
                const t = offset * horizon
                const terminal = offset === 1
                if (!terminal) {
                    const k = t / step
                    expectClose(
                        k,
                        Math.round(k),
                        1e-3,
                        `offset on the grid at ${t} ms`
                    )
                }
                const drawn = seek(t)
                const expected = terminal ? to : path.x(t / 1000)
                expectClose(drawn, expected, 1e-3, `kept key at ${t} ms`)
                keyError = Math.max(keyError, Math.abs(drawn - expected))
            }
            let worst = 0
            for (let k = 0; k * step < horizon - 1e-6; k++) {
                const t = k * step
                const drawn = seek(t)
                const expected = path.x(t / 1000)
                expectClose(drawn, expected, 0.1 + 1e-3, `grid instant ${t} ms`)
                worst = Math.max(worst, Math.abs(drawn - expected))
            }
            // a curve holds between samples too: every step's middle
            let between = 0
            for (let k = 0; (k + 0.5) * step < horizon - 1e-6; k++) {
                const t = (k + 0.5) * step
                if (!curved(t)) continue
                const drawn = seek(t)
                const expected = path.x(t / 1000)
                expectClose(drawn, expected, 0.1 + 1e-3, `curve middle ${t} ms`)
                between = Math.max(between, Math.abs(drawn - expected))
            }
            evidence.push(
                `${to}px/${spring.duration}s/bounce=${spring.bounce}/v=${velocity}: ${offsets.length} of ${grid + 1} keyframes, ${curves} curved (keys max ${keyError.toFixed(6)} px), ${grid} grid instants max ${worst.toFixed(4)} px, curve middles max ${between.toFixed(4)} px`
            )
        } finally {
            f.dispose()
            element.remove()
        }
    }
    return evidence.join('; ')
}

/**
 * Followers that start the same run in one task share the parsed keyframes
 * (a copied effect): each element's keyframes and drawn path are the same as
 * an effect built on its own in a later task.
 */
export async function F5C(): Promise<string> {
    const spring = { duration: 0.5, bounce: 0.2 }
    const elements = [createContainer(), createContainer(), createContainer()]
    const followers = elements.map((element) => {
        const f = waapiFollow(
            { translateX: 0 },
            { spring, reducedMotion: 'ignore' }
        )
        f.bind(element)
        return f
    })
    try {
        // two in one task (the second is a copy), the third in a later task
        followers[0]!.set({ translateX: 300 })
        followers[1]!.set({ translateX: 300 })
        await nextFrame()
        followers[2]!.set({ translateX: 300 })
        await nextFrame()
        const animations = elements.map(only)
        await Promise.all(animations.map((a) => a.ready))
        const lists = animations.map((a) =>
            JSON.stringify((a.effect as KeyframeEffect).getKeyframes())
        )
        expectEqual(lists[1], lists[0], 'copied keyframes')
        expectEqual(lists[2], lists[0], 'keyframes built in a later task')
        const timing = animations.map((a) =>
            JSON.stringify(a.effect!.getTiming())
        )
        expectEqual(timing[1], timing[0], 'copied timing')
        expectEqual(timing[2], timing[0], 'timing built in a later task')
        for (const a of animations) a.pause()
        const drawnX = (e: HTMLElement) =>
            new DOMMatrix(getComputedStyle(e).transform).m41
        let worst = 0
        for (const t of [0, 40, 120, 250, 400]) {
            for (const a of animations) a.currentTime = t
            const x = elements.map(drawnX)
            worst = Math.max(
                worst,
                Math.abs(x[1]! - x[0]!),
                Math.abs(x[2]! - x[0]!)
            )
            expectClose(x[1]!, x[0]!, 1e-3, `copy at ${t} ms`)
            expectClose(x[2]!, x[0]!, 1e-3, `later build at ${t} ms`)
        }
        const count = (animations[0]!.effect as KeyframeEffect).getKeyframes()
            .length
        return `3 followers, ${count} keyframes each: the copy and a later build match the first (keyframes, timing, 5 seeks within ${worst.toFixed(4)} px)`
    } finally {
        for (const f of followers) f.dispose()
        for (const e of elements) e.remove()
    }
}

/** Rounding between two engine clock readings of one instant, in ms. */
const CLOCK_ROUNDING_MS = 1e-6

/** C-11.5: rAF, the document timeline, performance and pointer event share an origin. */
export async function F6(): Promise<string> {
    const element = createContainer()
    // The axes matter while a run is in flight, when its clock animation keeps
    // the document timeline sampled every frame. With nothing animating,
    // WebKit can leave `document.timeline.currentTime` one sample stale.
    const flight = element.animate([{ opacity: 1 }, { opacity: 1 }], {
        duration: 10_000,
    })
    try {
        await flight.ready
        let ts = 0
        let timeline = 0
        let gap = 0
        for (let i = 0; i < 8; i++) {
            // both readings in the same frame callback: a continuation after
            // it may already see the next timeline sample
            const frame = await new Promise<{
                ts: number
                timeline: CSSNumberish | null
                now: number
            }>((resolve) =>
                requestAnimationFrame((stamp) =>
                    resolve({
                        ts: stamp,
                        timeline: document.timeline.currentTime,
                        now: performance.now(),
                    })
                )
            )
            ts = frame.ts
            timeline = ms(frame.timeline, 'document timeline')
            expectEqual(
                ts,
                timeline,
                `frame ${i}: rAF equals document timeline`
            )
            gap = frame.now - timeline
            // The engine derives the timeline sample and performance.now()
            // through different double arithmetic, so the same instant can
            // read a few 1e-11 ms apart; allow that much below zero.
            expectEqual(
                gap >= -CLOCK_ROUNDING_MS && gap <= 50,
                true,
                `frame ${i}: wall−timeline gap ${gap} ms`
            )
        }
        let delivered: number | undefined
        element.addEventListener(
            'pointerdown',
            (event) => {
                delivered = event.timeStamp
            },
            { once: true }
        )
        const before = performance.now()
        element.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 }))
        const after = performance.now()
        if (delivered === undefined)
            throw new Error('pointer event not delivered')
        // Bracket creation + synchronous dispatch; allow only clock precision.
        const pointerGap = Math.max(before - delivered, delivered - after, 0)
        expectClose(
            pointerGap,
            0,
            3,
            'PointerEvent timeStamp on performance axis'
        )
        return `8 frames during a running animation: rAF = timeline (last ${ts.toFixed(3)} ms); performance gap=${gap.toFixed(3)} ms; pointer timestamp=${delivered.toFixed(3)} ms (outside read bracket by ${pointerGap.toFixed(3)} ms)`
    } finally {
        flight.cancel()
        element.remove()
    }
}

/** C-11.7: a first-frame hold past a short horizon lands, never rewinds. */
export async function F7(): Promise<string> {
    const f = waapiFollow(
        { translateX: 0 },
        {
            spring: { duration: 0.05, bounce: 0 },
            tolerance: { position: 0.5, speed: 100 },
            reducedMotion: 'ignore',
        }
    )
    const element = createContainer()
    try {
        f.bind(element)
        // Launch just after a frame and deliberately delay the next one.
        // This makes the first-frame hold reach the horizon even at 120 Hz.
        await nextFrame()
        const { run, clock, after } = launch(f, 1)
        const horizon = duration(clock)
        expectEqual(
            horizon > 0 && horizon < FRAME_MS,
            true,
            `short horizon ${horizon} ms`
        )
        expectEqual(f.status, 'PLAYING', 'short run Prepared')
        expectEqual(f.value.translateX, 0, 'launch state')
        let outcome: string | undefined
        void run.then((result) => {
            outcome = result
        })
        const blocked = block(50)
        const ts = await nextFrame()
        const minHold = clampHold(ts - after)
        expectEqual(
            minHold >= horizon,
            true,
            `first-frame hold ≥ horizon (${minHold} vs ${horizon} ms)`
        )
        await Promise.resolve()
        expectEqual(outcome, 'ended', 'ended in first frame, not later')
        assertLanded(f, element, 1)
        expectEqual(clock.playState, 'idle', 'short clock cancelled')
        return `horizon=${horizon.toFixed(3)} ms; block=${blocked.toFixed(1)} ms; first-frame hold≥${minHold.toFixed(3)} ms; ended at inline 1px, no animation`
    } finally {
        f.dispose()
        element.remove()
    }
}

/** C-11.2/8: the browser flies the run without JavaScript style writes. */
export async function F8(): Promise<string> {
    const f = follower()
    const element = createContainer()
    let flying = 0
    let landed = 0
    const record = (records: MutationRecord[]) => {
        if (f.status === 'PLAYING') flying += records.length
        else landed += records.length
    }
    const observer = new MutationObserver(record)
    try {
        f.bind(element)
        observer.observe(element, {
            attributes: true,
            attributeFilter: ['style'],
        })
        const { run, clock } = launch(f, 400)
        await nextFrame()
        expectEqual(clock.pending, true, 'first frame: flight began')
        await clock.ready
        expectEqual(await run, 'ended', 'natural landing')
        record(observer.takeRecords())
        expectEqual(
            flying,
            0,
            'no style mutation from preparation through flight'
        )
        expectEqual(landed, 1, 'only landing writes inline style')
        assertLanded(f, element, 400)
        return `style MutationObserver: ${flying} in flight, ${landed} at landing`
    } finally {
        observer.disconnect()
        f.dispose()
        element.remove()
    }
}
