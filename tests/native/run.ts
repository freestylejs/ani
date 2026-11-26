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
 * every moment one of our windows sits above another app's window; either
 * fails the session.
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
                        typeof event.window !== 'string'
                    ) {
                        throw new Error('invalid focus watcher event')
                    }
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

    stop(): Promise<boolean> {
        if (!this.#closed) {
            this.#stopping = true
            this.#child.stdin!.end()
        }
        return this.#done
    }
}

/** One capture of the host window, started before a scene and awaited after. */
class Capture {
    readonly #child: ChildProcess
    readonly streaming: Promise<void>
    readonly done: Promise<void>
    readonly path: string
    /** One reading of the mach clock (ns) and wall time (epoch ms). */
    clock: { machNs: number; unixMs: number } | undefined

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
                const m = stderr.match(/clock (\d+) ([\d.]+)/)
                if (m && !this.clock)
                    this.clock = { machNs: Number(m[1]), unixMs: Number(m[2]) }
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
    }

    /** An epoch-ms instant on the capture's display-time axis (ns). */
    displayNs(epochMs: number): number | undefined {
        return this.clock
            ? this.clock.machNs + (epochMs - this.clock.unixMs) * 1e6
            : undefined
    }
}

interface SceneResult {
    scene: string
    run: number
    signal: Signal
    fastMs: number
    blockMs?: number
    cadence: Omit<Cadence, 'samples' | 'intervals'>
    /** The block on the display axis (page wall time mapped by the capture's clock pair). */
    block?: BlockEvidence
    /** Synchronous cost of the call that started the motion, ms. */
    setupMs?: number
    /** From the call that started the motion to its first presented update, ms (display axis). */
    startLatencyMs?: number
    loadAverage: number[]
    rafHz?: number
    rafMaxGapMs?: number
    /** What the scene reported about itself (e.g. the effect it created). */
    detail?: string
    /** Held-frame check and step fit at the mark (Q6), on the display axis. */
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
            execFileSync(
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
                    stdio: ['ignore', 'ignore', 'pipe'],
                }
            )
            return FrameLog.read(path).cadence('position').hz
        }
        return { hz120: one(120), hz60: one(60) }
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
    const calibrationBefore = Calibration.run(options.out, 'before', spot)
    console.log(
        `calibration before: 120 Hz control ${calibrationBefore.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationBefore.hz60.toFixed(1)} Hz`
    )
    let host: ChildProcess | null = null
    let hostRecord: Record<string, unknown> = {}
    let capture: Capture | null = null
    let failure: string | null = null
    let finish!: () => void
    const finished = new Promise<void>((resolve) => (finish = resolve))
    let progress = Date.now()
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
                const log = FrameLog.read(capture!.path)
                const origin = log.firstUpdateNs(report.signal)
                const window =
                    origin !== undefined && report.fastMs > 0
                        ? { fromNs: origin, toNs: origin + report.fastMs * 1e6 }
                        : undefined
                const cadence = log.cadence(report.signal, window)
                if (report.visibility !== 'visible')
                    failure ??= `${report.scene} #${report.run}: the host page was ${report.visibility}`
                const blockNs = report.blockEpoch?.map((e: number) =>
                    capture!.displayNs(e)
                )
                const block =
                    blockNs &&
                    blockNs[0] !== undefined &&
                    blockNs[1] !== undefined
                        ? log.during(report.signal, blockNs[0], blockNs[1])
                        : undefined
                const raf = rafStats(report.raf)
                const startNs =
                    typeof report.startEpoch === 'number'
                        ? capture!.displayNs(report.startEpoch)
                        : undefined
                const startLatencyMs =
                    startNs !== undefined && origin !== undefined
                        ? (origin - startNs) / 1e6
                        : undefined
                const markNs =
                    typeof report.markEpoch === 'number'
                        ? capture!.displayNs(report.markEpoch)
                        : undefined
                const step =
                    markNs !== undefined && origin !== undefined
                        ? // the mark on the display axis, ms from the first update;
                          // the split is searched ±20 ms (presentation latency)
                          stepAt(
                              log.cadence(report.signal).samples,
                              (markNs - origin) / 1e6,
                              70,
                              20
                          )
                        : undefined
                const { samples: _s, intervals: _i, ...summary } = cadence
                const result: SceneResult = {
                    scene: report.scene,
                    run: report.run,
                    signal: report.signal,
                    fastMs: report.fastMs,
                    ...(report.blockMs ? { blockMs: report.blockMs } : {}),
                    cadence: summary,
                    ...(block ? { block } : {}),
                    ...(typeof report.setupMs === 'number'
                        ? { setupMs: report.setupMs }
                        : {}),
                    ...(startLatencyMs === undefined ? {} : { startLatencyMs }),
                    loadAverage: loadavg(),
                    ...(raf.hz
                        ? { rafHz: raf.hz, rafMaxGapMs: raf.maxGap }
                        : {}),
                    ...(report.detail ? { detail: report.detail } : {}),
                    ...(step ? { step } : {}),
                    log: capture!.path,
                }
                results.push(result)
                console.log(
                    `${report.scene} #${report.run}: ${report.fastMs > 0 ? describe(cadence) : 'no motion window'}` +
                        (startLatencyMs === undefined
                            ? ''
                            : `; first update ${startLatencyMs.toFixed(1)} ms after the start call`) +
                        (block
                            ? `; block ${block.blockMs.toFixed(0)} ms: ${block.updatesDuring} updates during it, longest gap over it ${block.longestGapMs.toFixed(1)} ms`
                            : '') +
                        (raf.hz
                            ? `; rAF ${raf.hz.toFixed(1)} Hz (max gap ${raf.maxGap!.toFixed(1)} ms)`
                            : '') +
                        (step
                            ? `; step at ${step.atMs.toFixed(0)} ms: ${step.stepPx.toFixed(2)} px, Δv ${step.velocityStep.toFixed(0)} px/s of ${step.velocity.toFixed(0)} px/s (rms ${step.rmsPx.toFixed(2)} px, device); longest interval near the mark ${step.holdMs.toFixed(1)} ms`
                            : '')
                )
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
        stdio: ['ignore', 'inherit', 'inherit'],
    })
    await finished
    clearInterval(stall)
    host.kill()
    server.close()
    const calibrationAfter = Calibration.run(options.out, 'after', spot)
    console.log(
        `calibration after: 120 Hz control ${calibrationAfter.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationAfter.hz60.toFixed(1)} Hz`
    )
    const focusValid = await focus.stop()
    const calibration = calibrationFor(calibrationBefore, calibrationAfter)
    const ours = new Set([String(host.pid)])
    const activations = focus.lines.filter((l) => l.includes('"activated"'))
    const popups = [
        ...activations.filter(
            (l) =>
                [...ours].some((pid) => l.includes(`#${pid}"`)) ||
                /frame_probe|ani-track-b-host|AniTrackB/.test(l)
        ),
        ...focus.events('violation').map((e) => JSON.stringify(e)),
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
        const blocks = runs.flatMap((r) => (r.block ? [r.block] : []))
        const through =
            blocks.length === runs.length ? blockVerdict(blocks) : undefined
        const holds = runs.flatMap((r) => (r.step ? [r.step.holdMs] : []))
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
        popups,
        failure,
        results,
    }
    writeFileSync(
        join(options.out, 'results.json'),
        `${JSON.stringify(record, null, 2)}\n`
    )
    console.log(`\nresults: ${join(options.out, 'results.json')}`)
    console.log(
        `focus: ${focus.lines[0] ?? ''}; ${activations.length} activations during the session, ${popups.length} of ours`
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
