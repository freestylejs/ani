/**
 * Track B analysis: turns a `frame_probe` log (one JSON line per frame macOS
 * composited for the window) into presented-update cadence.
 *
 * A presented update is a complete frame whose marker moved by more than
 * `MOVE_EPSILON_PX` device pixels (or whose luminance changed by more than
 * `LUMA_EPSILON`, for opacity scenes) since the previous complete frame.
 */
import { readFileSync } from 'node:fs'

export interface Frame {
    /** Display time, ns (mach host clock). */
    readonly t: number
    /** SCFrameStatus: 0 complete, 1 idle, 2 blank, 3 suspended, 4 started, 5 stopped. */
    readonly status: number
    readonly x?: number | null
    readonly luma?: number
}

export type Signal = 'position' | 'luma'

const MOVE_EPSILON_PX = 0.25
const LUMA_EPSILON = 0.2
const FRAME_120_MS = 1000 / 120
const FRAME_60_MS = 1000 / 60

export interface ControlRates {
    readonly hz120: number
    readonly hz60: number
}

export function calibrationFor(before: ControlRates, after: ControlRates) {
    return {
        before,
        after,
        used: {
            hz120: Math.min(before.hz120, after.hz120),
            hz60: Math.max(before.hz60, after.hz60),
        },
        valid: [before, after].every(
            (c) =>
                Number.isFinite(c.hz120) &&
                c.hz120 >= 95 &&
                c.hz60 >= 54 &&
                c.hz60 <= 63
        ),
    }
}

export interface Cadence {
    /** Complete frames delivered by the stream. */
    readonly frames: number
    /** Presented updates (the signal changed). */
    readonly updates: number
    /** First to last update, ms. */
    readonly spanMs: number
    /** Updates per second over the moving window: (updates − 1) / span. */
    readonly hz: number
    /** Update-to-update intervals, ms. */
    readonly intervals: readonly number[]
    readonly medianIntervalMs: number
    /** Share of intervals within 1 ms of one 120 Hz frame. */
    readonly share120: number
    /** Share of intervals within 1 ms of one 60 Hz frame. */
    readonly share60: number
    /** Longest gap between updates inside the moving window, ms. */
    readonly maxGapMs: number
    /** Display time of the first update, ns (mach host clock). */
    readonly firstNs: number | undefined
    /** Display time of each update, ms from the first one, with its value. */
    readonly samples: readonly { readonly ms: number; readonly value: number }[]
}

/** B2's relative cadence decision. Undefined means the evidence is ineligible. */
export function sceneVerdict(
    runs: readonly Pick<Cadence, 'hz' | 'share120' | 'share60'>[],
    calibration: ReturnType<typeof calibrationFor>,
    sessionEligible: boolean
):
    | {
          medianHz: number
          share120: number
          share60: number
          presents120: boolean
      }
    | undefined {
    if (runs.length < 3 || !calibration.valid || !sessionEligible)
        return undefined
    const medianHz = median(runs.map((r) => r.hz))
    const share120 = median(runs.map((r) => r.share120))
    const share60 = median(runs.map((r) => r.share60))
    const { hz120, hz60 } = calibration.used
    return {
        medianHz,
        share120,
        share60,
        presents120:
            medianHz >= 0.9 * hz120 &&
            medianHz >= 1.5 * hz60 &&
            share120 >= 0.65 &&
            share60 <= 0.1,
    }
}

/** Presented updates and gaps during a main-thread block, on the display axis. */
export interface BlockEvidence {
    /** Updates presented before the block began: the motion it interrupts. */
    readonly updatesBefore: number
    /** Updates presented from one 60 Hz frame after the block began to its end. */
    readonly updatesDuring: number
    /** Longest interval between presented updates that overlaps the block, ms. */
    readonly longestGapMs: number
    readonly blockMs: number
}

/** Conventional median (the mean of the two middle values for an even count). */
export function median(xs: readonly number[]): number {
    const sorted = [...xs].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    return (sorted[mid]! + sorted[Math.floor((sorted.length - 1) / 2)]!) / 2
}

/** Two 60 Hz frames: the most a path presenting through a block may pause, ms. */
export const THROUGH_GAP_MS = 33.4
/** The fewest updates presented during a 120 ms block by a path that keeps presenting. */
export const THROUGH_UPDATES = 6
/** One 60 Hz frame: the longest interval at a catch with no held frame, ms. */
export const CATCH_HOLD_MS = 16.7
/** Presented updates before a block for it to interrupt motion (median run). */
export const MOTION_BEFORE = 4

/**
 * The prospective block criterion (PLAN_B round 3): `early` when the median
 * run presented fewer than MOTION_BEFORE updates before the block (it did not
 * interrupt motion, so it judges nothing); otherwise `through` when the median
 * run presents at least THROUGH_UPDATES updates during the block and pauses at
 * most THROUGH_GAP_MS over it, `holds` when its longest interval is at least
 * the block's length, `neither` otherwise. Fewer than 3 runs: undefined.
 */
export function blockVerdict(blocks: readonly BlockEvidence[]):
    | {
          updatesBefore: number
          updatesDuring: number
          longestGapMs: number
          outcome: 'early' | 'through' | 'holds' | 'neither'
      }
    | undefined {
    if (blocks.length < 3) return undefined
    const updatesBefore = median(blocks.map((b) => b.updatesBefore))
    const updatesDuring = median(blocks.map((b) => b.updatesDuring))
    const longestGapMs = median(blocks.map((b) => b.longestGapMs))
    const blockMs = median(blocks.map((b) => b.blockMs))
    const outcome =
        updatesBefore < MOTION_BEFORE
            ? 'early'
            : updatesDuring >= THROUGH_UPDATES && longestGapMs <= THROUGH_GAP_MS
              ? 'through'
              : longestGapMs >= blockMs
                ? 'holds'
                : 'neither'
    return { updatesBefore, updatesDuring, longestGapMs, outcome }
}

/** Q6: no held frame at the catch when every run's longest interval near it is at most CATCH_HOLD_MS. */
export function catchVerdict(
    holds: readonly number[]
): { maxHoldMs: number; heldFrame: boolean } | undefined {
    if (holds.length < 3) return undefined
    const maxHoldMs = Math.max(...holds)
    return { maxHoldMs, heldFrame: maxHoldMs > CATCH_HOLD_MS }
}

export class FrameLog {
    readonly frames: readonly Frame[]

    constructor(frames: readonly Frame[]) {
        let previous = -Infinity
        for (const frame of frames) {
            if (!Number.isFinite(frame.t) || frame.t < 0 || frame.t <= previous)
                throw new Error('invalid or unordered capture timestamp')
            previous = frame.t
        }
        this.frames = frames
    }

    static read(path: string): FrameLog {
        const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean)
        return new FrameLog(lines.map((line) => JSON.parse(line) as Frame))
    }

    /** Display time of the first presented update of `signal`, ns. */
    firstUpdateNs(signal: Signal): number | undefined {
        return this.cadence(signal).firstNs
    }

    /**
     * What was presented while the main thread was blocked over [fromNs,
     * toNs] (display time): updates from one 60 Hz frame after the block
     * began (a frame already in flight at its start is not counted) to its
     * end, and the longest interval between updates that overlaps it.
     */
    during(signal: Signal, fromNs: number, toNs: number): BlockEvidence {
        const all = this.cadence(signal)
        const first = all.firstNs ?? 0
        const times = all.samples.map((s) => first + s.ms * 1e6)
        const updatesBefore = times.filter((t) => t < fromNs).length
        const updatesDuring = times.filter(
            (t) => t >= fromNs + 1e9 / 60 && t <= toNs
        ).length
        let longestGapMs = 0
        for (let i = 1; i < times.length; i++) {
            if (times[i]! >= fromNs && times[i - 1]! <= toNs)
                longestGapMs = Math.max(
                    longestGapMs,
                    (times[i]! - times[i - 1]!) / 1e6
                )
        }
        return {
            updatesBefore,
            updatesDuring,
            longestGapMs,
            blockMs: (toNs - fromNs) / 1e6,
        }
    }

    /**
     * Q6's held-frame check: the longest interval between presented updates
     * that overlaps [markNs − 40 ms, markNs + 60 ms], ms; undefined when fewer
     * than two updates were presented at all. A handoff that holds the marker
     * still for a frame reads at least 16 ms. Independent of the step fit.
     */
    holdNear(signal: Signal, markNs: number): number | undefined {
        const all = this.cadence(signal)
        if (all.firstNs === undefined || all.samples.length < 2)
            return undefined
        const times = all.samples.map((s) => all.firstNs! + s.ms * 1e6)
        const from = markNs - 40e6
        const to = markNs + 60e6
        // no interval overlapping the window is no evidence, not a zero hold
        let longest: number | undefined
        for (let i = 1; i < times.length; i++) {
            if (times[i]! >= from && times[i - 1]! <= to)
                longest = Math.max(
                    longest ?? 0,
                    (times[i]! - times[i - 1]!) / 1e6
                )
        }
        return longest
    }

    /**
     * The first presented update of `signal`: its display time (ns) and how
     * far it moved from the frame before it (device px, or luminance), so a
     * path that starts with a jump is told from one that starts smoothly.
     */
    firstUpdate(signal: Signal): { ns: number; step: number } | undefined {
        const complete = this.frames.filter(
            (f) =>
                f.status === 0 &&
                typeof (signal === 'luma' ? f.luma : f.x) === 'number'
        )
        const value = (f: Frame) => (signal === 'luma' ? f.luma : f.x) as number
        const epsilon = signal === 'luma' ? LUMA_EPSILON : MOVE_EPSILON_PX
        for (let i = 1; i < complete.length; i++) {
            const step = value(complete[i]!) - value(complete[i - 1]!)
            if (Math.abs(step) > epsilon) return { ns: complete[i]!.t, step }
        }
        return undefined
    }

    /** Presented updates of `signal`, optionally only those inside [fromNs, toNs]. */
    cadence(
        signal: Signal,
        window?: { fromNs: number; toNs: number }
    ): Cadence {
        const complete = this.frames.filter(
            (f) =>
                f.status === 0 &&
                (signal === 'luma'
                    ? typeof f.luma === 'number'
                    : typeof f.x === 'number')
        )
        const value = (f: Frame) =>
            signal === 'luma' ? (f.luma as number) : (f.x as number)
        const epsilon = signal === 'luma' ? LUMA_EPSILON : MOVE_EPSILON_PX
        const updates: Frame[] = []
        let previous: Frame | undefined
        for (const frame of complete) {
            if (
                previous !== undefined &&
                Math.abs(value(frame) - value(previous)) > epsilon
            ) {
                if (
                    window === undefined ||
                    (frame.t >= window.fromNs && frame.t <= window.toNs)
                )
                    updates.push(frame)
            }
            previous = frame
        }
        const intervals: number[] = []
        for (let i = 1; i < updates.length; i++)
            intervals.push((updates[i]!.t - updates[i - 1]!.t) / 1e6)
        const spanMs =
            updates.length > 1 ? (updates.at(-1)!.t - updates[0]!.t) / 1e6 : 0
        const sorted = [...intervals].sort((a, b) => a - b)
        const near = (target: number) =>
            intervals.length === 0
                ? 0
                : intervals.filter((ms) => Math.abs(ms - target) <= 1).length /
                  intervals.length
        const origin = updates[0]?.t ?? 0
        return {
            frames: complete.length,
            updates: updates.length,
            spanMs,
            hz: spanMs > 0 ? ((updates.length - 1) * 1000) / spanMs : 0,
            intervals,
            medianIntervalMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
            share120: near(FRAME_120_MS),
            share60: near(FRAME_60_MS),
            maxGapMs: sorted.at(-1) ?? 0,
            firstNs: updates[0]?.t,
            samples: updates.map((f) => ({
                ms: (f.t - origin) / 1e6,
                value: value(f),
            })),
        }
    }
}

/**
 * The presented path's discontinuity at a reference instant: a cubic is fitted
 * by least squares to the samples on each side of a split near `markMs`
 * (within `windowMs` of it), and the two cubics are compared at the split.
 * The split is the sample boundary within `searchMs` of the mark whose fits
 * leave the smallest residual. A continuous path reads a position and a
 * velocity step near zero; a handoff jump reads as `stepPx`.
 */
export interface Step {
    /** The split, ms from the first update. */
    readonly atMs: number
    /** Position step at the split, device px (after − before). */
    readonly stepPx: number
    /** Velocity step at the split, device px/s. */
    readonly velocityStep: number
    /** Velocity just before the split, device px/s (scale for the steps). */
    readonly velocity: number
    /** Root-mean-square residual of both fits, device px. */
    readonly rmsPx: number
    readonly samples: number
}

function cubicFit(
    points: readonly { t: number; x: number }[]
): { coef: number[]; rss: number } | undefined {
    if (points.length < 5) return undefined
    const n = 4
    const a = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0))
    for (const { t, x } of points) {
        const basis = [1, t, t * t, t * t * t]
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) a[i]![j]! += basis[i]! * basis[j]!
            a[i]![n]! += basis[i]! * x
        }
    }
    for (let c = 0; c < n; c++) {
        let pivot = c
        for (let r = c + 1; r < n; r++)
            if (Math.abs(a[r]![c]!) > Math.abs(a[pivot]![c]!)) pivot = r
        ;[a[c], a[pivot]] = [a[pivot]!, a[c]!]
        if (Math.abs(a[c]![c]!) < 1e-18) return undefined
        for (let r = 0; r < n; r++) {
            if (r === c) continue
            const f = a[r]![c]! / a[c]![c]!
            for (let k = c; k <= n; k++) a[r]![k]! -= f * a[c]![k]!
        }
    }
    const coef = a.map((row, i) => row[n]! / row[i]!)
    let rss = 0
    for (const { t, x } of points) {
        const fit =
            coef[0]! + coef[1]! * t + coef[2]! * t * t + coef[3]! * t * t * t
        rss += (x - fit) ** 2
    }
    return { coef, rss }
}

export function stepAt(
    samples: Cadence['samples'],
    markMs: number,
    windowMs = 70,
    searchMs = 30
): Step | undefined {
    let best: Step | undefined
    let bestRss = Number.POSITIVE_INFINITY
    for (let i = 1; i < samples.length; i++) {
        const split = (samples[i - 1]!.ms + samples[i]!.ms) / 2
        if (Math.abs(split - markMs) > searchMs) continue
        // seconds from the split, so the coefficients are px, px/s, ...
        const side = (from: number, to: number) =>
            samples
                .filter((s) => s.ms >= from && s.ms < to)
                .map((s) => ({ t: (s.ms - split) / 1000, x: s.value }))
        const before = side(split - windowMs, split)
        const after = side(split, split + windowMs)
        const b = cubicFit(before)
        const a = cubicFit(after)
        if (!b || !a) continue
        const rss = b.rss + a.rss
        if (rss < bestRss) {
            bestRss = rss
            best = {
                atMs: split,
                stepPx: a.coef[0]! - b.coef[0]!,
                velocityStep: a.coef[1]! - b.coef[1]!,
                velocity: b.coef[1]!,
                rmsPx: Math.sqrt(rss / (before.length + after.length)),
                samples: before.length + after.length,
            }
        }
    }
    return best
}

// ---- the optimization gate (session C): frame times and drops -------------

/** Nearest-rank percentile of a non-empty list, `p` in (0, 1]. */
export function percentile(xs: readonly number[], p: number): number {
    if (xs.length === 0) throw new Error('percentile of an empty list')
    if (!(p > 0 && p <= 1)) throw new Error('p must be in (0, 1]')
    const sorted = [...xs].sort((a, b) => a - b)
    return sorted[Math.ceil(p * sorted.length) - 1]!
}

/**
 * Refreshes missed between consecutive frames at `hz`: each interval of k
 * refresh periods (rounded to the nearest whole period) misses k − 1. An
 * interval of 1.4 periods is jitter, one of 1.6 periods missed a refresh.
 */
export function droppedFrames(
    intervals: readonly number[],
    hz: number
): number {
    if (!(hz > 0)) throw new Error('hz must be positive')
    const period = 1000 / hz
    let dropped = 0
    for (const ms of intervals)
        dropped += Math.max(0, Math.round(ms / period) - 1)
    return dropped
}

/** The intervals between consecutive frames, their p95, max and drops. */
export interface IntervalStats {
    readonly intervals: readonly number[]
    readonly p95Ms: number
    readonly maxMs: number
    readonly dropped60: number
    readonly dropped120: number
}

export function intervalStats(
    intervals: readonly number[]
): IntervalStats | undefined {
    if (intervals.length === 0) return undefined
    return {
        intervals,
        p95Ms: percentile(intervals, 0.95),
        maxMs: Math.max(...intervals),
        dropped60: droppedFrames(intervals, 60),
        dropped120: droppedFrames(intervals, 120),
    }
}

/**
 * What the page's frame probe recorded (`scenes.ts` `FrameProbe`), page
 * clock (ms): each frame's `requestAnimationFrame` stamp, the script time
 * from it to the probe (the frame's last callback) and the main-thread time
 * from it to the task that follows the frame's rendering update; and the
 * instant the command (the input) started.
 */
export interface PageFrames {
    readonly raf: readonly number[]
    readonly script: readonly number[]
    readonly main: readonly number[]
    readonly input: number
}

/** One run's page-side frame figures. */
export interface PageFrameStats {
    /** Command start to the probe's callback in the first frame after it, ms. */
    readonly inputToCallbackMs: number
    /** Command start to the end of that frame's main-thread work, ms. */
    readonly inputToFrameMs: number
    /** Main-thread time of the first frame after the command, ms. */
    readonly firstFrameMainMs: number
    /** Every frame of the run (the cold run is judged on these). */
    readonly run: {
        readonly frames: number
        readonly mainMaxMs: number
        readonly intervals: IntervalStats | undefined
    }
    /** The steady window: frames from `steadyFromMs` to `toMs` after the command. */
    readonly steady:
        | {
              readonly frames: number
              readonly rafHz: number
              readonly scriptP95Ms: number
              readonly scriptMaxMs: number
              readonly mainP95Ms: number
              readonly mainMaxMs: number
              readonly intervals: IntervalStats | undefined
          }
        | undefined
}

const gaps = (stamps: readonly number[]): number[] =>
    stamps.slice(1).map((t, i) => t - stamps[i]!)

/**
 * A run's page-side figures; undefined without a frame. The steady window
 * holds the frames whose stamp is `steadyFromMs` to `toMs` after the command.
 */
export function pageFrameStats(
    frames: PageFrames,
    steadyFromMs: number,
    toMs: number
): PageFrameStats | undefined {
    const { raf, script, main, input } = frames
    if (raf.length === 0) return undefined
    const steadyIndex = raf.flatMap((t, i) =>
        t - input >= steadyFromMs && t - input <= toMs ? [i] : []
    )
    const pick = (xs: readonly number[]) => steadyIndex.map((i) => xs[i]!)
    const stamps = pick(raf)
    const steadyMain = pick(main)
    const steadyScript = pick(script)
    return {
        inputToCallbackMs: raf[0]! + script[0]! - input,
        inputToFrameMs: raf[0]! + main[0]! - input,
        firstFrameMainMs: main[0]!,
        run: {
            frames: raf.length,
            mainMaxMs: Math.max(...main),
            intervals: intervalStats(gaps(raf)),
        },
        steady:
            stamps.length < 2
                ? undefined
                : {
                      frames: stamps.length,
                      rafHz:
                          ((stamps.length - 1) * 1000) /
                          (stamps.at(-1)! - stamps[0]!),
                      scriptP95Ms: percentile(steadyScript, 0.95),
                      scriptMaxMs: Math.max(...steadyScript),
                      mainP95Ms: percentile(steadyMain, 0.95),
                      mainMaxMs: Math.max(...steadyMain),
                      intervals: intervalStats(gaps(stamps)),
                  },
    }
}

/** A bundle's parse (R4): `new Function(text)` and its first call, ms. */
export interface ParseTimes {
    readonly bundle: string
    readonly bytes: number
    readonly constructMs: number
    readonly firstCallMs: number
}

/** One run of a gate scene, as the orchestrator keeps it for the summary. */
export interface GateRun {
    readonly cold: boolean
    readonly setupMs?: number | undefined
    readonly page?: PageFrameStats | undefined
    /** From the capture (macOS Tauri only): presented intervals in the steady window. */
    readonly presented?: IntervalStats | undefined
    /** Command to first presented update, display axis (macOS Tauri only), ms. */
    readonly startLatencyMs?: number | undefined
    readonly parse?: ParseTimes | undefined
}

const medianOf = (
    runs: readonly GateRun[],
    read: (run: GateRun) => number | undefined
): number | undefined => {
    const values = runs.flatMap((run) => {
        const v = read(run)
        return typeof v === 'number' && Number.isFinite(v) ? [v] : []
    })
    return values.length === 0 ? undefined : median(values)
}

/** Medians over a scene's runs of one temperature (cold or warm). */
export interface GateFigures {
    readonly runs: number
    readonly setupMs?: number | undefined
    readonly inputToFrameMs?: number | undefined
    readonly firstFrameMainMs?: number | undefined
    /** Steady window (warm) or the whole run (cold). */
    readonly mainP95Ms?: number | undefined
    readonly mainMaxMs?: number | undefined
    readonly scriptP95Ms?: number | undefined
    readonly intervalP95Ms?: number | undefined
    readonly intervalMaxMs?: number | undefined
    readonly dropped60?: number | undefined
    readonly dropped120?: number | undefined
    /** Dropped at the page's own observed frame rate (`raf_probe`). */
    readonly droppedAtRate?: number | undefined
    readonly presentedP95Ms?: number | undefined
    readonly presentedMaxMs?: number | undefined
    readonly presentedDropped60?: number | undefined
    readonly presentedDropped120?: number | undefined
    readonly startLatencyMs?: number | undefined
    readonly constructMs?: number | undefined
    readonly firstCallMs?: number | undefined
}

/**
 * The medians of one temperature's runs. Warm runs are read in their steady
 * window; a cold run over the whole run, since its point is the first frames.
 * `rateHz` is the page's own frame rate, measured in the same session.
 */
export function gateFigures(
    runs: readonly GateRun[],
    rateHz: number | undefined
): GateFigures {
    const cold = runs.length > 0 && runs.every((r) => r.cold)
    const frames = (r: GateRun) =>
        cold ? r.page?.run.intervals : r.page?.steady?.intervals
    return {
        runs: runs.length,
        setupMs: medianOf(runs, (r) => r.setupMs),
        inputToFrameMs: medianOf(runs, (r) => r.page?.inputToFrameMs),
        firstFrameMainMs: medianOf(runs, (r) => r.page?.firstFrameMainMs),
        mainP95Ms: cold
            ? undefined
            : medianOf(runs, (r) => r.page?.steady?.mainP95Ms),
        mainMaxMs: medianOf(runs, (r) =>
            cold ? r.page?.run.mainMaxMs : r.page?.steady?.mainMaxMs
        ),
        scriptP95Ms: cold
            ? undefined
            : medianOf(runs, (r) => r.page?.steady?.scriptP95Ms),
        intervalP95Ms: medianOf(runs, (r) => frames(r)?.p95Ms),
        intervalMaxMs: medianOf(runs, (r) => frames(r)?.maxMs),
        dropped60: medianOf(runs, (r) => frames(r)?.dropped60),
        dropped120: medianOf(runs, (r) => frames(r)?.dropped120),
        droppedAtRate:
            rateHz === undefined
                ? undefined
                : medianOf(runs, (r) => {
                      const i = frames(r)?.intervals
                      return i ? droppedFrames(i, rateHz) : undefined
                  }),
        presentedP95Ms: medianOf(runs, (r) => r.presented?.p95Ms),
        presentedMaxMs: medianOf(runs, (r) => r.presented?.maxMs),
        presentedDropped60: medianOf(runs, (r) => r.presented?.dropped60),
        presentedDropped120: medianOf(runs, (r) => r.presented?.dropped120),
        startLatencyMs: medianOf(runs, (r) => r.startLatencyMs),
        constructMs: medianOf(runs, (r) => r.parse?.constructMs),
        firstCallMs: medianOf(runs, (r) => r.parse?.firstCallMs),
    }
}

/**
 * The device targets of the gate, derived from the goal (native-grade
 * motion: steady 120 Hz on ProMotion, no dropped frame on a low-end
 * iPhone). Targets to confirm on hardware, not measured results.
 */
export interface DeviceTarget {
    readonly label: string
    /** One frame of the device's refresh, ms. */
    readonly frameMs: number
}

export const DEVICE_TARGETS = {
    promotion: { label: 'recent ProMotion iPhone (DQ-1)', frameMs: 1000 / 120 },
    'low-end': { label: 'low-end 60 Hz iPhone (DQ-2)', frameMs: 1000 / 60 },
} as const satisfies Readonly<Record<string, DeviceTarget>>

export type TargetProfile = keyof typeof DEVICE_TARGETS

/** Refresh intervals the input-to-frame target allows (NATIVE_QUALITY.md's tentative input target). */
export const INPUT_INTERVALS = 2

export interface TargetCheck {
    readonly check: string
    readonly value: number | undefined
    readonly limit: number
    /** Undefined when the figure was not measured. */
    readonly met: boolean | undefined
}

/**
 * The head's figures against a profile's targets. A motion scene: warm p95
 * main-thread frame time within one frame, no dropped frame in the steady
 * window at the page's own rate (median run), and the command to the end of
 * its first frame within INPUT_INTERVALS refresh intervals. A parse scene:
 * the cold parse and first run within one frame.
 */
export function targetChecks(
    warm: GateFigures,
    cold: GateFigures,
    target: DeviceTarget,
    rateHz: number | undefined
): TargetCheck[] {
    const check = (
        name: string,
        value: number | undefined,
        limit: number
    ): TargetCheck => ({
        check: name,
        value,
        limit,
        met: value === undefined ? undefined : value <= limit,
    })
    if (cold.constructMs !== undefined || warm.constructMs !== undefined) {
        const total =
            cold.constructMs === undefined || cold.firstCallMs === undefined
                ? undefined
                : cold.constructMs + cold.firstCallMs
        return [check('cold parse + first run, ms', total, target.frameMs)]
    }
    const interval = rateHz ? 1000 / rateHz : target.frameMs
    return [
        check('warm p95 main-thread frame, ms', warm.mainP95Ms, target.frameMs),
        check(
            'warm steady dropped frames at the page rate',
            warm.droppedAtRate,
            0
        ),
        check(
            'warm command to end of first frame, ms',
            warm.inputToFrameMs,
            INPUT_INTERVALS * interval
        ),
    ]
}

export function describe(c: Cadence): string {
    const pct = (x: number) => `${(x * 100).toFixed(1)} %`
    return `${c.updates} updates in ${c.spanMs.toFixed(1)} ms → ${c.hz.toFixed(1)} Hz; median interval ${c.medianIntervalMs.toFixed(2)} ms; 8.33 ms ${pct(c.share120)}, 16.67 ms ${pct(c.share60)}; max gap ${c.maxGapMs.toFixed(2)} ms (${c.frames} complete frames)`
}

// CLI: node analyze.ts <log.ndjson> [position|luma]
if (import.meta.url === `file://${process.argv[1]}`) {
    const [path, signal = 'position'] = process.argv.slice(2)
    if (!path) throw new Error('usage: analyze.ts <log.ndjson> [position|luma]')
    console.log(describe(FrameLog.read(path).cadence(signal as Signal)))
}
