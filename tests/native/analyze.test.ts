// The Track B analyser on synthetic frame logs: presented-update cadence, the
// fast window, the Q6 step fit and the hold detector.
//
//   node --test tests/native/analyze.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { type Frame, FrameLog, stepAt } from './analyze.ts'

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
    const steady = new FrameLog(frames(40, 1000 / 120, path)).cadence(
        'position'
    )
    assert.ok(Math.abs(stepAt(steady.samples, 150)!.holdMs - 1000 / 120) < 1e-6)
    // the marker stands still for two frames after 150 ms, then continues
    const held = (ms: number) =>
        ms > 150 && ms <= 170 ? path(150) : ms > 170 ? path(ms - 20) : path(ms)
    const c = new FrameLog(frames(40, 1000 / 120, held)).cadence('position')
    assert.ok(
        stepAt(c.samples, 150)!.holdMs >= 24,
        `hold ${stepAt(c.samples, 150)!.holdMs}`
    )
})
