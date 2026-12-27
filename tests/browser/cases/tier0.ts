// P3 3.A (perf W2 Tier 0, W1): deterministic work gates, run on every PR in
// the production build (`--build production`, the source-define proxy of
// `qualification:*`), Chromium and WebKit. Counts and bytes only, never time,
// so machine load cannot fail them (G4). Each gate is proven by a mutant that
// fails it (.trace/ani_production_grade/p3a_mutants.log).
//
// - N30, N300, N2000: one commit reads exactly the required-work floor of
//   ARCHITECTURE §4.1/§4.3 (`auditFloor`, the bench's G9.floor: N rects and N
//   offset pairs in the capture, the same in the flush, the computed values of
//   the active poses, one pose write each, no other layout read), `stats`
//   counts exactly what the DOM saw, and every steady frame reads nothing and
//   writes only declarations whose value changes. N2000 is past `maxNodes`: the
//   whole change snaps after reading 4N (§9.1).
// - REACT_COMMIT: a React layout commit costs at most two style recalculations
//   and two layouts (Chromium CDP counters).
// - ALLOC_300: sampled bytes per commit and per moving frame at 300 movers stay
//   within the ratchet budget measured by 3.F (Chromium).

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
import { createElement as h, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { auditFloor } from '../../../bench/layout/gates'
import { snapsReferenceBox } from '../../../packages/layout/src/feature'
import { expectEqual, host, nextFrame } from './assert'
import {
    kib,
    MoverGrid,
    type MoverGridShape,
    settleMicrotasks,
} from './layout_kit'

const CASES = ['N30', 'N300', 'N2000', 'REACT_COMMIT', 'ALLOC_300']
export const productionOnly = CASES
export const chromiumOnly = ['REACT_COMMIT', 'ALLOC_300']
export const pageOptions = {
    // 2 000 visible movers: 64 columns × 32 rows of 40 px
    N2000: { viewport: { width: 2560, height: 1440 } },
}
export const knownFailures: Record<string, string> = {}

const FRAME_MS = 1000 / 60
/** Steady frames checked after a commit (the 0.3 s linear tracks end inside them). */
const STEADY_FRAMES = 24
/** The layout default (§9.1). */
const MAX_NODES = 300

/**
 * Ratchet (3.F → 3.A): sampled bytes at 300 movers, production, Chromium. 3.F
 * measured 1 583–1 604 KiB per commit and 286.6–287.4 KiB per moving frame
 * (2026-11-14); each budget is that plus 10 % for sampling and V8-version
 * noise. Lower a budget when a change allocates less; raise it only with an
 * owner-approved changeset line.
 */
const ALLOC_COMMIT_BUDGET = 1765 * 1024
const ALLOC_FRAME_BUDGET = 316 * 1024
const SAMPLING_INTERVAL = 256
const ALLOC_FRAMES = 120

/** DOM work one phase did, counted at the DOM API, independently of the engine. */
interface Work {
    rects: number
    /** offsetWidth and offsetHeight reads, each counted. */
    offsetSizes: number
    /** getComputedStyle and computedStyleMap calls. */
    styleReads: number
    /** Any other layout read: offset position/parent, scroll, client boxes. */
    otherReads: number
    /** setProperty and removeProperty calls. */
    writes: number
    /** Writes that changed the declaration's serialized value. */
    changed: number
    /** `translate` writes: one per pose written (the floor's pose writes). */
    translateWrites: number
    /** `scale` writes: a pose is one `translate` and one `scale` declaration. */
    scaleWrites: number
}

const emptyWork = (): Work => ({
    rects: 0,
    offsetSizes: 0,
    styleReads: 0,
    otherReads: 0,
    writes: 0,
    changed: 0,
    translateWrites: 0,
    scaleWrites: 0,
})

const OTHER_HTML_READS = ['offsetLeft', 'offsetTop', 'offsetParent'] as const
const OTHER_ELEMENT_READS = [
    'scrollTop',
    'scrollLeft',
    'clientTop',
    'clientLeft',
    'clientWidth',
    'clientHeight',
    'scrollWidth',
    'scrollHeight',
] as const

/**
 * Patches the DOM read and write entry points (as the bench's floor audit
 * does) and books every call to the phase that is open. A closed phase books
 * nothing, so the test's own DOM work is never counted.
 */
class DomWork {
    private readonly books = new Map<string, Work>()
    private open: Work | null = null
    private readonly restore: (() => void)[] = []

    start(): this {
        const book = (field: keyof Work) => {
            if (this.open) this.open[field] += 1
        }
        this.wrapMethod(Element.prototype, 'getBoundingClientRect', () =>
            book('rects')
        )
        this.wrapMethod(Element.prototype, 'getClientRects', () =>
            book('otherReads')
        )
        this.wrapMethod(Element.prototype, 'computedStyleMap', () =>
            book('styleReads')
        )
        this.wrapMethod(window, 'getComputedStyle', () => book('styleReads'))
        for (const name of ['offsetWidth', 'offsetHeight'] as const)
            this.wrapGetter(HTMLElement.prototype, name, () =>
                book('offsetSizes')
            )
        for (const name of OTHER_HTML_READS)
            this.wrapGetter(HTMLElement.prototype, name, () =>
                book('otherReads')
            )
        for (const name of OTHER_ELEMENT_READS)
            this.wrapGetter(Element.prototype, name, () => book('otherReads'))
        const declarations = CSSStyleDeclaration.prototype
        const setProperty = declarations.setProperty
        const removeProperty = declarations.removeProperty
        const write = (
            style: CSSStyleDeclaration,
            property: string,
            apply: () => void
        ) => {
            const before = style.getPropertyValue(property)
            apply()
            if (!this.open) return
            this.open.writes += 1
            if (style.getPropertyValue(property) !== before)
                this.open.changed += 1
            if (property === 'translate') this.open.translateWrites += 1
            else if (property === 'scale') this.open.scaleWrites += 1
        }
        declarations.setProperty = function (
            this: CSSStyleDeclaration,
            property: string,
            value: string | null,
            priority?: string
        ): void {
            write(this, property, () =>
                setProperty.call(this, property, value, priority)
            )
        }
        declarations.removeProperty = function (
            this: CSSStyleDeclaration,
            property: string
        ): string {
            let removed = ''
            write(this, property, () => {
                removed = removeProperty.call(this, property)
            })
            return removed
        }
        this.restore.push(() => {
            declarations.setProperty = setProperty
            declarations.removeProperty = removeProperty
        })
        return this
    }

    /** Opens the phase `name` (a fresh book); `null` closes the open one. */
    phase(name: string | null): void {
        if (name === null) {
            this.open = null
            return
        }
        const work = emptyWork()
        this.books.set(name, work)
        this.open = work
    }

    get(name: string): Work {
        return this.books.get(name) ?? emptyWork()
    }

    stop(): void {
        this.open = null
        for (const undo of this.restore.splice(0).reverse()) undo()
    }

    private wrapMethod<T extends object>(
        target: T,
        name: string,
        count: () => void
    ): void {
        const holder = target as Record<string, unknown>
        const original = holder[name] as
            | ((...args: unknown[]) => unknown)
            | undefined
        if (typeof original !== 'function') return
        holder[name] = function (this: unknown, ...args: unknown[]) {
            count()
            return original.apply(this, args)
        }
        this.restore.push(() => {
            holder[name] = original
        })
    }

    private wrapGetter(target: object, name: string, count: () => void): void {
        const descriptor = Object.getOwnPropertyDescriptor(target, name)
        if (!descriptor?.get) throw new Error(`no ${name} getter to instrument`)
        const get = descriptor.get
        Object.defineProperty(target, name, {
            ...descriptor,
            get() {
                count()
                return get.call(this)
            },
        })
        this.restore.push(() => Object.defineProperty(target, name, descriptor))
    }
}

function sizedRoot(shape: MoverGridShape): HTMLElement {
    document.body.style.margin = '0'
    const rows = Math.ceil(shape.count / shape.columns)
    const root = document.createElement('div')
    root.style.cssText = `position: relative; width: ${shape.columns * shape.pitch}px; height: ${rows * shape.pitch}px;`
    document.body.append(root)
    return root
}

function describeWork(work: Work): string {
    return `${work.rects} rects, ${work.offsetSizes / 2} offset pairs, ${work.styleReads} computed, ${work.otherReads} other, ${work.writes} writes (${work.changed} changed)`
}

/**
 * One commit of `shape.count` movers after a warm-up run (the §11.4 S2 anchoring
 * probe runs once per document, at the first flush that may write a pose),
 * then its steady frames.
 */
async function commitGate(shape: MoverGridShape): Promise<string> {
    const root = sizedRoot(shape)
    const mc = createManualClock()
    const group = createLayoutGroup({
        clock: mc.clock,
        transition: ani.curve({ duration: 0.3, ease: 'linear' }),
    })
    const work = new DomWork()
    try {
        const grid = new MoverGrid(root, group, shape)
        group.capture()
        await group.flush()
        void grid.commit(true)
        mc.frames(STEADY_FRAMES, FRAME_MS)
        await settleMicrotasks()

        const before = group.stats
        work.start()
        work.phase('capture')
        group.capture()
        work.phase(null)
        grid.place(false)
        work.phase('flush')
        void group.flush()
        work.phase(null)
        const after = group.stats
        const frames: Work[] = []
        for (let k = 0; k < STEADY_FRAMES; k++) {
            work.phase(`frame ${k}`)
            mc.frame(FRAME_MS)
            frames.push(work.get(`frame ${k}`))
        }
        work.stop()
        await settleMicrotasks()

        const capture = work.get('capture')
        const flush = work.get('flush')
        const movers = after.lastMovers
        const capped = movers > MAX_NODES
        const audit = auditFloor({
            participants: shape.count,
            poses: capped ? 0 : movers,
            typedOM: snapsReferenceBox(document),
            captureRects: capture.rects,
            captureOffsets: capture.offsetSizes / 2,
            flushRects: flush.rects,
            flushOffsets: flush.offsetSizes / 2,
            styleReads: capture.styleReads + flush.styleReads,
            poseWrites: flush.translateWrites,
            extraReads: capture.otherReads + flush.otherReads,
        })
        if (!audit.pass) {
            throw new Error(
                `commit is off the required-work floor: ${audit.mismatches.join('; ')} (${audit.summary})`
            )
        }
        expectEqual(
            flush.scaleWrites,
            flush.translateWrites,
            'scale declarations per translate (one pose is both)'
        )
        // the engine's own counters agree with the DOM
        expectEqual(
            after.rects - before.rects,
            capture.rects + flush.rects,
            'stats.rects against the DOM'
        )
        expectEqual(
            after.offsets - before.offsets,
            (capture.offsetSizes + flush.offsetSizes) / 2,
            'stats.offsets against the DOM'
        )
        expectEqual(
            after.styles - before.styles,
            capture.styleReads + flush.styleReads,
            'stats.styles against the DOM'
        )
        expectEqual(
            after.reads - before.reads,
            capture.rects +
                flush.rects +
                (capture.offsetSizes + flush.offsetSizes) / 2 +
                capture.styleReads +
                flush.styleReads,
            'stats.reads against the DOM'
        )
        // steady frames: no read; every write changes its declaration
        let frameWrites = 0
        frames.forEach((frame, k) => {
            const reads =
                frame.rects +
                frame.offsetSizes +
                frame.styleReads +
                frame.otherReads
            if (reads !== 0) {
                throw new Error(
                    `steady frame ${k} read the layout: ${describeWork(frame)}`
                )
            }
            if (frame.writes !== frame.changed) {
                throw new Error(
                    `steady frame ${k} wrote ${frame.writes - frame.changed} unchanged declarations: ${describeWork(frame)}`
                )
            }
            frameWrites += frame.writes
        })
        if (!capped && frameWrites === 0) {
            throw new Error(
                'no steady frame wrote a pose: the scene did not animate'
            )
        }
        if (capped) expectEqual(frameWrites, 0, 'writes after a capped flush')
        return [
            `${shape.count} participants, ${movers} movers${capped ? ` (> maxNodes ${MAX_NODES}: snapped)` : ''}`,
            `capture ${describeWork(capture)}`,
            `flush ${describeWork(flush)}`,
            `${STEADY_FRAMES} steady frames: 0 reads, ${frameWrites} writes, all changing`,
        ].join('; ')
    } finally {
        work.stop()
        group.dispose()
        root.remove()
    }
}

export const N30 = () =>
    commitGate({ count: 30, columns: 10, pitch: 40, tile: 30 })
export const N300 = () =>
    commitGate({ count: 300, columns: 20, pitch: 40, tile: 30 })
export const N2000 = () =>
    commitGate({ count: 2000, columns: 64, pitch: 40, tile: 30 })

const REACT_ITEMS = 30
/**
 * A commit's forced style and layout (the flush reads after the DOM change)
 * and the frame that paints it.
 */
const RENDERING_BUDGET = 2

function ReactItem({ id }: { id: string }): ReactNode {
    const ref = useLayout<HTMLDivElement>()
    return h('div', { ref, id, style: { width: 30, height: 30, margin: 5 } })
}

function ReactList({
    ids,
    clock,
}: {
    ids: readonly string[]
    clock: Clock
}): ReactNode {
    return h(
        LayoutGroupView,
        { clock },
        h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', width: 400 } },
            ids.map((id) => h(ReactItem, { key: id, id }))
        )
    )
}

/** A reorder commit through the React adapter: ≤ 2 recalcs and ≤ 2 layouts. */
export async function REACT_COMMIT(): Promise<string> {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const mc = createManualClock()
    const ids = Array.from({ length: REACT_ITEMS }, (_, i) => `t0-${i}`)
    const render = (order: readonly string[]) =>
        flushSync(() => {
            root.render(h(ReactList, { ids: order, clock: mc.clock }))
        })
    try {
        render(ids)
        await settleMicrotasks()
        // warm-up reorder, run out
        render([...ids].reverse())
        await settleMicrotasks()
        mc.frames(40, FRAME_MS)
        await settleMicrotasks()
        await nextFrame()
        await nextFrame()
        const before = await host.renderingCounts()
        render(ids)
        await settleMicrotasks()
        // the frame that paints the commit belongs to its cost
        await nextFrame()
        await nextFrame()
        const after = await host.renderingCounts()
        const layouts = after.layouts - before.layouts
        const recalcs = after.recalcs - before.recalcs
        if (layouts > RENDERING_BUDGET || recalcs > RENDERING_BUDGET) {
            throw new Error(
                `a React layout commit ran ${layouts} layouts and ${recalcs} style recalculations (budget ${RENDERING_BUDGET} each)`
            )
        }
        return `${REACT_ITEMS} items reordered: ${layouts} layouts, ${recalcs} style recalculations (budget ${RENDERING_BUDGET} each)`
    } finally {
        root.unmount()
        container.remove()
    }
}

/**
 * Sampled allocation of a 300-mover commit and of its moving frames (linear
 * 2.2 s on the manual clock, so every measured frame moves), after a JIT
 * warm-up; within the 3.F ratchet budgets.
 */
export async function ALLOC_300(): Promise<string> {
    const shape = { count: 300, columns: 20, pitch: 40, tile: 30 }
    const root = sizedRoot(shape)
    const mc = createManualClock()
    const group: LayoutGroup = createLayoutGroup({
        clock: mc.clock,
        transition: ani.curve({ duration: 2.2, ease: 'linear' }),
    })
    try {
        const grid = new MoverGrid(root, group, shape)
        group.capture()
        await group.flush()
        for (const reversed of [true, false]) {
            void grid.commit(reversed)
            mc.frames(140, FRAME_MS)
            await settleMicrotasks()
        }
        await host.allocationStart(SAMPLING_INTERVAL)
        void grid.commit(true)
        const commit = await host.allocationStop()
        expectEqual(group.stats.lastMovers, shape.count, 'movers')
        await host.allocationStart(SAMPLING_INTERVAL)
        for (let k = 0; k < ALLOC_FRAMES; k++) mc.frame(FRAME_MS)
        const frames = await host.allocationStop()
        expectEqual(
            group.stats.tracks > 0,
            true,
            `still moving at frame ${ALLOC_FRAMES}`
        )
        const perFrame = frames.bytes / ALLOC_FRAMES
        const top = (report: typeof frames) =>
            report.top
                .slice(0, 4)
                .map((t) => `${t.site} ${kib(t.bytes)}`)
                .join(', ')
        const line = `commit ${kib(commit.bytes)} (budget ${kib(ALLOC_COMMIT_BUDGET)}), frame ${kib(perFrame)} (budget ${kib(ALLOC_FRAME_BUDGET)})`
        if (
            commit.bytes > ALLOC_COMMIT_BUDGET ||
            perFrame > ALLOC_FRAME_BUDGET
        ) {
            throw new Error(
                `allocation over its ratchet budget: ${line}; commit top: ${top(commit)}; frame top: ${top(frames)}`
            )
        }
        return `${line}; frame top: ${top(frames)}`
    } finally {
        group.dispose()
        root.remove()
    }
}
