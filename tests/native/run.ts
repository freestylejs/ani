/**
 * Track B orchestrator (macOS): runs the measurement scenes in the Tauri host
 * (system WKWebView) and captures what macOS composites for its window.
 *
 *   node tests/native/run.ts [--runs N] [--scene name ...] [--out DIR]
 *
 * Needs Screen Recording permission for the terminal running it. Nothing pops
 * up: the host and the probe are background-only apps whose windows never take
 * focus; a focus watcher records every app activation during the session and
 * the run fails if one of ours was activated.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import {
    existsSync,
    mkdirSync,
    readdirSync,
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
import { fileURLToPath } from 'node:url'
import { bundleForBrowser } from '../browser/bundle.ts'
import {
    type Cadence,
    describe,
    FrameLog,
    type Signal,
    type Step,
    stepAt,
} from './analyze.ts'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO = fileURLToPath(new URL('../../', import.meta.url))
const PORT = 4785
const PROBE = join(HERE, 'bin/frame_probe')
const HOST = join(HERE, 'tauri_host/target/release/ani-track-b-host')
const WINDOW_TITLE = 'Ani Track B'
/** The host window is 80 pt tall and undecorated: a strip through its middle. */
const STRIP = '30,20'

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
    'follow_catch_block',
    'follow_mark_block',
    'layout_waapi',
    'follow_opacity',
    'mixed_paint',
    'mixed_layout',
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
    }
    if (options.scenes.length === 0) options.scenes = [...SCENES]
    return options
}

/** Everything about the host a result depends on (proposal: host record). */
class HostRecord {
    static collect(userAgent: string, dpr: number): Record<string, unknown> {
        const run = (cmd: string, args: string[]) => {
            try {
                return execFileSync(cmd, args, { encoding: 'utf8' }).trim()
            } catch (error) {
                return `unavailable: ${String(error).split('\n')[0]}`
            }
        }
        const status = run('git', ['-C', REPO, 'status', '--short'])
        return {
            revision: run('git', ['-C', REPO, 'rev-parse', 'HEAD']),
            dirty: status.length > 0 ? status.split('\n') : [],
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
            instrument:
                'ScreenCaptureKit window stream, minimumFrameInterval 1/120 s, BGRA, 2x, strip 20 pt',
        }
    }
}

/** Records every app activation while the session runs (pop-up detector). */
class FocusWatch {
    readonly #child: ChildProcess
    readonly lines: string[] = []

    constructor() {
        this.#child = spawn(PROBE, ['focus-watch'], {
            stdio: ['pipe', 'pipe', 'inherit'],
        })
        this.#child.stdout!.setEncoding('utf8')
        this.#child.stdout!.on('data', (chunk: string) => {
            this.lines.push(...chunk.split('\n').filter(Boolean))
        })
    }

    stop(): Promise<void> {
        return new Promise((resolve) => {
            this.#child.once('exit', () => resolve())
            this.#child.stdin!.end()
        })
    }
}

/** One capture of the host window, started before a scene and awaited after. */
class Capture {
    readonly #child: ChildProcess
    readonly streaming: Promise<void>
    readonly done: Promise<void>
    readonly path: string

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
}

interface SceneResult {
    scene: string
    run: number
    signal: Signal
    fastMs: number
    blockMs?: number
    cadence: Omit<Cadence, 'samples' | 'intervals'>
    /** Presented updates inside the block window (first update + 16 ms … + block). */
    blockUpdates?: number
    rafHz?: number
    rafMaxGapMs?: number
    /** What the scene reported about itself (e.g. the effect it created). */
    detail?: string
    /** The presented path's step at the scene's reference instant (Q6). */
    step?: Step
    log: string
}

/** The instrument's own controls, run in the same session as the scenes. */
class Calibration {
    static run(out: string, tag: string): { hz120: number; hz60: number } {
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

/**
 * B2 decision rule (PLAN_B.md, calibrated): a path presents at 120 Hz when its
 * median presented-update rate over the runs is at least 90 % of the same
 * session's 120 Hz control and at least 1.5 × its 60 Hz control, with at least
 * 65 % of update intervals at 8.33 ± 1 ms and at most 10 % at 16.67 ± 1 ms.
 */
function verdict(
    runs: readonly SceneResult[],
    cal: { hz120: number; hz60: number }
): {
    medianHz: number
    share120: number
    share60: number
    presents120: boolean
} {
    const median = (xs: number[]) =>
        [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0
    const medianHz = median(runs.map((r) => r.cadence.hz))
    const share120 = median(runs.map((r) => r.cadence.share120))
    const share60 = median(runs.map((r) => r.cadence.share60))
    const presents120 =
        medianHz >= 0.9 * cal.hz120 &&
        medianHz >= 1.5 * cal.hz60 &&
        share120 >= 0.65 &&
        share60 <= 0.1
    return { medianHz, share120, share60, presents120 }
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
    const html =
        '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff;overflow:hidden}#stage{position:relative;width:480px;height:80px;background:#fff}</style></head><body><div id="stage"></div><script type="module" src="/scenes.js"></script></body></html>'

    const jobs: { scene: string; run: number }[] = []
    for (let run = 1; run <= options.runs; run++)
        for (const scene of options.scenes) jobs.push({ scene, run })

    const results: SceneResult[] = []
    const focus = new FocusWatch()
    const calibrationBefore = Calibration.run(options.out, 'before')
    console.log(
        `calibration before: 120 Hz control ${calibrationBefore.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationBefore.hz60.toFixed(1)} Hz`
    )
    let host: ChildProcess | null = null
    let hostRecord: Record<string, unknown> = {}
    let capture: Capture | null = null
    let failure: string | null = null
    let finish!: () => void
    const finished = new Promise<void>((resolve) => (finish = resolve))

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
        if (process.env.ANI_TRACKB_DEBUG)
            console.error(`[http] ${req.method} ${req.url}`)
        try {
            if (req.url === '/') return send(res, html, 'text/html')
            if (req.url === '/scenes.js')
                return send(res, script, 'text/javascript')
            if (req.url === '/hello') {
                const hello = await body(req)
                hostRecord = HostRecord.collect(hello.userAgent, hello.dpr)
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
                let blockUpdates: number | undefined
                if (report.blockMs && origin !== undefined) {
                    blockUpdates = log.cadence(report.signal, {
                        fromNs: origin + 16e6,
                        toNs: origin + (16 + report.blockMs) * 1e6,
                    }).updates
                }
                const raf = rafStats(report.raf)
                const step =
                    typeof report.markMs === 'number'
                        ? // the mark is page time from the start call; the samples
                          // count from the first presented update, about one
                          // to two frames later (the split is searched ±30 ms)
                          stepAt(
                              log.cadence(report.signal).samples,
                              report.markMs - 15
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
                    ...(blockUpdates === undefined ? {} : { blockUpdates }),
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
                        (blockUpdates === undefined
                            ? ''
                            : `; ${blockUpdates} updates during the ${report.blockMs} ms block`) +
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
        env: { ...process.env, ANI_TRACKB_URL: `http://127.0.0.1:${PORT}/` },
        stdio: ['ignore', 'inherit', 'inherit'],
    })
    await finished
    host.kill()
    server.close()
    const calibrationAfter = Calibration.run(options.out, 'after')
    console.log(
        `calibration after: 120 Hz control ${calibrationAfter.hz120.toFixed(1)} Hz, 60 Hz control ${calibrationAfter.hz60.toFixed(1)} Hz`
    )
    await focus.stop()
    const calibration = {
        hz120: Math.min(calibrationBefore.hz120, calibrationAfter.hz120),
        hz60: Math.max(calibrationBefore.hz60, calibrationAfter.hz60),
    }
    // the instrument reads a 120 Hz source at 99–112 Hz and a 60 Hz source at
    // 57–60 Hz; a control outside its band means the display or the capture
    // was not in its measured state, and the session judges nothing
    const controls = [calibrationBefore, calibrationAfter]
    const valid = controls.every((c) => c.hz120 >= 95 && c.hz60 <= 63)
    const verdicts: Record<string, ReturnType<typeof verdict>> = {}
    console.log('')
    if (!valid) {
        console.log(
            'INVALID SESSION: a calibration control is outside its band (120 Hz ≥ 95, 60 Hz ≤ 63); no verdict'
        )
        process.exitCode = 1
    }
    for (const scene of options.scenes) {
        const runs = results.filter((r) => r.scene === scene && r.fastMs > 0)
        if (runs.length === 0 || !valid) continue
        verdicts[scene] = verdict(runs, calibration)
        const v = verdicts[scene]!
        console.log(
            `${scene.padEnd(22)} median ${v.medianHz.toFixed(1)} Hz, 8.33 ms ${(v.share120 * 100).toFixed(0)} %, 16.67 ms ${(v.share60 * 100).toFixed(0)} % → ${v.presents120 ? '120 Hz' : 'NOT 120 Hz'}`
        )
    }

    const ours = new Set([String(host.pid)])
    const activations = focus.lines.filter((l) => l.includes('"activated"'))
    const popups = activations.filter(
        (l) =>
            [...ours].some((pid) => l.includes(`#${pid}"`)) ||
            /frame_probe|ani-track-b-host|AniTrackB/.test(l)
    )
    const record = {
        host: hostRecord,
        calibration: {
            before: calibrationBefore,
            after: calibrationAfter,
            used: calibration,
            valid,
        },
        verdicts,
        focus: focus.lines,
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
