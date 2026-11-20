// P3 3.E (perf W3, R5, O6): the scale envelope of the layout engine with
// visible = N. Viewport 2560 × 1440, 24–40 px tiles, N = 100/300/301/600/1000/
// 2000/2001, production build, per browser engine:
// - default options: the cap status of every N (the 300 → 301 whole-flush snap,
//   the 2 000 → 2 001 participant cap), its reads, its diagnostics and, from a
//   development build, its coded warnings;
// - past the default (`maxNodes` and `maxParticipants` raised to N): what the
//   motion would cost, so the curve shows the cost beyond the budget.
// Frame and commit cost: Chromium CPU thread time (CDP `tdur`, the deciding
// number), wall clock in both engines (advisory: load 60–480, G4).
//
//   node bench/perf/scale.ts [--engine chromium|webkit]… [--runs 3] [--n 300]…
//                            [--out bench/perf/curve.json]
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { budgetEnvelope, THROTTLED_BUDGET } from './envelope.ts'
import {
    type EngineName,
    environment,
    frameThreadMs,
    launch,
    median,
    openPage,
    pageBundle,
    percentile,
    REPO_ROOT,
    timerThreadMs,
    traced,
} from './host.ts'
import type { ScaleOptions, ScaleRow } from './page.ts'

/** The §3.E sizes, plus 240: 80 % of the default `maxNodes`, where the headroom warning starts. */
const SIZES = [100, 240, 300, 301, 600, 1000, 2000, 2001]
/** The layout defaults (§7.1, §9.1); the curve records the engine's own value too. */
const DEFAULT_MAX_NODES = 300
const DEFAULT_MAX_PARTICIPANTS = 2000
/** Track length: ≥ 120 frames at 60 Hz on an idle host. */
const DURATION_S = 2.5
/** Development-build pass for the coded warnings: 80 % headroom, the budget, the cliff, the cap. */
const DEV_SIZES = [240, 300, 301, 2000, 2001]
const VIEWPORT = { width: 2560, height: 1440 }

interface Args {
    engines: EngineName[]
    runs: number
    sizes: number[]
    out: string
}

function parseArgs(argv: readonly string[]): Args {
    const args: Args = {
        engines: [],
        runs: 3,
        sizes: [],
        out: join(REPO_ROOT, 'bench/perf/curve.json'),
    }
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i]
        const value = argv[i + 1]
        if (value === undefined) throw new Error(`${flag} needs a value`)
        if (flag === '--engine') {
            if (value !== 'chromium' && value !== 'webkit')
                throw new Error('--engine must be chromium or webkit')
            args.engines.push(value)
        } else if (flag === '--runs') args.runs = Number(value)
        else if (flag === '--n') args.sizes.push(Number(value))
        else if (flag === '--out') args.out = value
        else throw new Error(`unknown option ${flag}`)
        i++
    }
    if (args.engines.length === 0) args.engines = ['chromium', 'webkit']
    if (args.sizes.length === 0) args.sizes = SIZES
    if (!(args.runs >= 1)) throw new Error('--runs must be ≥ 1')
    return args
}

export type Variant = 'default' | 'raised'

export interface CurveRow {
    readonly engine: EngineName
    readonly n: number
    readonly variant: Variant
    readonly maxNodes: number
    readonly maxParticipants: number
    readonly tile: number
    readonly pitch: number
    /** Deterministic: the same in every run (checked). */
    readonly status: string
    readonly capStatus: 'animates' | 'mover-cap' | 'participant-cap'
    readonly lastMovers: number
    readonly snapped: number
    readonly reads: ScaleRow['reads']
    readonly diagnostics: ScaleRow['diagnostics']
    /** Development build, default options only. */
    readonly warnings: string[] | null
    /** Medians over the runs; `null` where the engine or the row has none. */
    readonly frames: number
    readonly frameThreadP50: number | null
    readonly frameThreadP95: number | null
    readonly frameWallP95: number | null
    readonly commitThreadMs: number | null
    readonly commitWallMs: number
    readonly runs: number
}

function capStatus(row: ScaleRow): CurveRow['capStatus'] {
    if (row.diagnostics['participant-cap']) return 'participant-cap'
    if (row.diagnostics['mover-cap']) return 'mover-cap'
    return 'animates'
}

function rowOptions(n: number, variant: Variant): ScaleOptions {
    return variant === 'default'
        ? { n, duration: DURATION_S }
        : {
              n,
              duration: DURATION_S,
              maxNodes: n,
              maxParticipants: Math.max(DEFAULT_MAX_PARTICIPANTS, n),
          }
}

interface Sample {
    row: ScaleRow
    frameThread: number[] | null
    commitThread: number | null
}

async function sample(
    engine: EngineName,
    options: ScaleOptions,
    mode: 'production' | 'development'
): Promise<Sample> {
    const browser = await launch(engine)
    try {
        const code = await pageBundle({ mode })
        const handle = await openPage(browser, engine, code, VIEWPORT)
        try {
            const run = () =>
                handle.page.evaluate((o) => window.__perf.scaleRow(o), options)
            if (!handle.cdp) {
                return {
                    row: await run(),
                    frameThread: null,
                    commitThread: null,
                }
            }
            const { result, events } = await traced(handle.cdp, run)
            return {
                row: result,
                frameThread: frameThreadMs(
                    events,
                    new Set(result.frames.map((f) => f.id))
                ),
                commitThread: timerThreadMs(events, result.commitTimer),
            }
        } finally {
            await handle.close()
        }
    } finally {
        await browser.close()
    }
}

function same(a: ScaleRow, b: ScaleRow): boolean {
    return (
        a.status === b.status &&
        a.lastMovers === b.lastMovers &&
        a.snapped === b.snapped &&
        JSON.stringify(a.reads) === JSON.stringify(b.reads)
    )
}

const fmt = (v: number | null, digits = 2) =>
    v === null || Number.isNaN(v) ? '—' : v.toFixed(digits)

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2))
    const rows: CurveRow[] = []
    const environments: ReturnType<typeof environment>[] = []
    const load = [loadavg()[0] ?? null]
    for (const engine of args.engines) {
        const probe = await launch(engine)
        environments.push(environment(probe, engine))
        await probe.close()
        for (const n of args.sizes) {
            const variants: Variant[] =
                n > DEFAULT_MAX_NODES ? ['default', 'raised'] : ['default']
            for (const variant of variants) {
                const options = rowOptions(n, variant)
                const samples: Sample[] = []
                for (let r = 0; r < args.runs; r++) {
                    samples.push(await sample(engine, options, 'production'))
                }
                const first = samples[0]
                if (!first) continue
                for (const s of samples) {
                    if (!same(s.row, first.row)) {
                        throw new Error(
                            `${engine} N=${n} ${variant}: counts differ between runs (${JSON.stringify(s.row.reads)} vs ${JSON.stringify(first.row.reads)})`
                        )
                    }
                }
                let warnings: string[] | null = null
                if (variant === 'default' && DEV_SIZES.includes(n)) {
                    warnings = (await sample(engine, options, 'development'))
                        .row.warnings
                }
                const threadP95 = samples
                    .map((s) => s.frameThread)
                    .filter((f): f is number[] => f !== null && f.length > 0)
                const commitThread = samples
                    .map((s) => s.commitThread)
                    .filter((c): c is number => c !== null)
                const row: CurveRow = {
                    engine,
                    n,
                    variant,
                    maxNodes: options.maxNodes ?? DEFAULT_MAX_NODES,
                    maxParticipants:
                        options.maxParticipants ?? DEFAULT_MAX_PARTICIPANTS,
                    tile: first.row.shape.tile,
                    pitch: first.row.shape.pitch,
                    status: first.row.status,
                    capStatus: capStatus(first.row),
                    lastMovers: first.row.lastMovers,
                    snapped: first.row.snapped,
                    reads: first.row.reads,
                    diagnostics: first.row.diagnostics,
                    warnings,
                    frames: median(samples.map((s) => s.row.frames.length)),
                    frameThreadP50:
                        threadP95.length > 0
                            ? median(threadP95.map((f) => percentile(f, 50)))
                            : null,
                    frameThreadP95:
                        threadP95.length > 0
                            ? median(threadP95.map((f) => percentile(f, 95)))
                            : null,
                    frameWallP95: samples.some((s) => s.row.frames.length > 0)
                        ? median(
                              samples
                                  .filter((s) => s.row.frames.length > 0)
                                  .map((s) =>
                                      percentile(
                                          s.row.frames.map((f) => f.ms),
                                          95
                                      )
                                  )
                          )
                        : null,
                    commitThreadMs:
                        commitThread.length > 0 ? median(commitThread) : null,
                    commitWallMs: median(
                        samples.map((s) => s.row.commitWallMs)
                    ),
                    runs: samples.length,
                }
                rows.push(row)
                process.stdout.write(
                    `${engine} N=${n} ${variant}: ${row.status} (${row.capStatus}), movers ${row.lastMovers}, reads ${row.reads.total}, frames ${row.frames}, frame thread p95 ${fmt(row.frameThreadP95)} ms, frame wall p95 ${fmt(row.frameWallP95)} ms, commit thread ${fmt(row.commitThreadMs)} ms, wall ${fmt(row.commitWallMs)} ms${warnings ? `, warnings ${warnings.join(' ') || 'none'}` : ''}\n`
                )
            }
        }
    }
    load.push(loadavg()[0] ?? null)
    const envelope = budgetEnvelope(rows)
    const report = {
        schema: 'ani-perf-scale/v1',
        generated: new Date().toISOString(),
        advisory:
            'Wall-clock columns are advisory (G4; host load recorded). Chromium thread time decides the envelope.',
        viewport: VIEWPORT,
        durationS: DURATION_S,
        defaults: {
            maxNodes: DEFAULT_MAX_NODES,
            maxParticipants: DEFAULT_MAX_PARTICIPANTS,
        },
        budget: THROTTLED_BUDGET,
        envelope,
        environments,
        load1: load,
        rows,
    }
    writeFileSync(args.out, `${JSON.stringify(report, null, 4)}\n`)
    // curve.json is a checked-in record that `biome check` covers: write it in
    // the repository's formatting, as bench/size and bench/browser records are
    const formatted = spawnSync(
        join(REPO_ROOT, 'node_modules/.bin/biome'),
        ['format', '--write', args.out],
        { encoding: 'utf8' }
    )
    if (formatted.status !== 0) {
        process.stderr.write(
            `warning: ${args.out} is not biome-formatted (${formatted.stderr.trim() || 'biome did not run'})\n`
        )
    }
    process.stdout.write(
        `envelope (Chromium thread time × ${THROTTLED_BUDGET.throttle}): frames within ${THROTTLED_BUDGET.frameMs} ms up to N = ${envelope.frameN ?? 'none'}, commit within ${THROTTLED_BUDGET.commitMs} ms up to N = ${envelope.commitN ?? 'none'}\nwrote ${args.out}\n`
    )
}

await main()
