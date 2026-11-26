/**
 * Track B scenes: run inside the host's web view (Tauri → WKWebView on macOS).
 *
 * The page is a 480 × 80 white stage with one black marker 16 px wide. Each
 * scene moves the marker (or fades it) through one execution path while the
 * orchestrator captures what macOS composites. The page drives itself: it asks
 * the orchestrator for the next job, arms the scene at rest, reports `armed`
 * (the orchestrator answers once the capture streams) and starts at once.
 */
import * as a from '@freestylejs/ani-core'
import {
    createLayoutGroup,
    shareElement,
    viewTransition,
} from '@freestylejs/ani-layout'

/** Marker travel, CSS px. */
const TRAVEL = 400
/** Linear scenes last this long, ms. */
const LINEAR_MS = 1500
/** A spring's "fast" window ends when its speed drops below this, px/s. */
const FAST_SPEED = 60
/** The main-thread block of the stall scenes, ms. */
const BLOCK_MS = 120
const SPRING = { duration: 0.8, bounce: 0 } as const
const RELEASE_VELOCITY = 600

export interface SceneReport {
    readonly scene: string
    /** What the probe reads: the marker's edge, or the strip's luminance. */
    readonly signal: 'position' | 'luma'
    /** Motion window to judge, ms from the first presented update. */
    readonly fastMs: number
    /** How long the scene runs, ms (the capture covers it). */
    readonly totalMs: number
    /** Block window, ms from the start of motion, if the scene blocks. */
    readonly blockMs?: number
    /** rAF timestamps during the scene (only the RAF-driven scenes keep a loop). */
    readonly raf?: readonly number[]
    /**
     * A reference instant, ms from the start of motion (the catch of Q6, or
     * the end of a block), around which the presented path is checked for a
     * step: the orchestrator fits it with a smooth curve.
     */
    readonly markMs?: number
    readonly detail?: string
}

interface Scene {
    readonly name: string
    readonly signal: 'position' | 'luma'
    readonly totalMs: number
    /** Builds the scene at rest; returns the function that starts the motion. */
    arm(
        stage: HTMLElement,
        marker: HTMLElement
    ): () => Promise<Partial<SceneReport>>
}

const frame = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
function block(ms: number): void {
    const end = performance.now() + ms
    while (performance.now() < end) {
        // a busy main thread: no task, no rAF, no style or layout can run
    }
}

/** Time from launch until the spring's speed stays below FAST_SPEED, ms. */
function springFastMs(x0: number, v0: number): number {
    const spring = a.physics.spring(SPRING)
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
    const values: string[] = []
    for (let i = 0; i <= stops; i++)
        values.push(String(Number((1 - (1 - i / stops) ** 3).toFixed(6))))
    return `linear(${values.join(', ')})`
}

/**
 * One diagnostic scene: a two-keyframe move on `transform` or `translate`,
 * linear or `linear()`-eased, optionally carrying `overflow-anchor: none`,
 * optionally started paused and played from the next frame (as the layout
 * realizer does).
 */
function diagnostic(
    name: string,
    property: 'transform' | 'translate',
    easing: 'linear' | 'curve',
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
                const animation = marker.animate([at(0), at(TRAVEL)], {
                    duration: LINEAR_MS,
                    easing: easing === 'linear' ? 'linear' : curveEasing(40),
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
    /** The browser's own transition, retimed on `ready` with `easing`. */
    const raw = (name: string, easing: () => string): Scene => ({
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
 * The stall pair with the block after four frames of motion, so the RAF
 * follower has presented frames before the block and a held frame shows as a
 * gap of the block's length; the native follower keeps presenting through it.
 */
function lateBlockScenes(): Scene[] {
    const scene = (name: string, native: boolean): Scene => ({
        name,
        signal: 'position',
        totalMs: 1600,
        arm: (_, marker) => {
            const f = native
                ? a.waapiFollow({ translateX: 0 }, { spring: SPRING })
                : a.follow({ translateX: 0 }, { spring: SPRING })
            f.bind(marker)
            return async () => {
                const loop = rafLoop()
                const t0 = performance.now()
                void f.set(
                    { translateX: TRAVEL },
                    { velocity: { translateX: RELEASE_VELOCITY } }
                )
                for (let i = 0; i < 4; i++) await frame()
                const markMs = performance.now() - t0
                block(BLOCK_MS)
                await sleep(1300)
                return {
                    fastMs: springFastMs(-TRAVEL, RELEASE_VELOCITY),
                    raf: loop.stop(),
                    detail: JSON.stringify({
                        blockStartMs: markMs,
                        blockMs: BLOCK_MS,
                    }),
                }
            }
        },
    })
    return [
        scene('follow_late_block', true),
        scene('raf_follow_late_block', false),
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
        // Q6 (scripted): a release, a 120 ms block right after its first
        // frame, then a catch handled by the first task after the block (a
        // retarget from the scheduled state, as a finger catching the marker
        // would): the presented path must not step at the catch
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
                await frame()
                block(BLOCK_MS)
                const markMs = performance.now() - t0
                void f.set({ translateX: TRAVEL / 4 })
                // judged through the handoff: the retarget then slows toward
                // its turn, below the probe's threshold by construction
                return { fastMs: markMs + 60, blockMs: BLOCK_MS, markMs }
            }
        },
    },
    {
        // Q6 baseline: the same release and block with no catch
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
                await frame()
                block(BLOCK_MS)
                const markMs = performance.now() - t0
                return { fastMs: markMs + 400, blockMs: BLOCK_MS, markMs }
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
            return { fastMs: 0.7 * LINEAR_MS, blockMs: BLOCK_MS }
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
        'position:absolute;left:20px;top:0;width:16px;height:80px;background:#000;will-change:transform'
    stage.append(marker)
    return marker
}

async function main(): Promise<void> {
    const stage = document.getElementById('stage')!
    await call('/hello', {
        userAgent: navigator.userAgent,
        dpr: devicePixelRatio,
    })
    for (;;) {
        const job = await call<{
            scene?: string
            run?: number
            done?: boolean
        }>('/next')
        if (job.done || !job.scene) break
        const scene = SCENES.find((s) => s.name === job.scene)
        if (!scene) throw new Error(`unknown scene ${job.scene}`)
        const marker = freshMarker(stage)
        const start = scene.arm(stage, marker)
        await frame()
        await frame()
        // the orchestrator answers once the capture streams
        await call('/armed', {
            scene: scene.name,
            run: job.run,
            totalMs: scene.totalMs,
        })
        await frame()
        const report = await start()
        await sleep(scene.totalMs + 300)
        await call('/result', {
            scene: scene.name,
            run: job.run,
            signal: scene.signal,
            totalMs: scene.totalMs,
            fastMs: 0,
            ...report,
        })
    }
}

main().catch((error: unknown) => {
    void call('/error', {
        message:
            error instanceof Error
                ? `${error.message}\n${error.stack}`
                : String(error),
    })
})
