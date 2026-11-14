// @freestylejs/ani-gesture in real browsers (production-grade task 4.A): the
// reference traces (packages/gesture/src/__tests__/traces.ts) replayed as real
// pointer input (Playwright's mouse) through `createPointerSession`.
//
// The gate is the contract on the browser's own events: the release velocity
// the session reports equals the contract computed from the events an
// independent capture-phase listener saw (their own `timeStamp`s, coalesced
// samples included), within 1e-6 px/s, and capture is held for the gesture
// and released once. The replay is paced to the trace's times, but real
// dispatch times drift with load, so the trace's closed-form velocity is
// reported beside it as a proxy, never gated (G4).
import { createPointerSession } from '@freestylejs/ani-gesture'
import {
    type PointerTrace,
    TRACES,
} from '../../../packages/gesture/src/__tests__/traces'

declare global {
    interface Window {
        aniPointerInput: (
            kind: 'move' | 'down' | 'up',
            x?: number,
            y?: number
        ) => Promise<void>
        /** Chromium only: a trace dispatched with its own event times. */
        aniPointerTrace: (
            steps: {
                type: 'down' | 'move' | 'up'
                x: number
                y: number
                t: number
            }[],
            base: number
        ) => Promise<void>
    }
}

export const pageOptions = {}
export const knownFailures: Record<string, string> = {}
/** The timed replay dispatches through Chromium's DevTools protocol. */
export const chromiumOnly = ['GT1', 'GT2', 'GT3', 'GT4', 'GT5', 'GT6', 'GT7']

/** Where trace coordinate (0, 0) lands in the viewport. */
const ORIGIN = { x: 400, y: 300 }
const TOLERANCE_PX_S = 1e-6

interface Seen {
    readonly x: number
    readonly y: number
    readonly time: number
}

/**
 * The contract, written from its statement (packages/gesture/README.md, "The
 * release-velocity contract") over the observed samples: same-time samples
 * keep the latest position, an earlier time restarts the history, and the
 * velocity is the mean from the oldest sample 8–80 ms older than the newest.
 */
function contract(seen: readonly Seen[]): { x: number; y: number } {
    let history: Seen[] = []
    for (const s of seen) {
        const last = history.at(-1)
        if (last && s.time < last.time) history = [s]
        else if (last && s.time === last.time) history[history.length - 1] = s
        else history.push(s)
    }
    const newest = history.at(-1)
    if (!newest) return { x: 0, y: 0 }
    const base = history.find(
        (s) => newest.time - s.time >= 8 && newest.time - s.time <= 80
    )
    if (!base) return { x: 0, y: 0 }
    const seconds = (newest.time - base.time) / 1000
    return {
        x: (newest.x - base.x) / seconds,
        y: (newest.y - base.y) / seconds,
    }
}

async function until(time: number): Promise<void> {
    while (performance.now() < time) {
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

type Driver = 'paced' | 'timed'

/**
 * The trace's own times as event timestamps (timed replay) leave only the
 * browser's timestamp coarsening (≤ 0.1 ms per event) between the observed
 * events and the trace. The timed replay asserts exactly that: every trace
 * event is delivered, at its position, within the coarsening of its time.
 * With the release velocity equal to the contract on the delivered events
 * (checked for both drivers), the chain to the trace's closed form is
 * complete; the closed form on the exact trace is the unit tests' (traces.ts).
 *
 * The velocity itself is not compared with the closed form here: the window
 * is a cut (§velocity contract, 80 ms), and a trace sample on its boundary
 * (GT3, GT5: t = 120 with the lift at 200) falls in or out of it with 0.1 ms
 * of coarsening, which moves the velocity by a whole sample, not by 1 %.
 */
const TIMED_POSITION_PX = 0.01
/** Two coarsened timestamps (the event's and the press's), 0.1 ms each. */
const TIMED_TIME_MS = 0.2

/** How the delivered events differ from the trace (timed replay). */
function delivery(trace: PointerTrace, seen: readonly Seen[]): string[] {
    const samples = trace.samples
    if (seen.length !== samples.length)
        return [
            `${seen.length} events delivered for a trace of ${samples.length}`,
        ]
    const t0 = seen[0]!.time
    const s0 = samples[0]!.time
    const problems: string[] = []
    samples.forEach((sample, i) => {
        const e = seen[i]!
        const dx = Math.hypot(
            e.x - (ORIGIN.x + sample.x),
            e.y - (ORIGIN.y + sample.y)
        )
        const dt = Math.abs(e.time - t0 - (sample.time - s0))
        if (!(dx <= TIMED_POSITION_PX) || !(dt <= TIMED_TIME_MS))
            problems.push(
                `event ${i} delivered at (${e.x}, ${e.y}) +${(e.time - t0).toFixed(2)} ms, trace (${ORIGIN.x + sample.x}, ${ORIGIN.y + sample.y}) +${sample.time - s0} ms`
            )
    })
    return problems
}

async function replay(
    trace: PointerTrace,
    driver: Driver = 'paced'
): Promise<string> {
    const surface = document.createElement('div')
    surface.style.cssText =
        'position:fixed;inset:0;touch-action:none;background:transparent'
    document.body.append(surface)
    const seen: Seen[] = []
    const record = (event: PointerEvent): void => {
        let previous = seen.at(-1)?.time ?? Number.NEGATIVE_INFINITY
        for (const e of event.getCoalescedEvents?.() ?? []) {
            if (e.timeStamp < previous || e.timeStamp > event.timeStamp)
                continue
            seen.push({ x: e.clientX, y: e.clientY, time: e.timeStamp })
            previous = e.timeStamp
        }
        seen.push({
            x: event.clientX,
            y: event.clientY,
            time: event.timeStamp,
        })
    }
    const listen = (type: string) =>
        surface.addEventListener(
            type,
            (event) => {
                const e = event as PointerEvent
                if (type === 'pointerdown') {
                    seen.length = 0
                    seen.push({ x: e.clientX, y: e.clientY, time: e.timeStamp })
                } else record(e)
            },
            { capture: true }
        )
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) listen(type)

    let ended: { x: number; y: number } | null = null
    let captured = 0
    let starts = 0
    const problems: string[] = []
    const session = createPointerSession(surface, {
        onStart(frame) {
            starts += 1
            if (!frame.element.hasPointerCapture(frame.pointerId))
                problems.push('no pointer capture at start')
        },
        onMove(frame) {
            if (frame.element.hasPointerCapture(frame.pointerId)) captured += 1
        },
        onEnd(frame) {
            ended = { ...frame.velocity }
        },
        onCancel(_, reason) {
            problems.push(`cancelled: ${reason}`)
        },
    })
    try {
        const [first, ...rest] = trace.samples
        const at = (s: Seen) => [ORIGIN.x + s.x, ORIGIN.y + s.y] as const
        if (driver === 'timed') {
            const steps = trace.samples.map((sample, i) => ({
                type:
                    i === 0
                        ? ('down' as const)
                        : i === trace.samples.length - 1
                          ? ('up' as const)
                          : ('move' as const),
                x: ORIGIN.x + sample.x,
                y: ORIGIN.y + sample.y,
                t: sample.time - first!.time,
            }))
            const base = Date.now() / 1000
            await window.aniPointerTrace(
                [
                    { type: 'move', x: steps[0]!.x, y: steps[0]!.y, t: -50 },
                    ...steps,
                ],
                base
            )
            return finish(trace.samples.length > 2)
        }
        await window.aniPointerInput('move', ...at(first!))
        const t0 = performance.now()
        await window.aniPointerInput('down')
        const last = rest.pop()!
        for (const s of rest) {
            await until(t0 + (s.time - first!.time))
            await window.aniPointerInput('move', ...at(s))
        }
        await until(t0 + (last.time - first!.time))
        const [lx, ly] = at(last)
        const current = seen.at(-1)
        if (!current || current.x !== lx || current.y !== ly)
            await window.aniPointerInput('move', lx, ly)
        await window.aniPointerInput('up')
        return finish(trace.samples.length > 2)
    } finally {
        session.destroy()
        surface.remove()
    }

    function finish(moved: boolean): string {
        if (starts !== 1) problems.push(`${starts} starts`)
        if (moved && captured === 0)
            problems.push('no move ran under pointer capture')
        if (surface.hasPointerCapture(1)) problems.push('capture not released')
        if (session.active) problems.push('the gesture is still active')
        if (ended === null) {
            problems.push('no release')
        } else {
            const got = ended as { x: number; y: number }
            const want = contract(seen)
            const off = Math.hypot(got.x - want.x, got.y - want.y)
            if (!(off <= TOLERANCE_PX_S))
                problems.push(
                    `release velocity (${got.x}, ${got.y}) ≠ the contract on the observed events (${want.x}, ${want.y}), off ${off} px/s`
                )
        }
        const got = (ended ?? { x: Number.NaN, y: Number.NaN }) as {
            x: number
            y: number
        }
        const law = trace.expected
        if (driver === 'timed') problems.push(...delivery(trace, seen))
        if (problems.length > 0)
            throw new Error(`${trace.name}: ${problems.join('; ')}`)
        const label =
            driver === 'timed'
                ? `the trace delivered exactly (positions ${TIMED_POSITION_PX} px, times ${TIMED_TIME_MS} ms); unit closed form (${law.x.toFixed(1)}, ${law.y.toFixed(1)}) [timed replay]`
                : `trace law (${law.x.toFixed(1)}, ${law.y.toFixed(1)}) [proxy, paced replay]`
        return `${trace.name}: ${seen.length} events, v=(${got.x.toFixed(1)}, ${got.y.toFixed(1)}) px/s = contract on observed events; ${label}`
    }
}

/** G1–G7: each reference trace, replayed through the vanilla session. */
export const G1 = (): Promise<string> => replay(TRACES[0]!)
export const G2 = (): Promise<string> => replay(TRACES[1]!)
export const G3 = (): Promise<string> => replay(TRACES[2]!)
export const G4 = (): Promise<string> => replay(TRACES[3]!)
export const G5 = (): Promise<string> => replay(TRACES[4]!)
export const G6 = (): Promise<string> => replay(TRACES[5]!)
export const G7 = (): Promise<string> => replay(TRACES[6]!)

/**
 * GT1–GT7: each trace dispatched with its own event times (Chromium): the
 * release velocity is the trace's closed form.
 */
export const GT1 = (): Promise<string> => replay(TRACES[0]!, 'timed')
export const GT2 = (): Promise<string> => replay(TRACES[1]!, 'timed')
export const GT3 = (): Promise<string> => replay(TRACES[2]!, 'timed')
export const GT4 = (): Promise<string> => replay(TRACES[3]!, 'timed')
export const GT5 = (): Promise<string> => replay(TRACES[4]!, 'timed')
export const GT6 = (): Promise<string> => replay(TRACES[5]!, 'timed')
export const GT7 = (): Promise<string> => replay(TRACES[6]!, 'timed')

/**
 * G8: `cancel()` mid-drag releases pointer capture while the button is still
 * down (a release at pointerup is implicit in browsers, so only a cancel can
 * show a capture that the session failed to release), and the later
 * pointerup ends nothing.
 */
export async function G8(): Promise<string> {
    const surface = document.createElement('div')
    surface.style.cssText = 'position:fixed;inset:0;touch-action:none'
    document.body.append(surface)
    const events: string[] = []
    let pointerId = -1
    const session = createPointerSession(surface, {
        onStart: (frame) => {
            pointerId = frame.pointerId
            events.push('start')
        },
        onMove: () => void events.push('move'),
        onEnd: () => void events.push('end'),
        onCancel: (_, reason) => void events.push(`cancel:${reason}`),
    })
    try {
        await window.aniPointerInput('move', 200, 200)
        await window.aniPointerInput('down')
        await window.aniPointerInput('move', 240, 200)
        if (!surface.hasPointerCapture(pointerId))
            throw new Error('no capture while dragging')
        session.cancel()
        const held = surface.hasPointerCapture(pointerId)
        await window.aniPointerInput('move', 260, 200)
        await window.aniPointerInput('up')
        if (held) throw new Error('capture kept after cancel()')
        const want = 'start,move,cancel:cancel'
        if (events.join(',') !== want)
            throw new Error(`events ${events.join(',')}, want ${want}`)
        return `${want}; capture released at cancel()`
    } finally {
        session.destroy()
        surface.remove()
    }
}

/** The case list covers every trace (a new trace without a case fails). */
export async function G0(): Promise<string> {
    if (TRACES.length !== 7)
        throw new Error(
            `${TRACES.length} traces, 7 cases: add a case for the new trace`
        )
    return '7 traces, 7 cases'
}
