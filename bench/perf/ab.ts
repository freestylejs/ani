// P3 3.B (perf W2 Tier 1): the relative A/B gate. A = the merge-base sources,
// B = the head sources, one page module (ab_page.ts) bundled against each with
// production defines through tests/browser `bundleForBrowser` (React included,
// so the adapter is the shipped code path). Per scenario and browser engine:
// one discarded warm-up process, then five fresh processes per side,
// interleaved A, B, A, B …, each ≥ 200 engine frames (and ≥ 20 commits where
// the scenario commits). Per-process median → median of paired ratios →
// bootstrap 95 % interval; fail iff ratio > 1.15 and lower bound > 1.05
// (decide.ts). A scenario whose calibration spins vary by > 10 % is advisory
// and retried up to three times. Chromium decides on CPU thread time (CDP
// `tdur`); WebKit has no CDP and is reported (wall clock), never failing.
//
//   node bench/perf/ab.ts --base <revision|dir> [--head <dir>]
//        [--engine chromium|webkit]… [--scenario <name|prefix*>]…
//        [--processes 5] [--out bench/perf/results/ab.json]
//   exit 1 iff a Chromium scenario fails
//
// `--base` is a revision (CI passes the merge base), checked out once beside
// the head by tests/browser/base_tree.ts, or a directory used as it is.
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BaseTree } from '../../tests/browser/base_tree.ts'
import type { AbOptions, AbResult } from './ab_page.ts'
import {
    type Attempt,
    coefficientOfVariation,
    type Decision,
    decide,
    median,
    needsRetry,
    RULE,
    type Verdict,
    verdict,
} from './decide.ts'
import {
    type EngineName,
    environment,
    frameThreadMs,
    launch,
    openPage,
    pageBundle,
    REPO_ROOT,
    type TraceEvent,
    timerThreadMs,
    traced,
} from './host.ts'

const AB_ENTRY = fileURLToPath(new URL('./ab_page.ts', import.meta.url))
const VIEWPORT = { width: 1280, height: 800 }
/** Kept in step with ab_page.ts `SCENARIOS` (checked against the page at run time). */
const SCENARIOS = [
    ...[30, 100, 300].flatMap((n) =>
        ['reverse', 'remove-first', 'insert', 'reorder'].map(
            (op) => `${op}-${n}`
        )
    ),
    'held-10',
    'presence-100',
    'react-list-100',
]
const MIN_FRAMES = 200
const MIN_COMMITS = 20

interface Args {
    base: string
    head: string
    engines: EngineName[]
    scenarios: string[]
    processes: number
    out: string
    seed: number
}

function parseArgs(argv: readonly string[]): Args {
    const args: Args = {
        base: '',
        head: REPO_ROOT,
        engines: [],
        scenarios: [],
        processes: 5,
        out: join(REPO_ROOT, 'bench/perf/results/ab.json'),
        seed: 1,
    }
    for (let i = 0; i < argv.length; i += 2) {
        const flag = argv[i]
        const value = argv[i + 1]
        if (value === undefined) throw new Error(`${flag} needs a value`)
        if (flag === '--base') args.base = value
        else if (flag === '--head') args.head = resolve(value)
        else if (flag === '--engine') {
            if (value !== 'chromium' && value !== 'webkit')
                throw new Error('--engine must be chromium or webkit')
            args.engines.push(value)
        } else if (flag === '--scenario') args.scenarios.push(value)
        else if (flag === '--processes') args.processes = Number(value)
        else if (flag === '--out') args.out = resolve(value)
        else if (flag === '--seed') args.seed = Number(value)
        else throw new Error(`unknown option ${flag}`)
    }
    if (!args.base) throw new Error('--base <revision|dir> is required')
    if (args.engines.length === 0) args.engines = ['chromium', 'webkit']
    if (!(args.processes >= 2)) throw new Error('--processes must be ≥ 2')
    return args
}

function selected(filters: readonly string[]): string[] {
    if (filters.length === 0) return SCENARIOS
    const out = SCENARIOS.filter((name) =>
        filters.some((f) =>
            f.endsWith('*') ? name.startsWith(f.slice(0, -1)) : name === f
        )
    )
    if (out.length === 0)
        throw new Error(`no scenario matches ${filters.join(', ')}`)
    return out
}

type Side = 'A' | 'B'

/** One fresh process: its medians and its calibration spins. */
interface ProcessSample {
    readonly side: Side
    readonly frames: number
    readonly commits: number
    /** Chromium: CPU thread time; WebKit: wall clock (mean, its clock ticks in 1 ms). */
    readonly frameMs: number
    readonly commitMs: number | null
    readonly calibrationMs: number[]
}

function threadSample(
    side: Side,
    result: AbResult,
    events: readonly TraceEvent[]
): ProcessSample {
    const frames = frameThreadMs(
        events,
        new Set(result.frames.map((f) => f.id))
    )
    const commits = result.commits
        .map((c) => timerThreadMs(events, c.timer))
        .filter((v): v is number => v !== null)
    const calibration = result.calibration
        .map((c) => timerThreadMs(events, c.timer))
        .filter((v): v is number => v !== null)
    if (frames.length < MIN_FRAMES) {
        throw new Error(
            `${result.scenario}: ${frames.length} traced frames < ${MIN_FRAMES}`
        )
    }
    return {
        side,
        frames: frames.length,
        commits: commits.length,
        frameMs: median(frames),
        commitMs: commits.length > 0 ? median(commits) : null,
        calibrationMs: calibration,
    }
}

const mean = (values: readonly number[]) =>
    values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length)

function wallSample(side: Side, result: AbResult): ProcessSample {
    return {
        side,
        frames: result.frames.length,
        commits: result.commits.length,
        frameMs: mean(result.frames.map((f) => f.ms)),
        commitMs:
            result.commits.length > 0
                ? mean(result.commits.map((c) => c.wallMs))
                : null,
        calibrationMs: result.calibration.map((c) => c.wallMs),
    }
}

async function runProcess(
    engine: EngineName,
    code: string,
    side: Side,
    options: AbOptions
): Promise<ProcessSample> {
    const browser = await launch(engine)
    try {
        const handle = await openPage(browser, engine, code, VIEWPORT, '__ab')
        try {
            const scenarios = await handle.page.evaluate(
                () => window.__ab.scenarios
            )
            if (JSON.stringify(scenarios) !== JSON.stringify(SCENARIOS)) {
                throw new Error(
                    'ab.ts SCENARIOS and ab_page.ts SCENARIOS differ'
                )
            }
            const run = () =>
                handle.page.evaluate((o) => window.__ab.run(o), options)
            if (!handle.cdp) return wallSample(side, await run())
            const { result, events } = await traced(handle.cdp, run)
            return threadSample(side, result, events)
        } finally {
            await handle.close()
        }
    } finally {
        await browser.close()
    }
}

interface MetricResult {
    readonly metric: 'frame' | 'commit'
    readonly a: number[]
    readonly b: number[]
    readonly decision: Decision
}

interface AttemptRecord extends Attempt {
    readonly calibrationCv: number
    readonly metrics: MetricResult[]
    readonly load1: [number | null, number | null]
}

export interface ScenarioRecord {
    readonly engine: EngineName
    readonly scenario: string
    readonly verdict: Verdict
    /** Chromium decides; WebKit is reported. */
    readonly deciding: boolean
    readonly decidedBy: number | null
    readonly attempts: AttemptRecord[]
}

async function attempt(
    engine: EngineName,
    codes: Record<Side, string>,
    scenario: string,
    processes: number,
    seed: number
): Promise<AttemptRecord> {
    const options: AbOptions = {
        scenario,
        minFrames: MIN_FRAMES,
        minCommits: MIN_COMMITS,
    }
    const load: [number | null, number | null] = [loadavg()[0] ?? null, null]
    // one discarded warm-up process
    await runProcess(engine, codes.A, 'A', options)
    const samples: Record<Side, ProcessSample[]> = { A: [], B: [] }
    for (let i = 0; i < processes; i++) {
        for (const side of ['A', 'B'] as const) {
            samples[side].push(
                await runProcess(engine, codes[side], side, options)
            )
        }
    }
    load[1] = loadavg()[0] ?? null
    const calibration = [...samples.A, ...samples.B].flatMap(
        (s) => s.calibrationMs
    )
    const metrics: MetricResult[] = []
    const frameA = samples.A.map((s) => s.frameMs)
    const frameB = samples.B.map((s) => s.frameMs)
    metrics.push({
        metric: 'frame',
        a: frameA,
        b: frameB,
        decision: decide(
            frameA.map((a, i) => ({ a, b: frameB[i] ?? Number.NaN })),
            seed
        ),
    })
    const commitA = samples.A.map((s) => s.commitMs)
    const commitB = samples.B.map((s) => s.commitMs)
    if (commitA.every((v) => v !== null) && commitB.every((v) => v !== null)) {
        const a = commitA as number[]
        const b = commitB as number[]
        metrics.push({
            metric: 'commit',
            a,
            b,
            decision: decide(
                a.map((x, i) => ({ a: x, b: b[i] ?? Number.NaN })),
                seed
            ),
        })
    }
    return {
        calibration,
        calibrationCv: coefficientOfVariation(calibration),
        decisions: metrics.map((m) => m.decision),
        metrics,
        load1: load,
    }
}

const f3 = (v: number) => v.toFixed(3)

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2))
    const scenarios = selected(args.scenarios)
    const base = new BaseTree().resolve(args.base)
    const codes: Record<Side, string> = {
        A: await pageBundle({ root: base.root, mode: 'production' }, AB_ENTRY),
        B: await pageBundle({ root: args.head, mode: 'production' }, AB_ENTRY),
    }
    const records: ScenarioRecord[] = []
    const environments: ReturnType<typeof environment>[] = []
    const started = Date.now()
    for (const engine of args.engines) {
        const probe = await launch(engine)
        environments.push(environment(probe, engine))
        await probe.close()
        for (const scenario of scenarios) {
            const attempts: AttemptRecord[] = []
            do {
                attempts.push(
                    await attempt(
                        engine,
                        codes,
                        scenario,
                        args.processes,
                        args.seed
                    )
                )
            } while (needsRetry(attempts))
            const v = verdict(attempts)
            const record: ScenarioRecord = {
                engine,
                scenario,
                verdict: v.verdict,
                deciding: engine === 'chromium',
                decidedBy: v.attempt,
                attempts,
            }
            records.push(record)
            const last = attempts[v.attempt ?? attempts.length - 1]
            const parts = (last?.metrics ?? []).map(
                (m) =>
                    `${m.metric} ratio ${f3(m.decision.ratio)} [${f3(m.decision.lower)}, ${f3(m.decision.upper)}]${m.decision.fail ? ' over' : ''}`
            )
            // WebKit is reported: its wall clock ticks in 1 ms and nothing decides on it
            const label = record.deciding
                ? record.verdict.toUpperCase()
                : `REPORTED (rule: ${record.verdict})`
            process.stdout.write(
                `${engine} ${scenario}: ${label} — ${parts.join('; ')}; calibration CV ${(100 * (last?.calibrationCv ?? 0)).toFixed(1)} %; attempts ${attempts.length}\n`
            )
        }
    }
    const failed = records.filter((r) => r.deciding && r.verdict === 'fail')
    const advisory = records.filter((r) => r.verdict === 'advisory')
    const report = {
        schema: 'ani-perf-ab/v1',
        generated: new Date().toISOString(),
        base: base.root,
        baseRevision: base.revision,
        head: args.head,
        rule: RULE,
        processes: args.processes,
        minFrames: MIN_FRAMES,
        minCommits: MIN_COMMITS,
        environments,
        minutes: (Date.now() - started) / 60_000,
        verdict: failed.length > 0 ? 'fail' : 'pass',
        records,
    }
    mkdirSync(dirname(args.out), { recursive: true })
    writeFileSync(args.out, `${JSON.stringify(report, null, 1)}\n`)
    process.stdout.write(
        `A/B ${report.verdict.toUpperCase()}: ${records.length} scenario runs, ${failed.length} failing (Chromium), ${advisory.length} advisory, ${report.minutes.toFixed(1)} min; wrote ${args.out}\n`
    )
    process.exitCode = failed.length > 0 ? 1 : 0
}

await main()
