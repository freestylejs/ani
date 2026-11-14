// Page side of the Tier-1 relative A/B gate (3.B, perf W2 Tier 1). One call
// runs one scenario on the real frame clock until it has drawn ≥ `minFrames`
// engine frames (and, where the scenario commits, ≥ `minCommits` commits), with
// a fixed calibration spin before and after. Every commit and every spin runs
// as its own `setTimeout` task, so the host can read its CPU thread time from
// the Chromium trace (`TimerFire`); engine frames are the recorder's (`host.ts`).
// The same module is bundled against the merge-base and the head sources.
import { ani, timing } from '@freestylejs/ani-core'
import {
    createLayoutGroup,
    type LayoutGroup,
    type LayoutReport,
} from '@freestylejs/ani-layout'
import {
    AnimatePresence,
    LayoutGroup as LayoutGroupView,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import { createElement as h, type ReactNode, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { gridShape, type RecordedFrame } from './grid.ts'

export const AB_VIEWPORT = { width: 1280, height: 800 } as const

/** List operations × visible N, ten held drags, presence of 100, a React list. */
export const LIST_OPS = [
    'reverse',
    'remove-first',
    'insert',
    'reorder',
] as const
export const LIST_SIZES = [30, 100, 300] as const
export type ListOp = (typeof LIST_OPS)[number]

export const SCENARIOS: readonly string[] = [
    ...LIST_SIZES.flatMap((n) => LIST_OPS.map((op) => `${op}-${n}`)),
    'held-10',
    'presence-100',
    'react-list-100',
]

/** Fixed work, the same in every process (≈ 20 ms on a desktop core). */
const SPIN_ITERATIONS = 4_000_000

declare global {
    interface Window {
        __ab: AbPage
    }
}

export interface AbOptions {
    readonly scenario: string
    readonly minFrames: number
    readonly minCommits: number
}

export interface TimedTask {
    /** `setTimeout` id (trace `TimerFire`). */
    readonly timer: number
    readonly wallMs: number
}

export interface AbResult {
    readonly scenario: string
    readonly frames: RecordedFrame[]
    readonly commits: TimedTask[]
    readonly calibration: TimedTask[]
    /** Sink of the spin, so it cannot be optimized away. */
    readonly sink: number
}

/** Runs `task` as its own macrotask and times it (wall clock). */
function inTask<T>(
    task: () => T
): Promise<{ timer: number; wallMs: number; value: T }> {
    return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
            const started = performance.now()
            try {
                const value = task()
                resolve({ timer, wallMs: performance.now() - started, value })
            } catch (error) {
                reject(error)
            }
        }, 0)
    })
}

let sink = 0
function spin(): number {
    let x = 1
    for (let i = 0; i < SPIN_ITERATIONS; i++)
        x = (x * 1664525 + 1013904223) % 4294967296
    return x
}

async function calibrate(out: TimedTask[]): Promise<void> {
    const task = await inTask(spin)
    sink ^= task.value
    out.push({ timer: task.timer, wallMs: task.wallMs })
}

function stage(): HTMLElement {
    document.body.style.margin = '0'
    const root = document.createElement('div')
    root.style.cssText = `position: fixed; left: 0; top: 0; width: ${AB_VIEWPORT.width}px; height: ${AB_VIEWPORT.height}px; overflow: hidden; background: #0b0b0f`
    document.body.append(root)
    return root
}

function tileStyle(tile: number, i: number): string {
    return `width: ${tile}px; height: ${tile}px; background: hsl(${(i * 37) % 360} 60% 55%); border-radius: 4px`
}

const MOTION = { duration: 0.2, timing: timing.linear() } as const

/** A scenario: one commit (between capture and flush) and its upkeep after the run. */
interface Scene {
    /** The DOM change of one commit. */
    change(): void
    /** Restores the visible count after the run, outside any capture (N stays steady). */
    after?(): void
    dispose(): void
}

/** A CSS grid of `n` tiles, every one a participant: the browser lays them out. */
function listScene(op: ListOp, n: number, group: LayoutGroup): Scene {
    const root = stage()
    const shape = gridShape(n, AB_VIEWPORT.width, AB_VIEWPORT.height)
    const list = document.createElement('div')
    list.style.cssText = `display: grid; grid-template-columns: repeat(${shape.columns}, ${shape.pitch}px); grid-auto-rows: ${shape.pitch}px`
    root.append(list)
    const removers = new Map<HTMLElement, () => void>()
    let made = 0
    const make = (): HTMLElement => {
        const item = document.createElement('div')
        item.style.cssText = tileStyle(shape.tile, made++)
        return item
    }
    const register = (item: HTMLElement) =>
        removers.set(item, group.add(item, { radius: false }))
    const unregister = (item: HTMLElement) => {
        removers.get(item)?.()
        removers.delete(item)
        item.remove()
    }
    for (let i = 0; i < n; i++) {
        const item = make()
        list.append(item)
        register(item)
    }
    const items = () => [...list.children] as HTMLElement[]
    const scene: Scene = {
        change() {
            const all = items()
            if (op === 'reverse') {
                for (const item of all.reverse()) list.append(item)
            } else if (op === 'remove-first') {
                const first = all[0]
                if (first) unregister(first)
            } else if (op === 'insert') {
                const item = make()
                list.prepend(item)
                register(item)
            } else {
                const middle = all[all.length >> 1]
                if (middle) list.prepend(middle)
            }
        },
        dispose() {
            for (const item of items()) unregister(item)
            root.remove()
        },
    }
    if (op === 'remove-first') {
        // a new last tile: nothing else moves, so no capture is owed
        scene.after = () => {
            const item = make()
            list.append(item)
            register(item)
        }
    } else if (op === 'insert') {
        scene.after = () => {
            const last = items().at(-1)
            if (last) unregister(last)
        }
    }
    return scene
}

/** Untimed frame callbacks for the scenario's own driver (not the engine's). */
function rawFrame(): Promise<number> {
    return new Promise((resolve) => window.__rafRaw(resolve))
}

/** Ten held tiles of a 100-tile grid, each moved every frame, then released. */
async function heldScenario(
    options: AbOptions,
    calibration: TimedTask[]
): Promise<AbResult> {
    const group = createLayoutGroup({ motion: MOTION })
    const root = stage()
    const shape = gridShape(100, AB_VIEWPORT.width, AB_VIEWPORT.height)
    const tiles: HTMLElement[] = []
    const removers: (() => void)[] = []
    for (let i = 0; i < 100; i++) {
        const tile = document.createElement('div')
        tile.style.cssText = `position: absolute; left: ${(i % shape.columns) * shape.pitch}px; top: ${Math.floor(i / shape.columns) * shape.pitch}px; ${tileStyle(shape.tile, i)}`
        root.append(tile)
        tiles.push(tile)
        removers.push(group.add(tile, { radius: false }))
    }
    try {
        group.capture()
        await group.flush()
        await calibrate(calibration)
        window.__frames.frames = []
        window.__frames.on = true
        while (window.__frames.frames.length < options.minFrames) {
            const handles = tiles.slice(0, 10).map((tile) => group.take(tile))
            for (let f = 1; f <= 60; f++) {
                await rawFrame()
                for (const handle of handles) {
                    handle.move({ x: f * 2, y: f })
                }
            }
            await Promise.all(
                handles.map((handle) => handle.release({ x: 600, y: 300 }))
            )
        }
        window.__frames.on = false
        await calibrate(calibration)
        return {
            scenario: options.scenario,
            frames: window.__frames.frames,
            commits: [],
            calibration,
            sink,
        }
    } finally {
        window.__frames.on = false
        for (const remove of removers) remove()
        group.dispose()
        root.remove()
    }
}

/** A React page under `root`; `act` runs a state change synchronously. */
interface ReactScene {
    act(): void
    dispose(): void
}

function presenceScene(): ReactScene {
    const root = stage()
    const shape = gridShape(100, AB_VIEWPORT.width, AB_VIEWPORT.height)
    const exit = ani({
        to: { opacity: 0 },
        duration: 0.2,
        timing: timing.linear(),
    })
    const enter = ani({
        to: { opacity: 1 },
        duration: 0.2,
        timing: timing.linear(),
    })
    function Item({ i }: { i: number }): ReactNode {
        const presence = usePresence({
            present: { opacity: 1 },
            initial: { opacity: 0 },
            enter,
            exit,
        })
        return h('div', {
            ref: presence.ref,
            style: {
                ...presence.style,
                position: 'absolute',
                left: (i % shape.columns) * shape.pitch,
                top: Math.floor(i / shape.columns) * shape.pitch,
                width: shape.tile,
                height: shape.tile,
                background: `hsl(${(i * 37) % 360} 60% 55%)`,
            },
        })
    }
    let toggle: () => void = () => undefined
    function App(): ReactNode {
        const [shown, setShown] = useState(true)
        toggle = () => setShown((s) => !s)
        return h(
            AnimatePresence,
            { initial: false },
            shown
                ? Array.from({ length: 100 }, (_, i) => h(Item, { key: i, i }))
                : null
        )
    }
    const reactRoot = createRoot(root)
    flushSync(() => reactRoot.render(h(App)))
    return {
        act: () => flushSync(toggle),
        dispose() {
            reactRoot.unmount()
            root.remove()
        },
    }
}

function reactListScene(): ReactScene {
    const root = stage()
    const shape = gridShape(100, AB_VIEWPORT.width, AB_VIEWPORT.height)
    function Item({ i }: { i: number }): ReactNode {
        const ref = useLayout<HTMLDivElement>({ radius: false })
        return h('div', {
            ref,
            style: {
                width: shape.tile,
                height: shape.tile,
                background: `hsl(${(i * 37) % 360} 60% 55%)`,
                borderRadius: 4,
            },
        })
    }
    let flip: () => void = () => undefined
    function App(): ReactNode {
        const [reversed, setReversed] = useState(false)
        flip = () => setReversed((r) => !r)
        const order = Array.from({ length: 100 }, (_, i) =>
            reversed ? 99 - i : i
        )
        return h(
            LayoutGroupView,
            { motion: MOTION },
            h(
                'div',
                {
                    style: {
                        display: 'grid',
                        gridTemplateColumns: `repeat(${shape.columns}, ${shape.pitch}px)`,
                        gridAutoRows: shape.pitch,
                    },
                },
                order.map((i) => h(Item, { key: i, i }))
            )
        )
    }
    const reactRoot = createRoot(root)
    flushSync(() => reactRoot.render(h(App)))
    return {
        act: () => flushSync(flip),
        dispose() {
            reactRoot.unmount()
            root.remove()
        },
    }
}

/** Waits until no engine frame was drawn for a few frames (the run is over). */
async function quiet(): Promise<void> {
    let last = -1
    let still = 0
    while (still < 4) {
        await rawFrame()
        const count = window.__frames.calls
        still = count === last ? still + 1 : 0
        last = count
    }
}

async function commitLoop(
    options: AbOptions,
    calibration: TimedTask[],
    commit: () => Promise<{
        timer: number
        wallMs: number
        run: Promise<unknown>
    }>,
    after?: () => void
): Promise<AbResult> {
    await calibrate(calibration)
    const commits: TimedTask[] = []
    window.__frames.frames = []
    window.__frames.on = true
    try {
        while (
            window.__frames.frames.length < options.minFrames ||
            commits.length < options.minCommits
        ) {
            const task = await commit()
            commits.push({ timer: task.timer, wallMs: task.wallMs })
            await task.run
            after?.()
        }
    } finally {
        window.__frames.on = false
    }
    await calibrate(calibration)
    return {
        scenario: options.scenario,
        frames: window.__frames.frames,
        commits,
        calibration,
        sink,
    }
}

async function run(options: AbOptions): Promise<AbResult> {
    const calibration: TimedTask[] = []
    const { scenario } = options
    if (scenario === 'held-10') return heldScenario(options, calibration)
    if (scenario === 'presence-100' || scenario === 'react-list-100') {
        const scene =
            scenario === 'presence-100' ? presenceScene() : reactListScene()
        try {
            // warm-up: two state changes, their runs drawn out
            for (let i = 0; i < 2; i++) {
                scene.act()
                await quiet()
            }
            return await commitLoop(options, calibration, async () => {
                const task = await inTask(() => scene.act())
                return { ...task, run: quiet() }
            })
        } finally {
            scene.dispose()
        }
    }
    const match = /^(reverse|remove-first|insert|reorder)-(\d+)$/.exec(scenario)
    if (!match) throw new Error(`unknown scenario ${scenario}`)
    const op = match[1] as ListOp
    const n = Number(match[2])
    const group = createLayoutGroup({ motion: MOTION })
    const scene = listScene(op, n, group)
    try {
        group.capture()
        await group.flush()
        const once = () =>
            inTask(() => {
                group.capture()
                scene.change()
                return group.flush()
            })
        // warm-up commits, outside the measurement
        for (let i = 0; i < 3; i++) {
            const task = await once()
            await task.value
            scene.after?.()
        }
        return await commitLoop(
            options,
            calibration,
            async () => {
                const task = await once()
                return {
                    timer: task.timer,
                    wallMs: task.wallMs,
                    run: task.value as Promise<LayoutReport>,
                }
            },
            scene.after
        )
    } finally {
        scene.dispose()
        group.dispose()
    }
}

export interface AbPage {
    run(options: AbOptions): Promise<AbResult>
    scenarios: readonly string[]
}

window.__ab = { run, scenarios: SCENARIOS }
