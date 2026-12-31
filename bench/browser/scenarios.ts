import type { ani, Motion } from '@freestylejs/ani-core'
import type { FrameSample } from './stats.ts'

/**
 * Browser-side benchmark harness and scenarios.
 *
 * These functions never run in Node: `run.ts` serializes them with
 * `page.evaluate`, so each function is self-contained and its body is kept to
 * plain JavaScript (only the exported binding carries types).
 */

/** Shape of the animated state used by every scenario. */
export interface StyleState {
    translateX: number
    opacity: number
}

/** The subset of the ANI module namespace the scenarios use. */
export interface AniRuntime {
    ani: typeof ani
    defaultClock: { read(fn: () => void): void }
}

/** State shared inside the page between scenario setup and teardown. */
export interface BenchHarness {
    stops: Array<() => void>
    build(n: number): HTMLDivElement[]
    /** Where each element starts. */
    from: StyleState
    /** What each does for ever: there in 2 seconds, and again. */
    there(steps?: number): Motion<StyleState>
}

declare global {
    interface Window {
        __ani: AniRuntime
        __bench: BenchHarness
        __perf: { reset(): void; snapshot(): FrameSample }
        __aniReady?: boolean
    }
}

export interface ScenarioArgs {
    n: number
}

export interface ScenarioResult {
    setupMs: number
}

export type ScenarioSetup = (args: ScenarioArgs) => ScenarioResult

export type ScenarioName =
    | 'values'
    | 'shared'
    | 'deep'
    | 'browser'
    | 'thrash'
    | 'list'
    | 'read'

export interface ScenarioDefinition {
    name: ScenarioName
    setup: ScenarioSetup
}

/** Installs the in-page harness (`__bench`) before a scenario runs. */
export const installBench: () => void = () => {
    const build = (n) => {
        const fragment = document.createDocumentFragment()
        const elements = []
        for (let i = 0; i < n; i++) {
            const element = document.createElement('div')
            element.style.position = 'absolute'
            element.style.width = '10px'
            element.style.height = '10px'
            element.style.left = '0'
            element.style.top = `${(i % 64) * 12}px`
            fragment.appendChild(element)
            elements.push(element)
        }
        document.body.appendChild(fragment)
        return elements
    }
    const from = { translateX: 0, opacity: 0.2 }
    const there = (steps = 1) => {
        const { ani } = window.__ani
        const way = ani.curve({ duration: 2 / steps, ease: 'linear' })
        const moves = [ani.set(from)]
        for (let i = 1; i <= steps; i++)
            moves.push(
                ani.to(
                    {
                        translateX: (200 * i) / steps,
                        opacity: 0.2 + (0.8 * i) / steps,
                    },
                    way
                )
            )
        return ani.loop(ani.sequence(moves))
    }
    window.__bench = { stops: [], build, from, there }
}

/** Clears the recorded warm-up samples before the measured window. */
export const resetPerf: () => void = () => {
    window.__perf.reset()
}

/** Returns the samples recorded since the last {@link resetPerf}. */
export const readPerf: () => FrameSample = () => window.__perf.snapshot()

/** Disposes everything the last scenario made. */
export const stopAll: () => void = () => {
    const stops = window.__bench.stops
    window.__bench.stops = []
    for (const stop of stops) stop()
}

/** A value an element. */
export const values: ScenarioSetup = ({ n }) => {
    const { ani } = window.__ani
    const { build, from, there, stops } = window.__bench
    const elements = build(n)
    const startedAt = performance.now()
    const motion = there()
    for (const element of elements) {
        const value = ani.value(from, { engine: ani.frames })
        value.bind(element)
        value.to(motion)
        stops.push(() => value.dispose())
    }
    return { setupMs: performance.now() - startedAt }
}

/** One value that every element shows. */
export const shared: ScenarioSetup = ({ n }) => {
    const { ani } = window.__ani
    const { build, from, there, stops } = window.__bench
    const elements = build(n)
    const startedAt = performance.now()
    const value = ani.value(from, { engine: ani.frames })
    for (const element of elements) value.bind(element)
    value.to(there())
    stops.push(() => value.dispose())
    return { setupMs: performance.now() - startedAt }
}

/** A value an element, over a sequence of 20 steps (the same movement). */
export const deep: ScenarioSetup = ({ n }) => {
    const { ani } = window.__ani
    const { build, from, there, stops } = window.__bench
    const elements = build(n)
    const startedAt = performance.now()
    const motion = there(20)
    for (const element of elements) {
        const value = ani.value(from, { engine: ani.frames })
        value.bind(element)
        value.to(motion)
        stops.push(() => value.dispose())
    }
    return { setupMs: performance.now() - startedAt }
}

/** A value an element, drawn by the browser. */
export const browser: ScenarioSetup = ({ n }) => {
    const { ani } = window.__ani
    const { build, from, there, stops } = window.__bench
    const elements = build(n)
    const startedAt = performance.now()
    const motion = there()
    for (const element of elements) {
        const value = ani.value(from, { engine: ani.browser })
        value.bind(element)
        value.to(motion)
        stops.push(() => value.dispose())
    }
    return { setupMs: performance.now() - startedAt }
}

/** Like `values`, but every update forces a synchronous layout. */
export const thrash: ScenarioSetup = ({ n }) => {
    const { ani } = window.__ani
    const { build, from, there, stops } = window.__bench
    const elements = build(n)
    const startedAt = performance.now()
    const motion = there()
    for (const element of elements) {
        const value = ani.value(from, { engine: ani.frames })
        value.bind(element)
        value.onUpdate(() => {
            // it is written already: reading forces what the read phase avoids
            void element.offsetWidth
        })
        value.to(motion)
        stops.push(() => value.dispose())
    }
    return { setupMs: performance.now() - startedAt }
}

/** One list of all N elements. */
export const list: ScenarioSetup = ({ n }) => {
    const { ani } = window.__ani
    const { build, from, there, stops } = window.__bench
    const elements = build(n)
    const startedAt = performance.now()
    const list = ani.list(from, { count: n, engine: ani.frames })
    list.bind(elements)
    list.to(there())
    stops.push(() => list.dispose())
    return { setupMs: performance.now() - startedAt }
}

/** Like `values`, but every update reads layout in the read phase. */
export const read: ScenarioSetup = ({ n }) => {
    const { ani, defaultClock } = window.__ani
    const { build, from, there, stops } = window.__bench
    const elements = build(n)
    const startedAt = performance.now()
    const motion = there()
    for (const element of elements) {
        const value = ani.value(from, { engine: ani.frames })
        value.bind(element)
        value.onUpdate(() => {
            // queued for the read phase of the next frame, before any write
            defaultClock.read(() => {
                void element.offsetWidth
            })
        })
        value.to(motion)
        stops.push(() => value.dispose())
    }
    return { setupMs: performance.now() - startedAt }
}

/** Every scenario, in report order. */
export const SCENARIOS: readonly ScenarioDefinition[] = [
    { name: 'values', setup: values },
    { name: 'shared', setup: shared },
    { name: 'deep', setup: deep },
    { name: 'browser', setup: browser },
    { name: 'thrash', setup: thrash },
    { name: 'list', setup: list },
    { name: 'read', setup: read },
]
