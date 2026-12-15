// The Track B analyser on synthetic frame logs: presented-update cadence, the
// fast window, the Q6 step fit and the hold detector.
//
//   node --test tests/native/analyze.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import {
    blockVerdict,
    calibrationFor,
    catchVerdict,
    DEVICE_TARGETS,
    droppedFrames,
    type Frame,
    FrameLog,
    type GateRun,
    gateFigures,
    INPUT_INTERVALS,
    intervalStats,
    median,
    pageFrameStats,
    percentile,
    sceneVerdict,
    stepAt,
    targetChecks,
} from './analyze.ts'

const MS = 1e6

/** Frames every `periodMs` from t = 0, the marker at `x(ms)` (null: no edge). */
function frames(
    count: number,
    periodMs: number,
    x: (ms: number) => number,
    status = 0
): Frame[] {
    return Array.from({ length: count }, (_, i) => ({
        t: i * periodMs * MS,
        status,
        x: x(i * periodMs),
        luma: 100,
    }))
}

test('a marker moving every 8.33 ms reads 120 Hz with every interval at 8.33 ms', () => {
    const log = new FrameLog(frames(121, 1000 / 120, (ms) => ms / 2))
    const c = log.cadence('position')
    assert.ok(Math.abs(c.hz - 120) < 1e-6)
    assert.equal(c.share120, 1)
    assert.equal(c.share60, 0)
})

test('a 120 fps capture of content that changes every other frame reads 60 Hz', () => {
    const log = new FrameLog(
        frames(121, 1000 / 120, (ms) => Math.floor(ms / (1000 / 60) + 1e-9) * 4)
    )
    const c = log.cadence('position')
    assert.ok(Math.abs(c.hz - 60) < 0.6, `hz ${c.hz}`)
    assert.equal(c.share60, 1)
    assert.equal(c.share120, 0)
})

test('moves under 0.25 px and incomplete frames are not presented updates', () => {
    const still = new FrameLog(
        frames(60, 1000 / 120, (ms) => 10 + (ms % 2 < 1 ? 0.1 : 0))
    )
    assert.equal(still.cadence('position').updates, 0)
    const idle = new FrameLog(frames(60, 1000 / 120, (ms) => ms, 1))
    assert.equal(idle.cadence('position').updates, 0)
})

test('the window keeps only updates inside it', () => {
    const log = new FrameLog(frames(121, 1000 / 120, (ms) => ms))
    const first = log.firstUpdateNs('position')!
    // updates at 8.33 ms … 100 ms (12 of them) fall inside first + 95 ms
    const c = log.cadence('position', { fromNs: first, toNs: first + 95 * MS })
    assert.equal(c.updates, 12)
})

test('qualification rejects insufficient runs, invalid controls and an ineligible session', () => {
    const controls = calibrationFor(
        { hz120: 104, hz60: 59 },
        { hz120: 107, hz60: 60 }
    )
    const good = { hz: 108, share120: 0.72, share60: 0.03 }
    assert.equal(controls.valid, true)
    assert.equal(
        sceneVerdict([good, good, good], controls, true)?.presents120,
        true
    )
    assert.equal(sceneVerdict([good, good], controls, true), undefined)
    assert.equal(sceneVerdict([good, good, good], controls, false), undefined)
    for (const bad of [
        { hz120: 63, hz60: 59 },
        { hz120: 104, hz60: 64 },
        { hz120: 104, hz60: 0 },
        { hz120: Infinity, hz60: 59 },
    ]) {
        const invalid = calibrationFor(bad, { hz120: 107, hz60: 60 })
        assert.equal(invalid.valid, false)
        assert.equal(sceneVerdict([good, good, good], invalid, true), undefined)
    }
})

test('the verdict uses the mathematical median, including an even run count', () => {
    const controls = calibrationFor(
        { hz120: 104, hz60: 59 },
        { hz120: 107, hz60: 60 }
    )
    const slow = { hz: 70, share120: 0.3, share60: 0.4 }
    const fast = { hz: 108, share120: 0.72, share60: 0.03 }
    const v = sceneVerdict([slow, fast, slow, fast], controls, true)!
    assert.equal(v.medianHz, 89)
    assert.equal(v.presents120, false)
})

test('unordered or duplicate capture timestamps are not eligible for cadence', () => {
    const input = frames(4, 1000 / 120, (ms) => ms)
    assert.throws(
        () => new FrameLog([input[0]!, input[2]!, input[1]!]),
        /timestamp/
    )
    assert.throws(
        () => new FrameLog([input[0]!, input[1]!, input[1]!]),
        /timestamp/
    )
})

const path = (ms: number) =>
    2 * (0.5 * 400 * (ms / 1000) ** 2 + 600 * (ms / 1000))

test('step fit: a smooth path reads no step; a 6 px jump at the mark reads 6 px', () => {
    const smooth = new FrameLog(frames(40, 1000 / 120, path)).cadence(
        'position'
    )
    const s = stepAt(smooth.samples, 150)!
    assert.ok(Math.abs(s.stepPx) < 0.05, `smooth step ${s.stepPx}`)
    assert.ok(Math.abs(s.velocityStep) < 5)
    const jumped = new FrameLog(
        frames(40, 1000 / 120, (ms) => path(ms) + (ms > 150 ? 6 : 0))
    ).cadence('position')
    const j = stepAt(jumped.samples, 150)!
    assert.ok(Math.abs(j.stepPx - 6) < 0.05, `jump step ${j.stepPx}`)
})

test('hold detector: a frame held at the mark reads its interval; none reads one frame', () => {
    const steady = new FrameLog(frames(40, 1000 / 120, path))
    assert.ok(
        Math.abs(steady.holdNear('position', 150 * MS)! - 1000 / 120) < 1e-6
    )
    // the marker stands still for two frames after 150 ms, then continues
    const held = (ms: number) =>
        ms > 150 && ms <= 170 ? path(150) : ms > 170 ? path(ms - 20) : path(ms)
    const hold = new FrameLog(frames(40, 1000 / 120, held)).holdNear(
        'position',
        150 * MS
    )!
    assert.ok(hold >= 24, `hold ${hold}`)
    // no fit is needed: two updates suffice, none reads undefined
    const sparse = new FrameLog(frames(3, 1000 / 120, (ms) => ms))
    assert.ok(sparse.holdNear('position', 10 * MS)! > 0)
    const still = new FrameLog(frames(10, 1000 / 120, () => 5))
    assert.equal(still.holdNear('position', 10 * MS), undefined)
})

test('first update: its display time and the step it took from rest', () => {
    const log = new FrameLog(
        frames(10, 1000 / 120, (ms) => (ms < 30 ? 0 : 12 + ms / 10))
    )
    const first = log.firstUpdate('position')!
    assert.equal(first.ns, log.firstUpdateNs('position'))
    assert.ok(Math.abs(first.step - (12 + 33.333 / 10)) < 0.01, `${first.step}`)
})

test('block evidence: a path presented through a 120 ms block counts its updates; a held one reads the hole', () => {
    const period = 1000 / 120
    const through = new FrameLog(frames(60, period, (ms) => ms))
    const kept = through.during('position', 100 * MS, 220 * MS)
    assert.ok(kept.updatesDuring >= 12, `updates ${kept.updatesDuring}`)
    // updates at 8.33 … 91.7 ms move before the block (the first frame is rest)
    assert.equal(kept.updatesBefore, 11)
    assert.ok(Math.abs(kept.longestGapMs - period) < 1e-6)
    // the marker stands still from 100 ms to 220 ms, then continues
    const held = new FrameLog(
        frames(60, period, (ms) => (ms < 100 ? ms : ms <= 220 ? 100 : ms - 120))
    )
    const hole = held.during('position', 100 * MS, 220 * MS)
    assert.equal(hole.updatesDuring, 0)
    assert.ok(hole.longestGapMs >= 120, `gap ${hole.longestGapMs}`)
    assert.ok(Math.abs(hole.blockMs - 120) < 1e-9)
})

test('block and catch verdicts apply the prospective criteria to the median run', () => {
    const run = (
        updatesDuring: number,
        longestGapMs: number,
        updatesBefore = 6
    ) => ({
        updatesBefore,
        updatesDuring,
        longestGapMs,
        blockMs: 120,
    })
    assert.equal(
        blockVerdict([run(13, 18), run(12, 20), run(14, 17)])!.outcome,
        'through'
    )
    assert.equal(
        blockVerdict([run(0, 141), run(0, 147), run(1, 140)])!.outcome,
        'holds'
    )
    assert.equal(
        blockVerdict([run(4, 40), run(5, 50), run(3, 60)])!.outcome,
        'neither'
    )
    assert.equal(blockVerdict([run(13, 18), run(12, 20)]), undefined)
    // a block before the motion has presented MOTION_BEFORE updates judges nothing
    assert.equal(
        blockVerdict([run(13, 18, 2), run(12, 20, 2), run(14, 17, 5)])!.outcome,
        'early'
    )
    assert.deepEqual(catchVerdict([10.9, 12.3, 11.6]), {
        maxHoldMs: 12.3,
        heldFrame: false,
    })
    assert.equal(catchVerdict([10.9, 25.1, 11.6])!.heldFrame, true)
    assert.equal(median([1, 2, 3, 4]), 2.5)
})

// ---- the optimization gate (session C)

test('percentile is nearest-rank and rejects an empty list or p outside (0, 1]', () => {
    const xs = Array.from({ length: 20 }, (_, i) => 20 - i)
    assert.equal(percentile(xs, 0.95), 19)
    assert.equal(percentile(xs, 1), 20)
    assert.equal(percentile([7], 0.5), 7)
    assert.throws(() => percentile([], 0.5))
    assert.throws(() => percentile([1], 0))
    assert.throws(() => percentile([1], 1.5))
})

test('dropped frames: whole missed refreshes per interval, jitter under half a period is none', () => {
    const p120 = 1000 / 120
    assert.equal(
        droppedFrames([p120, p120 * 1.4, p120 * 1.6, p120 * 3], 120),
        0 + 0 + 1 + 2
    )
    // the same intervals at 60 Hz: 8.33 ms rounds to 0 periods, never negative
    assert.equal(droppedFrames([p120, 1000 / 60, 50], 60), 0 + 0 + 2)
    assert.throws(() => droppedFrames([16], 0))
    const stats = intervalStats([p120, p120, p120 * 2])
    assert.ok(stats)
    assert.equal(stats.maxMs, p120 * 2)
    assert.equal(stats.dropped120, 1)
    assert.equal(stats.dropped60, 0)
    assert.equal(intervalStats([]), undefined)
})

/** A probe record: frames every `period` ms from `start`, main and script per frame. */
function probe(
    count: number,
    period: number,
    start: number,
    main: (i: number) => number,
    input = 0
) {
    return {
        raf: Array.from({ length: count }, (_, i) => start + i * period),
        script: Array.from({ length: count }, (_, i) => main(i) / 2),
        main: Array.from({ length: count }, (_, i) => main(i)),
        input,
    }
}

test('page frame stats: the first frame after the command and a steady window apart from it', () => {
    const p = 1000 / 120
    // a 12 ms first frame (the command's work), then 2 ms frames
    const frames = probe(121, p, 4, (i) => (i === 0 ? 12 : 2))
    const stats = pageFrameStats(frames, 150, 900)
    assert.ok(stats)
    assert.equal(stats.firstFrameMainMs, 12)
    assert.equal(stats.inputToFrameMs, 4 + 12)
    assert.equal(stats.inputToCallbackMs, 4 + 6)
    assert.equal(stats.run.frames, 121)
    assert.equal(stats.run.mainMaxMs, 12)
    assert.ok(stats.steady)
    assert.equal(stats.steady.mainMaxMs, 2)
    assert.ok(Math.abs(stats.steady.rafHz - 120) < 1e-9)
    assert.equal(stats.steady.intervals?.dropped120, 0)
    // a steady window with fewer than two frames reads none
    assert.equal(pageFrameStats(frames, 990, 995)?.steady, undefined)
    assert.equal(
        pageFrameStats(
            probe(0, p, 0, () => 1),
            0,
            1
        ),
        undefined
    )
})

test('gate figures: warm runs read their steady window, cold runs the whole run; medians across runs', () => {
    const p = 1000 / 120
    const run = (cold: boolean, firstMain: number, hole: boolean): GateRun => {
        const frames = probe(121, p, 2, (i) => (i === 0 ? firstMain : 3))
        // a missed refresh in the steady window of one run
        const raf = hole
            ? frames.raf.map((t, i) => (i >= 60 ? t + p : t))
            : frames.raf
        return { cold, page: pageFrameStats({ ...frames, raf }, 150, 900) }
    }
    const warm = gateFigures(
        [run(false, 10, false), run(false, 20, true), run(false, 30, false)],
        120
    )
    assert.equal(warm.runs, 3)
    assert.equal(warm.firstFrameMainMs, 20)
    assert.equal(warm.mainP95Ms, 3)
    assert.equal(warm.droppedAtRate, 0)
    assert.equal(warm.dropped120, 0)
    const cold = gateFigures([run(true, 40, true)], 120)
    // a cold run is judged over the whole run: its first frame counts
    assert.equal(cold.mainP95Ms, undefined)
    assert.equal(cold.mainMaxMs, 40)
    assert.equal(cold.dropped120, 1)
    assert.equal(gateFigures([], undefined).runs, 0)
})

test('device targets: a frame budget per profile; a figure not measured is neither met nor failed', () => {
    const target = DEVICE_TARGETS.promotion
    const checks = targetChecks(
        { runs: 3, mainP95Ms: 4, droppedAtRate: 0, inputToFrameMs: 30 },
        { runs: 1 },
        target,
        120
    )
    assert.deepEqual(
        checks.map((c) => c.met),
        [true, true, false]
    )
    assert.equal(checks[2]!.limit, (INPUT_INTERVALS * 1000) / 120)
    const unmeasured = targetChecks({ runs: 0 }, { runs: 0 }, target, undefined)
    assert.deepEqual(
        unmeasured.map((c) => c.met),
        [undefined, undefined, undefined]
    )
    const parse = targetChecks(
        { runs: 3, constructMs: 1, firstCallMs: 1 },
        { runs: 1, constructMs: 9, firstCallMs: 2 },
        DEVICE_TARGETS['low-end'],
        60
    )
    assert.equal(parse.length, 1)
    assert.equal(parse[0]!.value, 11)
    assert.equal(parse[0]!.met, true)
})
