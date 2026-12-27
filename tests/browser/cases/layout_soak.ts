// P3 3.F (perf W5), ARCHITECTURE §9.5 Retention: mount, unmount and reorder
// churn through one long-lived scope, in Chromium over CDP. No departed
// participant element may stay alive (heap snapshot, detached nodes, by id)
// while the scope lives, after a departure at rest, after its last
// participant leaves, or after dispose(); DOM node and listener counts are
// unchanged across the churn and the heap plateaus. At the end points (the
// last participant left, dispose() / the root unmounted) DOM nodes and the
// page's listeners return exactly, and the heap returns within a bound, to
// baselines taken after a warm-up: the scope empty and alive (per-scope state
// such as the development check's scratch element stays until dispose), and
// no scope at all. ENGINE drives a LayoutGroup directly; REACT drives the
// adapter under StrictMode.

import type { Clock } from '@freestylejs/ani-core'
import { ani } from '@freestylejs/ani-core/next'
import { createManualClock } from '@freestylejs/ani-core/testing'
import {
    createLayoutGroup,
    type LayoutGroup,
} from '@freestylejs/ani-layout/next'
import {
    LayoutGroup as LayoutGroupView,
    useLayout,
} from '@freestylejs/ani-react/next/layout'
import { createElement as h, type ReactNode, StrictMode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { DomCounters, RetainedReport } from '../memory_probe'
import { expectEqual, host } from './assert'
import { kib, settleMicrotasks, stage } from './layout_kit'

export const chromiumOnly = ['ENGINE', 'REACT', 'KEY_RESTORE']
/**
 * The soaks are fixed work (SOAK_WARM + SOAK_CYCLES cycles and heap
 * snapshots), so their wall time is the host's: 6.1–6.5 s (ENGINE) and
 * 8.0–10.3 s (REACT) on a CI runner, against the runner's 10 s hang guard.
 */
export const caseTimeouts: Record<string, number> = {
    ENGINE: 30_000,
    REACT: 30_000,
}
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
/** Cycles of the throwaway scope that warms everything before the baseline. */
const BASELINE_WARM = 1000
/**
 * End points against warmed baselines (§9.5): DOM nodes and page listeners
 * return exactly; the heap may exceed its baseline by at most this much.
 * The residue is code and feedback that tiered up during the soak (it falls
 * as the warm-up lengthens: at 1000/300 warm cycles it measured ≤ 212 KiB for
 * the engine and ≤ 304 KiB for React), not state the scope keeps; a retention
 * at an end point of 1 MiB fails (p3f_terminal_mutants.log).
 */
const TERMINAL_HEAP = 512 * 1024
/** Collected readings per {@link reading}. */
const READINGS = 3
/** Re-reads of an end point before it fails. */
const BASELINE_ROUNDS = 4

/** Signed KiB, one decimal. */
function signedKib(bytes: number): string {
    return `${bytes >= 0 ? '+' : ''}${kib(bytes)}`
}

/**
 * Event listeners the page's own code registered and has not removed, from
 * the moment the ledger opens: every `addEventListener` and
 * `removeEventListener` in the page's world, deduplicated as the DOM does.
 * The CDP `jsEventListeners` counter also counts listeners of other worlds
 * (the runner's isolated world moved it by one with no page listener added),
 * so it is reported, and this ledger gates. Targets are held weakly.
 */
interface ListenerLedger {
    readonly count: () => number
    readonly close: () => void
}

function openListenerLedger(): ListenerLedger {
    const proto = EventTarget.prototype
    const add = proto.addEventListener
    const remove = proto.removeEventListener
    const registered = new WeakMap<EventTarget, Set<unknown>>()
    const keys = new WeakMap<object, Map<string, Map<boolean, object>>>()
    let count = 0
    const capture = (options: unknown): boolean =>
        typeof options === 'boolean'
            ? options
            : Boolean((options as { capture?: boolean } | undefined)?.capture)
    /** One key object per (listener, type, capture), as the DOM dedupes. */
    const keyOf = (listener: object, type: string, cap: boolean): object => {
        let byType = keys.get(listener)
        if (!byType) keys.set(listener, (byType = new Map()))
        let byCapture = byType.get(type)
        if (!byCapture) byType.set(type, (byCapture = new Map()))
        let key = byCapture.get(cap)
        if (!key) byCapture.set(cap, (key = {}))
        return key
    }
    proto.addEventListener = function (
        this: EventTarget,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions
    ): void {
        if (listener) {
            const key = keyOf(listener, type, capture(options))
            let set = registered.get(this)
            if (!set) registered.set(this, (set = new Set()))
            if (!set.has(key)) {
                set.add(key)
                count++
            }
        }
        add.call(this, type, listener, options)
    }
    proto.removeEventListener = function (
        this: EventTarget,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | EventListenerOptions
    ): void {
        if (listener) {
            const key = keyOf(listener, type, capture(options))
            if (registered.get(this)?.delete(key)) count--
        }
        remove.call(this, type, listener, options)
    }
    return {
        count: () => count,
        close: () => {
            proto.addEventListener = add
            proto.removeEventListener = remove
        },
    }
}

/** DOM counters and used heap, each the lowest of a few collected readings. */
interface Reading {
    readonly nodes: number
    /** Page-world listeners registered since the ledger opened. */
    readonly listeners: number
    /** CDP `jsEventListeners`, reported only. */
    readonly cdpListeners: number
    readonly heap: number
}

/**
 * Blink frees DOM nodes on its own schedule, so one collected reading can
 * still count garbage (single readings move by whole elements both ways);
 * the lowest of a few, a task apart, is the live set.
 */
async function reading(ledger: ListenerLedger): Promise<Reading> {
    let nodes = Number.POSITIVE_INFINITY
    let cdpListeners = Number.POSITIVE_INFINITY
    let heap = Number.POSITIVE_INFINITY
    for (let i = 0; i < READINGS; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        const counters: DomCounters = await host.domCounters()
        nodes = Math.min(nodes, counters.nodes)
        cdpListeners = Math.min(cdpListeners, counters.jsEventListeners)
        heap = Math.min(heap, await host.heapUsed())
    }
    return { nodes, listeners: ledger.count(), cdpListeners, heap }
}

/**
 * §9.5: an end point returns to the warmed baseline: DOM nodes and event
 * listeners exactly, the heap within `heapBound`. Garbage only delays the
 * return, so the end point is re-read a few times; a retention never returns.
 */
async function expectBaseline(
    ledger: ListenerLedger,
    point: string,
    baseline: Reading,
    heapBound: number
): Promise<Reading> {
    let last = await reading(ledger)
    for (let round = 1; round < BASELINE_ROUNDS; round++) {
        if (
            last.nodes <= baseline.nodes &&
            last.listeners <= baseline.listeners &&
            last.heap - baseline.heap <= heapBound
        )
            break
        last = await reading(ledger)
    }
    const problems: string[] = []
    if (last.nodes !== baseline.nodes)
        problems.push(
            `DOM nodes ${point}: expected ${baseline.nodes}, received ${last.nodes}`
        )
    if (last.listeners !== baseline.listeners)
        problems.push(
            `event listeners ${point}: expected ${baseline.listeners}, received ${last.listeners}`
        )
    if (last.heap - baseline.heap > heapBound)
        problems.push(
            `heap ${point} is ${signedKib(last.heap - baseline.heap)} over the warmed baseline ${kib(baseline.heap)} (bound ${kib(heapBound)})`
        )
    if (problems.length > 0) throw new Error(problems.join('; '))
    return last
}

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
        transition: ani.curve({ duration: 0.05, ease: 'linear' }),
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
    const ledger = openListenerLedger()
    try {
        const page = await host.domCounters()
        // warm everything outside the soaked scope (module state, JIT code,
        // the probe's own allocations) through a throwaway scope's full life,
        // then take the empty baseline the end points must return to
        const warm = createLayoutGroup({
            clock: mc.clock,
            transition: ani.curve({ duration: 0.05, ease: 'linear' }),
        })
        for (let i = 0; i < SOAK_LIVE; i++) mount(warm)
        warm.capture()
        await warm.flush()
        for (let i = 0; i < BASELINE_WARM; i++) await cycle(warm)
        warm.capture()
        for (const id of [...live.keys()]) unmount(id)
        void warm.flush()
        mc.frames(5, FRAME_MS)
        await settleMicrotasks()
        warm.dispose()
        const empty0 = await reading(ledger)
        // the soaked scope's own warm life, then its empty baseline: an empty
        // live scope keeps bounded per-scope state (its grown scratch, the
        // development check's scratch element), released at dispose()
        for (let i = 0; i < SOAK_LIVE; i++) mount(group)
        group.capture()
        await group.flush()
        for (let i = 0; i < BASELINE_WARM; i++) await cycle(group)
        group.capture()
        for (const id of [...live.keys()]) unmount(id)
        void group.flush()
        mc.frames(5, FRAME_MS)
        await settleMicrotasks()
        const live0 = await reading(ledger)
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
        const empty = await expectBaseline(
            ledger,
            'after the last participant left',
            live0,
            TERMINAL_HEAP
        )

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
        const disposed = await expectBaseline(
            ledger,
            'after dispose()',
            empty0,
            TERMINAL_HEAP
        )

        return [
            `${total} cycles, ${made} elements made`,
            `DOM nodes ${base.nodes} → ${after.nodes}, ${empty.nodes} once empty (page ${page.nodes})`,
            `end points: last left ${empty.nodes}/${empty.listeners}/${signedKib(empty.heap - live0.heap)} vs the warmed empty scope ${live0.nodes}/${live0.listeners}/${kib(live0.heap)}; disposed ${disposed.nodes}/${disposed.listeners}/${signedKib(disposed.heap - empty0.heap)} vs no scope ${empty0.nodes}/${empty0.listeners}/${kib(empty0.heap)}`,
            `heap ${kib(h1)} → ${kib(h2)} → ${kib(h3)} (${(growth * 100).toFixed(2)}% past the earlier peak)`,
            'no departed element alive while live, after a departure at rest, after the last left, or after dispose() mid-run',
        ].join('; ')
    } finally {
        ledger.close()
        group?.dispose()
        root.remove()
    }
}

const KEY_PREFIX = 'ksoak-'

/**
 * §9.5 Retention after an idle `layoutKey` restore (FINAL-J-001, 5.A R6): the
 * key-restore bookkeeping owns no participant past its departure while the
 * scope lives, its last departure, or dispose() of a group the application
 * still holds; no frame follows the key change. Each end point runs with the
 * key changed and, as the control, unchanged. The unit tier runs the same
 * public operations with forced collection: tests/release/retention_key.test.ts.
 */
export async function KEY_RESTORE(): Promise<string> {
    const root = stage()
    const mc = createManualClock()
    /** Groups and survivors the application keeps referencing. */
    const held: unknown[] = []
    let made = 0
    const element = (): HTMLElement => {
        const e = document.createElement('div')
        e.id = `${KEY_PREFIX}${made++}`
        e.style.cssText = `position: absolute; width: ${TILE}px; height: ${TILE}px; left: ${(made % COLUMNS) * PITCH}px; top: 0`
        root.append(e)
        return e
    }
    /**
     * The end point's operations. They run in their own frame, so no local
     * of this test still references the departed element when the heap is
     * read (a suspended async frame would hold it).
     */
    const scenario = async (
        point: 'departure' | 'last' | 'dispose',
        changeKey: boolean
    ): Promise<void> => {
        const group = createLayoutGroup({
            clock: mc.clock,
            transition: ani.curve({ duration: 0.05, ease: 'linear' }),
        })
        held.push(group)
        const leaving = element()
        const remove = group.add(leaving, { layoutKey: 0 })
        if (point === 'departure') {
            // a survivor keeps the scope populated (and attached)
            const survivor = element()
            group.add(survivor, { layoutKey: 0 })
            held.push(survivor)
        }
        group.capture()
        await group.flush()
        // idle: the key change, then no frame
        group.set(leaving, { layoutKey: changeKey ? 1 : 0 })
        if (point === 'dispose') group.dispose()
        else {
            group.capture()
            remove()
            void group.flush()
        }
        leaving.remove()
    }
    const run = async (
        point: 'departure' | 'last' | 'dispose',
        changeKey: boolean
    ): Promise<void> => {
        await scenario(point, changeKey)
        await settleMicrotasks()
        expectReleased(
            `after ${point === 'departure' ? 'a departure with the scope live' : point === 'last' ? 'the last departure' : 'dispose() while the group is held'}, ${changeKey ? 'after an idle layoutKey change' : 'key unchanged (control)'}`,
            await host.retained(`id="${KEY_PREFIX}`, 4)
        )
    }
    try {
        for (const point of ['departure', 'last', 'dispose'] as const) {
            await run(point, false)
            await run(point, true)
        }
        expectEqual(held.length > 0, true, 'the application holds its groups')
        return `${made} elements: no departed participant alive after an idle layoutKey change and a departure with the scope live, the last departure, or dispose() of a held group; the unchanged-key controls too`
    } finally {
        for (const group of held)
            if (group && typeof (group as LayoutGroup).dispose === 'function')
                (group as LayoutGroup).dispose()
        root.remove()
    }
}

const REACT_PREFIX = 'rsoak-'
const REACT_LIVE = 30
const REACT_CHURN = 5
const REACT_WARM = 300
const REACT_CYCLES = 300
/** Commits of the throwaway root that warms everything before the baseline. */
const REACT_BASELINE_WARM = 300
const REACT_MOTION = ani.curve({ duration: 0.05, ease: 'linear' })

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
        { clock, transition: REACT_MOTION },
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
    const ledger = openListenerLedger()
    try {
        const page = await host.domCounters()
        // warm the adapter, react-dom and the probe through a throwaway root's
        // full life on its own container, then baseline: the root created and
        // empty, and the group shell rendered with no item
        const warmHost = stage()
        const warmRoot = createRoot(warmHost)
        const renderWarm = async (next: readonly string[]): Promise<void> => {
            flushSync(() => {
                warmRoot.render(
                    h(
                        StrictMode,
                        null,
                        h(SoakList, { ids: next, clock: mc.clock })
                    )
                )
            })
            await settleMicrotasks()
            mc.frames(5, FRAME_MS)
            await settleMicrotasks()
        }
        let warmIds = fresh(REACT_LIVE)
        await renderWarm(warmIds)
        for (let i = 0; i < REACT_BASELINE_WARM; i++) {
            const kept = warmIds.slice(REACT_CHURN)
            warmIds = [...kept.slice(1), kept[0]!, ...fresh(REACT_CHURN)]
            await renderWarm(warmIds)
        }
        await renderWarm([])
        warmRoot.unmount()
        warmHost.remove()
        await settleMicrotasks()
        const empty0 = await reading(ledger)
        // the soaked root's own warm life, then the group shell with no item
        ids = fresh(REACT_LIVE)
        await render(ids)
        for (let i = 0; i < REACT_BASELINE_WARM; i++) await cycle()
        await render([])
        const shell0 = await reading(ledger)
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
        const shell = await expectBaseline(
            ledger,
            'after the last item left',
            shell0,
            TERMINAL_HEAP
        )

        reactRoot.unmount()
        unmounted = true
        await settleMicrotasks()
        expectReleased('after the root unmounted', await retained())
        const empty = await expectBaseline(
            ledger,
            'after the root unmounted',
            empty0,
            TERMINAL_HEAP
        )
        return [
            `${total} StrictMode commits, ${made} items made`,
            `DOM nodes ${base.nodes} → ${after.nodes}, ${empty.nodes} after unmount (page ${page.nodes})`,
            `end points vs the warmed baselines: last left ${shell.nodes}/${shell.listeners}/${signedKib(shell.heap - shell0.heap)} (shell ${shell0.nodes}/${shell0.listeners}), unmounted ${empty.nodes}/${empty.listeners}/${signedKib(empty.heap - empty0.heap)} (empty ${empty0.nodes}/${empty0.listeners})`,
            `heap ${kib(h1)} → ${kib(h2)} → ${kib(h3)} (${(growth * 100).toFixed(2)}% past the earlier peak)`,
            'no unmounted element alive while mounted, after the last item left, or after the root unmounted',
        ].join('; ')
    } finally {
        ledger.close()
        if (!unmounted) reactRoot.unmount()
        root.remove()
    }
}
