// P3 3.F (perf W5): allocation at the mover cap, measured in Chromium over CDP.
// ALLOC_300 samples the bytes a 300-mover commit and its moving frames
// allocate (objects collected by minor and major GC included) on the manual
// clock, so the per-frame figure does not depend on machine load; ALLOC_RAF
// traces the scavenges of the same scene on the real frame clock (timing:
// advisory, G4). Retention is `layout_soak`'s.
import { timing } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup, type LayoutGroup } from '@freestylejs/ani-layout'
import { expectEqual, host } from './assert'
import { kib, settleMicrotasks, stage } from './layout_kit'

export const chromiumOnly = ['ALLOC_300', 'ALLOC_RAF']
export const knownFailures: Record<string, string> = {}

const MOVERS = 300
const COLUMNS = 20
const PITCH = 40
const TILE = 30
const FRAME_MS = 1000 / 60
const MEASURED_FRAMES = 120
const SAMPLING_INTERVAL = 256
/** 300 movers stay under the 80 % headroom warning (§7.5). */
const HEADROOM_MAX_NODES = 400

/** Slot `s` of the 20-column grid, as ready-made `left`/`top` strings. */
function slot(s: number): { left: string; top: string } {
    return {
        left: `${(s % COLUMNS) * PITCH}px`,
        top: `${Math.floor(s / COLUMNS) * PITCH}px`,
    }
}

interface Grid {
    readonly tiles: HTMLElement[]
    readonly removers: (() => void)[]
    /** Reverses (or restores) every tile's slot inside one capture/flush. */
    commit(reversed: boolean): Promise<unknown>
}

function grid(root: HTMLElement, group: LayoutGroup): Grid {
    const tiles: HTMLElement[] = []
    const removers: (() => void)[] = []
    const forward = Array.from({ length: MOVERS }, (_, i) => slot(i))
    const backward = Array.from({ length: MOVERS }, (_, i) =>
        slot(MOVERS - 1 - i)
    )
    for (let i = 0; i < MOVERS; i++) {
        const tile = document.createElement('div')
        tile.style.cssText = `position: absolute; width: ${TILE}px; height: ${TILE}px; left: ${forward[i]!.left}; top: ${forward[i]!.top}`
        root.append(tile)
        tiles.push(tile)
        removers.push(group.add(tile, { radius: false }))
    }
    return {
        tiles,
        removers,
        commit(reversed) {
            const to = reversed ? backward : forward
            group.capture()
            for (let i = 0; i < MOVERS; i++) {
                const style = tiles[i]!.style
                style.left = to[i]!.left
                style.top = to[i]!.top
            }
            return group.flush()
        },
    }
}

function topSites(
    top: readonly { site: string; bytes: number }[],
    count = 6
): string {
    return top
        .slice(0, count)
        .map((t) => `${t.site} ${kib(t.bytes)}`)
        .join(', ')
}

/**
 * 300 movers on the manual clock (linear 2.2 s, so all 120 measured frames
 * move): sampled bytes of the commit (capture + flush) and per moving frame,
 * and the scavenges over the frame window.
 */
export async function ALLOC_300(): Promise<string> {
    const root = stage()
    const mc = createManualClock()
    const group = createLayoutGroup({
        clock: mc.clock,
        maxNodes: HEADROOM_MAX_NODES,
        motion: { duration: 2.2, timing: timing.linear() },
    })
    try {
        const g = grid(root, group)
        group.capture()
        await group.flush()
        // warm-up: two full runs, so the measured window is JIT-steady
        for (const reversed of [true, false]) {
            void g.commit(reversed)
            expectEqual(group.stats.lastMovers, MOVERS, 'movers (warm-up)')
            mc.frames(140, FRAME_MS)
            await settleMicrotasks()
        }

        await host.allocationStart(SAMPLING_INTERVAL)
        void g.commit(true)
        const commit = await host.allocationStop()
        expectEqual(group.stats.lastMovers, MOVERS, 'movers (measured)')

        await host.allocationStart(SAMPLING_INTERVAL)
        await host.gcTraceStart()
        for (let k = 0; k < MEASURED_FRAMES; k++) mc.frame(FRAME_MS)
        const gc = await host.gcTraceStop()
        const frames = await host.allocationStop()
        expectEqual(group.stats.tracks > 0, true, 'still moving at frame 120')

        const perFrame = frames.bytes / MEASURED_FRAMES
        return [
            `commit ${kib(commit.bytes)} (${(commit.bytes / MOVERS).toFixed(0)} B/mover)`,
            `frame ${kib(perFrame)} (${(perFrame / MOVERS).toFixed(1)} B/mover)`,
            `${gc.minor} scavenges / ${MEASURED_FRAMES} frames (${(gc.minor / MEASURED_FRAMES).toFixed(3)}/frame, ${gc.minor ? (gc.minorMs / gc.minor).toFixed(3) : '0'} ms each), ${gc.major} major`,
            `commit top: ${topSites(commit.top)}`,
            `frame top: ${topSites(frames.top)}`,
        ].join('; ')
    } finally {
        group.dispose()
        root.remove()
    }
}

/**
 * The same 300-mover reorder on the real frame clock for two seconds: frames
 * drawn and scavenges per second and per frame. Timing is advisory (G4).
 */
export async function ALLOC_RAF(): Promise<string> {
    // warm-up: the same scene, short, in its own scope, so the measured run
    // executes optimized code
    const warmRoot = stage()
    const warm = createLayoutGroup({
        maxNodes: HEADROOM_MAX_NODES,
        motion: { duration: 0.3, timing: timing.linear() },
    })
    try {
        const w = grid(warmRoot, warm)
        warm.capture()
        await warm.flush()
        await w.commit(true)
    } finally {
        warm.dispose()
        warmRoot.remove()
    }

    const root = stage()
    const group = createLayoutGroup({
        maxNodes: HEADROOM_MAX_NODES,
        motion: { duration: 2, timing: timing.linear() },
    })
    try {
        const g = grid(root, group)
        group.capture()
        await group.flush()

        let drawn = 0
        let counting = true
        const count = (): void => {
            if (!counting) return
            drawn++
            requestAnimationFrame(count)
        }
        await host.gcTraceStart()
        const started = performance.now()
        requestAnimationFrame(count)
        const run = g.commit(true)
        expectEqual(group.stats.lastMovers, MOVERS, 'movers (measured)')
        await run
        const elapsed = performance.now() - started
        counting = false
        const gc = await host.gcTraceStop()
        const seconds = elapsed / 1000
        return [
            `${drawn} frames in ${elapsed.toFixed(0)} ms`,
            `${gc.minor} scavenges (${(gc.minor / seconds).toFixed(2)}/s, ${(gc.minor / Math.max(1, drawn)).toFixed(3)}/frame, ${gc.minor ? (gc.minorMs / gc.minor).toFixed(3) : '0'} ms each)`,
            `${gc.major} major (${gc.majorMs.toFixed(2)} ms)`,
        ].join('; ')
    } finally {
        group.dispose()
        root.remove()
    }
}
