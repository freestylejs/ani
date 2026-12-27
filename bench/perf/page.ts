// Page side of the layout performance bench (bench/perf): scenes on the real
// frame clock in a 2560 × 1440 viewport, so every tile is visible (visible = N,
// perf W3). The host (`host.ts`) installs the frame recorder before this module
// loads and reads CPU thread time from a Chromium trace; this module returns
// what the page alone can know: counts, statuses, diagnostics, ids of the
// commit task and of each engine frame, and wall-clock durations (advisory).

import { ani } from '@freestylejs/ani-core/next'
import {
    createLayoutGroup,
    type LayoutDiagnostic,
    type LayoutGroup,
    type LayoutGroupOptions,
    type LayoutReport,
    layoutRuntime,
} from '@freestylejs/ani-layout/next'
import {
    type GridShape,
    gridShape,
    type RecordedFrame,
    VIEWPORT,
} from './grid.ts'

/**
 * `count` absolutely positioned tiles in reading order. A commit moves every
 * tile one slot on (the last to slot 0), so all `count` tiles move, also for
 * an odd count. Slot strings are formatted once.
 */
class Grid {
    readonly tiles: HTMLElement[] = []
    private readonly removers: (() => void)[] = []
    private readonly slots: { left: string; top: string }[]
    private offset = 0

    constructor(
        readonly root: HTMLElement,
        readonly group: LayoutGroup,
        readonly shape: GridShape
    ) {
        this.slots = Array.from({ length: shape.count }, (_, s) => ({
            left: `${(s % shape.columns) * shape.pitch}px`,
            top: `${Math.floor(s / shape.columns) * shape.pitch}px`,
        }))
        for (let i = 0; i < shape.count; i++) {
            const tile = document.createElement('div')
            const slot = this.slots[i]
            tile.style.cssText = `position: absolute; width: ${shape.tile}px; height: ${shape.tile}px; left: ${slot?.left}; top: ${slot?.top}; background: hsl(${(i * 37) % 360} 60% 55%); border-radius: 4px`
            root.append(tile)
            this.tiles.push(tile)
            this.removers.push(group.add(tile, { radius: false }))
        }
    }

    /** Every tile one slot on; no capture, no flush. */
    advance(): void {
        this.offset = (this.offset + 1) % this.shape.count
        const count = this.shape.count
        for (let i = 0; i < count; i++) {
            const slot = this.slots[(i + this.offset) % count]
            const style = this.tiles[i]?.style
            if (!slot || !style) continue
            style.left = slot.left
            style.top = slot.top
        }
    }

    dispose(): void {
        for (const remove of this.removers) remove()
        this.group.dispose()
        this.root.remove()
    }
}

function stage(): HTMLElement {
    document.body.style.margin = '0'
    const root = document.createElement('div')
    root.style.cssText = `position: fixed; left: 0; top: 0; width: ${VIEWPORT.width}px; height: ${VIEWPORT.height}px; overflow: hidden; background: #0b0b0f`
    document.body.append(root)
    return root
}

export interface ScaleOptions {
    readonly n: number
    /** Omitted: the layout default (300). */
    readonly maxNodes?: number
    /** Omitted: the layout default (2 000). */
    readonly maxParticipants?: number
    /** Linear track length, s: long enough for the frames the row samples. */
    readonly duration: number
}

/** The diagnostic stream of one commit, by code. */
export interface DiagnosticSummary {
    readonly count: number
    readonly action: string
    readonly reason: string | null
    readonly movers: number
    readonly maxNodes: number
    readonly participants: number
}

export interface ScaleRow {
    readonly n: number
    readonly shape: GridShape
    readonly status: string
    readonly snapped: number
    readonly lastMovers: number
    readonly reads: {
        readonly rects: number
        readonly offsets: number
        readonly styles: number
        readonly total: number
    }
    readonly diagnostics: Record<string, DiagnosticSummary>
    /** Coded development warnings (development build only). */
    readonly warnings: string[]
    /** The `setTimeout` id of the commit task (Chromium trace: `TimerFire`). */
    readonly commitTimer: number
    readonly commitWallMs: number
    /** The engine's frame callbacks during the run (trace: `FireAnimationFrame`). */
    readonly frames: RecordedFrame[]
    readonly runWallMs: number
}

function summarize(
    events: readonly LayoutDiagnostic[]
): Record<string, DiagnosticSummary> {
    const out: Record<string, DiagnosticSummary> = {}
    for (const event of events) {
        const seen = out[event.code]
        out[event.code] = {
            count: (seen?.count ?? 0) + 1,
            action: event.action,
            reason: event.reason ?? null,
            movers: event.metrics.movers,
            maxNodes: event.metrics.maxNodes,
            participants: event.metrics.participants,
        }
    }
    return out
}

function groupOptions(
    options: ScaleOptions,
    duration: number
): LayoutGroupOptions {
    return {
        transition: ani.curve({ duration, ease: 'linear' }),
        ...(options.maxNodes !== undefined && { maxNodes: options.maxNodes }),
        ...(options.maxParticipants !== undefined && {
            maxParticipants: options.maxParticipants,
        }),
    }
}

function codesOf(messages: readonly string[]): string[] {
    const codes = new Set<string>()
    for (const message of messages) {
        for (const match of message.matchAll(/ANI_[A-Z0-9_]+/g)) {
            codes.add(match[0])
        }
    }
    return [...codes].sort()
}

/** Runs `task` as its own macrotask; resolves with its result and its timer id. */
function inTask<T>(task: () => T): { id: number; result: Promise<T> } {
    let id = 0
    const result = new Promise<T>((resolve, reject) => {
        id = window.setTimeout(() => {
            try {
                resolve(task())
            } catch (error) {
                reject(error)
            }
        }, 0)
    })
    return { id, result }
}

/**
 * One scale row: N tiles, a warm-up commit in a scope of its own (so the
 * measured commit runs optimized code), then the measured commit (capture →
 * every tile one slot on → flush, in one task) and its run on the real frame
 * clock until the report resolves.
 */
async function scaleRow(options: ScaleOptions): Promise<ScaleRow> {
    const shape = gridShape(options.n)

    const warmRoot = stage()
    const warm = new Grid(
        warmRoot,
        createLayoutGroup(groupOptions(options, 0.05)),
        shape
    )
    warm.group.capture()
    await warm.group.flush()
    warm.group.capture()
    warm.advance()
    await warm.group.flush()
    warm.dispose()

    // a coded warning prints once per subject, so the measured scope's warnings
    // are collected from its first capture on (past maxParticipants that one
    // already warns)
    const messages: string[] = []
    // biome-ignore lint/suspicious/noConsole: collect the coded development warnings
    const warn = console.warn
    console.warn = (...args: unknown[]) => {
        messages.push(args.map(String).join(' '))
    }
    const grid = new Grid(
        stage(),
        createLayoutGroup(groupOptions(options, options.duration)),
        shape
    )
    try {
        grid.group.capture()
        await grid.group.flush()
        await new Promise((resolve) => requestAnimationFrame(resolve))

        const events: LayoutDiagnostic[] = []
        const stop = layoutRuntime.onDiagnostic((event) => {
            events.push(event)
        })
        const before = { ...grid.group.stats }
        let commitWallMs = 0
        let report: LayoutReport
        const started = performance.now()
        window.__frames.frames = []
        window.__frames.on = true
        try {
            const commit = inTask(() => {
                const t0 = performance.now()
                grid.group.capture()
                grid.advance()
                const run = grid.group.flush()
                commitWallMs = performance.now() - t0
                return run
            })
            report = await await commit.result
            const after = grid.group.stats
            const runWallMs = performance.now() - started
            window.__frames.on = false
            return {
                n: options.n,
                shape,
                status: report.status,
                snapped: report.snapped.length,
                lastMovers: after.lastMovers,
                reads: {
                    rects: after.rects - before.rects,
                    offsets: after.offsets - before.offsets,
                    styles: after.styles - before.styles,
                    total: after.reads - before.reads,
                },
                diagnostics: summarize(events),
                warnings: codesOf(messages),
                commitTimer: commit.id,
                commitWallMs,
                frames: window.__frames.frames,
                runWallMs,
            }
        } finally {
            window.__frames.on = false
            stop()
        }
    } finally {
        console.warn = warn
        grid.dispose()
    }
}

export interface PerfPage {
    scaleRow(options: ScaleOptions): Promise<ScaleRow>
}

declare global {
    interface Window {
        __perf: PerfPage
    }
}

window.__perf = { scaleRow }
