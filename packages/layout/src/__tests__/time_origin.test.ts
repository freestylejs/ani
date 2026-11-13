// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    createManualClock,
    type ManualClock,
} from '../../../core/src/testing/index'
import type { Box } from '../geometry'
import type { LayoutMotion } from '../motion'
import { createLayoutGroup } from '../scope'
import type { LayoutGroup } from '../types'
import { springOracle } from './oracle'
import { createRectModel, type RectModel } from './rect_model'

/**
 * R1 dt-invariance oracle (§4.5, §5.10): a track's time starts at its origin,
 * the instant its start state was true. Sampled at 30/60/120/144 Hz and with a
 * 24 ms hiccup, every painted frame of the same scene sits on the closed-form
 * trajectory measured from that origin (≤ 0.05 px), so positions at the
 * timestamps the schedules share agree across frame rates.
 */

const TOL = 0.05
/** A timestamp every schedule paints: 1/6 s is a whole number of frames at each rate. */
const COMMON = 1000 / 6
const D = 0.5
const spring: LayoutMotion = { type: 'spring', duration: D, bounce: 0 }
const linear: LayoutMotion = { duration: 0.3, timing: timing.linear() }

interface Schedule {
    readonly name: string
    /** The interval (ms) of the frame `k` frames after the scene's origin frame. */
    readonly interval: (k: number) => number
}

const rate = (hz: number): Schedule => ({
    name: `${hz} Hz`,
    interval: () => 1000 / hz,
})

/** 60 Hz with one 24 ms frame mid-flight, realigned by the frame after it. */
const hiccup: Schedule = {
    name: '60 Hz + 24 ms hiccup',
    interval: (k) => (k === 3 ? 24 : k === 4 ? 2000 / 60 - 24 : 1000 / 60),
}

const SCHEDULES: readonly Schedule[] = [
    rate(30),
    rate(60),
    rate(120),
    rate(144),
    hiccup,
]

let model: RectModel

beforeEach(() => {
    model = createRectModel()
    window.requestAnimationFrame = () => 0
    window.cancelAnimationFrame = () => {
        // the frame marker's window half never runs in these scenes
    }
    vi.spyOn(console, 'warn').mockImplementation(() => {
        // the assertions use boxes
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

function element(at: Box): HTMLElement {
    const e = document.createElement('div')
    document.body.append(e)
    model.place(e, at)
    Object.defineProperty(e, 'offsetLeft', {
        configurable: true,
        get: () => model.layout(e).x,
    })
    Object.defineProperty(e, 'offsetTop', {
        configurable: true,
        get: () => model.layout(e).y,
    })
    return e
}

const box = (x: number): Box => ({ x, y: 100, w: 80, h: 80 })

/**
 * Drives the manual clock on absolute frame times: frame `k` of the schedule
 * lands at `start + Σ intervals`, so every schedule meets the common
 * timestamps without accumulated error.
 */
class FrameDriver {
    private k = 0
    private next: number

    constructor(
        private readonly mc: ManualClock,
        private readonly schedule: Schedule,
        start: number
    ) {
        this.next = start + schedule.interval(0)
    }

    /** The time of the next frame. */
    get upcoming(): number {
        return this.next
    }

    /** Runs the next frame and returns its timestamp. */
    frame(before?: (t: number) => void): number {
        const t = this.next
        before?.(t)
        this.mc.frame(t - this.mc.now)
        this.k += 1
        this.next = t + this.schedule.interval(this.k)
        return t
    }

    /** Runs frames up to and including `until` (within 1e-6 ms). */
    until(until: number, before?: (t: number) => void): number {
        let t = Number.NaN
        while (this.next <= until + 1e-6) t = this.frame(before)
        return t
    }
}

/** The closed-form spring position of a channel from `b` toward `a` with `v0`, `tau` s after its origin. */
function springAt(b: number, a: number, v0: number, tau: number): number {
    return a + springOracle(D, 0, b - a, v0, tau).d
}

function springRateAt(b: number, a: number, v0: number, tau: number): number {
    return springOracle(D, 0, b - a, v0, tau).v
}

interface Sample {
    readonly t: number
    readonly x: number
    readonly expected: number
}

/** Records the scene's frames and checks each against the oracle. */
class Trace {
    readonly samples: Sample[] = []

    constructor(private readonly label: string) {}

    record(t: number, x: number, expected: number): void {
        this.samples.push({ t, x, expected })
    }

    worst(): { error: number; at: number } {
        let error = 0
        let at = Number.NaN
        for (const s of this.samples) {
            const e = Math.abs(s.x - s.expected)
            if (e > error) {
                error = e
                at = s.t
            }
        }
        return { error, at }
    }

    assert(): void {
        const { error, at } = this.worst()
        expect(
            error,
            `${this.label}: worst ${error.toFixed(4)} px at t = ${at.toFixed(3)} ms`
        ).toBeLessThanOrEqual(TOL)
    }
}

/** Positions at the timestamps every schedule painted agree across the schedules. */
function assertAgreement(traces: ReadonlyMap<string, Trace>, origin: number) {
    const key = (t: number) => Math.round((t - origin) * 1000)
    const byTime = new Map<number, number[]>()
    for (const trace of traces.values()) {
        for (const s of trace.samples) {
            const list = byTime.get(key(s.t)) ?? []
            list.push(s.x)
            byTime.set(key(s.t), list)
        }
    }
    let shared = 0
    for (const xs of byTime.values()) {
        if (xs.length !== traces.size) continue
        shared += 1
        const spread = Math.max(...xs) - Math.min(...xs)
        expect(spread).toBeLessThanOrEqual(TOL)
    }
    expect(shared).toBeGreaterThanOrEqual(2)
}

interface Scene {
    readonly mc: ManualClock
    readonly group: LayoutGroup
    readonly el: HTMLElement
    x(): number
}

function scene(motion: LayoutMotion, at = 0): Scene {
    const mc = createManualClock()
    const group = createLayoutGroup({ clock: mc.clock, motion })
    const el = element(box(at))
    group.add(el)
    group.capture()
    void group.flush()
    return { mc, group, el, x: () => model.rect(el).x }
}

/** Moves the element's layout to `x` in one captured flush (the commit). */
function commit(s: Scene, x: number): void {
    s.group.capture()
    model.place(s.el, box(x))
    void s.group.flush()
}

describe('R1 dt-invariance oracle (§4.5, §5.10)', () => {
    it('a from-rest commit starts its time at the flush, on an idle clock', () => {
        const traces = new Map<string, Trace>()
        for (const schedule of SCHEDULES) {
            const s = scene(linear)
            const origin = s.mc.now
            commit(s, 300)
            const trace = new Trace(`idle ${schedule.name}`)
            const driver = new FrameDriver(s.mc, schedule, origin)
            while (driver.upcoming - origin <= 340) {
                const t = driver.frame()
                const tau = (t - origin) / 1000 / 0.3
                trace.record(t, s.x(), 300 * Math.min(1, tau))
            }
            trace.assert()
            traces.set(schedule.name, trace)
            s.group.dispose()
        }
        assertAgreement(traces, 0)
    })

    it('a from-rest commit between frames of a running clock starts at the commit', () => {
        for (const schedule of SCHEDULES) {
            const s = scene(linear)
            s.mc.clock.subscribe({
                update() {
                    // keeps the loop running across the commit
                },
            })
            s.mc.frame(1000 / 60)
            const previous = s.mc.now
            s.mc.advance(5)
            const origin = s.mc.now
            commit(s, 300)
            const trace = new Trace(`running ${schedule.name}`)
            const driver = new FrameDriver(s.mc, schedule, previous)
            while (driver.upcoming - origin <= 260) {
                const t = driver.frame()
                const tau = (t - origin) / 1000 / 0.3
                trace.record(t, s.x(), 300 * Math.min(1, tau))
            }
            trace.assert()
            s.group.dispose()
        }
    })

    it('a second commit into a running scope starts at its own flush, not at the frame before it', () => {
        for (const schedule of SCHEDULES) {
            const mc = createManualClock()
            const group = createLayoutGroup({ clock: mc.clock, motion: linear })
            const first = element(box(0))
            const second = element({ x: 0, y: 300, w: 80, h: 80 })
            group.add(first)
            group.add(second)
            group.capture()
            void group.flush()
            group.capture()
            model.place(first, box(300))
            void group.flush()
            const start = mc.now
            const driver = new FrameDriver(mc, schedule, start)
            driver.until(start + COMMON)
            mc.advance(3)
            const origin = mc.now
            group.capture()
            model.place(second, { x: 200, y: 300, w: 80, h: 80 })
            void group.flush()
            const trace = new Trace(`second commit ${schedule.name}`)
            while (driver.upcoming - origin <= 260) {
                const t = driver.frame()
                const tau = (t - origin) / 1000 / 0.3
                trace.record(t, model.rect(second).x, 200 * Math.min(1, tau))
            }
            trace.assert()
            group.dispose()
        }
    })

    it('a retarget mid-flight continues from the last painted frame', () => {
        const traces = new Map<string, Trace>()
        for (const schedule of SCHEDULES) {
            const s = scene(spring)
            const origin = s.mc.now
            commit(s, 400)
            const driver = new FrameDriver(s.mc, schedule, origin)
            const first = new Trace(`retarget ${schedule.name} (first track)`)
            driver.until(origin + COMMON)
            const painted = s.mc.now
            const tauC = (painted - origin) / 1000
            first.record(painted, s.x(), springAt(0, 400, 0, tauC))
            first.assert()
            const bc = springAt(0, 400, 0, tauC)
            const vc = springRateAt(0, 400, 0, tauC)
            s.mc.advance(3)
            commit(s, 100)
            const trace = new Trace(`retarget ${schedule.name}`)
            while (driver.upcoming - painted <= 340) {
                const t = driver.frame()
                trace.record(
                    t,
                    s.x(),
                    springAt(bc, 100, vc, (t - painted) / 1000)
                )
            }
            trace.assert()
            traces.set(schedule.name, trace)
            s.group.dispose()
        }
        assertAgreement(traces, 0)
    })

    it('a release with velocity after painted drag frames continues from the last painted frame', () => {
        const traces = new Map<string, Trace>()
        const v = 2000
        for (const schedule of SCHEDULES) {
            const s = scene(spring)
            const origin = s.mc.now
            const handle = s.group.take(s.el)
            const driver = new FrameDriver(s.mc, schedule, origin)
            driver.until(origin + COMMON, (t) => {
                handle.move({ x: (v * (t - origin)) / 1000, y: 0 })
            })
            const painted = s.mc.now
            const b = (v * (painted - origin)) / 1000
            expect(s.x()).toBeCloseTo(b, 4)
            s.mc.advance(3)
            void handle.release({ x: v, y: 0 })
            const trace = new Trace(`release ${schedule.name}`)
            while (driver.upcoming - painted <= 340) {
                const t = driver.frame()
                trace.record(t, s.x(), springAt(b, 0, v, (t - painted) / 1000))
            }
            // the first painted frame after the release is the trajectory at
            // that frame's dt, not a repeat of the painted frame (a stall)
            expect(Math.abs(trace.samples[0]!.x - b)).toBeGreaterThan(1)
            trace.assert()
            traces.set(schedule.name, trace)
            s.group.dispose()
        }
        assertAgreement(traces, 0)
    })

    it('a release of a hold no frame has drawn starts from rest at the release instant', () => {
        const v = 1500
        for (const schedule of SCHEDULES) {
            const s = scene(spring)
            const handle = s.group.take(s.el)
            const armed = s.mc.now
            s.mc.advance(4)
            const origin = s.mc.now
            void handle.release({ x: v, y: 0 })
            const trace = new Trace(`unpainted release ${schedule.name}`)
            const driver = new FrameDriver(s.mc, schedule, armed)
            while (driver.upcoming - origin <= 250) {
                const t = driver.frame()
                trace.record(t, s.x(), springAt(0, 0, v, (t - origin) / 1000))
            }
            expect(trace.samples[0]!.x).toBeGreaterThan(0)
            trace.assert()
            s.group.dispose()
        }
    })
})
