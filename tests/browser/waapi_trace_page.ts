// Page side of `waapi_trace.ts`: a depth-0 'position' move on a layout
// engine, core keyframes on `transform` (`waapiTimeline`, the core native
// path, proposal A1a), or a `waapiFollow` composition (a flying `transform`
// leg and a `translate` step, core C-11.16), then a 120 ms main-thread block
// while it runs.
import { ani, timing, waapiFollow, waapiTimeline } from '@freestylejs/ani-core'
import { createLayoutGroup } from '@freestylejs/ani-layout'

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))

export async function run(
    engine: 'waapi' | 'raf' | 'core' | 'compose'
): Promise<{
    /** The animation's play state as the block starts. */
    state: string
    blockMs: number
}> {
    document.body.style.margin = '0'
    const element = document.createElement('div')
    element.style.cssText =
        'position: absolute; left: 0; top: 0; width: 60px; height: 60px; background: #335;'
    document.body.append(element)
    if (engine === 'core') return runCore(element)
    if (engine === 'compose') return runCompose(element)
    const group = createLayoutGroup({
        engine,
        motion: { duration: 1, timing: timing.linear() },
    })
    group.add(element, { layout: 'position' })
    await frame()
    group.capture()
    element.style.left = '400px'
    void group.flush()
    // running, and handed to the compositor
    await frame()
    await frame()
    await new Promise((resolve) => setTimeout(resolve, 100))
    const state =
        engine === 'waapi'
            ? element.getAnimations()[0]?.playState
            : element.style.translate === ''
              ? 'idle'
              : 'running'
    const start = performance.now()
    while (performance.now() < start + 120) {
        // the main thread is blocked
    }
    const blockMs = performance.now() - start
    await frame()
    group.dispose()
    return { state: state ?? 'none', blockMs }
}

/** Core keyframes on `transform`, sampled by the WAAPI compiler (C-7.1). */
async function runCore(
    element: HTMLElement
): Promise<{ state: string; blockMs: number }> {
    const line = waapiTimeline(
        ani({
            to: { translateX: 400 },
            duration: 1,
            timing: timing.spring({ duration: 2, bounce: 0 }),
        })
    )
    void line.play(element, { from: { translateX: 0 } })
    await frame()
    await frame()
    await new Promise((resolve) => setTimeout(resolve, 100))
    const state = element.getAnimations()[0]?.playState ?? 'none'
    const start = performance.now()
    while (performance.now() < start + 120) {
        // the main thread is blocked
    }
    const blockMs = performance.now() - start
    await frame()
    line.dispose()
    element.remove()
    return { state, blockMs }
}

/**
 * `retarget: 'compose'` (core C-11.16): a reversal while the launch leg flies
 * adds a step on `translate`; both legs must tick on the compositor through
 * the block. The state is `running` only when both legs are.
 */
async function runCompose(
    element: HTMLElement
): Promise<{ state: string; blockMs: number }> {
    const follower = waapiFollow(
        { translateX: 0 },
        { spring: { duration: 2, bounce: 0 }, retarget: 'compose' }
    )
    follower.bind(element)
    await frame()
    void follower.set({ translateX: 400 })
    await frame()
    await frame()
    await new Promise((resolve) => setTimeout(resolve, 100))
    void follower.set({ translateX: 0 })
    await frame()
    await frame()
    const animations = element.getAnimations()
    const slots = animations
        .map((animation) =>
            Object.keys(
                (animation.effect as KeyframeEffect).getKeyframes()[0] ?? {}
            ).find((key) => key === 'transform' || key === 'translate')
        )
        .sort()
        .join(',')
    const state =
        slots === 'transform,translate' &&
        animations.every((animation) => animation.playState === 'running')
            ? 'running'
            : `legs ${slots}: ${animations.map((a) => a.playState).join(',')}`
    const start = performance.now()
    while (performance.now() < start + 120) {
        // the main thread is blocked
    }
    const blockMs = performance.now() - start
    await frame()
    follower.dispose()
    element.remove()
    return { state, blockMs }
}
