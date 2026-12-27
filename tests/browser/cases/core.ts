import { ani, defaultClock } from '@freestylejs/ani-core'
import {
    expectEqual,
    frames,
    host,
    nextFrame,
    styleLog,
    waitFor,
} from './assert.ts'

export const pageOptions = { C6: { reducedMotion: 'reduce' } }

export const knownFailures: Record<string, string> = {}

/** The heap and layout-count probes read Chromium's DevTools protocol. */
export const chromiumOnly = ['C1', 'C2']

const linear = (duration: number) => ani.curve({ duration, ease: 'linear' })

const CYCLES = 10_000
const BATCH = 100
// The heap of a fresh page grows once during its first ~2,000 cycles (JIT
// feedback, first-use caches) and is flat afterwards, so the per-cycle baseline
// h1 is taken once that has happened. A leak keeps growing past it.
const WARM_UP_CYCLES = 2000
const CYCLE_TOLERANCE = 0.05
// Absolute bound on that one-time cost, so it cannot grow unnoticed (a
// percentage of a ~1 MB page is not meaningful).
const FRESH_LIMIT_BYTES = 512 * 1024

function megabytes(bytes: number): string {
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function percent(from: number, to: number): string {
    return `${(((to - from) / from) * 100).toFixed(2)}%`
}

/**
 * C1: memory gate, three measurements (each after two forced GCs):
 * h0 on the fresh page, h1 after 2,000 warm-up cycles, h2 after 10,000 more.
 * h2 must be within 5% of h1 (no growth per bind / unbind cycle) and at most
 * 512 KiB above h0.
 */
export async function C1(): Promise<string> {
    const h0 = await host.heapUsed()
    const value = ani.value({ translateX: 0 })
    const stage = document.createElement('div')
    document.body.append(stage)

    // One batch per frame: create, bind, let a frame write them, unbind, remove.
    const cycles = async (count: number): Promise<void> => {
        for (let done = 0; done < count; done += BATCH) {
            const elements: HTMLElement[] = []
            const unbinds: Array<() => void> = []
            for (let i = 0; i < BATCH; i++) {
                const element = document.createElement('div')
                stage.append(element)
                unbinds.push(value.bind(element))
                elements.push(element)
            }
            await nextFrame()
            for (const unbind of unbinds) unbind()
            for (const element of elements) element.remove()
        }
    }

    try {
        value.to(
            ani.loop(
                ani.sequence([
                    ani.set({ translateX: 0 }),
                    ani.to({ translateX: 100 }, linear(0.3)),
                ])
            )
        )
        await frames(2)
        await cycles(WARM_UP_CYCLES)

        await frames(2)
        const h1 = await host.heapUsed()
        await cycles(CYCLES)
        await frames(2)
        const h2 = await host.heapUsed()

        const report =
            `h0 ${megabytes(h0)} (${h0} B), h1 ${megabytes(h1)} (${h1} B), ` +
            `h2 ${megabytes(h2)} (${h2} B); h2 vs h1 ${percent(h1, h2)} ` +
            `(limit 5%), h2 - h0 ${h2 - h0} B (limit ${FRESH_LIMIT_BYTES} B)`
        if (h2 > h1 * (1 + CYCLE_TOLERANCE)) {
            throw new Error(`heap grew more than 5% over the cycles: ${report}`)
        }
        if (h2 - h0 > FRESH_LIMIT_BYTES) {
            throw new Error(
                `heap grew more than 512 KiB since the fresh page: ${report}`
            )
        }
        return report
    } finally {
        value.dispose()
        stage.remove()
    }
}

const ELEMENTS = 1000
const MEASURED_FRAMES = 60
const LAYOUT_SLACK = 5

/**
 * C2: a list of 1,000 elements whose `onUpdate` listener reads
 * `offsetWidth` through `clock.read` runs at most one layout per frame,
 * while its width animation dirties layout every frame.
 */
export async function C2(): Promise<string> {
    const stage = document.createElement('div')
    document.body.append(stage)
    const elements = Array.from({ length: ELEMENTS }, () => {
        const element = document.createElement('div')
        element.style.height = '1px'
        stage.append(element)
        return element
    })
    const list = ani.list({ width: 100 }, { count: ELEMENTS })
    let reads = 0
    let width = 0
    const unbind = list.bind(elements)
    const stopListening = list.onUpdate(() => {
        defaultClock.read(() => {
            for (const element of elements) width += element.offsetWidth
            reads += 1
        })
    })
    try {
        list.to(
            ani.loop(
                ani.sequence([
                    ani.set({ width: 100 }),
                    ani.to({ width: 400 }, linear(2)),
                ])
            )
        )
        await frames(5)

        const readsBefore = reads
        const layoutsBefore = await host.layoutCount()
        await frames(MEASURED_FRAMES)
        const layouts = (await host.layoutCount()) - layoutsBefore
        const measuredReads = reads - readsBefore

        const report = `${layouts} layouts over ${MEASURED_FRAMES} frames, ${measuredReads} read callbacks`
        expectEqual(measuredReads >= MEASURED_FRAMES - 1, true, report)
        if (width <= 0) throw new Error('offsetWidth was never read')
        if (layouts > MEASURED_FRAMES + LAYOUT_SLACK) {
            throw new Error(`more than one layout per frame: ${report}`)
        }
        return report
    } finally {
        stopListening()
        unbind()
        list.dispose()
        stage.remove()
    }
}

/** The frame-clock writer's grid for translations: steps per px (C-7.1). */
const PX_STEPS = 1e3

/**
 * The frames a binding must write: those whose rounded value differs from the
 * one it last wrote (`written`, if it wrote before the first). The values are
 * what the listeners of each frame saw.
 */
function expectedWrites(
    values: readonly number[],
    written = Number.NaN
): number {
    let writes = 0
    let last = written
    for (const value of values) {
        const rounded = Math.round(value * PX_STEPS) / PX_STEPS
        if (rounded !== last) writes += 1
        last = rounded
    }
    return writes
}

/**
 * Binds one element and records, per notification, the value the listeners
 * saw and every `style` mutation; resolves once `done()` and two quiet frames
 * have passed.
 */
async function tailWrites(
    element: HTMLElement,
    start: (seen: number[]) => () => boolean
): Promise<{ seen: number[]; mutations: number }> {
    const log = styleLog([element])
    const seen: number[] = []
    try {
        const done = start(seen)
        await waitFor(done, 4000, 'the motion settled')
        await frames(2)
        return { seen, mutations: log.entries.length }
    } finally {
        log.stop()
    }
}

/**
 * C3: an element is written only in a frame whose rounded value moved
 * (ARCHITECTURE C-7.1, C-6.3): over the long tail of a spring and of an
 * easing the style mutations are the frames whose value moved by a grid step,
 * plus the first write, and the rest state is the goal's exact text.
 */
export async function C3(): Promise<string> {
    const reports: string[] = []
    for (const [name, way] of [
        ['spring', ani.spring({ duration: 0.4, bounce: 0.2 })],
        ['curve', ani.curve({ duration: 1.5, ease: (p) => 1 - (1 - p) ** 8 })],
    ] as const) {
        const element = document.createElement('div')
        document.body.append(element)
        const value = ani.value(
            { translateX: 0 },
            { tolerance: { position: 1e-7, speed: 1e-7 } }
        )
        try {
            const { seen, mutations } = await tailWrites(element, (seen) => {
                value.bind(element)
                value.onUpdate(({ value: { translateX } }) =>
                    seen.push(translateX)
                )
                const line = value.to({ translateX: 300 }, way)
                return () => line.status === 'ENDED'
            })
            // it was shown at once
            const writes = 1 + expectedWrites(seen, 0)
            const report = `${name}: ${seen.length} frames, ${mutations} style writes (expected ${writes})`
            expectEqual(mutations, writes, report)
            if (writes >= seen.length)
                throw new Error(`no frame of the tail held still: ${report}`)
            expectEqual(element.style.transform, 'translateX(300px)')
            reports.push(report)
        } finally {
            value.dispose()
            element.remove()
        }
    }
    return reports.join('; ')
}

/**
 * C4: what is said between two frames is one movement: of three goals given in
 * a task, each tells the listeners once as it is given, and the frame after
 * tells them once; the first two end `'interrupted'`, in order, and the last is
 * where it goes.
 */
export async function C4(): Promise<string> {
    const value = ani.value({ x: 0 }, { transition: linear(0.2) })
    const order: string[] = []
    let told = 0
    value.onUpdate(() => {
        told += 1
    })
    try {
        await nextFrame()
        const runs = [10, 20, 30].map((x, i) =>
            value.to({ x }).finished.then((result) => {
                order.push(`${i}:${result}`)
            })
        )
        expectEqual(told, 3, 'told once a goal')
        await frames(2)
        expectEqual(told <= 5, true, `told once a frame: ${told}`)
        await Promise.all(runs)
        expectEqual(order, ['0:interrupted', '1:interrupted', '2:ended'])
        expectEqual(value.value.x, 30)
        return `told ${told} times; ${order.join(', ')}`
    } finally {
        value.dispose()
    }
}

/**
 * C5: the browser draws a passage alone (ARCHITECTURE §6): not one style is
 * written while it runs, and at its end the goal is written and nothing is
 * left running on the element.
 */
export async function C5(): Promise<string> {
    const element = document.createElement('div')
    document.body.append(element)
    const value = ani.value(
        { translateX: 0, opacity: 0 },
        { engine: ani.browser }
    )
    value.bind(element)
    const log = styleLog([element])
    try {
        const line = value.to(
            { translateX: 200, opacity: 1 },
            ani.spring({ duration: 0.4, bounce: 0.3 })
        )
        await frames(6)
        const before = log.entries.length
        const drawn = new Set<string>()
        for (let i = 0; i < 12; i++) {
            await nextFrame()
            drawn.add(getComputedStyle(element).transform)
        }
        expectEqual(line.status, 'PLAYING', 'it is under way')
        expectEqual(log.entries.length - before, 0, 'styles written in flight')
        if (drawn.size < 6)
            throw new Error(`the browser drew ${drawn.size} pictures`)
        expectEqual(await line.finished, 'ended')
        await frames(2)
        expectEqual(element.style.transform, 'translateX(200px)')
        expectEqual(element.style.opacity, '1')
        expectEqual(element.getAnimations().length, 0, 'nothing is left')
        return `${drawn.size} pictures in 12 frames, no style written`
    } finally {
        log.stop()
        value.dispose()
        element.remove()
    }
}

/** C6: a reader who asked for less motion: a value is where it goes at once, in either engine. */
export async function C6(): Promise<void> {
    expectEqual(matchMedia('(prefers-reduced-motion: reduce)').matches, true)
    for (const options of [{}, { engine: ani.browser }]) {
        const element = document.createElement('div')
        document.body.append(element)
        const value = ani.value(
            { translateX: 0 },
            { reducedMotion: 'jump', ...options }
        )
        value.bind(element)
        const line = value.to({ translateX: 90 }, linear(5))
        await frames(2)
        expectEqual(line.status, 'ENDED')
        expectEqual(element.style.transform, 'translateX(90px)')
        expectEqual(element.getAnimations().length, 0)
        value.dispose()
        element.remove()
    }
}
