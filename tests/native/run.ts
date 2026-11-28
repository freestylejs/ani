/**
 * Track B orchestrator (macOS): runs the measurement scenes in the Tauri host
 * (system WKWebView) and captures what macOS composites for its window.
 *
 *   node tests/native/run.ts [--runs N] [--scene name ...] [--out DIR]
 *
 * Needs Screen Recording permission. The host and the probe never pop up:
 * their windows are click-through, never focused, at normal level and ordered
 * behind every other window, at a spot inside the screen's visible frame that
 * no other app's window covers (found with `frame_probe spot`; no free spot
 * aborts the session, a window is never raised to obtain a measurement).
 *
 * The session stops at once, whatever is running (a calibration, a capture,
 * the host), on the first of: a guard check (every 100 ms, `guard.ts`) that
 * shows one of our windows covered by another app's window, above one, moved,
 * off the normal level, outside the visible frame or gone, or the screen
 * locked, or no check for 500 ms; an activation of ours; a host sample (every
 * 50 ms) with the app active or its window key or main, or not visible during
 * a capture, or no sample for 500 ms. The calibration panel records its own
 * state every 50 ms. Every check and sample is archived with the session. A
 * missing clock or page instant, or a report that does not match its scene's
 * canonical shape (`scene_shapes.ts`), fails the session too.
 *
 * `--drill host|calibration` runs the guard drill instead of a measurement: a
 * copy of the probe under another name orders a small panel directly above
 * our host window (or the calibration panel) and nowhere else, so the guard
 * sees "another app" cover ours, and the drill reports how fast the session
 * stopped and its windows went.
 */
import {
    type ChildProcess,
    execFile,
    execFileSync,
    spawn,
} from 'node:child_process'
import { createHash } from 'node:crypto'
import {
    chmodSync,
    copyFileSync,
    createWriteStream,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    statSync,
    type WriteStream,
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
import { promisify } from 'node:util'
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
import {
    type Frame,
    type GuardCheck,
    type GuardProblem,
    isOurActivation,
    parseCheck,
    WindowGuard,
} from './guard.ts'
import { DEFAULT_SCENES, shapeProblems } from './scene_shapes.ts'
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
const OWNER_NAMES = ['frame_probe', 'ani-track-b-host'] as const
const OWNERS = OWNER_NAMES.join(',')
/** The drill's process name: to the guard, another app. */
const DRILL_NAME = 'ani-guard-drill'
/** A session with no request for this long has stalled (a hidden page runs no rAF). */
const STALL_MS = 30_000
/** The longest gap allowed in the host's 50 ms state samples, ms. */
const HOST_GAP_MS = 500
/** The longest gap allowed between two of the watcher's 100 ms guard checks, ms. */
const GUARD_GAP_MS = 500

const SCENES = DEFAULT_SCENES

const execFileAsync = promisify(execFile)
/**
 * A command's output without blocking the event loop: once the guard runs, a
 * synchronous child process would hold back its checks (and its stop).
 */
async function output(cmd: string, args: readonly string[]): Promise<string> {
    try {
        return (
            await execFileAsync(cmd, args, {
                encoding: 'utf8',
                maxBuffer: 64 << 20,
            })
        ).stdout.trim()
    } catch (error) {
        return `unavailable: ${String(error).split('\n')[0]}`
    }
}

interface Options {
    runs: number
    scenes: string[]
    out: string
    drill?: 'host' | 'calibration' | undefined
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
        else if (
            arg === '--drill' &&
            (value === 'host' || value === 'calibration')
        ) {
            options.drill = value
            i++
        } else throw new Error(`Unknown or incomplete argument: ${arg}`)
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
    /** Collected before the session starts; the page adds its user agent and pixel ratio. */
    static async collect(
        extra: Record<string, unknown>
    ): Promise<Record<string, unknown>> {
        const [
            status,
            revision,
            dirtyDiff,
            os,
            model,
            webkit,
            display,
            power,
            pm,
            thermal,
            displayMode,
        ] = await Promise.all([
            output('git', [
                '--no-optional-locks',
                '-C',
                REPO,
                'status',
                '--short',
            ]),
            output('git', ['-C', REPO, 'rev-parse', 'HEAD']),
            output('git', [
                '--no-optional-locks',
                '-C',
                REPO,
                'diff',
                'HEAD',
                '--',
            ]),
            output('sw_vers', []),
            output('sysctl', ['-n', 'hw.model']),
            output('defaults', [
                'read',
                '/System/Library/Frameworks/WebKit.framework/Resources/Info.plist',
                'CFBundleVersion',
            ]),
            output('system_profiler', ['SPDisplaysDataType']),
            output('pmset', ['-g', 'batt']),
            output('pmset', ['-g']),
            output('pmset', ['-g', 'therm']),
            output(PROBE, ['display']),
        ])
        return {
            revision,
            dirty: status.length > 0 ? status.split('\n') : [],
            dirtyDiff,
            build: 'source, production bundle (esbuild)',
            os,
            model,
            webkit,
            display: display
                .split('\n')
                .filter((l) =>
                    /Display Type|Resolution|Main Display|Refresh|ProMotion|UI Looks/.test(
                        l
                    )
                )
                .map((l) => l.trim()),
            power: power.split('\n')[0],
            lowPowerMode:
                pm
                    .split('\n')
                    .find((l) => /lowpowermode/.test(l))
                    ?.trim() ?? 'n/a',
            thermal: thermal.split('\n').filter(Boolean).slice(-3),
            loadAverage: loadavg(),
            displayMode: JSON.parse(displayMode),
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

/**
 * Every process the session starts, and one way to end them all at once: the
 * first problem stops the session there, whatever is running (a calibration,
 * a capture, the host, a drill), instead of letting it run to its end.
 */
class Lifetime {
    readonly #children = new Set<ChildProcess>()
    readonly #exits: Promise<void>[] = []
    readonly #listeners: (() => void)[] = []
    /** The children running when the stop came, and when each one exited. */
    readonly #ended: {
        file: string
        pid: number | undefined
        exitMs?: number
        signal: string | null | undefined
    }[] = []
    #reason: string | null = null
    #atMs: number | undefined

    /** Tracks `child` until it exits; a child adopted after the stop is ended at once. */
    adopt<T extends ChildProcess>(child: T): T {
        this.#children.add(child)
        this.#exits.push(
            new Promise((resolve) => {
                if (child.exitCode !== null || child.signalCode !== null)
                    resolve()
                else child.once('exit', () => resolve())
            })
        )
        child.once('exit', (_code, signal) => {
            this.#children.delete(child)
            const ended = this.#ended.find((e) => e.pid === child.pid)
            if (ended) {
                ended.exitMs = Date.now()
                ended.signal = signal
            }
        })
        if (this.#reason !== null) child.kill()
        return child
    }

    /** Resolves when every adopted process has exited. */
    async settled(): Promise<void> {
        await Promise.all(this.#exits)
    }

    /** Each process that was running at the stop, with how long after it its exit came (ms). */
    ended(): {
        file: string
        pid: number | undefined
        exitAfterMs: number | undefined
        signal: string | null | undefined
    }[] {
        return this.#ended.map((e) => ({
            file: e.file,
            pid: e.pid,
            exitAfterMs:
                e.exitMs !== undefined && this.#atMs !== undefined
                    ? e.exitMs - this.#atMs
                    : undefined,
            signal: e.signal,
        }))
    }

    onStop(listener: () => void): void {
        this.#listeners.push(listener)
    }

    stop(reason: string): void {
        if (this.#reason !== null) return
        this.#reason = reason
        this.#atMs = Date.now()
        for (const child of this.#children) {
            this.#ended.push({
                file: child.spawnfile,
                pid: child.pid,
                signal: undefined,
            })
            child.kill()
        }
        for (const listener of this.#listeners) listener()
    }

    /** Why the session stopped early, or null. */
    get reason(): string | null {
        return this.#reason
    }

    /** When it stopped, epoch ms. */
    get atMs(): number | undefined {
        return this.#atMs
    }
}

/**
 * The watcher (`frame_probe focus-watch`): every app activation, and a raw
 * guard check every 100 ms that `WindowGuard` decides on. Every line it prints
 * is archived in `guard.ndjson`; each problem goes to `onProblem` at once.
 */
class FocusWatch {
    readonly #child: ChildProcess
    readonly #log: WriteStream
    readonly #idle: ReturnType<typeof setInterval>
    readonly #done: Promise<boolean>
    readonly #pids: number[] = []
    readonly guard: WindowGuard
    /** The frontmost app when the watcher started. */
    readonly ready: Promise<string>
    readonly activations: string[] = []
    readonly problems: GuardProblem[] = []
    #stopping = false
    #closed = false
    #valid = true
    #lines = 0
    #checks = 0
    #firstMs: number | undefined
    /** The longest time between two idle ticks: how long this process was held. */
    #maxTickMs = 0
    onProblem: ((problem: GuardProblem) => void) | undefined = undefined
    /** Each parsed guard check, after the guard has decided on it. */
    onCheck: ((check: GuardCheck) => void) | undefined = undefined

    constructor(logPath: string, guard: WindowGuard, lifetime: Lifetime) {
        this.guard = guard
        this.#log = createWriteStream(logPath)
        this.#child = lifetime.adopt(
            spawn(PROBE, ['focus-watch', '--owners', OWNERS], {
                stdio: ['pipe', 'pipe', 'inherit'],
            })
        )
        const reader = createInterface({ input: this.#child.stdout! })
        this.ready = new Promise((resolve, reject) => {
            reader.on('line', (line) => {
                this.#log.write(`${line}\n`)
                this.#lines++
                let event: Record<string, unknown>
                try {
                    event = JSON.parse(line)
                } catch {
                    this.#valid = false
                    this.#report({
                        kind: 'malformed',
                        detail: `unreadable watcher line ${line.slice(0, 80)}`,
                        t: Date.now(),
                    })
                    reject(new Error('unreadable watcher line'))
                    return
                }
                if (this.#lines === 1) {
                    if (typeof event.frontmost === 'string')
                        resolve(event.frontmost)
                    else {
                        this.#valid = false
                        reject(
                            new Error('missing focus watcher readiness record')
                        )
                    }
                    return
                }
                if (typeof event.activated === 'string') {
                    this.activations.push(line)
                    if (
                        isOurActivation(
                            event.activated,
                            OWNER_NAMES,
                            this.#pids
                        )
                    )
                        this.#report({
                            kind: 'activated',
                            detail: `${event.activated} was activated`,
                            t: Number(event.t) * 1000,
                        })
                    return
                }
                if ('check' in event) {
                    this.#checks++
                    for (const problem of this.guard.evaluate(event))
                        this.#report(problem)
                    const check = parseCheck(event)
                    if (check) {
                        this.#firstMs ??= check.t
                        this.onCheck?.(check)
                    }
                    return
                }
                this.#valid = false
                this.#report({
                    kind: 'malformed',
                    detail: `unknown watcher event ${line.slice(0, 80)}`,
                    t: Date.now(),
                })
            })
            this.#child.once('error', reject)
            this.#child.once('close', () =>
                reject(new Error('focus watcher closed before readiness'))
            )
        })
        let lastTick = Date.now()
        this.#idle = setInterval(() => {
            const now = Date.now()
            const late = now - lastTick
            lastTick = now
            this.#maxTickMs = Math.max(this.#maxTickMs, late)
            for (const problem of this.guard.idle(now, late))
                this.#report(problem)
        }, 100)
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

    /** A process of ours, by pid (an activation of it is a problem). */
    ours(pid: number | undefined): void {
        if (pid !== undefined) this.#pids.push(pid)
    }

    #report(problem: GuardProblem): void {
        if (this.#stopping) return
        this.problems.push(problem)
        this.onProblem?.(problem)
    }

    /** What the guard saw, for the session record. */
    summary(): Record<string, unknown> {
        return {
            log: 'guard.ndjson',
            checks: this.#checks,
            firstCheckMs: this.#firstMs,
            lastCheckMs: this.guard.lastMs,
            activations: this.activations.length,
            problems: this.problems.length,
            maxTickMs: this.#maxTickMs,
        }
    }

    async stop(): Promise<boolean> {
        clearInterval(this.#idle)
        if (!this.#closed) {
            this.#stopping = true
            this.#child.stdin!.end()
        }
        const valid = await this.#done
        await new Promise<void>((resolve) => this.#log.end(resolve))
        return valid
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
    /** Set while a capture streams: the window must then be visible in every sample. */
    capturing = false
    /** Called at once on a sample that breaks the record's rules. */
    onProblem: ((detail: string) => void) | undefined = undefined

    attach(child: ChildProcess): void {
        createInterface({ input: child.stdout! }).on('line', (line) => {
            try {
                const sample = JSON.parse(line) as HostSample
                if (typeof sample.host === 'number') {
                    this.samples.push(sample)
                    if (sample.active || sample.key || sample.main)
                        this.onProblem?.(
                            `host sample ${sample.host}: active ${sample.active}, key ${sample.key}, main ${sample.main}`
                        )
                    else if (
                        this.capturing &&
                        (sample.visible !== true || sample.onScreen !== true)
                    )
                        this.onProblem?.(
                            `host sample ${sample.host} during a capture: visible ${sample.visible}, on screen ${sample.onScreen}`
                        )
                    return
                }
            } catch {
                // not JSON: kept below as other output
            }
            this.#other.push(line)
        })
    }

    /** The time of the last sample, epoch ms. */
    get lastMs(): number | undefined {
        return this.samples.at(-1)?.t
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

    constructor(
        pid: number,
        seconds: number,
        path: string,
        lifetime: Lifetime
    ) {
        this.path = path
        this.#child = lifetime.adopt(
            spawn(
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

/**
 * The instrument's own controls, run in the same session as the scenes: one
 * probe process per rate, adopted by the session's lifetime so a guard problem
 * ends it at once. Each keeps its frame log, its panel's own 50 ms state
 * samples (`.self.ndjson`) and its stderr (clocks, the self-check summary).
 */
class Calibration {
    static async run(
        out: string,
        tag: string,
        at: { x: number; y: number },
        lifetime: Lifetime,
        guard: WindowGuard
    ): Promise<{ hz120: number; hz60: number }> {
        const one = async (hz: number) => {
            const base = join(out, `calibration_${tag}_${hz}`)
            guard.expect('frame_probe', Date.now())
            const child = lifetime.adopt(
                spawn(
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
                        `${base}.ndjson`,
                        '--at',
                        `${at.x},${at.y}`,
                        '--self',
                        `${base}.self.ndjson`,
                    ],
                    { stdio: ['pipe', 'ignore', 'pipe'] }
                )
            )
            let stderr = ''
            let released = false
            // a probe already gone cannot read the answer; its exit says the rest
            child.stdin!.on('error', () => undefined)
            child.stderr!.setEncoding('utf8')
            child.stderr!.on('data', (chunk: string) => {
                stderr += chunk
                // the probe asks before its panel goes: release, then answer
                if (!released && /^closing$/m.test(stderr)) {
                    released = true
                    guard.release('frame_probe')
                    child.stdin!.end('released\n')
                }
            })
            const [code, signal] = await new Promise<
                [number | null, string | null]
            >((resolve) => child.once('exit', (c, s) => resolve([c, s])))
            guard.release('frame_probe')
            writeFileSync(`${base}.stderr.txt`, stderr)
            if (lifetime.reason !== null)
                throw new Error(
                    `stopped during the ${hz} Hz control: ${lifetime.reason}`
                )
            // a non-zero exit (frontmost changed, the panel active, key, main or
            // occluded) fails the session; the exit status and signal say how
            if (code !== 0)
                throw new Error(
                    `the ${hz} Hz control ended (exit ${code ?? '-'}, signal ${signal ?? '-'}): ${stderr.split('\n').slice(-3).join(' ')}`
                )
            return FrameLog.read(`${base}.ndjson`).cadence('position').hz
        }
        return { hz120: await one(120), hz60: await one(60) }
    }
}

/**
 * The guard drill: once the target window has been on screen for a moment, a
 * copy of the probe under another name puts a 120 × 20 pt panel directly above
 * it (`frame_probe drill`, ordered relative to that window only, so it covers
 * nothing of anyone else's). The guard must see "another app" over ours and
 * stop the session; the drill records when each step happened.
 */
class Drill {
    readonly #target: string
    readonly #delayMs: number
    readonly #binary: string
    readonly #lifetime: Lifetime
    #firstSeenMs: number | undefined
    spawnedMs: number | undefined
    coverSeenMs: number | undefined
    over: number | undefined

    constructor(
        target: 'host' | 'calibration',
        out: string,
        lifetime: Lifetime
    ) {
        this.#target = target === 'host' ? 'ani-track-b-host' : 'frame_probe'
        this.#delayMs = target === 'host' ? 2000 : 600
        this.#binary = join(out, DRILL_NAME)
        copyFileSync(PROBE, this.#binary)
        chmodSync(this.#binary, 0o755)
        this.#lifetime = lifetime
    }

    observe(check: GuardCheck): void {
        const target = check.windows.find((w) => w.owner === this.#target)
        if (check.windows.some((w) => w.owner === DRILL_NAME))
            this.coverSeenMs ??= check.t
        if (!target || this.spawnedMs !== undefined) return
        this.#firstSeenMs ??= check.t
        if (check.t - this.#firstSeenMs < this.#delayMs) return
        const [x, y] = target.frame
        this.over = target.number
        this.spawnedMs = Date.now()
        this.#lifetime.adopt(
            spawn(
                this.#binary,
                [
                    'drill',
                    '--over',
                    String(target.number),
                    '--rect',
                    `${x + 180},${y + 10},120,20`,
                    '--seconds',
                    '5',
                ],
                { stdio: ['ignore', 'ignore', 'inherit'] }
            )
        )
    }

    report(): {
        target: string
        over: number | undefined
        spawnedMs: number | undefined
        coverSeenAfterMs: number | undefined
        stoppedAfterMs: number | undefined
        stopReason: string | null
    } {
        const after = (ms: number | undefined) =>
            ms !== undefined && this.spawnedMs !== undefined
                ? ms - this.spawnedMs
                : undefined
        return {
            target: this.#target,
            over: this.over,
            spawnedMs: this.spawnedMs,
            coverSeenAfterMs: after(this.coverSeenMs),
            stoppedAfterMs: after(this.#lifetime.atMs),
            stopReason: this.#lifetime.reason,
        }
    }
}

/** The display mode, power and thermal state now (per run). */
async function environmentNow(): Promise<Record<string, unknown>> {
    const [display, power] = await Promise.all([
        output(PROBE, ['display']),
        output('pmset', ['-g', 'batt']),
    ])
    try {
        return {
            ...JSON.parse(display),
            power: power.split('\n')[0],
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
        hostState: HostState,
        environment: Record<string, unknown>
    ): { value: SceneResult; problem: string | null; line: string } {
        const id = `${report.scene} #${report.run}`
        const problems: string[] = shapeProblems(report)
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
            environment,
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

    // before the guard starts: these commands take seconds under load
    const hostBase = await HostRecord.collect({ spot, bundleSha256 })
    const results: SceneResult[] = []
    const lifetime = new Lifetime()
    const reserved: Frame = [spot.x, spot.y, spot.w, spot.h]
    const guard = new WindowGuard(OWNER_NAMES, reserved, GUARD_GAP_MS)
    const focus = new FocusWatch(
        join(options.out, 'guard.ndjson'),
        guard,
        lifetime
    )
    const frontmostAtStart = await focus.ready
    // a locked screen composites none of our windows: nothing can be measured
    if (/^loginwindow#/.test(frontmostAtStart)) {
        await focus.stop()
        console.error(
            'ABORTED: the screen is locked (loginwindow is frontmost)'
        )
        process.exitCode = 1
        return
    }
    const sessionStartMs = Date.now()
    let failure: string | null = null
    let finish!: () => void
    const finished = new Promise<void>((resolve) => (finish = resolve))
    // the first problem stops everything that runs, at once
    const stop = (reason: string) => {
        failure ??= `stopped: ${reason}`
        lifetime.stop(reason)
    }
    lifetime.onStop(() => finish())
    focus.onProblem = (problem) => stop(`${problem.kind}: ${problem.detail}`)
    const drill = options.drill
        ? new Drill(options.drill, options.out, lifetime)
        : undefined
    if (drill) focus.onCheck = (check) => drill.observe(check)

    const calibrate = async (tag: string) => {
        if (lifetime.reason !== null) return { hz120: 0, hz60: 0 }
        try {
            return await Calibration.run(
                options.out,
                tag,
                spot,
                lifetime,
                guard
            )
        } catch (error) {
            failure ??= `calibration ${tag} failed: ${String(error).split('\n')[0]}`
            stop(`calibration ${tag} failed`)
            return { hz120: 0, hz60: 0 }
        }
    }
    const calibrationBefore = await calibrate('before')
    console.log(
        `calibration before: 120 Hz control ${calibrationBefore.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationBefore.hz60.toFixed(1)} Hz`
    )
    let host: ChildProcess | null = null
    const hostState = new HostState()
    hostState.onProblem = (detail) => stop(detail)
    let hostRecord: Record<string, unknown> = {}
    let capture: Capture | null = null
    /** The job the page was given last (its result must name it). */
    let current: { scene: string; run: number } | undefined
    let progress = Date.now()
    let stopping = false
    const stall = setInterval(() => {
        if (Date.now() - progress > STALL_MS)
            stop(
                `stalled: no page request for ${STALL_MS / 1000} s (a covered window is hidden to WebKit and runs no rAF)`
            )
        const last = hostState.lastMs
        if (
            host &&
            !stopping &&
            last !== undefined &&
            Date.now() - last > HOST_GAP_MS
        )
            stop(
                `the host's state samples paused ${(Date.now() - last).toFixed(0)} ms`
            )
    }, 100)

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
                hostRecord = {
                    ...hostBase,
                    userAgent: hello.userAgent,
                    dpr: hello.dpr,
                }
                return send(res, {})
            }
            if (req.url === '/next') {
                const job = lifetime.reason === null ? jobs.shift() : undefined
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
                    path,
                    lifetime
                )
                await capture.streaming
                hostState.capturing = true
                // a few frames of the scene at rest before the motion starts
                await new Promise((resolve) => setTimeout(resolve, 150))
                return send(res, {})
            }
            if (req.url === '/result') {
                const report = await body(req)
                await capture!.done
                hostState.capturing = false
                const result = Result.build(
                    report,
                    capture!,
                    hostState,
                    await environmentNow()
                )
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
                failure ??= (await body(req)).message
                finish()
                return send(res, {})
            }
            res.writeHead(404).end()
        } catch (error) {
            failure ??= String(error)
            res.writeHead(500).end()
            finish()
        }
    })
    await new Promise<void>((resolve) =>
        server.listen(PORT, '127.0.0.1', resolve)
    )

    if (lifetime.reason === null) {
        guard.expect('ani-track-b-host', Date.now())
        const started = spawn(HOST, [], {
            env: {
                ...process.env,
                ANI_TRACKB_URL: `http://127.0.0.1:${PORT}/`,
                ANI_TRACKB_POSITION: `${spot.x},${spot.top}`,
            },
            stdio: ['ignore', 'pipe', 'inherit'],
        })
        host = lifetime.adopt(started)
        focus.ours(started.pid)
        hostState.attach(started)
        started.once('exit', (code, signal) => {
            if (!stopping)
                failure ??= `the host exited early (${code ?? signal})`
            finish()
        })
        const hostExited = new Promise<void>((resolve) =>
            started.exitCode !== null || started.signalCode !== null
                ? resolve()
                : started.once('exit', () => resolve())
        )
        await finished
        stopping = true
        // its window goes on purpose now
        guard.release('ani-track-b-host')
        started.kill()
        await hostExited
    }
    stopping = true
    clearInterval(stall)
    server.close()
    const calibrationAfter = await calibrate('after')
    if (lifetime.reason !== null)
        console.log(`stopped at once: ${lifetime.reason}`)
    console.log(
        `calibration after: 120 Hz control ${calibrationAfter.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationAfter.hz60.toFixed(1)} Hz`
    )
    const sessionEndMs = Date.now()
    const focusValid = await focus.stop()
    // every child gone (a stopped one shows its exit in the record); one that
    // outlives 5 s is recorded without an exit time
    await Promise.race([
        lifetime.settled(),
        new Promise((resolve) => setTimeout(resolve, 5000)),
    ])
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
    // anything of ours activated, raised, covering, covered, moved or gone
    const POPUP_KINDS = new Set([
        'activated',
        'covered',
        'above',
        'level',
        'moved',
        'outside',
        'missing',
    ])
    const popups = [
        ...focus.problems
            .filter((p) => POPUP_KINDS.has(p.kind))
            .map((p) => JSON.stringify(p)),
        ...hostState.focusViolations().map((s) => JSON.stringify(s)),
    ]
    const sessionEligible =
        failure === null &&
        lifetime.reason === null &&
        focus.problems.length === 0 &&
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
        session: {
            startMs: sessionStartMs,
            endMs: sessionEndMs,
            stoppedMs: lifetime.atMs,
            stopReason: lifetime.reason,
            processesEndedAfterStop: lifetime.ended(),
            reserved,
        },
        focus: {
            frontmostAtStart,
            activations: focus.activations,
            guard: focus.summary(),
            problems: focus.problems,
        },
        focusValid,
        hostState: {
            samples: hostState.samples.length,
            focusViolations: hostState.focusViolations().length,
            log: 'host_state.ndjson',
            other: hostState.other,
        },
        ...(drill ? { drill: drill.report() } : {}),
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
    const theirs = focus.activations.length
    console.log(
        `focus: frontmost ${frontmostAtStart} at the start; ${theirs} app activations during the session, ${focus.problems.filter((p) => p.kind === 'activated').length} of ours; guard: ${JSON.stringify(focus.summary())}; host state: ${hostState.samples.length} samples, ${hostState.focusViolations().length} active/key/main`
    )
    if (drill) {
        const report = drill.report()
        console.log(`drill: ${JSON.stringify(report)}`)
        const ended = lifetime.ended()
        const lastExit = Math.max(
            ...ended.map((e) => e.exitAfterMs ?? Number.NaN)
        )
        // the stop names the drill's window over ours, follows the check that
        // first showed it, and every running process (so every window) ended
        const seen = report.coverSeenAfterMs
        const stopped = report.stoppedAfterMs
        const passed =
            seen !== undefined &&
            stopped !== undefined &&
            report.stopReason?.startsWith(`covered: ${DRILL_NAME}#`) === true &&
            stopped - seen <= GUARD_GAP_MS &&
            ended.length > 0 &&
            Number.isFinite(lastExit)
        console.log(
            passed
                ? `DRILL: the guard saw the cover ${seen.toFixed(0)} ms after the drill was spawned and stopped the session ${(stopped - seen).toFixed(0)} ms after that check; all ${ended.length} running processes had exited ${lastExit} ms after the stop`
                : 'DRILL FAILED: the session did not stop on the cover, or a process outlived the stop'
        )
        process.exitCode = passed ? 0 : 1
        return
    }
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
