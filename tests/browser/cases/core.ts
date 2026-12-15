import * as a from '@freestylejs/ani-core'
import { defaultClock } from '@freestylejs/ani-core'
import {
    expectEqual,
    frames,
    host,
    nextFrame,
    styleLog,
    waitFor,
} from './assert.ts'

export const pageOptions = {}

export const knownFailures: Record<string, string> = {}

/** The heap and layout-count probes read Chromium's DevTools protocol. */
export const chromiumOnly = ['C1', 'C2']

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
    const timeline = a.rafTimeline(
        a.ani({
            to: { translateX: 100 },
            duration: 0.3,
            timing: a.timing.linear(),
        })
    )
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
                unbinds.push(timeline.bind(element))
                elements.push(element)
            }
            await nextFrame()
            for (const unbind of unbinds) unbind()
            for (const element of elements) element.remove()
        }
    }

    try {
        void timeline.play({ from: { translateX: 0 }, repeat: Infinity })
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
        timeline.dispose()
        stage.remove()
    }
}

const ELEMENTS = 1000
const MEASURED_FRAMES = 60
const LAYOUT_SLACK = 5

/**
 * C2: a group of 1,000 elements whose `onUpdate` listener reads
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
    const group = a.rafGroup(
        a.ani({
            to: { width: 400 },
            duration: 2,
            timing: a.timing.linear(),
        })
    )
    let reads = 0
    let width = 0
    const unbind = group.bind(elements)
    const stopListening = group.onUpdate(() => {
        defaultClock.read(() => {
            for (const element of elements) width += element.offsetWidth
            reads += 1
        })
    })
    try {
        void group.play({ from: { width: 100 }, repeat: Infinity })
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
        group.dispose()
        stage.remove()
    }
}

/** The frame-clock writer's grid for translations: steps per px (C-12.2). */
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
 * C3: a bound `follow` writes a frame only when the rounded value moved
 * (ARCHITECTURE C-12.2, C-12.4): over a long spring tail the style mutations
 * equal the frames whose value moved by a grid step, plus the bind's own
 * write, and the rest state is the target's exact text.
 */
export async function C3(): Promise<string> {
    const element = document.createElement('div')
    document.body.append(element)
    const follower = a.follow(
        { translateX: 0 },
        {
            spring: { duration: 0.4, bounce: 0.2 },
            tolerance: { position: 1e-7, speed: 1e-7 },
        }
    )
    try {
        const { seen, mutations } = await tailWrites(element, (seen) => {
            follower.bind(element)
            follower.onUpdate(({ state }) => seen.push(state.translateX))
            let ended = false
            void follower.set({ translateX: 300 }).then(() => {
                ended = true
            })
            return () => ended
        })
        // the bind wrote the initial value at once
        const writes = 1 + expectedWrites(seen, 0)
        const report = `${seen.length} frames, ${mutations} style writes (expected ${writes})`
        expectEqual(mutations, writes, report)
        if (writes >= seen.length) {
            throw new Error(`no frame of the tail held still: ${report}`)
        }
        expectEqual(element.style.transform, 'translateX(300px)')
        return report
    } finally {
        follower.dispose()
        element.remove()
    }
}

/**
 * C4: the same for a bound `rafTimeline` on the spring timing (C-12.1): its
 * binding takes the frame-clock value path and writes only grid steps.
 */
export async function C4(): Promise<string> {
    const element = document.createElement('div')
    document.body.append(element)
    const timeline = a.rafTimeline(
        a.ani({
            to: { translateX: 300 },
            // a cap above the settle time: the spring ends by its tolerance
            duration: 3,
            timing: a.timing.spring(
                { duration: 0.4, bounce: 0.2 },
                { tolerance: { position: 1e-7, speed: 1e-7 } }
            ),
        })
    )
    try {
        const { seen, mutations } = await tailWrites(element, (seen) => {
            timeline.onUpdate(({ state }) => seen.push(state.translateX))
            let ended = false
            void timeline.play({ from: { translateX: 0 } }).then(() => {
                ended = true
            })
            // bound after play wrote its first value: the bind writes it
            timeline.bind(element)
            return () => ended
        })
        const writes = expectedWrites(seen)
        const report = `${seen.length} frames, ${mutations} style writes (expected ${writes})`
        expectEqual(mutations, writes, report)
        expectEqual(element.style.transform, 'translateX(300px)')
        return report
    } finally {
        timeline.dispose()
        element.remove()
    }
}

/**
 * C5: the `set` calls of one frame make one launch (C-6.2): three targets
 * given between two real frames notify once on that frame, resolve the
 * replaced promises `'interrupted'` in order, and end at the last target.
 */
export async function C5(): Promise<string> {
    const follower = a.follow({ x: 0 }, { spring: { duration: 0.2 } })
    const order: string[] = []
    let notified = 0
    follower.onUpdate(() => {
        notified += 1
    })
    try {
        await nextFrame()
        const runs = [10, 20, 30].map((x, i) =>
            follower.set({ x }).then((result) => {
                order.push(`${i}:${result}`)
            })
        )
        expectEqual(notified, 0, 'no notification before the frame')
        await nextFrame()
        await nextFrame()
        expectEqual(
            notified <= 2,
            true,
            `notifications over two frames: ${notified}`
        )
        await Promise.all(runs)
        expectEqual(order, ['0:interrupted', '1:interrupted', '2:ended'])
        expectEqual(follower.value.x, 30)
        return `${notified} notifications over the first two frames; ${order.join(', ')}`
    } finally {
        follower.dispose()
    }
}
