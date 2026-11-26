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

function follower(spring = SPRING): Follower {
    return waapiFollow({ translateX: 0 }, { spring, reducedMotion: 'ignore' })
}

/** Independent displacement/velocity oracle, not a read of a Channel or follower. */
function oracle(from: number, to: number, velocity = 0) {
    const s = physics.spring(SPRING)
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
 * Document.getAnimations() only enumerates effects targeting the document's
 * elements on both tested engines. Observe construction during the synchronous
 * set as a fallback for the targetless clock. These are actual native
 * Animations, with no timing methods replaced or faked.
 */
function launch(f: Follower, to: number, velocity = 0) {
    const NativeAnimation = window.Animation
    const clocks: Animation[] = []
    window.Animation = new Proxy(NativeAnimation, {
        construct(target, args) {
            const animation = Reflect.construct(target, args) as Animation
            if (isClock(animation)) clocks.push(animation)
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
        const horizon = duration(clock)
        expectEqual(f.value.translateX, path.x(0), 'Prepared value')
        expectEqual(f.velocity.translateX, path.v(0), 'Prepared velocity')
        // Exercise a nonzero hold even when the normal first frame is stamped
        // before set. The next frame must advance after this measured stall.
        block(50)
        expectEqual(f.value.translateX, path.x(0), 'Prepared value after stall')

        const ts = await nextFrame()
        expectEqual(clock.pending, true, 'first frame play pending')
        expectEqual(clock.startTime, null, 'pending startTime')
        const hold = ms(clock.currentTime, 'pending hold')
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
        // Deliberately separate wall time from the frame-stamped timeline.
        // The bracket is only the actual time spent taking the value reading.
        block(25)
        const timeline = ms(document.timeline.currentTime, 'timeline time')
        const wallBefore = performance.now()
        const actual = f.value.translateX
        const wallAfter = performance.now()
        const gap = wallBefore - timeline
        const xBefore = path.x(Math.max(0, wallBefore - start) / 1000)
        const xAfter = path.x(Math.max(0, wallAfter - start) / 1000)
        expectClose(
            actual,
            xBefore,
            FLOAT_EPS + Math.abs(xAfter - xBefore),
            'Running value at performance.now()'
        )

        // Cross the horizon inside one JS task: the landing callback cannot
        // have executed yet, so this checks Settled, not merely IDLE.
        while (performance.now() < start + horizon + 1) {
            // The native timeline is not advanced by a fake.
        }
        expectEqual(f.status, 'PLAYING', 'before landing callback')
        expectEqual(f.value.translateX, 400, 'Settled exact target')
        expectEqual(f.velocity.translateX, 0, 'Settled exact zero velocity')
        expectEqual(await run, 'ended', 'landing result')
        return `Prepared=0; Pending hold=${hold.toFixed(3)} ms; Running wall−timeline gap=${gap.toFixed(3)} ms (read bracket ${(wallAfter - wallBefore).toFixed(3)} ms); Settled=400 before landing`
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
            const { clock } = launch(f, 400)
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
            const advance = start + held - ts
            const readyTime = ms(clock.currentTime, 'clock time at ready')
            const readyTimeline = ms(
                document.timeline.currentTime,
                'timeline at ready'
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
    const pending = createContainer()
    const running = createContainer()
    try {
        f.bind(first)
        await nextFrame()
        const { clock } = launch(f, 400)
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

        await clock.ready
        const start = ms(clock.startTime, 'resolved clock startTime')
        await waitFor(
            () => joinedPending.startTime !== null && !joinedPending.pending,
            TIMEOUT_MS,
            'pending join to adopt clock start'
        )
        assertStarted(only(first), start, 'original binding')
        assertStarted(joinedPending, start, 'pending join')
        f.bind(running)
        assertStarted(only(running), start, 'running join')
        return `pending join held at ${hold.toFixed(3)} ms; original + both late bindings running at clock startTime=${start.toFixed(3)} ms`
    } finally {
        f.dispose()
        first.remove()
        pending.remove()
        running.remove()
    }
}

/** C-11.8/9: natural finish commits the inline target and clears every fill. */
export async function F4(): Promise<string> {
    const f = follower()
    const element = createContainer()
    try {
        f.bind(element)
        const { run, clock } = launch(f, 400)
        const visual = only(element)
        expectEqual(await run, 'ended', 'run result')
        assertLanded(f, element, 400)
        expectEqual(clock.playState, 'idle', 'clock cancelled')
        expectEqual(visual.playState, 'idle', 'binding animation cancelled')
        expectClose(computedTranslateX(element), 400, 1e-3, 'landed drawn x')
        return 'ended; inline translateX(400px); both native animations idle, no fill; follower IDLE'
    } finally {
        f.dispose()
        element.remove()
    }
}

/** C-11.6: deterministic native interpolation of the canonical release. */
export async function F5(): Promise<string> {
    const f = follower()
    const element = createContainer()
    try {
        f.bind(element)
        const { clock } = launch(f, 400)
        const visual = only(element)
        await nextFrame()
        await Promise.all([clock.ready, visual.ready])
        const animations = [clock, visual]
        for (const animation of animations) animation.pause()
        await Promise.all(animations.map((animation) => animation.ready))
        for (const animation of animations)
            expectEqual(animation.playState, 'paused', 'paused for seeks')

        const path = oracle(0, 400)
        const horizon = duration(clock)
        const step = 1000 / 120
        const effect = visual.effect as KeyframeEffect
        const offsets = effect
            .getKeyframes()
            .map((frame) => frame.computedOffset)
        let keyError = 0
        let chordError = 0
        const indices = [0, 1, 2, 3, 6, 12, 24, 36, 48]
        const seek = (time: number): number => {
            for (const animation of animations) animation.currentTime = time
            return computedTranslateX(element)
        }
        for (const i of indices) {
            const t = i * step
            expectEqual(
                t + step < horizon,
                true,
                'full grid chord before horizon'
            )
            const offsetError = Math.min(
                ...offsets.map((offset) => Math.abs(offset * horizon - t))
            )
            expectClose(
                offsetError,
                0,
                1e-3,
                `keyframe at ${t} ms (horizon ${horizon} ms)`
            )
            const expectedKey = path.x(t / 1000)
            const key = seek(t)
            expectClose(key, expectedKey, 1e-3, `keyframe ${i}`)
            keyError = Math.max(keyError, Math.abs(key - expectedKey))
            const mid = t + step / 2
            const expectedMid = path.x(mid / 1000)
            const chord = seek(mid)
            expectClose(chord, expectedMid, 0.5, `mid-chord ${i}`)
            chordError = Math.max(chordError, Math.abs(chord - expectedMid))
        }
        return `${indices.length} paused keyframes: max error ${keyError.toFixed(6)} px; ${indices.length} mid-chords: max error ${chordError.toFixed(6)} px`
    } finally {
        f.dispose()
        element.remove()
    }
}

/** C-11.5: rAF, the document timeline, performance and pointer event share an origin. */
export async function F6(): Promise<string> {
    const element = createContainer()
    try {
        const ts = await nextFrame()
        const timeline = ms(document.timeline.currentTime, 'document timeline')
        const now = performance.now()
        expectEqual(ts, timeline, 'rAF equals document timeline')
        const gap = now - timeline
        expectEqual(gap >= 0 && gap <= 50, true, `wall−timeline gap ${gap} ms`)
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
        return `rAF=timeline=${ts.toFixed(3)} ms; performance gap=${gap.toFixed(3)} ms; pointer timestamp=${delivered.toFixed(3)} ms (outside read bracket by ${pointerGap.toFixed(3)} ms)`
    } finally {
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
        const { run, clock } = launch(f, 400)
        await nextFrame()
        expectEqual(clock.pending, true, 'first frame: flight began')
        observer.observe(element, {
            attributes: true,
            attributeFilter: ['style'],
        })
        await clock.ready
        expectEqual(await run, 'ended', 'natural landing')
        record(observer.takeRecords())
        expectEqual(
            flying,
            0,
            'no style mutation between first frame and landing'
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
