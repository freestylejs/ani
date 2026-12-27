// P3 3.F (perf W5): GC at the mover cap, measured in Chromium over CDP.
// ALLOC_RAF traces the scavenges of a 300-mover reorder on the real frame
// clock (timing: advisory, G4). The load-independent bytes per commit and per
// frame are gated in the production build by `tier0:ALLOC_300`; retention is
// `layout_soak`'s.

import { ani } from '@freestylejs/ani-core/next'
import { createLayoutGroup } from '@freestylejs/ani-layout/next'
import { expectEqual, host } from './assert'
import { MoverGrid, stage } from './layout_kit'

export const chromiumOnly = ['ALLOC_RAF']
export const knownFailures: Record<string, string> = {}

const MOVERS = 300
const COLUMNS = 20
const PITCH = 40
const TILE = 30
/** 300 movers stay under the 80 % headroom warning (§7.5). */
const HEADROOM_MAX_NODES = 400
const GRID = { count: MOVERS, columns: COLUMNS, pitch: PITCH, tile: TILE }

/**
 * A 300-mover reorder on the real frame clock for two seconds: frames
 * drawn and scavenges per second and per frame. Timing is advisory (G4).
 */
export async function ALLOC_RAF(): Promise<string> {
    // warm-up: the same scene, short, in its own scope, so the measured run
    // executes optimized code
    const warmRoot = stage()
    const warm = createLayoutGroup({
        maxNodes: HEADROOM_MAX_NODES,
        transition: ani.curve({ duration: 0.3, ease: 'linear' }),
    })
    try {
        const w = new MoverGrid(warmRoot, warm, GRID)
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
        transition: ani.curve({ duration: 2, ease: 'linear' }),
    })
    try {
        const g = new MoverGrid(root, group, GRID)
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
