// The WAAPI engine (ARCHITECTURE.md §10, plan T7.2): the differential against
// the RAF engine per frame, a retarget against the oracle without velocity,
// the 120 ms block, validation and lifecycle. Its compositor trace is
// `tests/browser/waapi_trace.mjs` (Chromium).

import { AniError, ani, type Transition } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import {
    createLayoutGroup,
    type LayoutGroup,
    type LayoutReport,
} from '@freestylejs/ani-layout'
import {
    expectedBox,
    maxDiff,
    type OBox,
    reducedSpringOracle,
    springOracle,
} from '../../../packages/layout/src/__tests__/oracle'
import { waapiSpringSettle } from '../../../packages/layout/src/__tests__/waapi_spring_oracle'
import { createTrack, trackOrigin } from '../../../packages/layout/src/solve'
import { expectEqual } from './assert'
import { DT, FRAME_MS, pageBox, sleep, spec } from './layout_frames'
import { springCurve } from './spring_curve'

export const pageOptions = {}

export const knownFailures: Record<string, string> = {}

function stage(): HTMLElement {
    document.body.style.margin = '0'
    const root = document.createElement('div')
    root.style.cssText = 'position: relative; width: 900px; height: 160px;'
    document.body.append(root)
    return root
}

function box(root: HTMLElement, css: string): HTMLElement {
    const element = document.createElement('div')
    element.style.cssText = `position: absolute; width: 40px; height: 40px; ${css}`
    root.append(element)
    return element
}

/**
 * A time in ms as the browser reads it back from an animation: exactly the
 * time it was given, or rounded to the browser's timer precision (Firefox
 * reads 16.66 for 16.6667). Exact in every browser, unlike a wider tolerance.
 */
function asRead(ms: number): number {
    const probe = new Animation(new KeyframeEffect(null, null, 1000))
    probe.currentTime = ms
    const read = Number(probe.currentTime)
    probe.cancel()
    return read
}

/** A box relative to its stage. */
function within(root: HTMLElement, element: HTMLElement): OBox {
    const r = pageBox(root)
    const b = pageBox(element)
    return { x: b.x - r.x, y: b.y - r.y, w: b.w, h: b.h }
}

function only(element: HTMLElement): Animation {
    const list = element.getAnimations()
    if (list.length !== 1) {
        throw new Error(`${list.length} animations on the element, not 1`)
    }
    return list[0]!
}

function report(promise: Promise<LayoutReport>): {
    value: LayoutReport | null
} {
    const out = { value: null as LayoutReport | null }
    void promise.then((r) => {
        out.value = r
    })
    return out
}

/** A layout's options, and the numbers its oracle takes. */
interface Way {
    readonly transition: Transition
    readonly duration: number
    readonly bounce: number | null
}
const linear = (duration: number): Way => ({
    transition: ani.curve({ duration, ease: 'linear' }),
    duration,
    bounce: null,
})
const easing = (duration: number): Way => ({
    transition: ani.curve({ duration, ease: 'out' }),
    duration,
    bounce: null,
})
const springy = (duration: number, bounce: number): Way => ({
    transition: ani.spring({ duration, bounce }),
    duration,
    bounce,
})

const MOTIONS: [string, Transition][] = [
    ['linear', ani.curve({ duration: 0.5, ease: 'linear' })],
    ['ease-out', ani.curve({ duration: 0.5, ease: 'out' })],
    [
        'spring timing',
        ani.curve({ duration: 0.5, ease: springCurve(0.156).ease }),
    ],
    ['physical spring (-0.3)', ani.spring({ duration: 0.5, bounce: -0.3 })],
    ['physical spring (0)', ani.spring({ duration: 0.5, bounce: 0 })],
    ['physical spring (0.3)', ani.spring({ duration: 0.5, bounce: 0.3 })],
]

/** Same move on both engines; the WAAPI animation is paused and seeked to each frame's time. */
export async function W1(): Promise<string> {
    const lines: string[] = []
    let worst = 0
    for (const [name, transition] of MOTIONS) {
        for (const delay of [0, 0.1]) {
            const mc = createManualClock()
            const rafRoot = stage()
            const waapiRoot = stage()
            const raf = createLayoutGroup({
                clock: mc.clock,
                transition,
                delay,
            })
            const waapi = createLayoutGroup({
                engine: 'waapi',
                transition,
                delay,
            })
            const css =
                'left: 0; top: 20px; translate: 6px 2px; transform-origin: 0 0;'
            const r = box(rafRoot, css)
            const w = box(waapiRoot, css)
            raf.add(r, { layout: 'position' })
            waapi.add(w, { layout: 'position' })
            try {
                for (const [group, element] of [
                    [raf, r],
                    [waapi, w],
                ] as [LayoutGroup, HTMLElement][]) {
                    group.capture()
                    element.style.left = '300px'
                    element.style.top = '60px'
                    void group.flush()
                }
                // the author's style after the change: the engine adds nothing
                const style = w.style.cssText
                const animation = only(w)
                animation.pause()
                let error = 0
                // RAF frame k after the flush shows (k + 1)·DT (§4.5)
                const end =
                    Number(animation.effect!.getComputedTiming().endTime) / 1000
                for (let k = 0; k * DT <= end + DT; k++) {
                    mc.frame(FRAME_MS)
                    animation.currentTime = (k + 1) * DT * 1000
                    error = Math.max(
                        error,
                        maxDiff(within(waapiRoot, w), within(rafRoot, r))
                    )
                }
                if (!(error <= 0.5)) {
                    throw new Error(
                        `${name} delay ${delay}: differs by ${error} px`
                    )
                }
                expectEqual(w.style.cssText, style, `${name}: no inline write`)
                worst = Math.max(worst, error)
                lines.push(
                    `${name}${delay ? ' +delay' : ''} ${error.toFixed(4)}`
                )
            } finally {
                raf.dispose()
                waapi.dispose()
                rafRoot.remove()
                waapiRoot.remove()
            }
        }
    }
    return `RAF vs WAAPI every frame: max ${worst.toFixed(4)} px (${lines.join(', ')}); no inline style written`
}

/** Physical spring: independent closed form, solver, and native paused seeks.
 * A mid-flight retarget uses its presented box with zero incoming velocity.
 */
export async function W_SPRING(): Promise<string> {
    const lines: string[] = []
    for (const bounce of [-0.3, 0, 0.3]) {
        const duration = 0.5
        const delay = 0.1
        const transition = ani.spring({ duration, bounce })
        const root = stage()
        const group = createLayoutGroup({
            engine: 'waapi',
            transition,
            delay,
        })
        const element = box(root, 'left: 0; top: 80px; transform-origin: 0 0;')
        group.add(element, { layout: 'position' })
        let worst = 0
        try {
            const start = within(root, element)
            group.capture()
            element.style.left = '400px'
            element.style.top = '20px'
            const target = { x: 400, y: 20, w: 40, h: 40 }
            const first = report(group.flush())
            const old = only(element)
            old.pause()
            const checkPath = (animation: Animation, b: OBox, a: OBox) => {
                const settle = Math.max(
                    waapiSpringSettle(duration, bounce, b.x - a.x),
                    waapiSpringSettle(duration, bounce, b.y - a.y)
                )
                const actualDuration =
                    Number(animation.effect!.getTiming().duration) / 1000
                if (Math.abs(actualDuration - settle) > 1e-6)
                    throw new Error(
                        `bounce ${bounce}: duration ${actualDuration} != physical settle ${settle}; B=${JSON.stringify(b)}, A=${JSON.stringify(a)}, keyframes=${JSON.stringify((animation.effect as KeyframeEffect).getKeyframes().map(({ translate }) => translate))}`
                    )
                expectEqual(
                    animation.effect!.getTiming().delay,
                    delay * 1000,
                    'delay'
                )
                const track = createTrack(
                    b,
                    a,
                    null,
                    0,
                    0,
                    'position',
                    {
                        kind: 'spring',
                        duration,
                        bounce,
                        delay,
                        maxDuration: null,
                    },
                    null
                )
                if (typeof track === 'string' || track.law.kind !== 'spring')
                    throw new Error('expected spring track')
                for (let i = 0; i <= 1000; i++) {
                    const elapsed = ((delay + settle) * i) / 1000
                    const t = elapsed - delay
                    const p =
                        t <= 0
                            ? 0
                            : i === 1000
                              ? 1
                              : 1 - springOracle(duration, bounce, 1, 0, t).d
                    const want = {
                        ...a,
                        x: b.x + (a.x - b.x) * p,
                        y: b.y + (a.y - b.y) * p,
                    }
                    const solved = trackOrigin(
                        track,
                        i === 1000 ? delay + track.law.settle + 1e-9 : elapsed
                    )
                    if (
                        Math.max(
                            Math.abs(solved.x - want.x),
                            Math.abs(solved.y - want.y)
                        ) > 1e-9
                    )
                        throw new Error(
                            `solver differs from closed form at ${elapsed}`
                        )
                    animation.currentTime =
                        i === 1000
                            ? Number(
                                  animation.effect!.getComputedTiming().endTime
                              )
                            : elapsed * 1000
                    const error = maxDiff(within(root, element), want)
                    if (!(error <= 0.5))
                        throw new Error(
                            `bounce ${bounce}, t=${elapsed}: native differs by ${error} px`
                        )
                    worst = Math.max(worst, error)
                }
                return settle
            }
            checkPath(old, start, target)
            // Seek back before the finish reaction runs, then interrupt a
            // moving spring. Its new physical curve has no velocity term.
            old.currentTime = (delay + 0.13) * 1000
            const presented = within(root, element)
            group.capture()
            element.style.left = '100px'
            element.style.top = '110px'
            // The flush measures A by removing the current CSS translate
            // from the post-commit rect. CSSOM serializes that translate at
            // finite precision, so the measured A can differ slightly from
            // the authored integer position. Use these independent public
            // DOM reads for the microsecond-scale settle comparison.
            const moved = within(root, element)
            const [tx, ty] = getComputedStyle(element)
                .translate.split(' ')
                .map(Number.parseFloat)
            const measuredTarget = {
                ...moved,
                x: moved.x - tx!,
                y: moved.y - ty!,
            }
            const authoredTarget = { x: 100, y: 110, w: 40, h: 40 }
            if (!(maxDiff(measuredTarget, authoredTarget) <= 0.5))
                throw new Error('measured target differs from authored layout')
            const second = report(group.flush())
            await Promise.resolve()
            expectEqual(
                first.value?.status,
                'interrupted',
                'first spring interrupted'
            )
            expectEqual(old.playState, 'idle', 'old native spring cancelled')
            const next = only(element)
            next.pause()
            next.currentTime = (delay + duration) * 1000
            await Promise.resolve()
            expectEqual(
                second.value,
                null,
                'report still pending at perceptual end'
            )
            const settle = checkPath(next, presented, measuredTarget)
            next.finish()
            await sleep(0)
            expectEqual(
                second.value?.status,
                'ended',
                'report ends at physical settle'
            )
            expectEqual(element.getAnimations().length, 0, 'no animation left')
            if (!(maxDiff(within(root, element), authoredTarget) <= 0.5))
                throw new Error('retarget did not land on authored layout')
            lines.push(
                `bounce ${bounce}: ${worst.toFixed(4)} px, retarget settle ${settle.toFixed(4)} s`
            )
        } finally {
            group.dispose()
            root.remove()
        }
    }
    return `1001 paused seeks per path, including retarget from rest: ${lines.join('; ')}`
}

/** A retarget starts from the drawn box, without a velocity term (§10), on the oracle. */
export async function W2(): Promise<string> {
    const root = stage()
    const fn = springCurve(0.156)
    const group = createLayoutGroup({
        engine: 'waapi',
        transition: ani.curve({ duration: 0.5, ease: fn.ease }),
    })
    const element = box(root, 'left: 0; top: 20px; transform-origin: 0 0;')
    group.add(element, { layout: 'position' })
    try {
        group.capture()
        element.style.left = '300px'
        const first = report(group.flush())
        const old = only(element)
        old.pause()
        old.currentTime = 160
        const drawn = within(root, element)
        group.capture()
        element.style.left = '100px'
        const second = report(group.flush())
        await Promise.resolve()
        expectEqual(first.value?.status, 'interrupted', 'first run')
        expectEqual(old.playState, 'idle', 'the old animation is cancelled')
        const animation = only(element)
        animation.pause()
        const track = spec(
            drawn,
            { x: 100, y: 20, w: 40, h: 40 },
            {
                duration: 0.5,
                timing: fn,
                fx: 0,
                fy: 0,
            }
        )
        let worst = 0
        for (let k = 0; k * DT <= 0.5 + DT; k++) {
            animation.currentTime = k * DT * 1000
            const error = maxDiff(
                within(root, element),
                expectedBox(track, k * DT)
            )
            if (!(error <= 0.5)) {
                throw new Error(`t=${k * DT}: differs by ${error} px`)
            }
            worst = Math.max(worst, error)
        }
        animation.play()
        animation.finish()
        await sleep(0)
        expectEqual(second.value?.status, 'ended', 'second run')
        expectEqual(element.getAnimations().length, 0, 'no animation left')
        return `retarget from (${drawn.x.toFixed(2)}, ${drawn.y}) at 0.16 s: on the oracle within ${worst.toFixed(4)} px; ended, nothing left`
    } finally {
        group.dispose()
        root.remove()
    }
}

/** Created in the flush, no startTime: the first painted frame after a 120 ms block is ≤ 6 %. */
export async function W3(): Promise<string> {
    const timingResult = await firstAfterBlock(linear(0.4))
    const springResult = await firstAfterBlock(springy(0.55, 0))
    return `timing: ${timingResult}; physical spring: ${springResult}`
}

/** A first-frame advance beyond a short track must land, not auto-rewind. */
export async function W_SHORT(): Promise<string> {
    const evidence: string[] = []
    for (const { transition, delay } of [
        {
            transition: ani.spring({ duration: 0.002, bounce: 0 }),
            delay: 0.002,
        },
        {
            transition: ani.curve({ duration: 0.004, ease: 'linear' }),
            delay: 0.002,
        },
    ]) {
        const root = stage()
        const group = createLayoutGroup({
            engine: 'waapi',
            transition,
            delay,
        })
        const element = box(root, 'left: 0; top: 20px;')
        group.add(element, { layout: 'position' })
        try {
            await new Promise((resolve) => requestAnimationFrame(resolve))
            group.capture()
            element.style.left = '300px'
            const done = report(group.flush())
            const animation = only(element)
            const endTime = Number(
                animation.effect!.getComputedTiming().endTime
            )
            if (!(endTime > 0 && endTime < 1000 / 60))
                throw new Error(`expected short track, got ${endTime} ms`)
            const afterFlush = performance.now()
            while (performance.now() - afterFlush < 50) {
                // Force the first frame past the track's delay plus duration.
            }
            const timestamp = await new Promise<number>((resolve) =>
                requestAnimationFrame(resolve)
            )
            if (timestamp - afterFlush < endTime)
                throw new Error('first frame did not reach the track end')
            const state = animation.playState
            if (state !== 'finished' && state !== 'idle')
                throw new Error(
                    `short track rewound: ${state}, currentTime=${animation.currentTime}, endTime=${endTime}`
                )
            await Promise.resolve()
            await Promise.resolve()
            expectEqual(done.value?.status, 'ended', 'landed in first frame')
            expectEqual(
                element.getAnimations().length,
                0,
                'no native effect left'
            )
            expectEqual(within(root, element).x, 300, 'exact final position')
            evidence.push(
                `${transition.type} ${endTime.toFixed(3)} ms: landed in first frame`
            )
        } finally {
            group.dispose()
            root.remove()
        }
    }
    return evidence.join('; ')
}

async function firstAfterBlock(motion: Way): Promise<string> {
    const root = stage()
    const group = createLayoutGroup({
        engine: 'waapi',
        transition: motion.transition,
    })
    const element = box(root, 'left: 0; top: 20px;')
    group.add(element, { layout: 'position' })
    try {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        group.capture()
        element.style.left = '300px'
        const done = report(group.flush())
        const animation = only(element)
        const duration = Number(animation.effect!.getComputedTiming().endTime)
        const afterFlush = performance.now()
        const end = performance.now() + 120
        while (performance.now() < end) {
            // the main thread is blocked
        }
        const timestamp = await new Promise<number>((resolve) =>
            requestAnimationFrame(resolve)
        )
        if (!(timestamp - afterFlush >= 1000 / 60))
            throw new Error('block did not separate command from first frame')
        const elapsed = Number(animation.currentTime) / 1000
        if (Math.abs(elapsed - asRead(1000 / 60) / 1000) > 1e-6)
            throw new Error(
                `first-frame hold ${elapsed} s is not the capped advance`
            )
        const first = within(root, element).x / 300
        const want =
            motion.bounce === null
                ? elapsed / motion.duration
                : 1 -
                  springOracle(motion.duration, motion.bounce, 1, 0, elapsed).d
        if (
            !(
                first >= 0 &&
                first <= 0.06 &&
                Math.abs(first - want) * 300 <= 0.5
            )
        ) {
            throw new Error(`first frame at ${(first * 100).toFixed(2)} %`)
        }
        await sleep(Math.max(600, duration + 200))
        expectEqual(done.value?.status, 'ended', 'run')
        expectEqual(element.getAnimations().length, 0, 'no animation left')
        return `first callback after a 120 ms block: hold ${(elapsed * 1000).toFixed(3)} ms, drawn geometry at ${(first * 100).toFixed(2)} %`
    } finally {
        group.dispose()
        root.remove()
    }
}

/**
 * §4.5 and §10: a commit between frames starts its animation, in the next
 * animation frame, at the time since the flush (at most one frame), not at
 * τ = 0: the engines share one time origin.
 */
export async function W_ORIGIN(): Promise<string> {
    const timingResult = await firstOrigin(linear(0.4))
    const springResult = await firstOrigin(springy(0.55, 0))
    return `timing: ${timingResult}; physical spring: ${springResult}`
}

async function firstOrigin(motion: Way): Promise<string> {
    const root = stage()
    const group = createLayoutGroup({
        engine: 'waapi',
        transition: motion.transition,
    })
    const element = box(root, 'left: 0; top: 20px;')
    group.add(element, { layout: 'position' })
    try {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        // the commit lands a few ms into the frame interval
        const into = performance.now() + 4
        while (performance.now() < into) {
            // the main thread works for 4 ms after the frame
        }
        group.capture()
        element.style.left = '300px'
        // Record the flush's actual origin read, not a bracket or any of
        // its unrelated performance reads. playTracks reads once immediately
        // before preparing the native tracks. Observe the last read before
        // the first actual Element.animate call.
        const reads: number[] = []
        let origin: number | undefined
        const nativeAnimate = element.animate
        element.animate = function (...args) {
            origin = reads.at(-1)
            return nativeAnimate.apply(this, args)
        }
        const platformNow = performance.now.bind(performance)
        performance.now = () => {
            const value = platformNow()
            reads.push(value)
            return value
        }
        let done: ReturnType<typeof report>
        try {
            done = report(group.flush())
        } finally {
            Reflect.deleteProperty(performance, 'now')
            Reflect.deleteProperty(element, 'animate')
        }
        const animation = only(element)
        // registered after the realizer's callback: same frame, runs later
        const timestamp = await new Promise<number>((resolve) =>
            requestAnimationFrame(resolve)
        )
        const started = Number(animation.currentTime)
        const oneFrame = 1000 / 60
        // D8: currentTime = min(max(0, ts − t₀), 1000/60). A frame stamped at
        // or before t₀ (its vsync came while the flush still ran, which a
        // loaded main thread makes common) starts at exactly 0; a later one
        // at the time since t₀, at most one frame
        if (origin === undefined)
            throw new Error('no origin read before native play')
        const expected = asRead(
            Math.min(Math.max(0, timestamp - origin), oneFrame)
        )
        if (Math.abs(expected - started) > 0.01) {
            throw new Error(
                `first frame started at ${started.toFixed(3)} ms; expected ${expected.toFixed(3)} ms from origin ${origin} (ts ${timestamp.toFixed(3)})`
            )
        }
        if (motion.bounce !== null) {
            const want =
                300 *
                (1 -
                    springOracle(
                        motion.duration,
                        motion.bounce,
                        1,
                        0,
                        started / 1000
                    ).d)
            const error = Math.abs(within(root, element).x - want)
            if (!(error <= 0.5))
                throw new Error(`first spring frame differs by ${error} px`)
        }
        await sleep(
            Math.max(
                600,
                Number(animation.effect!.getComputedTiming().endTime) + 200
            )
        )
        expectEqual(done.value?.status, 'ended', 'run')
        const t0 = origin
        return timestamp > t0
            ? `first frame started ${started.toFixed(2)} ms into the track = ts − t₀ (${(timestamp - t0).toFixed(2)} ms, ≤ one frame)`
            : `first frame stamped ${(t0 - timestamp).toFixed(2)} ms before t₀: started at 0 (max(0, ts − t₀))`
    } finally {
        group.dispose()
        root.remove()
    }
}

function code(fn: () => void): string {
    try {
        fn()
    } catch (error) {
        return error instanceof AniError ? error.code : String(error)
    }
    return 'no error'
}

/** Anything but a top-level 'position' participant throws at add/set. */
export async function W4(): Promise<string> {
    const timingResult = await validateShapes(easing(0.35))
    const springResult = await validateShapes(springy(0.5, 0))
    return `timing: ${timingResult}; physical spring: ${springResult}`
}

async function validateShapes(motion: Way): Promise<string> {
    const root = stage()
    const group = createLayoutGroup({
        engine: 'waapi',
        transition: motion.transition,
    })
    const parent = box(root, 'left: 0; top: 0;')
    const child = box(parent, 'left: 0; top: 0;')
    try {
        const cases: [string, () => void][] = [
            ['default layout', () => group.add(parent)],
            ['layout true', () => group.add(parent, { layout: true })],
            ['size', () => group.add(parent, { layout: 'size' })],
            [
                'layoutId',
                () => group.add(parent, { layout: 'position', layoutId: 'x' }),
            ],
            [
                'layoutAnchor',
                () =>
                    group.add(parent, {
                        layout: 'position',
                        layoutAnchor: { x: 0.5, y: 0.5 },
                    }),
            ],
            [
                'radius',
                () => group.add(parent, { layout: 'position', radius: true }),
            ],
        ]
        for (const [name, fn] of cases) {
            expectEqual(code(fn), 'ANI_INVALID_OPTIONS', name)
        }
        group.add(parent, { layout: 'position' })
        expectEqual(
            code(() => group.take(parent)),
            'ANI_INVALID_OPTIONS',
            'take'
        )
        expectEqual(
            code(() => group.add(child, { layout: 'position' })),
            'ANI_INVALID_OPTIONS',
            'nested add'
        )
        const setCases: [string, () => void][] = [
            ['set default layout', () => group.set(parent, {})],
            ['set layout true', () => group.set(parent, { layout: true })],
            ['set size', () => group.set(parent, { layout: 'size' })],
            [
                'set layoutId',
                () =>
                    group.set(parent, {
                        layout: 'position',
                        layoutId: 'x',
                    }),
            ],
            [
                'set layoutAnchor',
                () =>
                    group.set(parent, {
                        layout: 'position',
                        layoutAnchor: { x: 0.5, y: 0.5 },
                    }),
            ],
            [
                'set radius',
                () =>
                    group.set(parent, {
                        layout: 'position',
                        radius: true,
                    }),
            ],
        ]
        for (const [name, fn] of setCases) {
            expectEqual(code(fn), 'ANI_INVALID_OPTIONS', name)
        }
        expectEqual(
            code(() =>
                group.set(parent, {
                    layout: 'position',
                    radius: false,
                })
            ),
            'no error',
            'radius false is allowed'
        )

        const late = box(root, 'left: 60px; top: 0;')
        group.add(late, { layout: 'position' })
        group.capture()
        parent.append(late)
        expectEqual(
            code(() => group.set(late, { layout: 'position' })),
            'ANI_INVALID_OPTIONS',
            'nested set'
        )
        late.style.left = '20px'
        // biome-ignore lint/suspicious/noConsole: capture the expected development warning
        const originalWarn = console.warn
        const warnings: string[] = []
        console.warn = (...args: unknown[]) => {
            warnings.push(args.map(String).join(' '))
        }
        let nested: LayoutReport
        try {
            nested = await group.flush()
        } finally {
            console.warn = originalWarn
        }
        expectEqual(
            nested.snapped.some(
                ({ element, reason }) =>
                    element === late && reason === 'unsupported'
            ),
            true,
            'later nesting snaps unsupported'
        )
        expectEqual(warnings.length, 1, 'later nesting warns once')

        root.append(late)
        group.capture()
        parent.style.left = '20px'
        const supports = CSS.supports
        let noLinear: LayoutReport
        warnings.length = 0
        console.warn = (...args: unknown[]) => {
            warnings.push(args.map(String).join(' '))
        }
        try {
            CSS.supports = () => false
            noLinear = await group.flush()
        } finally {
            CSS.supports = supports
            console.warn = originalWarn
        }
        expectEqual(
            noLinear.snapped.some(
                ({ element, reason }) =>
                    element === parent && reason === 'unsupported'
            ),
            true,
            'missing CSS linear() snaps unsupported'
        )
        // one coded warning per (code, element): `parent` is a new subject
        expectEqual(
            warnings.length === 1 &&
                warnings[0]!.startsWith('[ANI_DEV_LAYOUT_UNSUPPORTED]') &&
                warnings[0]!.includes('no CSS linear() easing'),
            true,
            `missing CSS linear() warns once, coded and naming the cause: ${warnings.join(' | ')}`
        )
        return `${cases.length} add and ${setCases.length} set invalid shapes throw ANI_INVALID_OPTIONS; radius false is allowed; later nesting and missing CSS linear() snap unsupported`
    } finally {
        group.dispose()
        root.remove()
    }
}

/** The document timeline advances even when the Ani clock's time scale is zero. */
export async function W6(): Promise<string> {
    const timingResult = await independentClock(linear(0.4))
    const springResult = await independentClock(springy(0.5, 0.3))
    return `timing: ${timingResult}; physical spring: ${springResult}`
}

async function independentClock(motion: Way): Promise<string> {
    const mc = createManualClock({ timeScale: 0 })
    const root = stage()
    const group = createLayoutGroup({
        clock: mc.clock,
        engine: 'waapi',
        transition: motion.transition,
    })
    const element = box(root, 'left: 0; top: 20px;')
    group.add(element, { layout: 'position' })
    try {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        group.capture()
        element.style.left = '300px'
        void group.flush()
        expectEqual(
            mc.clock.size,
            0,
            'no RAF subscription during native motion'
        )
        await new Promise((resolve) => requestAnimationFrame(resolve))
        await sleep(120)
        const x = within(root, element).x
        if (!(x > 20 && x < 300)) {
            throw new Error(
                `document timeline did not advance with clock timeScale 0: x=${x}`
            )
        }
        group.finish()
        await sleep(0)
        return `clock timeScale 0; document timeline advanced to x = ${x.toFixed(2)} px; reduced motion is covered by W5`
    } finally {
        group.dispose()
        root.remove()
    }
}

/** finish(), removal, reduced motion and dispose: animations cancelled, reports exact, inline style untouched. */
export async function W5(): Promise<string> {
    const timingResult = await nativeLifecycle(easing(0.5))
    const springResult = await nativeLifecycle(springy(0.5, 0.3))
    return `timing: ${timingResult}; physical spring: ${springResult}`
}

async function nativeLifecycle(motion: Way): Promise<string> {
    const mc = createManualClock()
    const root = stage()
    const group = createLayoutGroup({
        clock: mc.clock,
        engine: 'waapi',
        transition: motion.transition,
    })
    const a = box(root, 'left: 0; top: 0;')
    const b = box(root, 'left: 0; top: 60px;')
    const styles = [a.style.cssText, b.style.cssText]
    group.add(a, { layout: 'position' })
    const removeB = group.add(b, { layout: 'position' })
    const move = (left: string) => {
        group.capture()
        a.style.left = left
        b.style.left = left
        styles[0] = a.style.cssText
        styles[1] = b.style.cssText
        return report(group.flush())
    }
    try {
        // finish
        let run = move('200px')
        expectEqual(group.stats.tracks, 2, 'two animations')
        group.finish()
        await sleep(0)
        expectEqual(run.value?.status, 'ended', 'finish')
        expectEqual(
            a.getAnimations().length + b.getAnimations().length,
            0,
            'finish cancels'
        )
        // removal: the run goes on for the other node, then ends
        run = move('0px')
        removeB()
        expectEqual(b.getAnimations().length, 0, 'removal cancels')
        expectEqual(b.style.cssText, styles[1], 'removed: untouched')
        only(a).finish()
        await sleep(0)
        expectEqual(run.value?.status, 'ended', 'the rest of the run')
        // reduced motion: a jump, no animation
        mc.setReducedMotion(true)
        run = move('100px')
        await sleep(0)
        expectEqual(run.value?.status, 'reduced', 'reduced')
        expectEqual(a.getAnimations().length, 0, 'reduced: none')
        mc.setReducedMotion(false)
        // dispose mid-run
        run = move('300px')
        group.dispose()
        await sleep(0)
        expectEqual(run.value?.status, 'disposed', 'dispose')
        expectEqual(a.getAnimations().length, 0, 'dispose cancels')
        expectEqual(a.style.cssText, styles[0], 'untouched inline style')
        return 'finish, removal, reduced motion and dispose cancel their animations with exact reports; no inline style written'
    } finally {
        group.dispose()
        root.remove()
    }
}

/** Reduced spring selection uses physical settle (with delay), never a timing substitute. */
export async function W_REDUCED(): Promise<string> {
    const lines: string[] = []
    const motion = { duration: 1, bounce: 0.5, delay: 0.1 }
    for (const maxDuration of [0.4, 0.02]) {
        const mc = createManualClock()
        mc.setReducedMotion(true)
        const root = stage()
        const group = createLayoutGroup({
            engine: 'waapi',
            clock: mc.clock,
            transition: ani.spring(motion),
            delay: motion.delay,
            reducedMotion: { maxDuration },
        })
        const el = box(root, 'left: 0; top: 20px; transform-origin: 0 0;')
        group.add(el, { layout: 'position' })
        try {
            const expected = reducedSpringOracle(
                motion.duration,
                motion.bounce,
                motion.delay,
                maxDuration,
                [{ x0: -300, v0: 0 }]
            )
            group.capture()
            el.style.left = '300px'
            const done = group.flush()
            expectEqual(mc.clock.size, 0, 'no RAF motion')
            if (typeof expected === 'string') {
                expectEqual(expected, 'reduced', 'fixture is a no-fit')
                expectEqual(
                    (await done).status,
                    'reduced',
                    'no-fit snaps reduced'
                )
                expectEqual(
                    el.getAnimations().length,
                    0,
                    'no-fit creates no animation'
                )
                expectEqual(within(root, el).x, 300, 'no-fit exact position')
                lines.push(`cap ${maxDuration} s: no fit, reduced`)
                continue
            }
            const animation = only(el)
            animation.pause()
            const effect = animation.effect!
            const actual = effect.getComputedTiming()
            if (
                Math.abs(Number(actual.duration) / 1000 - expected.settle) >
                    1e-6 ||
                Math.abs(Number(actual.delay) / 1000 - expected.delay) > 1e-6 ||
                Number(actual.endTime) / 1000 > maxDuration
            )
                throw new Error(
                    'reduced native duration/delay differ from physical oracle'
                )
            for (let i = 0; i <= 200; i++) {
                const t = (i * Number(actual.endTime)) / 200
                animation.currentTime = t
                const local = Math.max(0, t / 1000 - expected.delay)
                const want =
                    i === 200
                        ? 300
                        : 300 +
                          springOracle(
                              expected.duration,
                              expected.bounce,
                              -300,
                              0,
                              local
                          ).d
                const x = within(root, el).x
                if (Math.abs(x - want) > 0.5 || x > 300.01)
                    throw new Error(
                        `reduced spring at ${t} ms: ${x} vs ${want}`
                    )
            }
            animation.finish()
            expectEqual(
                (await done).status,
                'ended',
                'reduced physical track ended'
            )
            expectEqual(el.getAnimations().length, 0, 'no native effect left')
            lines.push(
                `cap ${maxDuration} s: factor ${expected.factor}, physical end ${(Number(actual.endTime) / 1000).toFixed(4)} s`
            )
        } finally {
            group.dispose()
            root.remove()
        }
    }
    return lines.join('; ')
}
