// 3.B measurement (kept with the logs as .trace/ani_production_grade/p3b_ab_presence_probe.ts):
// how much of a scenario's per-frame CPU thread time is the engine's own frame
// callback. For each scenario, one fresh Chromium process per tree (unchanged
// copy, 1.3× slow copy): the median per-frame `FireAnimationFrame` thread time
// (what the gate decides on) and the median wall time of the callback itself
// (the core clock tick, timed inside the page by the recorder at 5 µs
// resolution, cross-origin isolated).
//   node bench/perf/.trees/probe_share.ts
import { fileURLToPath } from 'node:url'
import type { AbResult } from '../ab_page.ts'
import {
    frameThreadMs,
    launch,
    median,
    openPage,
    pageBundle,
    REPO_ROOT,
    traced,
} from '../host.ts'

const AB_ENTRY = fileURLToPath(new URL('../ab_page.ts', import.meta.url))
const trees = {
    copy: `${REPO_ROOT}bench/perf/.trees/copy`,
    slow: `${REPO_ROOT}bench/perf/.trees/slow`,
}
const scenarios = ['presence-100', 'reverse-100', 'react-list-100']

for (const scenario of scenarios) {
    for (const [name, root] of Object.entries(trees)) {
        const code = await pageBundle({ root, mode: 'production' }, AB_ENTRY)
        const browser = await launch('chromium')
        try {
            const handle = await openPage(
                browser,
                'chromium',
                code,
                { width: 1280, height: 800 },
                '__ab'
            )
            const cdp = handle.cdp
            if (!cdp) throw new Error('no CDP')
            const { result, events } = await traced(cdp, () =>
                handle.page.evaluate(
                    (o) => window.__ab.run(o),
                    { scenario, minFrames: 200, minCommits: 20 }
                )
            ) as { result: AbResult; events: Parameters<typeof frameThreadMs>[0] }
            const thread = frameThreadMs(events, new Set(result.frames.map((f) => f.id)))
            const tick = result.frames.map((f) => f.ms)
            const fires = events.filter((e) => e.name === 'FireAnimationFrame' && e.ph === 'X').length
            process.stdout.write(
                `${scenario} ${name}: ${result.frames.length} engine frames (${fires} FireAnimationFrame in the trace), frame thread median ${median(thread).toFixed(4)} ms, tick callback median ${median(tick).toFixed(4)} ms (share ${((100 * median(tick)) / median(thread)).toFixed(0)} %)\n`
            )
            await handle.close()
        } finally {
            await browser.close()
        }
    }
}
