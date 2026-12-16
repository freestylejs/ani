/**
 * Track B scenes: run inside the host's web view (Tauri → WKWebView on macOS).
 *
 * The page is a 480 × 80 white stage with one black marker 16 px wide. Each
 * scene moves the marker (or fades it) through one execution path while the
 * orchestrator captures what macOS composites. The page drives itself: it asks
 * the orchestrator for the next job, arms the scene at rest, reports `armed`
 * (the orchestrator answers once the capture streams) and starts at once.
 * When the next job needs another page (the other side's bundle, or a fresh
 * page for a cold run), the orchestrator answers with that page's address
 * and the page loads it.
 *
 * The optimization gate's scenes (`opt_*`, session C) look their library
 * functions up by name, so the same page builds against the merge base: a
 * function the base does not export, or an option it ignores (`waapiFollow`'s
 * `retarget: 'compose'`), makes that side's run report it as unavailable
 * instead of failing to build, crashing or running another motion.
 */
import * as a from '@freestylejs/ani-core'
import * as layout from '@freestylejs/ani-layout'
import {
    createLayoutGroup,
    shareElement,
    viewTransition,
} from '@freestylejs/ani-layout'
import { PARSE_BUNDLES, SCENE_SHAPES } from './scene_shapes.ts'

/** Marker travel, CSS px. */
const TRAVEL = 400
/** Linear scenes last this long, ms. */
const LINEAR_MS = 1500
/** A spring's "fast" window ends when its speed drops below this, px/s. */
const FAST_SPEED = 60
/** The main-thread block of the stall scenes, ms. */
const BLOCK_MS = 120
/**
 * rAF callbacks awaited before a late block: enough for every path, the
 * slowest-starting (layout) included, to have presented several updates; the
 * orchestrator counts those it actually presented (`updatesBefore`).
 */
const LEAD_FRAMES = 8
const SPRING = { duration: 0.8, bounce: 0 } as const
const RELEASE_VELOCITY = 600

export interface SceneReport {
    readonly scene: string
    /** What the probe reads: the marker's edge, or the strip's luminance. */
    readonly signal: 'position' | 'luma'
    /**
     * End of the motion window to judge, ms from the call that starts the
     * motion (the window begins at the first presented update).
     */
    readonly fastMs: number
    /**
     * When set, the window ends this long after the mark instead (Q6: the
     * catch + 60 ms), on the display axis.
     */
    readonly fastAfterMarkMs?: number
    /**
     * `start` for a block inside the start call's first rAF callback (it runs
     * before WebKit commits the animation, so it is judged by start latency,
     * not as a block the motion runs through); otherwise the block follows
     * presented motion.
     */
    readonly blockAt?: 'start'
    /** How long the scene runs, ms (the capture covers it). */
    readonly totalMs: number
    /** Block window, ms from the start of motion, if the scene blocks. */
    readonly blockMs?: number
    /** rAF timestamps during the scene (only the RAF-driven scenes keep a loop). */
    readonly raf?: readonly number[]
    /**
     * The main-thread block, wall time (epoch ms: `performance.timeOrigin +
     * performance.now()`); the orchestrator maps it onto display time.
     */
    readonly blockEpoch?: readonly [number, number]
    /**
     * A reference instant, epoch ms (the catch of Q6, or the end of a block),
     * around which the presented path is checked for a held frame or a step.
     */
    readonly markEpoch?: number
    /** Synchronous cost of the call that starts the motion, ms. */
    readonly setupMs?: number
    /** When the call that starts the motion began, epoch ms. */
    readonly startEpoch?: number
    /**
     * The page clock (`performance.timeOrigin + performance.now()`) minus the
     * wall clock (`Date.now()`) read together just before the start, ms: the
     * orchestrator maps page instants onto the capture's wall/mach pair with it.
     */
    readonly pageMinusWallMs?: number
    /** `document.visibilityState` when the motion started. */
    readonly visibility?: string
    /** Every `visibilitychange` during the job: epoch ms and the new state. */
    readonly visibilityChanges?: readonly (readonly [number, string])[]
    /** `document.visibilityState` when the job reported. */
    readonly visibilityEnd?: string
    readonly detail?: string
    /** The gate's frame probe (page clock, ms); see `FrameProbe`. */
    readonly frames?: {
        readonly raf: readonly number[]
        readonly script: readonly number[]
        readonly main: readonly number[]
        readonly input: number
    }
    /** Start of the steady window, ms after the command. */
    readonly steadyFromMs?: number
    /** R4: a bundle's parse (`new Function`) and first call, ms. */
    readonly parse?: {
        readonly bundle: string
        readonly bytes: number
        readonly constructMs: number
        readonly firstCallMs: number
    }
    /**
     * Why this build cannot run the scene (a library function it does not
     * export, an option it ignores, or an error the scene threw); nothing
     * was measured.
     */
    readonly unavailable?: string
    /** A scene's own check failed (e.g. the layout change was capped). */
    readonly problem?: string
}

interface Scene {
    readonly name: string
    readonly signal: 'position' | 'luma'
    readonly totalMs: number
    /** Library functions the scene looks up by name (`core.follow`, `layout.createLayoutGroup`). */
    readonly requires?: readonly string[]
    /**
     * What this build lacks beyond those exports (an option it ignores),
     * checked once they are found and before the scene is armed; undefined
     * when it runs the scene as named.
     */
    readonly unsupported?: () => string | undefined
    /** Its start resolves once its motion has ended: the driver then waits briefly only. */
    readonly awaitsMotion?: boolean
    /** Builds the scene at rest; returns the function that starts the motion. */
    arm(
        stage: HTMLElement,
        marker: HTMLElement
    ): () => Promise<Partial<SceneReport>>
}

const frame = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** Wall time, epoch ms, in the clock the capture's clock pair also reads. */
const epoch = () => performance.timeOrigin + performance.now()
/** What the running scene's block and mark were (reset per job by the driver). */
const instants: {
    block: [number, number] | undefined
    mark: number | undefined
    /** When the driver called the scene's start (page clock): the command's instant. */
    input: number
} = {
    block: undefined,
    mark: undefined,
    input: 0,
}
function block(ms: number): void {
    const start = epoch()
    const end = performance.now() + ms
    while (performance.now() < end) {
        // a busy main thread: no task, no rAF, no style or layout can run
    }
    instants.block = [start, epoch()]
}
/** Records the scene's reference instant (the catch, or a block's end). */
function mark(): void {
    instants.mark = epoch()
}

/** Time from launch until the spring's speed stays below FAST_SPEED, ms. */
function springFastMs(
    x0: number,
    v0: number,
    options: { duration: number; bounce: number } = SPRING
): number {
    const spring = a.physics.spring(options)
    let last = 0
    for (let t = 0; t < 5; t += 0.001) {
        if (Math.abs(spring.velocity(t, x0, v0)) >= FAST_SPEED) last = t
    }
    return last * 1000
}

function linearKeyframes(step: number): Keyframe[] {
    const frames: Keyframe[] = []
    const count = Math.round(LINEAR_MS / 1000 / step)
    for (let k = 0; k <= count; k++) {
        frames.push({
            transform: `translateX(${(TRAVEL * k) / count}px)`,
            offset: k / count,
        })
    }
    return frames
}

/** A `linear()` easing of an ease-out cubic with `stops` + 1 points. */
function curveEasing(stops: number): string {
    return `linear(${curveStops(stops).join(', ')})`
}

/** The ease-out cubic's progress at `stops` + 1 evenly spaced points. */
function curveStops(stops: number): number[] {
    return Array.from({ length: stops + 1 }, (_, i) =>
        Number((1 - (1 - i / stops) ** 3).toFixed(6))
    )
}

/**
 * One diagnostic scene, a move of TRAVEL px on `transform` or `translate`:
 * `linear` (two keyframes, constant velocity), `curve` (two keyframes eased by
 * the ease-out cubic as a CSS `linear()` of 40 segments) or `baked` (the same
 * 41 stops as keyframes at offsets i/40 on a `linear` easing, as the layout
 * realizer bakes its curve: the path of `curve`, represented the other way).
 * Optionally carrying `overflow-anchor: none`, optionally started paused and
 * played from the next frame (as the layout realizer does).
 */
function diagnostic(
    name: string,
    property: 'transform' | 'translate',
    easing: 'linear' | 'curve' | 'baked',
    anchor: boolean,
    paused: boolean
): Scene[] {
    const at = (x: number): Keyframe => {
        const frame: Keyframe =
            property === 'transform'
                ? { transform: `translateX(${x}px)` }
                : { translate: `${x}px 0px` }
        return anchor ? { ...frame, overflowAnchor: 'none' } : frame
    }
    return [
        {
            name,
            signal: 'position',
            totalMs: LINEAR_MS,
            arm: (_, marker) => async () => {
                const keyframes =
                    easing === 'baked'
                        ? curveStops(40).map((p, i) => ({
                              ...at(TRAVEL * p),
                              offset: i / 40,
                          }))
                        : [at(0), at(TRAVEL)]
                const animation = marker.animate(keyframes, {
                    duration: LINEAR_MS,
                    easing: easing === 'curve' ? curveEasing(40) : 'linear',
                    fill: paused ? 'backwards' : 'forwards',
                })
                if (paused) {
                    animation.pause()
                    requestAnimationFrame(() => {
                        animation.currentTime = 0
                        animation.play()
                    })
                }
                // the ease-out's speed stays clearly above the threshold for most of it
                return {
                    fastMs:
                        easing === 'linear' ? LINEAR_MS - 50 : 0.7 * LINEAR_MS,
                }
            },
        },
    ]
}

/** View Transition moves of the marker by 400 px over 500 ms (layout's longest). */
function viewTransitionScenes(): Scene[] {
    const VT_MS = 500
    const move = (marker: HTMLElement) => {
        marker.style.left = `${20 + TRAVEL}px`
    }
    /**
     * The browser's own transition, retimed on `ready` with `easing`, or left
     * as the browser runs it (its default 0.25 s ease) when `easing` is null.
     */
    const raw = (name: string, easing: (() => string) | null): Scene => ({
        name,
        signal: 'position',
        totalMs: VT_MS,
        arm: (_, marker) => {
            marker.style.viewTransitionName = 'marker'
            return async () => {
                const transition = document.startViewTransition(() =>
                    move(marker)
                )
                await transition.ready
                if (easing === null) return { fastMs: 200 }
                for (const animation of document.getAnimations()) {
                    const pseudo = (animation.effect as KeyframeEffect | null)
                        ?.pseudoElement
                    if (pseudo?.startsWith('::view-transition'))
                        animation.effect!.updateTiming({
                            duration: VT_MS,
                            easing: easing(),
                        })
                }
                return { fastMs: VT_MS - 50 }
            }
        },
    })
    return [
        raw('vt_raw_default', null),
        raw('vt_raw_linear', () => 'linear'),
        raw('vt_raw_linearfn', () => curveEasing(48)),
        {
            // Ani's viewTransition, a linear timing motion, the marker shared
            name: 'vt_ani',
            signal: 'position',
            totalMs: VT_MS,
            arm: (_, marker) => {
                return async () => {
                    const unshare = shareElement(marker, 'marker')
                    void viewTransition(() => move(marker), {
                        share: ['marker'],
                        motion: {
                            duration: VT_MS / 1000,
                            timing: a.timing.linear(),
                        },
                    }).finally(unshare)
                    return { fastMs: VT_MS - 50 }
                }
            },
        },
    ]
}

/**
 * Stall pairs with the block after LEAD_FRAMES rAF callbacks of motion, so a frame-clock
 * path has presented frames before the block and a held frame shows as a gap
 * of the block's length, while a native path keeps presenting through it.
 * Each pair moves the same geometry with the same law on both engines.
 */
function lateBlockScenes(): Scene[] {
    const scene = (
        name: string,
        totalMs: number,
        fastMs: number,
        prepare: (marker: HTMLElement) => () => void
    ): Scene => ({
        name,
        signal: 'position',
        totalMs,
        arm: (_, marker) => {
            const launch = prepare(marker)
            return async () => {
                const loop = rafLoop()
                launch()
                for (let i = 0; i < LEAD_FRAMES; i++) await frame()
                block(BLOCK_MS)
                await sleep(totalMs - 300)
                return { fastMs, blockMs: BLOCK_MS, raf: loop.stop() }
            }
        },
    })
    const follower = (native: boolean) => (marker: HTMLElement) => {
        const f = native
            ? a.waapiFollow({ translateX: 0 }, { spring: SPRING })
            : a.follow({ translateX: 0 }, { spring: SPRING })
        f.bind(marker)
        return () =>
            void f.set(
                { translateX: TRAVEL },
                { velocity: { translateX: RELEASE_VELOCITY } }
            )
    }
    const timeline = (native: boolean) => (marker: HTMLElement) => {
        const motion = a.ani({
            to: { translateX: TRAVEL },
            duration: LINEAR_MS / 1000,
            timing: a.timing.linear(),
        })
        if (native) {
            const t = a.waapiTimeline(motion)
            return () => void t.play(marker, { from: { translateX: 0 } })
        }
        const t = a.rafTimeline(motion)
        t.bind(marker)
        return () => void t.play({ from: { translateX: 0 } })
    }
    const layout = (engine: 'waapi' | 'raf') => (marker: HTMLElement) => {
        marker.style.left = '0px'
        const group = createLayoutGroup({
            engine,
            motion: { type: 'spring', ...SPRING },
        })
        group.add(marker, { layout: 'position' })
        return () => {
            group.capture()
            marker.style.left = `${TRAVEL}px`
            group.flush()
        }
    }
    const releaseMs = springFastMs(-TRAVEL, RELEASE_VELOCITY)
    const restMs = springFastMs(-TRAVEL, 0)
    return [
        scene('follow_late_block', 1600, releaseMs, follower(true)),
        scene('raf_follow_late_block', 1600, releaseMs, follower(false)),
        scene(
            'waapi_timeline_late_block',
            LINEAR_MS,
            LINEAR_MS - 50,
            timeline(true)
        ),
        scene(
            'raf_timeline_late_block',
            LINEAR_MS,
            LINEAR_MS - 50,
            timeline(false)
        ),
        scene('layout_waapi_late_block', 1600, restMs, layout('waapi')),
        scene('layout_raf_late_block', 1600, restMs, layout('raf')),
    ]
}

function rafLoop(): { stop(): number[] } {
    const stamps: number[] = []
    let live = true
    const tick = (ts: number) => {
        if (!live) return
        stamps.push(ts)
        requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    return {
        stop() {
            live = false
            return stamps
        },
    }
}

// ---- the optimization device gate (session C, plan item 6) ----------------

/** The gate's finger drag: how long the finger moves, ms. */
const DRAG_MS = 1500
/** After the finger lifts, the followers settle for this long, ms. */
const DRAG_SETTLE_MS = 600
/** Steady windows start this long after the command: past its first frames, ms. */
const STEADY_MS = 150
/** Two 60 Hz frames: a steady window that starts after the command's first frame, ms. */
const AFTER_FIRST_MS = 34
/** The follow springs of `bench_follow` (report C1, judge's follow rows). */
const FOLLOW_DURATION = 0.5
/** The layout flush's spring (report C1, judge's flush rows at bounce 0). */
const SHUFFLE_SPRING = { duration: 0.5, bounce: 0 } as const
/** Light grey: invisible to the probe, which reads the first dark edge (luma < 127.5). */
const GREY = '#d8d8d8'

/**
 * A library function by name (`core.follow`, `layout.createLayoutGroup`),
 * looked up at run time so the page also builds against a revision that
 * lacks it; undefined when this build does not export it.
 */
function lookup(path: string): unknown {
    const [space, name] = path.split('.') as [string, string]
    const exports: Readonly<Record<string, unknown>> | undefined =
        space === 'core'
            ? (a as unknown as Readonly<Record<string, unknown>>)
            : space === 'layout'
              ? (layout as unknown as Readonly<Record<string, unknown>>)
              : undefined
    return exports?.[name]
}

/** An export the scene declared in `requires` (the driver checked it). */
function use<T>(path: string): T {
    const found = lookup(path)
    if (found === undefined)
        throw new Error(`${path} is not exported by this build`)
    return found as T
}

/**
 * The gate's frame probe. Started right after the command, so its rAF
 * callback comes after the library's and the finger's in every frame (rAF
 * callbacks run in the order they were requested, and each re-requests
 * inside its own callback). Per frame it records the rAF stamp, the script
 * time from it to the probe's callback, and, from a message posted there,
 * the main-thread time to the task that follows the frame's rendering update
 * (style, layout and paint recording). Page clock, 1 ms resolution in
 * WebKit; a proxy for the main thread, not presentation.
 */
class FrameProbe {
    readonly #raf: number[] = []
    readonly #script: number[] = []
    readonly #main: number[] = []
    readonly #channel = new MessageChannel()
    #live = true

    constructor() {
        this.#channel.port1.onmessage = (event: MessageEvent<number>) => {
            this.#main[event.data] = performance.now() - this.#raf[event.data]!
        }
        requestAnimationFrame(this.#tick)
    }

    readonly #tick = (ts: number): void => {
        if (!this.#live) return
        const index = this.#raf.length
        this.#raf.push(ts)
        this.#script.push(performance.now() - ts)
        this.#channel.port2.postMessage(index)
        requestAnimationFrame(this.#tick)
    }

    /** The frames whose main-thread end was seen, with the command's instant. */
    stop(): NonNullable<SceneReport['frames']> {
        this.#live = false
        this.#channel.port1.onmessage = null
        const count = this.#main.findIndex((v) => v === undefined)
        const n = count < 0 ? this.#main.length : count
        return {
            raf: this.#raf.slice(0, n),
            script: this.#script.slice(0, n),
            main: this.#main.slice(0, n),
            input: instants.input,
        }
    }
}

/**
 * A scripted finger: every frame, before the library's own callback, it
 * calls `move` with the time since the touch, as a pointer event handled
 * before the frame would.
 */
class Finger {
    #live = true

    constructor(move: (ms: number) => void) {
        const t0 = performance.now()
        const tick = () => {
            if (!this.#live) return
            requestAnimationFrame(tick)
            move(performance.now() - t0)
        }
        requestAnimationFrame(tick)
    }

    lift(): void {
        this.#live = false
    }
}

/** `count` light grey boxes in two bands above and below the probe's strip. */
function bandBoxes(stage: HTMLElement, count: number): HTMLElement[] {
    const boxes: HTMLElement[] = []
    for (let i = 0; i < count; i++) {
        const box = document.createElement('div')
        box.style.cssText = `position:absolute;left:${2 + (i % 16) * 3}px;top:${i % 2 === 0 ? 1 : 34}px;width:4px;height:4px;background:${GREY};will-change:transform`
        stage.append(box)
        boxes.push(box)
    }
    return boxes
}

/** A deterministic permutation (a fixed linear congruential sequence). */
function shuffled<T>(items: readonly T[]): T[] {
    const out = [...items]
    let seed = 0x2545f491
    for (let i = out.length - 1; i > 0; i--) {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
        const j = seed % (i + 1)
        ;[out[i], out[j]] = [out[j]!, out[i]!]
    }
    return out
}

/**
 * Follow drag (report C1, C2): `n` followers of three keys (translateX,
 * translateY, scale), each given a new target every frame by the finger, as
 * `bench_follow`'s retarget mode. The marker is the first follower.
 */
function followDrag(n: number, bounce: number): Scene {
    return {
        name: `opt_follow_drag_n${n}_b${Math.round(bounce * 100)}`,
        signal: 'position',
        totalMs: DRAG_MS + DRAG_SETTLE_MS,
        requires: ['core.follow'],
        awaitsMotion: true,
        arm: (stage, marker) => {
            marker.style.zIndex = '1'
            const follow = use<typeof a.follow>('core.follow')
            const elements = [marker, ...bandBoxes(stage, n - 1)]
            const followers = elements.map((element) => {
                const f = follow(
                    { translateX: 0, translateY: 0, scale: 1 },
                    { spring: { duration: FOLLOW_DURATION, bounce } }
                )
                f.bind(element)
                return f
            })
            // the finger one 120 Hz frame after it touched, then every frame
            const move = (ms: number) => {
                const x = TRAVEL * Math.min(1, (ms + 1000 / 120) / DRAG_MS)
                const target = {
                    translateX: x,
                    translateY: 2 * Math.sin((2 * Math.PI * ms) / 500),
                    scale: 1 + (0.05 * x) / TRAVEL,
                }
                for (const f of followers) void f.set(target)
            }
            return async () => {
                const finger = new Finger(move)
                move(0)
                const probe = new FrameProbe()
                await sleep(DRAG_MS)
                finger.lift()
                await sleep(DRAG_SETTLE_MS)
                return {
                    fastMs: DRAG_MS,
                    steadyFromMs: STEADY_MS,
                    frames: probe.stop(),
                }
            }
        },
    }
}

/** The retarget scenes' spring (core ARCHITECTURE C-11.17's example). */
const RETARGET_SPRING = { duration: 0.35, bounce: 0.3 } as const
/** Their reversal: a launch from 0 to this translateY, then a `set` back to 0, px. */
const REVERSAL_PX = 600
/** The retarget's `set`, ms after the launch's command. */
const RETARGET_MS = 150
/** The main-thread blocks right after the retarget's `set`, ms (0: none). */
const RETARGET_BLOCKS = [0, 50, 120] as const
/**
 * How long a retarget scene runs, ms: the reversal lands within 1.3 s of its
 * last start (tolerance 1e-3), which comes at most RETARGET_MS + 120 ms and
 * one frame after the command.
 */
const RETARGET_TOTAL_MS = 1800

/**
 * The retarget scenes' window after their mark (the end of the retarget's
 * task), ms: as long as `'replace'`'s run from the launch's state at
 * RETARGET_MS stays faster than FAST_SPEED, less the 1/60 s its first frame
 * may skip (C-11.7). `'compose'` draws the same trajectory (C-11.15) from
 * the step's start and stays fast a few ms longer.
 */
function reversalFastMs(): number {
    const spring = a.physics.spring(RETARGET_SPRING)
    const t = RETARGET_MS / 1000
    // the launch: from rest REVERSAL_PX short of its target, read at the set
    const x = REVERSAL_PX + spring.at(t, -REVERSAL_PX, 0)
    const v = spring.velocity(t, -REVERSAL_PX, 0)
    return springFastMs(x, v, RETARGET_SPRING) - 1000 / 60
}
const RETARGET_FAST_MS = reversalFastMs()

/**
 * Turns the marker's translateY onto the probe's axis. The probe reads the
 * marker's left edge in a horizontal strip of a 480 pt window, so a vertical
 * motion is invisible to it, and the reversal spans −29 to 628 px, wider than
 * the window. A static ancestor, `rotate(-90deg) scale(0.5)` about its
 * origin, draws the marker as every scene's 16 × 40 bar at left 20 px and
 * moves it right by half a CSS px per px of translateY: one device px of the
 * 2× capture per px of the follower. The marker's own `translate`, `rotate`
 * and `scale` stay `none` (C-11.15).
 */
function sideways(stage: HTMLElement, marker: HTMLElement): void {
    const track = document.createElement('div')
    track.style.cssText =
        'position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0;transform:translate(20px,40px) rotate(-90deg) scale(0.5)'
    // local x points up the screen, local y (translateY) to its right
    marker.style.left = '0px'
    marker.style.width = '80px'
    marker.style.height = '32px'
    track.append(marker)
    stage.append(track)
}

/**
 * Why this build cannot run a `'compose'` scene, or undefined. A
 * `waapiFollow` that reads `retarget` refuses an unknown mode at
 * construction (`ANI_INVALID_OPTIONS`, core C-11.1); the merge base's
 * predates the option and ignores it, so `'compose'` would run there as
 * `'replace'` under the other name. Construction touches no DOM.
 */
function composeUnsupported(): string | undefined {
    const waapiFollow = use<typeof a.waapiFollow>('core.waapiFollow')
    try {
        waapiFollow({ translateY: 0 }, { retarget: 'unknown' as never })
    } catch (error) {
        return (error as { code?: unknown } | null)?.code ===
            'ANI_INVALID_OPTIONS'
            ? undefined
            : `the retarget probe threw: ${message(error)}`
    }
    return "core.waapiFollow ignores retarget in this build ('compose' would run as 'replace')"
}

/**
 * Follow retarget (core §11.15 to §11.19, NATIVE_QUALITY session C):
 * `waapiFollow` on translateY launched from rest to REVERSAL_PX, set back to
 * 0 RETARGET_MS after the command in a task of its own (as an input event's),
 * and the main thread blocked `blockMs` in that same task. Under `'replace'`
 * the set cancels the flying run and relaunches from the state it reads, and
 * the browser keeps drawing the old run until the block ends; under
 * `'compose'` the flying leg keeps flying and a from-rest step on `translate`
 * starts in a frame that began after the set and its block (C-11.17). The
 * mark is the end of the retarget's task, where the relaunch or the step
 * reaches the browser: the presented path is checked there for a held frame
 * and a step, and the steady window starts there, so the block itself counts
 * no dropped frame.
 */
function followRetarget(
    retarget: 'replace' | 'compose',
    blockMs: number
): Scene {
    return {
        name: `opt_follow_retarget_${retarget}_block${blockMs}`,
        signal: 'position',
        totalMs: RETARGET_TOTAL_MS,
        requires: ['core.waapiFollow'],
        ...(retarget === 'compose' ? { unsupported: composeUnsupported } : {}),
        awaitsMotion: true,
        arm: (stage, marker) => {
            const waapiFollow = use<typeof a.waapiFollow>('core.waapiFollow')
            sideways(stage, marker)
            const f = waapiFollow(
                { translateY: 0 },
                { spring: RETARGET_SPRING, retarget }
            )
            f.bind(marker)
            return async () => {
                const t0 = instants.input
                void f.set({ translateY: REVERSAL_PX })
                const probe = new FrameProbe()
                await sleep(RETARGET_MS - (performance.now() - t0))
                const retargetMs = performance.now() - t0
                void f.set({ translateY: 0 })
                const retargetSetupMs = performance.now() - t0 - retargetMs
                if (blockMs > 0) block(blockMs)
                const markMs = performance.now() - t0
                mark()
                await sleep(RETARGET_TOTAL_MS - markMs)
                return {
                    fastMs: markMs + RETARGET_FAST_MS,
                    fastAfterMarkMs: RETARGET_FAST_MS,
                    ...(blockMs > 0 ? { blockMs } : {}),
                    steadyFromMs: markMs,
                    frames: probe.stop(),
                    detail: JSON.stringify({
                        retarget,
                        retargetMs,
                        retargetSetupMs,
                    }),
                }
            }
        },
    }
}

/** Counts the layout group's jumps: a capped change animates nothing. */
function snapCounter(): { onSnap: () => void; problem: () => string | null } {
    let snapped = 0
    return {
        onSnap: () => {
            snapped++
        },
        problem: () =>
            snapped === 0
                ? null
                : `${snapped} elements jumped instead of animating`,
    }
}

const GATE_SCENES: readonly Scene[] = [
    ...[1, 50, 300].flatMap((n) => [followDrag(n, 0), followDrag(n, 0.2)]),
    ...RETARGET_BLOCKS.flatMap((ms) => [
        followRetarget('replace', ms),
        followRetarget('compose', ms),
    ]),
    {
        // report C1/L-flush: shuffle + size change of 300 participants, one
        // flush (its synchronous cost is the command's), then the spring
        name: 'opt_layout_shuffle_n300',
        signal: 'position',
        totalMs: 1600,
        requires: ['layout.createLayoutGroup'],
        awaitsMotion: true,
        arm: (stage, marker) => {
            const create = use<typeof createLayoutGroup>(
                'layout.createLayoutGroup'
            )
            marker.style.zIndex = '1'
            marker.style.left = '20px'
            const grid = document.createElement('div')
            grid.style.cssText =
                'position:absolute;left:0;top:0;width:480px;display:flex;flex-wrap:wrap;align-content:flex-start'
            const items = Array.from({ length: 299 }, () => {
                const item = document.createElement('div')
                item.style.cssText = `width:6px;height:6px;background:${GREY}`
                return item
            })
            grid.append(...items)
            stage.prepend(grid)
            const snaps = snapCounter()
            const group = create({
                motion: { type: 'spring', ...SHUFFLE_SPRING },
                onSnap: snaps.onSnap,
            })
            group.add(marker)
            for (const item of items) group.add(item)
            return async () => {
                group.capture()
                grid.append(...shuffled(items))
                items.forEach((item, i) => {
                    item.style.width = i % 2 === 0 ? '9px' : '4px'
                })
                marker.style.left = `${20 + TRAVEL}px`
                marker.style.width = '24px'
                void group.flush()
                const probe = new FrameProbe()
                await sleep(1600)
                const frames = probe.stop()
                const problem = snaps.problem()
                return {
                    fastMs: springFastMs(-TRAVEL, 0, SHUFFLE_SPRING),
                    steadyFromMs: AFTER_FIRST_MS,
                    frames,
                    detail: JSON.stringify({
                        lastMovers: group.stats.lastMovers,
                    }),
                    ...(problem ? { problem } : {}),
                }
            }
        },
    },
    {
        // report C2: 300 rafTimelines, each bound to one element (bench.mjs)
        name: 'opt_raf_timeline_n300',
        signal: 'position',
        totalMs: LINEAR_MS,
        requires: [
            'core.rafTimeline',
            'core.parallel',
            'core.ani',
            'core.timing',
        ],
        awaitsMotion: true,
        arm: (stage, marker) => {
            marker.style.zIndex = '1'
            const rafTimeline = use<typeof a.rafTimeline>('core.rafTimeline')
            const parallel = use<typeof a.parallel>('core.parallel')
            const ani = use<typeof a.ani>('core.ani')
            const timing = use<typeof a.timing>('core.timing')
            const seconds = LINEAR_MS / 1000
            const timelines = [marker, ...bandBoxes(stage, 299)].map(
                (element) => {
                    const t = rafTimeline(
                        parallel([
                            ani({
                                to: { translateX: TRAVEL, translateY: 2 },
                                duration: seconds,
                                timing: timing.linear(),
                            }),
                            ani({
                                to: { opacity: 1, scale: 1.05 },
                                duration: seconds,
                                timing: timing.linear(),
                            }),
                        ])
                    )
                    t.bind(element)
                    return t
                }
            )
            return async () => {
                for (const t of timelines)
                    void t.play({
                        from: {
                            translateX: 0,
                            translateY: 0,
                            opacity: 0.9,
                            scale: 1,
                        },
                    })
                const probe = new FrameProbe()
                await sleep(LINEAR_MS)
                return {
                    fastMs: LINEAR_MS - 50,
                    steadyFromMs: AFTER_FIRST_MS,
                    frames: probe.stop(),
                }
            }
        },
    },
    {
        // report L3: 2000 participants in one flush; 1800 settle after
        // 0.2 s and 200 (the marker among them) keep moving for 1.5 s, so the
        // steady window has 1800 settled and 200 live nodes
        name: 'opt_layout_settled_n2000',
        signal: 'position',
        totalMs: LINEAR_MS + 100,
        requires: ['layout.createLayoutGroup', 'core.timing'],
        awaitsMotion: true,
        arm: (stage, marker) => {
            const create = use<typeof createLayoutGroup>(
                'layout.createLayoutGroup'
            )
            marker.style.zIndex = '1'
            marker.style.left = '20px'
            const box = (left: number, top: number) => {
                const element = document.createElement('div')
                element.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:2px;height:2px;background:${GREY}`
                stage.prepend(element)
                return element
            }
            const live = Array.from({ length: 199 }, (_, i) =>
                box((i % 20) * 2, 1 + Math.floor(i / 20) * 3)
            )
            const settled = Array.from({ length: 1800 }, (_, i) =>
                box(40 + (i % 200) * 2, 1 + Math.floor(i / 200) * 4)
            )
            const timing = use<typeof a.timing>('core.timing')
            const snaps = snapCounter()
            const group = create({
                maxNodes: 2000,
                motion: {
                    duration: LINEAR_MS / 1000,
                    timing: timing.linear(),
                },
                onSnap: snaps.onSnap,
            })
            group.add(marker, { layout: 'position' })
            for (const element of live)
                group.add(element, { layout: 'position' })
            for (const element of settled)
                group.add(element, {
                    layout: 'position',
                    motion: { duration: 0.2 },
                })
            return async () => {
                group.capture()
                marker.style.left = `${20 + TRAVEL}px`
                for (const element of live)
                    element.style.left = `${Number.parseFloat(element.style.left) + TRAVEL}px`
                for (const element of settled)
                    element.style.left = `${Number.parseFloat(element.style.left) + 8}px`
                void group.flush()
                const probe = new FrameProbe()
                await sleep(LINEAR_MS)
                const problem = snaps.problem()
                return {
                    fastMs: LINEAR_MS - 50,
                    // the 0.2 s moves have ended: 1800 settled, 200 live
                    steadyFromMs: 300,
                    frames: probe.stop(),
                    detail: JSON.stringify({
                        lastMovers: group.stats.lastMovers,
                    }),
                    ...(problem ? { problem } : {}),
                }
            }
        },
    },
    ...Object.entries(PARSE_BUNDLES).map(
        ([name, bundle]): Scene => ({
            // R4: the bundle's text, fetched fresh (the orchestrator gives each
            // fetch a text never parsed before); `new Function` parses it, the
            // first call compiles and runs its top level
            name,
            signal: 'position',
            totalMs: 200,
            awaitsMotion: true,
            arm: () => async () => {
                const response = await fetch(`/bundle/${bundle}.js`)
                if (!response.ok)
                    throw new Error(`no ${bundle} bundle (${response.status})`)
                const text = await response.text()
                const t0 = performance.now()
                const run = new Function(text)
                const t1 = performance.now()
                run()
                const t2 = performance.now()
                return {
                    fastMs: 0,
                    parse: {
                        bundle,
                        bytes: text.length,
                        constructMs: t1 - t0,
                        firstCallMs: t2 - t1,
                    },
                }
            },
        })
    ),
]

const SCENES: readonly Scene[] = [
    {
        // B1a control: raw WAAPI, 1/120 s keyframes, linear
        name: 'raw_animate_120',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => async () => {
            marker.animate(linearKeyframes(1 / 120), {
                duration: LINEAR_MS,
                fill: 'forwards',
            })
            return { fastMs: LINEAR_MS - 50 }
        },
    },
    {
        // B1a control: raw WAAPI, 1/60 s keyframes, linear
        name: 'raw_animate_60',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => async () => {
            marker.animate(linearKeyframes(1 / 60), {
                duration: LINEAR_MS,
                fill: 'forwards',
            })
            return { fastMs: LINEAR_MS - 50 }
        },
    },
    {
        // B1a control: a CSS transition on transform
        name: 'css_transition',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => {
            marker.style.transition = `transform ${LINEAR_MS}ms linear`
            return async () => {
                marker.style.transform = `translateX(${TRAVEL}px)`
                return { fastMs: LINEAR_MS - 50 }
            }
        },
    },
    {
        // B1a control: Ani's frame clock writing inline (rafTimeline, linear)
        name: 'raf_timeline',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => {
            const timeline = a.rafTimeline(
                a.ani({
                    to: { translateX: TRAVEL },
                    duration: LINEAR_MS / 1000,
                    timing: a.timing.linear(),
                })
            )
            timeline.bind(marker)
            return async () => {
                const loop = rafLoop()
                await timeline.play({ from: { translateX: 0 } })
                return { fastMs: LINEAR_MS - 50, raf: loop.stop() }
            }
        },
    },
    {
        // Ani's native timeline (1/120 s keyframes), linear
        name: 'waapi_timeline',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => {
            const timeline = a.waapiTimeline(
                a.ani({
                    to: { translateX: TRAVEL },
                    duration: LINEAR_MS / 1000,
                    timing: a.timing.linear(),
                })
            )
            return async () => {
                void timeline.play(marker, { from: { translateX: 0 } })
                return { fastMs: LINEAR_MS - 50 }
            }
        },
    },
    {
        // Q1: waapiFollow release with velocity (core native run)
        name: 'follow_release',
        signal: 'position',
        totalMs: 1600,
        arm: (_, marker) => {
            const f = a.waapiFollow({ translateX: 0 }, { spring: SPRING })
            f.bind(marker)
            return async () => {
                void f.set(
                    { translateX: TRAVEL },
                    { velocity: { translateX: RELEASE_VELOCITY } }
                )
                return { fastMs: springFastMs(-TRAVEL, RELEASE_VELOCITY) }
            }
        },
    },
    {
        // Q1 + stall: a 120 ms main-thread block right after the first frame
        // B1a control: a block inside the first-frame callback. It runs before
        // WebKit commits the new animation, so it delays the first presented
        // frame (start latency); the through-block criterion does not apply
        name: 'follow_release_block',
        signal: 'position',
        totalMs: 1600,
        arm: (_, marker) => {
            const f = a.waapiFollow({ translateX: 0 }, { spring: SPRING })
            f.bind(marker)
            return async () => {
                void f.set(
                    { translateX: TRAVEL },
                    { velocity: { translateX: RELEASE_VELOCITY } }
                )
                await frame()
                block(BLOCK_MS)
                return {
                    fastMs: springFastMs(-TRAVEL, RELEASE_VELOCITY),
                    blockMs: BLOCK_MS,
                    blockAt: 'start',
                }
            }
        },
    },
    {
        // control: the same release on Ani's frame clock, with the same block
        name: 'raf_follow_block',
        signal: 'position',
        totalMs: 1600,
        arm: (_, marker) => {
            const f = a.follow({ translateX: 0 }, { spring: SPRING })
            f.bind(marker)
            return async () => {
                const loop = rafLoop()
                void f.set(
                    { translateX: TRAVEL },
                    { velocity: { translateX: RELEASE_VELOCITY } }
                )
                await frame()
                block(BLOCK_MS)
                await sleep(1400)
                return {
                    fastMs: springFastMs(-TRAVEL, RELEASE_VELOCITY),
                    blockMs: BLOCK_MS,
                    blockAt: 'start',
                    raf: loop.stop(),
                }
            }
        },
    },
    {
        // Q2: layout's explicit WAAPI engine, a flat move on a physical spring
        name: 'layout_waapi',
        signal: 'position',
        totalMs: 1600,
        arm: (_, marker) => {
            marker.style.left = '0px'
            const group = createLayoutGroup({
                engine: 'waapi',
                motion: { type: 'spring', ...SPRING },
            })
            group.add(marker, { layout: 'position' })
            return async () => {
                group.capture()
                marker.style.left = `${TRAVEL}px`
                group.flush()
                const [animation] = marker.getAnimations()
                const effect = animation?.effect as KeyframeEffect | undefined
                const detail = JSON.stringify({
                    keyframes: effect?.getKeyframes(),
                    timing: effect?.getTiming(),
                })
                return { fastMs: springFastMs(-TRAVEL, 0), detail }
            }
        },
    },
    {
        // Q3: waapiFollow on opacity (the marker fades in over the stage)
        name: 'follow_opacity',
        signal: 'luma',
        totalMs: 1600,
        arm: (_, marker) => {
            marker.style.width = '200px'
            const f = a.waapiFollow({ opacity: 0 }, { spring: SPRING })
            f.bind(marker)
            return async () => {
                void f.set({ opacity: 1 })
                // luminance steps clearly above the probe's threshold during
                // the first 60 % of the spring's perceptual duration
                return { fastMs: 0.6 * 1000 * SPRING.duration }
            }
        },
    },
    {
        // Q6 (scripted): a release, a 120 ms block after LEAD_FRAMES rAF
        // callbacks of presented motion (a block inside the first rAF callback runs before
        // WebKit commits the new animation, so nothing would be moving), then
        // a catch handled by the first task after the block (a retarget from
        // the scheduled state, as a finger catching the marker would): the
        // presented path must not hold or step at the catch
        name: 'follow_catch_block',
        signal: 'position',
        totalMs: 1600,
        arm: (_, marker) => {
            const f = a.waapiFollow({ translateX: 0 }, { spring: SPRING })
            f.bind(marker)
            return async () => {
                const t0 = performance.now()
                void f.set(
                    { translateX: TRAVEL },
                    { velocity: { translateX: RELEASE_VELOCITY } }
                )
                for (let i = 0; i < LEAD_FRAMES; i++) await frame()
                block(BLOCK_MS)
                const markMs = performance.now() - t0
                mark()
                void f.set({ translateX: TRAVEL / 4 })
                // judged through the handoff to the catch + 60 ms: the retarget
                // then slows toward its turn, below the probe's threshold
                return {
                    fastMs: markMs + 60,
                    fastAfterMarkMs: 60,
                    blockMs: BLOCK_MS,
                }
            }
        },
    },
    {
        // Q6 baseline: the same release and late block with no catch
        name: 'follow_mark_block',
        signal: 'position',
        totalMs: 1600,
        arm: (_, marker) => {
            const f = a.waapiFollow({ translateX: 0 }, { spring: SPRING })
            f.bind(marker)
            return async () => {
                const t0 = performance.now()
                void f.set(
                    { translateX: TRAVEL },
                    { velocity: { translateX: RELEASE_VELOCITY } }
                )
                for (let i = 0; i < LEAD_FRAMES; i++) await frame()
                block(BLOCK_MS)
                const markMs = performance.now() - t0
                mark()
                return {
                    fastMs: markMs + 400,
                    fastAfterMarkMs: 400,
                    blockMs: BLOCK_MS,
                }
            }
        },
    },
    ...lateBlockScenes(),
    {
        // Q4: transform mixed with a paint property in one effect
        name: 'mixed_paint',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => async () => {
            marker.animate(
                [
                    { transform: 'translateX(0px)', borderRadius: '0px' },
                    {
                        transform: `translateX(${TRAVEL}px)`,
                        borderRadius: '8px',
                    },
                ],
                { duration: LINEAR_MS, easing: 'linear', fill: 'forwards' }
            )
            return { fastMs: LINEAR_MS - 50 }
        },
    },
    {
        // Q4: transform mixed with a layout property in one effect (the
        // marker's right edge widens; the probe reads its left edge)
        name: 'mixed_layout',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => async () => {
            marker.animate(
                [
                    { transform: 'translateX(0px)', width: '16px' },
                    { transform: `translateX(${TRAVEL}px)`, width: '24px' },
                ],
                { duration: LINEAR_MS, easing: 'linear', fill: 'forwards' }
            )
            return { fastMs: LINEAR_MS - 50 }
        },
    },
    ...viewTransitionScenes(),
    // ---- diagnostics: one WAAPI ingredient of the layout realizer at a time
    ...diagnostic('diag_transform_linear', 'transform', 'linear', false, false),
    ...diagnostic('diag_translate_linear', 'translate', 'linear', false, false),
    ...diagnostic(
        'diag_transform_linearfn',
        'transform',
        'curve',
        false,
        false
    ),
    ...diagnostic(
        'diag_translate_linearfn',
        'translate',
        'curve',
        false,
        false
    ),
    ...diagnostic(
        'diag_transform_baked_curve',
        'transform',
        'baked',
        false,
        false
    ),
    ...diagnostic(
        'diag_translate_baked_curve',
        'translate',
        'baked',
        false,
        false
    ),
    ...diagnostic('diag_transform_anchor', 'transform', 'linear', true, false),
    ...diagnostic('diag_transform_paused', 'transform', 'linear', false, true),
    {
        // a `linear()`-eased effect under a 120 ms block after its first frame
        name: 'diag_linearfn_block',
        signal: 'position',
        totalMs: LINEAR_MS,
        arm: (_, marker) => async () => {
            marker.animate(
                [
                    { transform: 'translateX(0px)' },
                    { transform: `translateX(${TRAVEL}px)` },
                ],
                {
                    duration: LINEAR_MS,
                    easing: curveEasing(40),
                    fill: 'forwards',
                }
            )
            await frame()
            block(BLOCK_MS)
            return {
                fastMs: 0.7 * LINEAR_MS,
                blockMs: BLOCK_MS,
                blockAt: 'start',
            }
        },
    },
    {
        // the web view's own rAF cadence while nothing else animates
        name: 'raf_probe',
        signal: 'position',
        totalMs: 1500,
        arm: () => async () => {
            const loop = rafLoop()
            await sleep(1500)
            return { fastMs: 0, raf: loop.stop() }
        },
    },
    ...GATE_SCENES,
]

// ---- page driver ----------------------------------------------------------

async function call<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(
        path,
        body === undefined
            ? {}
            : {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify(body),
              }
    )
    return (await response.json()) as T
}

function freshMarker(stage: HTMLElement): HTMLElement {
    stage.replaceChildren()
    const marker = document.createElement('div')
    marker.style.cssText =
        'position:absolute;left:20px;top:0;width:16px;height:40px;background:#000;will-change:transform'
    stage.append(marker)
    return marker
}

async function main(): Promise<void> {
    // the scenes and the orchestrator's canonical table must name the same set
    const names = SCENES.map((s) => s.name).sort()
    const table = Object.keys(SCENE_SHAPES).sort()
    if (names.join() !== table.join())
        throw new Error(
            `scenes and scene_shapes.ts differ: ${names
                .filter((n) => !table.includes(n))
                .concat(table.filter((n) => !names.includes(n)))
                .join(', ')}`
        )
    const stage = document.getElementById('stage')!
    // the host orders its window in shortly after launch: wait for it (10 s
    // at most; a page still hidden then fails the session at /hello)
    if (document.visibilityState !== 'visible')
        await Promise.race([
            new Promise((resolve) =>
                document.addEventListener('visibilitychange', resolve)
            ),
            sleep(10_000),
        ])
    await call('/hello', {
        userAgent: navigator.userAgent,
        dpr: devicePixelRatio,
        visibility: document.visibilityState,
    })
    for (;;) {
        const job = await call<{
            scene?: string
            run?: number
            side?: string
            cold?: boolean
            done?: boolean
            /** Another page serves the next job: load it (it asks again). */
            load?: string
        }>('/next')
        if (job.load) {
            location.replace(job.load)
            return
        }
        if (job.done || !job.scene) break
        const scene = SCENES.find((s) => s.name === job.scene)
        if (!scene) throw new Error(`unknown scene ${job.scene}`)
        const ids = {
            scene: scene.name,
            run: job.run,
            side: job.side,
            cold: job.cold,
            signal: scene.signal,
            totalMs: scene.totalMs,
        }
        // a build without a function or an option the scene needs (the merge
        // base) says so
        const missing = (scene.requires ?? []).filter(
            (path) => lookup(path) === undefined
        )
        const lacks =
            missing.length > 0
                ? `${missing.join(', ')} not exported by this build`
                : scene.unsupported?.()
        if (lacks !== undefined) {
            await call('/result', {
                ...ids,
                fastMs: 0,
                unavailable: lacks,
            })
            continue
        }
        let start: () => Promise<Partial<SceneReport>>
        try {
            start = scene.arm(stage, freshMarker(stage))
        } catch (error) {
            await call('/result', {
                ...ids,
                fastMs: 0,
                unavailable: `the scene could not be armed: ${message(error)}`,
            })
            continue
        }
        await frame()
        await frame()
        // the orchestrator answers once the capture streams
        await call('/armed', ids)
        await frame()
        instants.block = undefined
        instants.mark = undefined
        const visibilityChanges: [number, string][] = []
        const onVisibility = () =>
            visibilityChanges.push([epoch(), document.visibilityState])
        document.addEventListener('visibilitychange', onVisibility)
        const visibility = document.visibilityState
        const pageMinusWallMs = epoch() - Date.now()
        // the synchronous part of start() is the call that starts the motion
        const startEpoch = epoch()
        const before = performance.now()
        instants.input = before
        let report: Partial<SceneReport>
        let setupMs: number | undefined
        try {
            const started = start()
            setupMs = performance.now() - before
            report = await started
        } catch (error) {
            report = { unavailable: `the scene threw: ${message(error)}` }
        }
        await sleep(scene.awaitsMotion ? 300 : scene.totalMs + 300)
        document.removeEventListener('visibilitychange', onVisibility)
        await call('/result', {
            ...ids,
            fastMs: 0,
            ...(setupMs === undefined ? {} : { setupMs }),
            startEpoch,
            pageMinusWallMs,
            visibility,
            visibilityChanges,
            visibilityEnd: document.visibilityState,
            ...(instants.block ? { blockEpoch: instants.block } : {}),
            ...(instants.mark ? { markEpoch: instants.mark } : {}),
            ...report,
        })
    }
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

main().catch((error: unknown) => {
    void call('/error', {
        message:
            error instanceof Error
                ? `${error.message}\n${error.stack}`
                : String(error),
    })
})
