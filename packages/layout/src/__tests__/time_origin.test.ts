// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    createManualClock,
    type ManualClock,
} from '../../../core/src/testing/index'
import type { Box } from '../geometry'
import type { LayoutMotion } from '../motion'
import { linkPresence } from '../presence_link'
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

/** §5.8 crossfade opacities at the lead's progress `p` (a new handoff: from_L = 0, from_F = 1). */
function leadOpacity(p: number): number {
    const x = Math.min(1, p / 0.5)
    return Math.sqrt(1 - (1 - x) ** 2)
}

function followerOpacity(p: number): number {
    return 1 - Math.min(1, Math.max(0, (p - 0.5) / 0.45))
}

function opacityOf(e: HTMLElement): number {
    return e.style.opacity === '' ? 1 : Number(e.style.opacity)
}

/** A running clock whose last frame was `gap` ms ago: the next commit lands between frames. */
function runningClock(gap: number): { mc: ManualClock; previous: number } {
    const mc = createManualClock()
    mc.clock.subscribe({
        update() {
            // keeps the loop running across the commit
        },
    })
    mc.frame(1000 / 60)
    const previous = mc.now
    mc.advance(gap)
    return { mc, previous }
}

const OPACITY_TOL = 1e-3

describe('§4.5 a pair runs on one time origin', () => {
    it("a crossfade's fades start with the lead's track: position, lead and follower opacity stay in step", () => {
        for (const schedule of SCHEDULES) {
            const mc = createManualClock()
            const group = createLayoutGroup({ clock: mc.clock, motion: linear })
            const card = element({ x: 0, y: 100, w: 80, h: 80 })
            const other = element({ x: 0, y: 300, w: 80, h: 80 })
            let exiting = false
            const link = {
                get exiting() {
                    return exiting
                },
                opacity: false as const,
                hold() {
                    // presence's release is not under test
                },
            }
            group.add(card, { layoutId: 'pair', radius: false })
            group.add(other)
            linkPresence(card, link)
            group.capture()
            void group.flush()
            // another track keeps the scope running, so the frame's dt is not
            // the time since the handoff: only the shared origin keeps the
            // fades on the lead's clock
            group.capture()
            model.place(other, { x: 200, y: 300, w: 80, h: 80 })
            void group.flush()
            const start = mc.now
            const driver = new FrameDriver(mc, schedule, start)
            driver.until(start + COMMON)
            mc.advance(3)

            exiting = true
            group.capture()
            const sheet = element({ x: 300, y: 100, w: 80, h: 80 })
            group.add(sheet, { layoutId: 'pair', radius: false })
            const origin = mc.now
            void group.flush()

            const label = `crossfade ${schedule.name}`
            let frames = 0
            while (driver.upcoming - origin <= 280) {
                const t = driver.frame()
                const p = Math.min(1, (t - origin) / 1000 / 0.3)
                frames += 1
                expect(
                    Math.abs(model.rect(sheet).x - 300 * p),
                    `${label}: lead x at t = ${(t - origin).toFixed(3)} ms`
                ).toBeLessThanOrEqual(TOL)
                expect(
                    Math.abs(opacityOf(sheet) - leadOpacity(p)),
                    `${label}: lead opacity at p = ${p.toFixed(4)}`
                ).toBeLessThanOrEqual(OPACITY_TOL)
                expect(
                    Math.abs(opacityOf(card) - followerOpacity(p)),
                    `${label}: follower opacity at p = ${p.toFixed(4)}`
                ).toBeLessThanOrEqual(OPACITY_TOL)
            }
            expect(frames).toBeGreaterThan(5)
            group.dispose()
        }
    })

    it("a take before any frame drew the commit keeps the size channel on its track's origin", () => {
        for (const schedule of SCHEDULES) {
            const { mc, previous } = runningClock(5)
            const group = createLayoutGroup({ clock: mc.clock, motion: linear })
            const el = element({ x: 0, y: 100, w: 80, h: 80 })
            group.add(el)
            group.capture()
            void group.flush()
            group.capture()
            model.place(el, { x: 300, y: 100, w: 160, h: 160 })
            const origin = mc.now
            void group.flush()
            // the take lands 4 ms after the commit, before any frame drew it
            mc.advance(4)
            const handle = group.take(el)
            const driver = new FrameDriver(mc, schedule, previous)
            const trace = new Trace(`held size ${schedule.name}`)
            while (driver.upcoming - origin <= 280) {
                const t = driver.frame()
                const tau = Math.min(1, (t - origin) / 1000 / 0.3)
                trace.record(t, model.rect(el).w, 80 + 80 * tau)
            }
            trace.assert()
            void handle.cancel()
            group.dispose()
        }
    })

    // 5.A R7: the take continues a kept timeline's size (no freeze); the
    // release's origin still counts its time from the last painted frame
    it('a size continued at the take keeps its rate through the release, and the origin starts from the last painted frame', () => {
        for (const schedule of SCHEDULES) {
            const mc = createManualClock()
            const group = createLayoutGroup({ clock: mc.clock, motion: linear })
            const parent = element({ x: 0, y: 100, w: 400, h: 400 })
            const child = element({ x: 20, y: 120, w: 80, h: 80 })
            parent.append(child)
            group.add(parent)
            group.add(child)
            group.capture()
            void group.flush()
            group.capture()
            // the child grows and moves: its origin channel (the rect model's
            // transform-origin is 0 0, the left edge) and its size both run
            model.place(child, { x: 60, y: 120, w: 160, h: 160 })
            const start = mc.now
            void group.flush()
            const driver = new FrameDriver(mc, schedule, start)
            driver.until(start + COMMON / 2)
            // a commit that leaves the child's track untouched keeps it as a
            // pose timeline under its parent (§5.7 path 1): the take continues
            // its presented size at the timeline's rate toward A (§5.10)
            group.capture()
            void group.flush()
            const last = driver.until(start + COMMON)
            mc.advance(3)
            const handle = group.take(child)
            const b = model.rect(child)
            expect(b.w).toBeGreaterThan(90)
            expect(b.w).toBeLessThan(150)
            // the size channel: b at the last painted frame, 80 px per 0.3 s
            const size = (t: number) =>
                Math.min(160, b.w + (80 / 0.3) * ((t - last) / 1000))
            const label = `continued size ${schedule.name}`
            for (let k = 0; k < 2; k++) {
                const t = driver.frame()
                expect(
                    Math.abs(model.rect(child).w - size(t)),
                    `${label}: held size at t = ${(t - last).toFixed(3)} ms`
                ).toBeLessThanOrEqual(TOL)
            }
            const painted = driver.frame()
            const at = model.rect(child)
            // the finger lets go between frames
            mc.advance(3)
            void handle.release()
            // §5.2: a release is a moving start, k = v·D + (B − A)·e′(0), so with
            // v = 0 the origin leaves at rest, c(τ) = A + (B − A)(1 − τ) +
            // (B − A)τ(1 − τ)², counting τ from the last painted frame (§4.5),
            // not from the release; the size keeps its continuation
            const bx = at.x
            const ax = 60
            expect(bx).toBeGreaterThan(25)
            expect(bx).toBeLessThan(55)
            const origin = (tau: number) =>
                ax + (bx - ax) * (1 - tau) + (bx - ax) * tau * (1 - tau) ** 2
            let frames = 0
            while (driver.upcoming - painted <= 280) {
                const t = driver.frame()
                const tau = Math.min(1, (t - painted) / 1000 / 0.3)
                const r = model.rect(child)
                frames += 1
                expect(
                    Math.abs(r.x - origin(tau)),
                    `${label}: origin at t = ${(t - painted).toFixed(3)} ms`
                ).toBeLessThanOrEqual(TOL)
                expect(
                    Math.abs(r.w - size(t)),
                    `${label}: size at t = ${(t - last).toFixed(3)} ms`
                ).toBeLessThanOrEqual(TOL)
            }
            expect(frames).toBeGreaterThan(5)
            group.dispose()
        }
    })
})

describe('§5.7, §9.4 a reduced-motion toggle re-plans a running track', () => {
    it('maxDuration re-plans a plain running track at the next flush from its presented box, carrying its velocity', () => {
        const slow: LayoutMotion = { duration: 0.6, timing: timing.linear() }
        for (const schedule of SCHEDULES) {
            const mc = createManualClock()
            const group = createLayoutGroup({
                clock: mc.clock,
                motion: slow,
                reducedMotion: { maxDuration: 0.2 },
            })
            const el = element(box(0))
            group.add(el)
            group.capture()
            void group.flush()
            group.capture()
            model.place(el, box(300))
            const origin = mc.now
            void group.flush()
            const driver = new FrameDriver(mc, schedule, origin)
            driver.until(origin + COMMON)
            const painted = mc.now
            const b = model.rect(el).x
            const v = 300 / 0.6
            expect(b).toBeCloseTo((v * (painted - origin)) / 1000, 4)
            // the mode turns on between frames; the next flush (nothing else
            // changed) re-plans the track: same presented box, no jump
            mc.setReducedMotion(true)
            mc.advance(3)
            group.capture()
            void group.flush()
            expect(model.rect(el).x).toBeCloseTo(b, 6)
            // §5.2 with the clamped duration D' = 0.2 s: c(τ) = A + (B − A)(1 − τ)
            // + kτ(1 − τ)², k = v·D' + (B − A), τ from the last painted frame (§4.5)
            const d = 0.2
            const k = v * d + (b - 300)
            const trace = new Trace(`reduced re-plan ${schedule.name}`)
            while (driver.upcoming - painted <= 260) {
                const t = driver.frame()
                const tau = Math.min(1, (t - painted) / 1000 / d)
                trace.record(
                    t,
                    model.rect(el).x,
                    300 + (b - 300) * (1 - tau) + k * tau * (1 - tau) ** 2
                )
            }
            trace.assert()
            expect(model.rect(el).x).toBe(300)
            group.dispose()
        }
    })
})
