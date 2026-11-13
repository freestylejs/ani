// P3 3.F (perf W5), ARCHITECTURE §9.5 Retention: mount, unmount and reorder
// churn through one long-lived scope, in Chromium over CDP. No departed
// participant element may stay alive (heap snapshot, detached nodes, by id)
// while the scope lives, after a departure at rest, after its last
// participant leaves, or after dispose(); DOM node and listener counts are
// unchanged across the churn and the heap plateaus. (Whole-page node counts at
// the end points are reported, not gated: modules outside ani, such as
// react-dom's feature-detection element, add or drop single nodes.) ENGINE drives a LayoutGroup directly; REACT drives the
// adapter under StrictMode.
import type { Clock } from '@freestylejs/ani-core'
import { timing } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup, type LayoutGroup } from '@freestylejs/ani-layout'
import {
    LayoutGroup as LayoutGroupView,
    useLayout,
} from '@freestylejs/ani-react/layout'
import { createElement as h, type ReactNode, StrictMode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { RetainedReport } from '../memory_probe'
import { expectEqual, host } from './assert'
import { kib, settleMicrotasks, stage } from './layout_kit'

export const chromiumOnly = ['ENGINE', 'REACT']
export const knownFailures: Record<string, string> = {}

const COLUMNS = 20
const PITCH = 40
const TILE = 30
const FRAME_MS = 1000 / 60

const SOAK_LIVE = 30
const SOAK_CHURN = 10
/** Cycles before the first heap read: JIT, feedback and table growth settle. */
const SOAK_WARM = 1000
const SOAK_CYCLES = 1000
/** Heap plateau: the last reading may not pass the earlier peak by more. */
const HEAP_PLATEAU = 0.05
const SOAK_PREFIX = 'soak-'

/** Detached elements this soak created that are still alive. */
function soakRetained(): Promise<RetainedReport> {
    return host.retained(`id="${SOAK_PREFIX}`, 4)
}

/** §9.5 Retention: no participant element outlives `point`. */
function expectReleased(point: string, report: RetainedReport): void {
    if (report.count === 0) return
    throw new Error(
        `${report.count} departed participant elements still alive ${point}; held by ${report.paths.map((path) => `[${path}]`).join(' ')}`
    )
}

/**
 * §9.5 Retention over one long-lived scope: each cycle captures, mounts ten
 * elements, unmounts the ten oldest, moves one survivor, flushes and runs the
 * (short) animation out. No departed element stays alive while the scope
 * lives, after its last participant leaves, or after dispose(); DOM counters
 * return to baseline and the heap plateaus.
 */
export async function ENGINE(): Promise<string> {
    const root = stage()
    const mc = createManualClock()
    let group: LayoutGroup | null = createLayoutGroup({
        clock: mc.clock,
        motion: { duration: 0.05, timing: timing.linear() },
    })
    const live = new Map<string, () => void>()
    let made = 0
    /** The participant the last cycle moved: in its last animated frame. */
    let moved = ''
    const mount = (scope: LayoutGroup): void => {
        const element = document.createElement('div')
        const id = `${SOAK_PREFIX}${made}`
        element.id = id
        element.style.cssText = `position: absolute; width: ${TILE}px; height: ${TILE}px; left: ${(made % COLUMNS) * PITCH}px; top: ${Math.floor((made % 300) / COLUMNS) * PITCH}px`
        made++
        root.append(element)
        live.set(id, scope.add(element))
        // a mount after the capture takes its B, as the React adapter does
        scope.captureAdded(element)
    }
    const unmount = (id: string): void => {
        live.get(id)!()
        live.delete(id)
        document.getElementById(id)!.remove()
    }
    const cycle = async (scope: LayoutGroup): Promise<void> => {
        scope.capture()
        for (let i = 0; i < SOAK_CHURN; i++) mount(scope)
        const oldest = [...live.keys()].slice(0, SOAK_CHURN)
        for (const id of oldest) unmount(id)
        moved = [...live.keys()][0]!
        document.getElementById(moved)!.style.left = `${(made * 7) % 800}px`
        void scope.flush()
        mc.frames(5, FRAME_MS)
        await settleMicrotasks()
    }
    try {
        const page = await host.domCounters()
        for (let i = 0; i < SOAK_LIVE; i++) mount(group)
        group.capture()
        await group.flush()
        for (let i = 0; i < SOAK_WARM; i++) await cycle(group)
        const base = await host.domCounters()
        const h1 = await host.heapUsed()
        for (let i = 0; i < SOAK_CYCLES; i++) await cycle(group)
        const h2 = await host.heapUsed()
        for (let i = 0; i < SOAK_CYCLES; i++) await cycle(group)
        const after = await host.domCounters()
        const h3 = await host.heapUsed()
        const total = SOAK_WARM + 2 * SOAK_CYCLES
        expectReleased(`after ${total} cycles`, await soakRetained())
        expectEqual(after.nodes, base.nodes, 'DOM nodes across the cycles')
        expectEqual(
            after.jsEventListeners,
            base.jsEventListeners,
            'event listeners across the cycles'
        )
        // a leak grows with every segment; collection timing moves single
        // readings both ways, so the last is held to the highest before it
        const peak = Math.max(h1, h2)
        const growth = (h3 - peak) / peak
        if (growth > HEAP_PLATEAU) {
            throw new Error(
                `heap grew ${(growth * 100).toFixed(2)}% past its earlier peak over the last ${SOAK_CYCLES} cycles (limit ${HEAP_PLATEAU * 100}%): ${kib(h1)} → ${kib(h2)} → ${kib(h3)}`
            )
        }

        // a departure at rest: the participant the last animated frame drew
        // leaves, and no frame follows
        group.capture()
        unmount(moved)
        void group.flush()
        await settleMicrotasks()
        expectReleased('after a departure at rest', await soakRetained())

        // the last participant leaves; the scope stays
        group.capture()
        for (const id of [...live.keys()]) unmount(id)
        void group.flush()
        mc.frames(5, FRAME_MS)
        await settleMicrotasks()
        expectReleased('after the last participant left', await soakRetained())
        const empty = await host.domCounters()

        // a populated group disposed while the application still references
        // it keeps nothing once the application removes the elements
        for (let i = 0; i < SOAK_LIVE; i++) mount(group)
        group.capture()
        await group.flush()
        group.capture()
        moved = [...live.keys()][0]!
        document.getElementById(moved)!.style.left = '820px'
        void group.flush()
        mc.frames(2, FRAME_MS)
        group.dispose()
        for (const id of [...live.keys()]) {
            live.delete(id)
            document.getElementById(id)!.remove()
        }
        await settleMicrotasks()
        expectReleased('after dispose()', await soakRetained())
        group = null

        return [
            `${total} cycles, ${made} elements made`,
            `DOM nodes ${base.nodes} → ${after.nodes}, ${empty.nodes} once empty (page ${page.nodes})`,
            `heap ${kib(h1)} → ${kib(h2)} → ${kib(h3)} (${(growth * 100).toFixed(2)}% past the earlier peak)`,
            'no departed element alive while live, after a departure at rest, after the last left, or after dispose() mid-run',
        ].join('; ')
    } finally {
        group?.dispose()
        root.remove()
    }
}

const REACT_PREFIX = 'rsoak-'
const REACT_LIVE = 30
const REACT_CHURN = 5
const REACT_WARM = 300
const REACT_CYCLES = 300
const REACT_MOTION = { duration: 0.05, timing: timing.linear() }

function SoakItem({ id }: { id: string }): ReactNode {
    const ref = useLayout<HTMLDivElement>()
    return h('div', {
        ref,
        id,
        style: { width: TILE, height: TILE, margin: 5 },
    })
}

function SoakList({
    ids,
    clock,
}: {
    ids: readonly string[]
    clock: Clock
}): ReactNode {
    return h(
        LayoutGroupView,
        { clock, motion: REACT_MOTION },
        h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', width: 800 } },
            ids.map((id) => h(SoakItem, { key: id, id }))
        )
    )
}

/**
 * §9.5 Retention through the React adapter, under StrictMode: each commit
 * unmounts the five oldest items, mounts five, and moves the first survivor
 * to the end (every item after it moves). No unmounted element stays alive
 * while the group lives, after its last item leaves, or after the root
 * unmounts; DOM counters return to baseline and the heap plateaus.
 */
export async function REACT(): Promise<string> {
    const root = stage()
    const mc = createManualClock()
    const reactRoot = createRoot(root)
    let unmounted = false
    let made = 0
    let ids: string[] = []
    const fresh = (count: number): string[] =>
        Array.from({ length: count }, () => `${REACT_PREFIX}${made++}`)
    const render = async (next: readonly string[]): Promise<void> => {
        flushSync(() => {
            reactRoot.render(
                h(StrictMode, null, h(SoakList, { ids: next, clock: mc.clock }))
            )
        })
        await settleMicrotasks()
        mc.frames(5, FRAME_MS)
        await settleMicrotasks()
    }
    const cycle = async (): Promise<void> => {
        const kept = ids.slice(REACT_CHURN)
        ids = [...kept.slice(1), kept[0]!, ...fresh(REACT_CHURN)]
        await render(ids)
    }
    const retained = (): Promise<RetainedReport> =>
        host.retained(`id="${REACT_PREFIX}`, 4)
    try {
        const page = await host.domCounters()
        ids = fresh(REACT_LIVE)
        await render(ids)
        for (let i = 0; i < REACT_WARM; i++) await cycle()
        const base = await host.domCounters()
        const h1 = await host.heapUsed()
        for (let i = 0; i < REACT_CYCLES; i++) await cycle()
        const h2 = await host.heapUsed()
        for (let i = 0; i < REACT_CYCLES; i++) await cycle()
        const after = await host.domCounters()
        const h3 = await host.heapUsed()
        const total = REACT_WARM + 2 * REACT_CYCLES
        expectReleased(`after ${total} commits`, await retained())
        expectEqual(after.nodes, base.nodes, 'DOM nodes across the commits')
        const peak = Math.max(h1, h2)
        const growth = (h3 - peak) / peak
        if (growth > HEAP_PLATEAU) {
            throw new Error(
                `heap grew ${(growth * 100).toFixed(2)}% past its earlier peak over the last ${REACT_CYCLES} commits (limit ${HEAP_PLATEAU * 100}%): ${kib(h1)} → ${kib(h2)} → ${kib(h3)}`
            )
        }

        // the last item leaves; the group stays mounted
        await render([])
        expectReleased('after the last item left', await retained())

        reactRoot.unmount()
        unmounted = true
        await settleMicrotasks()
        expectReleased('after the root unmounted', await retained())
        const empty = await host.domCounters()
        return [
            `${total} StrictMode commits, ${made} items made`,
            `DOM nodes ${base.nodes} → ${after.nodes}, ${empty.nodes} after unmount (page ${page.nodes})`,
            `heap ${kib(h1)} → ${kib(h2)} → ${kib(h3)} (${(growth * 100).toFixed(2)}% past the earlier peak)`,
            'no unmounted element alive while mounted, after the last item left, or after the root unmounted',
        ].join('; ')
    } finally {
        if (!unmounted) reactRoot.unmount()
        root.remove()
    }
}
