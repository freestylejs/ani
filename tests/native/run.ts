/**
 * Track B orchestrator (macOS): runs the measurement scenes in the Tauri host
 * (system WKWebView) and captures what macOS composites for its window.
 *
 *   node tests/native/run.ts [--runs N] [--scene name ...] [--out DIR]
 *
 * Needs Screen Recording permission. The host and the probe never pop up:
 * their windows are click-through, never focused, at normal level and ordered
 * behind every other window, at a spot no other app's window covers (found
 * with `frame_probe spot`; no free spot aborts the session, a window is never
 * raised to obtain a measurement). A watcher records every app activation and
 * every moment one of our windows sits above another app's window, with a
 * heartbeat; the host reports its own active/key/main/occlusion state every
 * 50 ms; the calibration panel checks its own. Any activation, key, main or
 * z-order violation, an occluded host window during a capture, a gap in either
 * record, or a missing clock or page instant fails the session.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from 'node:fs'
import {
    createServer,
    type IncomingMessage,
    type ServerResponse,
} from 'node:http'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { bundleForBrowser } from '../browser/bundle.ts'
import {
    type BlockEvidence,
    blockVerdict,
    type Cadence,
    calibrationFor,
    catchVerdict,
    describe,
    FrameLog,
    median,
    type Signal,
    type Step,
    sceneVerdict,
    stepAt,
} from './analyze.ts'
import type { SceneReport } from './scenes.ts'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO = fileURLToPath(new URL('../../', import.meta.url))
const PORT = 4785
const PROBE = join(HERE, 'bin/frame_probe')
const HOST = join(HERE, 'tauri_host/target/release/ani-track-b-host')
const WINDOW_TITLE = 'Ani Track B'
/** The host window is 480 × 40 pt and undecorated: a strip through its middle. */
const SIZE = { w: 480, h: 40 }
const STRIP = '10,20'
/** Processes whose windows the watcher guards. */
const OWNERS = 'frame_probe,ani-track-b-host'
/** A session with no request for this long has stalled (a hidden page runs no rAF). */
const STALL_MS = 30_000
/** The longest gap allowed in the host's 50 ms state samples, ms. */
const HOST_GAP_MS = 500
/** The longest gap allowed between the watcher's 1 s heartbeats, ms. */
const HEARTBEAT_GAP_MS = 2500

const SCENES = [
    'raw_animate_120',
    'raw_animate_60',
    'css_transition',
    'raf_timeline',
    'waapi_timeline',
    'follow_release',
    'follow_release_block',
    'raf_follow_block',
    'follow_late_block',
    'raf_follow_late_block',
    'waapi_timeline_late_block',
    'raf_timeline_late_block',
    'layout_waapi_late_block',
    'layout_raf_late_block',
    'follow_catch_block',
    'follow_mark_block',
    'layout_waapi',
    'follow_opacity',
    'mixed_paint',
    'mixed_layout',
    'vt_raw_default',
    'vt_raw_linear',
    'vt_raw_linearfn',
    'vt_ani',
    'raf_probe',
] as const

interface Options {
    runs: number
    scenes: string[]
    out: string
}

function parse(argv: readonly string[]): Options {
    const options: Options = {
        runs: 3,
        scenes: [],
        out: join(
            REPO,
            '.trace/ani-native-execution/track_b/runs',
            new Date().toISOString().replace(/[:.]/g, '-')
        ),
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        const value = argv[i + 1]
        if (arg === '--runs' && value) options.runs = Number(argv[++i])
        else if (arg === '--scene' && value) options.scenes.push(argv[++i]!)
        else if (arg === '--out' && value) options.out = argv[++i]!
        else throw new Error(`Unknown or incomplete argument: ${arg}`)
    }
    if (!Number.isSafeInteger(options.runs) || options.runs < 1)
        throw new Error('--runs must be a positive integer')
    if (options.scenes.length === 0) options.scenes = [...SCENES]
    if (new Set(options.scenes).size !== options.scenes.length)
        throw new Error('Duplicate scene names would overwrite run evidence')
    return options
}

/** Everything about the host a result depends on (proposal: host record). */
class HostRecord {
    static collect(
        userAgent: string,
        dpr: number,
        extra: Record<string, unknown>
    ): Record<string, unknown> {
        const run = (cmd: string, args: string[]) => {
            try {
                return execFileSync(cmd, args, { encoding: 'utf8' }).trim()
            } catch (error) {
                return `unavailable: ${String(error).split('\n')[0]}`
            }
        }
        const status = run('git', [
            '--no-optional-locks',
            '-C',
            REPO,
            'status',
            '--short',
        ])
        return {
            revision: run('git', ['-C', REPO, 'rev-parse', 'HEAD']),
            dirty: status.length > 0 ? status.split('\n') : [],
            dirtyDiff: run('git', [
                '--no-optional-locks',
                '-C',
                REPO,
                'diff',
                'HEAD',
                '--',
            ]),
            build: 'source, production bundle (esbuild)',
            os: run('sw_vers', []),
            model: run('sysctl', ['-n', 'hw.model']),
            webkit: run('defaults', [
                'read',
                '/System/Library/Frameworks/WebKit.framework/Resources/Info.plist',
                'CFBundleVersion',
            ]),
            userAgent,
            dpr,
            display: run('system_profiler', ['SPDisplaysDataType'])
                .split('\n')
                .filter((l) =>
                    /Display Type|Resolution|Main Display|Refresh|ProMotion|UI Looks/.test(
                        l
                    )
                )
                .map((l) => l.trim()),
            power: run('pmset', ['-g', 'batt']).split('\n')[0],
            lowPowerMode:
                run('pmset', ['-g'])
                    .split('\n')
                    .find((l) => /lowpowermode/.test(l))
                    ?.trim() ?? 'n/a',
            thermal: run('pmset', ['-g', 'therm'])
                .split('\n')
                .filter(Boolean)
                .slice(-3),
            loadAverage: loadavg(),
            displayMode: JSON.parse(run(PROBE, ['display'])),
            tauri: HostRecord.#lockVersions(['tauri', 'wry', 'tao']),
            sha256: {
                probe: HostRecord.#sha(PROBE),
                host: HostRecord.#sha(HOST),
            },
            instrument: `ScreenCaptureKit desktop-independent window stream, minimumFrameInterval 1/120 s, BGRA, 2x, strip ${STRIP} pt of a ${SIZE.w} × ${SIZE.h} pt window`,
            ...extra,
        }
    }

    static #sha(path: string): string {
        return createHash('sha256').update(readFileSync(path)).digest('hex')
    }

    /** Versions of the named crates in the host's Cargo.lock. */
    static #lockVersions(names: readonly string[]): Record<string, string> {
        const lock = readFileSync(join(HERE, 'tauri_host/Cargo.lock'), 'utf8')
        const out: Record<string, string> = {}
        for (const name of names) {
            const m = lock.match(
                new RegExp(`name = "${name}"\\nversion = "([^"]+)"`)
            )
            out[name] = m?.[1] ?? 'absent'
        }
        return out
    }
}

/** Records every app activation while the session runs (pop-up detector). */
class FocusWatch {
    readonly #child: ChildProcess
    readonly lines: string[] = []
    readonly ready: Promise<void>
    readonly #done: Promise<boolean>
    #stopping = false
    #closed = false
    #valid = true
    /**
     * Called at once on a z-order violation (one of our windows above another
     * app's), so the session can take the window down instead of leaving it
     * over someone's window until the session ends.
     */
    onViolation: ((event: Record<string, unknown>) => void) | undefined =
        undefined

    constructor() {
        this.#child = spawn(PROBE, ['focus-watch', '--owners', OWNERS], {
            stdio: ['pipe', 'pipe', 'inherit'],
        })
        const reader = createInterface({ input: this.#child.stdout! })
        this.ready = new Promise((resolve, reject) => {
            reader.on('line', (line) => {
                this.lines.push(line)
                try {
                    const event = JSON.parse(line)
                    if (this.lines.length === 1) {
                        if (typeof event.frontmost !== 'string')
                            throw new Error(
                                'missing focus watcher readiness record'
                            )
                        resolve()
                    } else if (
                        typeof event.activated !== 'string' &&
                        typeof event.window !== 'string' &&
                        typeof event.heartbeat !== 'number'
                    ) {
                        throw new Error('invalid focus watcher event')
                    }
                    if (typeof event.violation === 'string')
                        this.onViolation?.(event)
                } catch (error) {
                    this.#valid = false
                    reject(error)
                }
            })
            this.#child.once('error', reject)
            this.#child.once('close', () =>
                reject(new Error('focus watcher closed before readiness'))
            )
        })
        this.#done = new Promise((resolve) => {
            this.#child.once('close', (code) => {
                this.#closed = true
                resolve(this.#stopping && this.#valid && code === 0)
            })
            this.#child.once('error', () => resolve(false))
        })
        this.#child.stdin!.on('error', () => {
            this.#valid = false
        })
    }

    /** App activations, z-order violations and our windows' placements. */
    events(
        kind: 'activated' | 'violation' | 'window'
    ): Record<string, unknown>[] {
        return this.lines
            .slice(1)
            .map((l) => JSON.parse(l) as Record<string, unknown>)
            .filter((e) =>
                kind === 'activated'
                    ? 'activated' in e
                    : kind === 'violation'
                      ? 'violation' in e
                      : 'window' in e && !('violation' in e)
            )
    }

    /**
     * The heartbeat's problem, if any: missing, or a gap longer than
     * HEARTBEAT_GAP_MS between `fromMs` and `toMs` (epoch ms).
     */
    heartbeatProblem(fromMs: number, toMs: number): string | null {
        const beats = this.lines
            .slice(1)
            .map((l) => JSON.parse(l) as { heartbeat?: number; t?: number })
            .filter((e) => typeof e.heartbeat === 'number')
            .map((e) => (e.t as number) * 1000)
        const points = [
            fromMs,
            ...beats.filter((t) => t > fromMs && t < toMs),
            toMs,
        ]
        let gap = 0
        for (let i = 1; i < points.length; i++)
            gap = Math.max(gap, points[i]! - points[i - 1]!)
        return gap > HEARTBEAT_GAP_MS
            ? `the watcher's heartbeat paused ${gap.toFixed(0)} ms`
            : null
    }

    stop(): Promise<boolean> {
        if (!this.#closed) {
            this.#stopping = true
            this.#child.stdin!.end()
        }
        return this.#done
    }
}

/** One 50 ms sample of the host's own state (its stdout). */
interface HostSample {
    host: number
    t: number
    active: boolean
    key?: boolean
    main?: boolean
    visible?: boolean
    onScreen?: boolean
    window?: null
}

/**
 * The host app's own record: never active, its window never key or main, and
 * visible to macOS's occlusion test whenever a capture runs.
 */
class HostState {
    readonly samples: HostSample[] = []
    readonly #other: string[] = []

    attach(child: ChildProcess): void {
        createInterface({ input: child.stdout! }).on('line', (line) => {
            try {
                const sample = JSON.parse(line) as HostSample
                if (typeof sample.host === 'number') {
                    this.samples.push(sample)
                    return
                }
            } catch {
                // not JSON: kept below as other output
            }
            this.#other.push(line)
        })
    }

    /** Samples where the app was active or its window key or main. */
    focusViolations(): HostSample[] {
        return this.samples.filter((s) => s.active || s.key || s.main)
    }

    /**
     * What is wrong over [fromMs, toMs] (epoch ms): a sample gap longer than
     * HOST_GAP_MS, or a sample with the window occluded or off screen.
     */
    problem(fromMs: number, toMs: number): string | null {
        const inside = this.samples.filter((s) => s.t >= fromMs && s.t <= toMs)
        const points = [fromMs, ...inside.map((s) => s.t), toMs]
        let gap = 0
        for (let i = 1; i < points.length; i++)
            gap = Math.max(gap, points[i]! - points[i - 1]!)
        if (gap > HOST_GAP_MS)
            return `the host's state samples paused ${gap.toFixed(0)} ms`
        const hidden = inside.filter(
            (s) => s.visible !== true || s.onScreen !== true
        )
        return hidden.length > 0
            ? `the host window was not visible in ${hidden.length} of ${inside.length} samples`
            : null
    }

    /** Lines the host printed that are not state samples. */
    get other(): readonly string[] {
        return this.#other
    }
}

/** One capture of the host window, started before a scene and awaited after. */
class Capture {
    readonly #child: ChildProcess
    readonly streaming: Promise<void>
    readonly done: Promise<void>
    readonly path: string
    /** Mach clock (ns) and wall time (epoch ms) paired before the stream starts. */
    clock: ClockPair | undefined
    /** The same pair read after the stream stops. */
    clockEnd: ClockPair | undefined
    /** When the capture process was started, epoch ms. */
    readonly startedMs = Date.now()

    constructor(pid: number, seconds: number, path: string) {
        this.path = path
        this.#child = spawn(
            PROBE,
            [
                'capture',
                '--pid',
                String(pid),
                '--title',
                WINDOW_TITLE,
                '--strip',
                STRIP,
                '--seconds',
                String(seconds),
                '--out',
                path,
            ],
            { stdio: ['ignore', 'ignore', 'pipe'] }
        )
        let stderr = ''
        this.streaming = new Promise((resolve, reject) => {
            this.#child.stderr!.setEncoding('utf8')
            this.#child.stderr!.on('data', (chunk: string) => {
                stderr += chunk
                this.clock ??= Capture.#pair(stderr, 'clock')
                this.clockEnd ??= Capture.#pair(stderr, 'clock-end')
                if (stderr.includes('streaming')) resolve()
            })
            this.#child.once('exit', (code) =>
                reject(new Error(`capture exited ${code}: ${stderr}`))
            )
        })
        this.done = new Promise((resolve, reject) => {
            this.#child.once('exit', (code) =>
                code === 0
                    ? resolve()
                    : reject(new Error(`capture exited ${code}: ${stderr}`))
            )
        })
        // a session stopped mid-capture (the host gone) never awaits these:
        // the rejection must not end the orchestrator before it writes the
        // session's results; whoever awaits them still sees it
        this.streaming.catch(() => undefined)
        this.done.catch(() => undefined)
    }

    static #pair(text: string, name: string): ClockPair | undefined {
        const m = text.match(
            new RegExp(`^${name} (\\d+) ([\\d.]+) (\\d+)$`, 'm')
        )
        return m
            ? {
                  machNs: Number(m[1]),
                  unixMs: Number(m[2]),
                  bracketNs: Number(m[3]),
              }
            : undefined
    }

    /** An epoch-ms instant on the capture's display-time axis (ns). */
    displayNs(epochMs: number): number | undefined {
        return this.clock
            ? this.clock.machNs + (epochMs - this.clock.unixMs) * 1e6
            : undefined
    }

    /**
     * How far the two clocks moved apart over the capture, ms: the mapping's
     * drift, part of its uncertainty.
     */
    driftMs(): number | undefined {
        if (!this.clock || !this.clockEnd) return undefined
        return (
            (this.clockEnd.machNs - this.clock.machNs) / 1e6 -
            (this.clockEnd.unixMs - this.clock.unixMs)
        )
    }
}

/** What the page posts to `/result`: its report and the job it answers. */
type PageResult = SceneReport & { run: number; totalMs: number }

/** A wall-time reading bracketed by the mach clock (`frame_probe capture`). */
interface ClockPair {
    machNs: number
    unixMs: number
    /** Half the mach bracket around the wall-time reading, ns. */
    bracketNs: number
}

/** WebKit's `performance.now()` resolution, ms (coarsened timers). */
const PAGE_TIMER_MS = 1

interface SceneResult {
    scene: string
    run: number
    signal: Signal
    fastMs: number
    blockMs?: number
    cadence: Omit<Cadence, 'samples' | 'intervals'>
    /** The block on the display axis (page wall time mapped by the capture's clock pair). */
    block?: BlockEvidence
    /** `start`: the block ran inside the start call's first frame (start latency only). */
    blockAt?: 'start'
    /** The first presented update's move from the frame before it (device px, or luminance). */
    firstStep?: number
    /** Q6: longest presented interval from 40 ms before to 60 ms after the mark, ms. */
    holdMs?: number
    /** The raw instants and their mapping, so every derived number can be recomputed. */
    timing: {
        clock: ClockPair
        clockEnd: ClockPair
        /** Clock bracket + drift over the capture + three page/wall timer readings (1 ms each), ms. */
        uncertaintyMs: number
        page: {
            pageMinusWallMs?: number | undefined
            startEpoch?: number | undefined
            blockEpoch?: readonly [number, number] | undefined
            markEpoch?: number | undefined
            visibility?: string | undefined
            visibilityChanges?:
                | readonly (readonly [number, string])[]
                | undefined
            visibilityEnd?: string | undefined
            /** rAF timestamps (`performance.now()`), RAF-driven scenes only. */
            raf?: readonly number[] | undefined
        }
        /** Display-axis instants, ns. */
        mapped: {
            firstUpdateNs?: number | undefined
            startNs?: number | undefined
            blockNs?: readonly [number, number] | undefined
            markNs?: number | undefined
            window?: { fromNs: number; toNs: number } | undefined
        }
    }
    /** Display mode, power and thermal state when the run reported. */
    environment: Record<string, unknown>
    /** Synchronous cost of the call that started the motion, ms. */
    setupMs?: number
    /** From the call that started the motion to its first presented update, ms (display axis). */
    startLatencyMs?: number
    loadAverage: number[]
    rafHz?: number
    rafMaxGapMs?: number
    /** What the scene reported about itself (e.g. the effect it created). */
    detail?: string
    /** Step fit at the mark (Q6), on the display axis; reported, not judged. */
    step?: Step
    log: string
}

/** The instrument's own controls, run in the same session as the scenes. */
class Calibration {
    static run(
        out: string,
        tag: string,
        at: { x: number; y: number }
    ): { hz120: number; hz60: number } {
        const one = (hz: number) => {
            const path = join(out, `calibration_${tag}_${hz}.ndjson`)
            const stderr = execFileSync(
                PROBE,
                [
                    'calibrate',
                    '--mode',
                    'link',
                    '--hz',
                    String(hz),
                    '--seconds',
                    '2',
                    '--out',
                    path,
                    '--at',
                    `${at.x},${at.y}`,
                ],
                {
                    encoding: 'utf8',
                    stdio: ['ignore', 'ignore', 'pipe'],
                }
            )
            return FrameLog.read(path).cadence('position').hz
        }
        // a non-zero exit (frontmost changed, the panel active, key, main or
        // occluded) throws: the caller fails the session
        return { hz120: one(120), hz60: one(60) }
    }
}

/** The display mode, power and thermal state now (per run). */
function environmentNow(): Record<string, unknown> {
    try {
        return {
            ...JSON.parse(
                execFileSync(PROBE, ['display'], { encoding: 'utf8' })
            ),
            power: execFileSync('pmset', ['-g', 'batt'], {
                encoding: 'utf8',
            }).split('\n')[0],
            loadAverage: loadavg(),
        }
    } catch (error) {
        return { unavailable: String(error).split('\n')[0] }
    }
}

function rafStats(stamps: readonly number[] | undefined): {
    hz?: number
    maxGap?: number
} {
    if (!stamps || stamps.length < 2) return {}
    const span = stamps.at(-1)! - stamps[0]!
    let maxGap = 0
    for (let i = 1; i < stamps.length; i++)
        maxGap = Math.max(maxGap, stamps[i]! - stamps[i - 1]!)
    return { hz: ((stamps.length - 1) * 1000) / span, maxGap }
}

/**
 * One run's evidence, built from the page's report and the capture: the raw
 * instants, their mapping onto the display axis, and what is derived from
 * them. A missing clock, instant or visibility record is a problem that fails
 * the session (nothing is estimated in its place).
 */
class Result {
    static build(
        report: PageResult,
        capture: Capture,
        hostState: HostState
    ): { value: SceneResult; problem: string | null; line: string } {
        const id = `${report.scene} #${report.run}`
        const problems: string[] = []
        const log = FrameLog.read(capture.path)
        const signal = report.signal as Signal
        const motion = report.fastMs > 0
        const first = log.firstUpdate(signal)
        const { clock, clockEnd } = capture
        if (!clock || !clockEnd) problems.push('no clock pair')
        const offset = report.pageMinusWallMs
        if (motion && typeof offset !== 'number')
            problems.push('no page/wall clock offset')
        // page clock → wall clock → the capture's mach (display) axis
        const map = (epochMs: unknown) =>
            typeof epochMs === 'number'
                ? capture.displayNs(epochMs - (offset ?? 0))
                : undefined
        const startNs = map(report.startEpoch)
        const blockNs =
            Array.isArray(report.blockEpoch) && report.blockEpoch.length === 2
                ? ([
                      map(report.blockEpoch[0]),
                      map(report.blockEpoch[1]),
                  ] as const)
                : undefined
        const markNs = map(report.markEpoch)
        if (motion && startNs === undefined) problems.push('no start instant')
        if (motion && first === undefined) problems.push('no presented update')
        if (
            report.blockMs &&
            (blockNs?.[0] === undefined || blockNs[1] === undefined)
        )
            problems.push('no block instants')
        if (typeof report.fastAfterMarkMs === 'number' && markNs === undefined)
            problems.push('no mark instant')
        if (
            report.visibility !== 'visible' ||
            report.visibilityEnd !== 'visible' ||
            !Array.isArray(report.visibilityChanges) ||
            report.visibilityChanges.length > 0
        )
            problems.push(
                `the page was not visible throughout (${report.visibility} → ${report.visibilityEnd}, ${report.visibilityChanges?.length ?? '?'} changes)`
            )
        const hostProblem = hostState.problem(
            capture.startedMs,
            clockEnd?.unixMs ?? Date.now()
        )
        if (hostProblem) problems.push(hostProblem)

        // the judged window: first presented update to the end the scene names,
        // from its start call (or, for Q6, from its mark)
        const toNs =
            typeof report.fastAfterMarkMs === 'number' && markNs !== undefined
                ? markNs + report.fastAfterMarkMs * 1e6
                : startNs === undefined
                  ? undefined
                  : startNs + report.fastMs * 1e6
        const window =
            motion && first && toNs !== undefined
                ? { fromNs: first.ns, toNs }
                : undefined
        const cadence = log.cadence(signal, window ?? { fromNs: 0, toNs: 0 })
        const block =
            blockNs?.[0] !== undefined && blockNs[1] !== undefined
                ? log.during(signal, blockNs[0], blockNs[1])
                : undefined
        const startLatencyMs =
            startNs !== undefined && first
                ? (first.ns - startNs) / 1e6
                : undefined
        const holdMs =
            markNs === undefined ? undefined : log.holdNear(signal, markNs)
        if (typeof report.fastAfterMarkMs === 'number' && holdMs === undefined)
            problems.push('no hold at the mark')
        const origin = log.firstUpdateNs(signal)
        const step =
            markNs !== undefined && origin !== undefined
                ? // the mark on the display axis, ms from the first update; the
                  // split is searched ±20 ms (presentation latency)
                  stepAt(
                      log.cadence(signal).samples,
                      (markNs - origin) / 1e6,
                      70,
                      20
                  )
                : undefined
        const raf = rafStats(report.raf)
        const drift = capture.driftMs()
        const { samples: _s, intervals: _i, ...summary } = cadence
        const value: SceneResult = {
            scene: report.scene,
            run: report.run,
            signal,
            fastMs: report.fastMs,
            ...(report.blockMs ? { blockMs: report.blockMs } : {}),
            ...(report.blockAt === 'start'
                ? { blockAt: 'start' as const }
                : {}),
            cadence: summary,
            ...(block ? { block } : {}),
            ...(first ? { firstStep: first.step } : {}),
            ...(holdMs === undefined ? {} : { holdMs }),
            ...(typeof report.setupMs === 'number'
                ? { setupMs: report.setupMs }
                : {}),
            ...(startLatencyMs === undefined ? {} : { startLatencyMs }),
            loadAverage: loadavg(),
            ...(raf.hz ? { rafHz: raf.hz, rafMaxGapMs: raf.maxGap } : {}),
            ...(report.detail ? { detail: report.detail } : {}),
            ...(step ? { step } : {}),
            timing: {
                clock: clock ?? { machNs: 0, unixMs: 0, bracketNs: 0 },
                clockEnd: clockEnd ?? { machNs: 0, unixMs: 0, bracketNs: 0 },
                uncertaintyMs:
                    Math.max(clock?.bracketNs ?? 0, clockEnd?.bracketNs ?? 0) /
                        1e6 +
                    Math.abs(drift ?? 0) +
                    // the page instant and the offset's two readings
                    3 * PAGE_TIMER_MS,
                page: {
                    pageMinusWallMs: report.pageMinusWallMs,
                    startEpoch: report.startEpoch,
                    blockEpoch: report.blockEpoch,
                    markEpoch: report.markEpoch,
                    visibility: report.visibility,
                    visibilityChanges: report.visibilityChanges,
                    visibilityEnd: report.visibilityEnd,
                    raf: report.raf,
                },
                mapped: {
                    firstUpdateNs: first?.ns,
                    startNs,
                    blockNs:
                        blockNs?.[0] !== undefined && blockNs[1] !== undefined
                            ? [blockNs[0], blockNs[1]]
                            : undefined,
                    markNs,
                    window,
                },
            },
            environment: environmentNow(),
            log: capture.path,
        }
        const line =
            `${id}: ${motion ? describe(cadence) : 'no motion window'}` +
            (startLatencyMs === undefined
                ? ''
                : `; first update ${startLatencyMs.toFixed(1)} ms after the start call (step ${first!.step.toFixed(2)})`) +
            (block
                ? `; block ${block.blockMs.toFixed(0)} ms${report.blockAt === 'start' ? ' (in the start frame)' : ''}: ${block.updatesBefore} updates before it, ${block.updatesDuring} during it, longest gap over it ${block.longestGapMs.toFixed(1)} ms`
                : '') +
            (raf.hz
                ? `; rAF ${raf.hz.toFixed(1)} Hz (max gap ${raf.maxGap!.toFixed(1)} ms)`
                : '') +
            (holdMs === undefined
                ? ''
                : `; longest interval near the mark ${holdMs.toFixed(1)} ms`) +
            (step
                ? `; step fit at ${step.atMs.toFixed(0)} ms: ${step.stepPx.toFixed(2)} px, Δv ${step.velocityStep.toFixed(0)} px/s of ${step.velocity.toFixed(0)} px/s (rms ${step.rmsPx.toFixed(2)} px)`
                : '') +
            (problems.length ? ` — PROBLEM: ${problems.join('; ')}` : '')
        return {
            value,
            problem: problems.length ? `${id}: ${problems.join('; ')}` : null,
            line,
        }
    }
}

/**
 * Builds the two native tools when missing or older than their sources: the
 * capture probe (`swiftc`) and the Tauri host (`cargo`, release). Neither
 * binary is committed.
 */
class Toolchain {
    static ensure(): void {
        Toolchain.#build(PROBE, [join(HERE, 'frame_probe/main.swift')], () => {
            mkdirSync(join(HERE, 'bin'), { recursive: true })
            execFileSync(
                'swiftc',
                ['-O', join(HERE, 'frame_probe/main.swift'), '-o', PROBE],
                { stdio: 'inherit' }
            )
        })
        const hostDir = join(HERE, 'tauri_host')
        const sources = [
            join(hostDir, 'Cargo.toml'),
            join(hostDir, 'Cargo.lock'),
            join(hostDir, 'tauri.conf.json'),
            join(hostDir, 'build.rs'),
            ...readdirSync(join(hostDir, 'src')).map((f) =>
                join(hostDir, 'src', f)
            ),
        ]
        Toolchain.#build(HOST, sources, () => {
            execFileSync('cargo', ['build', '--release'], {
                cwd: hostDir,
                stdio: 'inherit',
            })
        })
    }

    static #build(
        target: string,
        sources: readonly string[],
        build: () => void
    ): void {
        const built = existsSync(target) ? statSync(target).mtimeMs : 0
        if (sources.every((source) => statSync(source).mtimeMs <= built)) return
        console.log(`building ${target}`)
        build()
    }
}

async function main(): Promise<void> {
    const options = parse(process.argv.slice(2))
    Toolchain.ensure()
    mkdirSync(options.out, { recursive: true })
    const script = await bundleForBrowser(join(HERE, 'scenes.ts'), {
        mode: 'production',
    })
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff;overflow:hidden}#stage{position:relative;width:${SIZE.w}px;height:${SIZE.h}px;background:#fff}</style></head><body><div id="stage"></div><script type="module" src="/scenes.js"></script></body></html>`
    // a spot no other app's window covers; without one, nothing is measured
    let spot: { x: number; y: number; top: number; w: number; h: number }
    try {
        spot = JSON.parse(
            execFileSync(PROBE, ['spot', '--size', `${SIZE.w},${SIZE.h}`], {
                encoding: 'utf8',
            })
        )
    } catch {
        console.error(
            'ABORTED: no screen area is free of other windows. Free one (the tools never raise a window over yours).'
        )
        process.exitCode = 1
        return
    }
    console.log(`spot: ${JSON.stringify(spot)} (AppKit points)`)
    const bundleSha256 = createHash('sha256').update(script).digest('hex')

    const jobs: { scene: string; run: number }[] = []
    for (let run = 1; run <= options.runs; run++)
        for (const scene of options.scenes) jobs.push({ scene, run })

    const results: SceneResult[] = []
    const focus = new FocusWatch()
    await focus.ready
    // a locked screen composites none of our windows: nothing can be measured
    if (/"frontmost":"loginwindow#/.test(focus.lines[0] ?? '')) {
        await focus.stop()
        console.error(
            'ABORTED: the screen is locked (loginwindow is frontmost)'
        )
        process.exitCode = 1
        return
    }
    const sessionStartMs = Date.now()
    let failure: string | null = null
    const calibrate = (tag: string) => {
        try {
            return Calibration.run(options.out, tag, spot)
        } catch (error) {
            // the exit status and signal say how the probe ended (a probe
            // that dies without a word leaves only these)
            const ended = error as {
                status?: number | null
                signal?: string | null
            }
            failure ??= `calibration ${tag} failed (exit ${ended.status ?? '-'}, signal ${ended.signal ?? '-'}): ${String(error).split('\n').slice(0, 3).join(' ')}`
            return { hz120: 0, hz60: 0 }
        }
    }
    const calibrationBefore = calibrate('before')
    console.log(
        `calibration before: 120 Hz control ${calibrationBefore.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationBefore.hz60.toFixed(1)} Hz`
    )
    let host: ChildProcess | null = null
    const hostState = new HostState()
    let hostRecord: Record<string, unknown> = {}
    let capture: Capture | null = null
    /** The job the page was given last (its result must name it). */
    let current: { scene: string; run: number } | undefined
    let finish!: () => void
    const finished = new Promise<void>((resolve) => (finish = resolve))
    let progress = Date.now()
    let stopping = false
    const stall = setInterval(() => {
        if (Date.now() - progress > STALL_MS) {
            failure ??= `stalled: no page request for ${STALL_MS / 1000} s (a covered window is hidden to WebKit and runs no rAF)`
            finish()
        }
    }, 1000)

    const body = async (req: IncomingMessage) => {
        let text = ''
        for await (const chunk of req) text += chunk
        return text ? JSON.parse(text) : {}
    }
    const send = (
        res: ServerResponse,
        value: unknown,
        type = 'application/json'
    ) => {
        res.writeHead(200, {
            'content-type': type,
            'cache-control': 'no-store',
        })
        res.end(typeof value === 'string' ? value : JSON.stringify(value))
    }

    const server = createServer(async (req, res) => {
        progress = Date.now()
        if (process.env.ANI_TRACKB_DEBUG)
            console.error(`[http] ${req.method} ${req.url}`)
        try {
            if (req.url === '/') return send(res, html, 'text/html')
            if (req.url === '/scenes.js')
                return send(res, script, 'text/javascript')
            if (req.url === '/hello') {
                const hello = await body(req)
                if (hello.visibility !== 'visible')
                    failure ??= `the host page is ${hello.visibility}`
                hostRecord = HostRecord.collect(hello.userAgent, hello.dpr, {
                    spot,
                    bundleSha256,
                })
                return send(res, {})
            }
            if (req.url === '/next') {
                const job = jobs.shift()
                current = job
                if (!job) {
                    send(res, { done: true })
                    finish()
                    return
                }
                return send(res, job)
            }
            if (req.url === '/armed') {
                const armed = await body(req)
                const path = join(
                    options.out,
                    `${armed.scene}_${armed.run}.ndjson`
                )
                capture = new Capture(
                    host!.pid!,
                    (armed.totalMs + 900) / 1000,
                    path
                )
                await capture.streaming
                // a few frames of the scene at rest before the motion starts
                await new Promise((resolve) => setTimeout(resolve, 150))
                return send(res, {})
            }
            if (req.url === '/result') {
                const report = await body(req)
                await capture!.done
                const result = Result.build(report, capture!, hostState)
                if (
                    current === undefined ||
                    report.scene !== current.scene ||
                    report.run !== current.run
                )
                    failure ??= `result ${report.scene} #${report.run} does not answer job ${JSON.stringify(current)}`
                if (result.problem) failure ??= result.problem
                results.push(result.value)
                console.log(result.line)
                return send(res, {})
            }
            if (req.url === '/error') {
                failure = (await body(req)).message
                finish()
                return send(res, {})
            }
            res.writeHead(404).end()
        } catch (error) {
            failure = String(error)
            res.writeHead(500).end()
            finish()
        }
    })
    await new Promise<void>((resolve) =>
        server.listen(PORT, '127.0.0.1', resolve)
    )

    host = spawn(HOST, [], {
        env: {
            ...process.env,
            ANI_TRACKB_URL: `http://127.0.0.1:${PORT}/`,
            ANI_TRACKB_POSITION: `${spot.x},${spot.top}`,
        },
        stdio: ['ignore', 'pipe', 'inherit'],
    })
    hostState.attach(host)
    // our window above another app's: stop now, so the host (and its window)
    // goes at once; the violation still fails the session below
    focus.onViolation = (event) => {
        failure ??= `stopped: ${String(event.window)} was above ${String(event.covers)}`
        finish()
    }
    const hostExited = new Promise<void>((resolve) =>
        host!.once('exit', () => resolve())
    )
    host.once('exit', (code, signal) => {
        if (!stopping) failure ??= `the host exited early (${code ?? signal})`
        finish()
    })
    await finished
    stopping = true
    clearInterval(stall)
    host.kill()
    await hostExited
    server.close()
    const calibrationAfter = calibrate('after')
    console.log(
        `calibration after: 120 Hz control ${calibrationAfter.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationAfter.hz60.toFixed(1)} Hz`
    )
    const sessionEndMs = Date.now()
    const focusValid = await focus.stop()
    failure ??= focus.heartbeatProblem(sessionStartMs, sessionEndMs)
    const calibration = calibrationFor(calibrationBefore, calibrationAfter)
    const expected = new Set(
        options.scenes.flatMap((scene) =>
            Array.from({ length: options.runs }, (_, i) => `${scene}#${i + 1}`)
        )
    )
    const answered = new Set(results.map((r) => `${r.scene}#${r.run}`))
    if (
        answered.size !== results.length ||
        answered.size !== expected.size ||
        [...expected].some((id) => !answered.has(id))
    )
        failure ??= 'the results do not answer every job exactly once'
    const ours = new Set([String(host.pid)])
    const activations = focus.lines.filter((l) => l.includes('"activated"'))
    const popups = [
        ...activations.filter(
            (l) =>
                [...ours].some((pid) => l.includes(`#${pid}"`)) ||
                /frame_probe|ani-track-b-host|AniTrackB/.test(l)
        ),
        ...focus.events('violation').map((e) => JSON.stringify(e)),
        ...hostState.focusViolations().map((s) => JSON.stringify(s)),
    ]
    const sessionEligible =
        failure === null &&
        popups.length === 0 &&
        focusValid &&
        jobs.length === 0 &&
        results.length === options.scenes.length * options.runs
    const verdicts: Record<string, Record<string, unknown>> = {}
    console.log('')
    if (!calibration.valid || !sessionEligible) {
        console.log(
            'INVALID SESSION: calibration (120 Hz ≥ 95, 60 Hz 54–63), focus or completeness failed; no verdict'
        )
        process.exitCode = 1
    }
    for (const scene of options.scenes) {
        const runs = results.filter((r) => r.scene === scene && r.fastMs > 0)
        const v = sceneVerdict(
            runs.map((r) => r.cadence),
            calibration,
            sessionEligible
        )
        if (!v) continue
        // a block in the start call's first frame is judged by start latency
        const blocks = runs.flatMap((r) =>
            r.block && r.blockAt !== 'start' ? [r.block] : []
        )
        const through =
            blocks.length > 0 && blocks.length === runs.length
                ? blockVerdict(blocks)
                : undefined
        const holds = runs.flatMap((r) =>
            typeof r.holdMs === 'number' ? [r.holdMs] : []
        )
        const caught =
            holds.length === runs.length ? catchVerdict(holds) : undefined
        const setup = runs.flatMap((r) =>
            typeof r.setupMs === 'number' ? [r.setupMs] : []
        )
        const latency = runs.flatMap((r) =>
            typeof r.startLatencyMs === 'number' ? [r.startLatencyMs] : []
        )
        verdicts[scene] = {
            ...v,
            ...(through ? { block: through } : {}),
            ...(caught ? { catch: caught } : {}),
            ...(setup.length ? { setupMsMedian: median(setup) } : {}),
            ...(latency.length
                ? { startLatencyMsMedian: median(latency) }
                : {}),
        }
        console.log(
            `${scene.padEnd(26)} median ${v.medianHz.toFixed(1)} Hz, 8.33 ms ${(v.share120 * 100).toFixed(0)} %, 16.67 ms ${(v.share60 * 100).toFixed(0)} % → ${v.presents120 ? '120 Hz' : 'NOT 120 Hz'}` +
                (through
                    ? `; block: ${through.updatesDuring} updates, gap ${through.longestGapMs.toFixed(1)} ms → ${through.outcome}`
                    : '') +
                (caught
                    ? `; catch: longest ${caught.maxHoldMs.toFixed(1)} ms → ${caught.heldFrame ? 'HELD FRAME' : 'no held frame'}`
                    : '')
        )
    }
    const record = {
        host: hostRecord,
        calibration,
        valid: calibration.valid && sessionEligible,
        verdicts,
        focus: focus.lines,
        windows: focus.events('window'),
        focusValid,
        hostState: {
            samples: hostState.samples.length,
            focusViolations: hostState.focusViolations().length,
            log: 'host_state.ndjson',
            other: hostState.other,
        },
        popups,
        failure,
        results,
    }
    writeFileSync(
        join(options.out, 'host_state.ndjson'),
        hostState.samples.map((s) => JSON.stringify(s)).join('\n') + '\n'
    )
    writeFileSync(
        join(options.out, 'results.json'),
        `${JSON.stringify(record, null, 2)}\n`
    )
    console.log(`\nresults: ${join(options.out, 'results.json')}`)
    console.log(
        `focus: ${focus.lines[0] ?? ''}; ${activations.length} activations during the session, ${popups.length} of ours; host state: ${hostState.samples.length} samples, ${hostState.focusViolations().length} active/key/main`
    )
    if (failure) {
        console.error(`FAILED: ${failure}`)
        process.exitCode = 1
    }
    if (popups.length > 0) {
        console.error(`POP-UP: ${popups.join(' | ')}`)
        process.exitCode = 1
    }
}

await main()
