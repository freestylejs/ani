// @freestylejs/ani-gesture in real browsers (ARCHITECTURE.md §9, G-9.1): the
// rows that only a browser can prove. The unit tiers prove the recognizers,
// the arena and the kinematics with fakes; these cases prove the browser's
// side of the contract:
//
// - G0–G8, GT1–GT7: the reference traces (packages/gesture/src/__tests__/
//   traces.ts) replayed as real mouse input through a `Pan`. The release
//   velocity equals the §6.1 contract computed from the events an independent
//   capture-phase listener saw (their own `timeStamp`s, coalesced samples
//   included), and capture is taken at `began` and released at the end.
// - GC1–GC3: pointer capture and its retargeting, the click canceller (G-5.6)
//   and the Tap that never captures.
// - GL1–GL2: the `touch-action` lease and the LongPress native-UI properties,
//   written and read back from the engine's computed style (G-5.4, G-5.8).
// - GM1: mouse default prevention (G-5.5): no text selection, no `dragstart`.
// - GW1: a real touch tap (every engine): Tap recognizes, a Pan fails.
// - GX1–GX4 (Chromium, CDP touch): two-finger re-anchoring, `pointercancel`
//   after a native pan, a touch drag under `touch-action: none`, and the
//   LongPress native-UI guard during a touch press.
//
// The traces' closed forms are the unit tests'; real dispatch times drift with
// load, so the paced replay reports the closed form as a proxy, never gated.
import type {
    CancelReason,
    FailReason,
    GestureEvent,
} from '@freestylejs/ani-gesture'
import { LongPress, Pan, Tap } from '@freestylejs/ani-gesture'
import {
    type PointerTrace,
    TRACES,
} from '../../../packages/gesture/src/__tests__/traces'

interface TouchPoint {
    readonly id: number
    readonly x: number
    readonly y: number
}

declare global {
    interface Window {
        aniPointerInput: (
            kind: 'move' | 'down' | 'up',
            x?: number,
            y?: number
        ) => Promise<void>
        /** Chromium only: a mouse trace dispatched with its own event times. */
        aniPointerTrace: (
            steps: {
                type: 'down' | 'move' | 'up'
                x: number
                y: number
                t: number
            }[],
            base: number
        ) => Promise<void>
        /** A real touch tap (a `hasTouch` page). */
        aniTouchTap: (x: number, y: number) => Promise<void>
        /** Chromium only: a multi-touch sequence with its own event times. */
        aniTouch: (
            steps: {
                type: 'start' | 'move' | 'end' | 'cancel'
                points: TouchPoint[]
                t: number
            }[],
            base: number
        ) => Promise<void>
    }
}

const TOUCH = { hasTouch: true }
export const pageOptions = {
    GW1: TOUCH,
    GX1: TOUCH,
    GX2: TOUCH,
    GX3: TOUCH,
    GX4: TOUCH,
}
export const knownFailures: Record<string, string> = {}
/** The timed replays and the multi-touch rows dispatch through Chromium's DevTools protocol. */
export const chromiumOnly = [
    'GT1',
    'GT2',
    'GT3',
    'GT4',
    'GT5',
    'GT6',
    'GT7',
    'GX1',
    'GX2',
    'GX3',
    'GX4',
]

/** Where trace coordinate (0, 0) lands in the viewport. */
const ORIGIN = { x: 400, y: 300 }
const TOLERANCE_PX_S = 1e-6

interface Seen {
    readonly x: number
    readonly y: number
    readonly time: number
}

/**
 * The §6.1 contract, written from its statement over the observed samples
 * (not the library's scan): equal timestamps keep the latest position, an
 * older timestamp restarts the history; the base is the oldest sample 8 to
 * 32 ms older than the newest, else the newest sample at least 8 ms older
 * when it is at most 100 ms older; with neither, 0.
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
    const age = (s: Seen) => newest.time - s.time
    const inWindow = history.filter((s) => age(s) >= 8 && age(s) <= 32)
    const older = history.filter((s) => age(s) >= 8)
    const nearest = older.at(-1)
    const base =
        inWindow[0] ?? (nearest && age(nearest) <= 100 ? nearest : null)
    if (!base) return { x: 0, y: 0 }
    const seconds = age(base) / 1000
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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A fixed surface; removed by the caller. */
function surface(css: string): HTMLDivElement {
    const element = document.createElement('div')
    element.style.cssText = css
    document.body.append(element)
    return element
}

/** Records every pointer event's samples on `element` in the capture phase. */
function observe(element: Element, types: readonly string[]): Seen[] {
    const seen: Seen[] = []
    const record = (event: PointerEvent): void => {
        if (event.type === 'pointerdown') {
            seen.length = 0
            seen.push({
                x: event.clientX,
                y: event.clientY,
                time: event.timeStamp,
            })
            return
        }
        let previous = seen.at(-1)?.time ?? Number.NEGATIVE_INFINITY
        for (const e of event.getCoalescedEvents?.() ?? []) {
            if (e.timeStamp < previous || e.timeStamp > event.timeStamp)
                continue
            seen.push({ x: e.clientX, y: e.clientY, time: e.timeStamp })
            previous = e.timeStamp
        }
        seen.push({ x: event.clientX, y: event.clientY, time: event.timeStamp })
    }
    for (const type of types)
        element.addEventListener(
            type,
            (event) => record(event as PointerEvent),
            { capture: true }
        )
    return seen
}

/** The id of the newest `pointerdown` on `element`. */
function pointerIds(element: Element): { current: number } {
    const id = { current: -1 }
    element.addEventListener(
        'pointerdown',
        (event) => {
            id.current = (event as PointerEvent).pointerId
        },
        { capture: true }
    )
    return id
}

/** A log of a recognizer's handlers. */
function journal() {
    const log: string[] = []
    const handlers = {
        onPress: () => void log.push('press'),
        onBegin: (e: GestureEvent) => void log.push(`begin ${e.pointerType}`),
        onChange: () => void log.push('change'),
        onEnd: () => void log.push('end'),
        onCancel: (_: GestureEvent, reason: CancelReason) =>
            void log.push(`cancel ${reason}`),
        onFail: (reason: FailReason) => void log.push(`fail ${reason}`),
    }
    return { log, handlers }
}

const terminals = (log: readonly string[]) =>
    log.filter((entry) => /^(end|cancel|fail)/.test(entry))

const changes = (log: readonly string[]) =>
    log.filter((entry) => entry === 'change').length

type Driver = 'paced' | 'timed'

/**
 * With the trace's own times as event timestamps (timed replay), only the
 * browser's coarsening (≤ 0.1 ms per event) lies between the observed events
 * and the trace: every trace event is delivered, at its position, within it.
 */
const TIMED_POSITION_PX = 0.01
/** Two coarsened timestamps (the event's and the press's), 0.1 ms each. */
const TIMED_TIME_MS = 0.2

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
    const element = surface('position:fixed;inset:0;background:transparent')
    const seen = observe(element, ['pointerdown', 'pointermove', 'pointerup'])
    const id = pointerIds(element)
    let ended: { x: number; y: number } | null = null
    let captured = 0
    let begins = 0
    const problems: string[] = []
    // A Pan whose criteria are first met by the lift (too-short) begins and
    // ends in the `pointerup`: no browser captures a pointer that is being
    // released, and capture is best-effort (G-2.3). The window listener runs
    // before the tracker's document listener.
    let lifting = false
    const markLift = () => {
        lifting = true
    }
    window.addEventListener('pointerup', markLift, { capture: true })
    const pan = new Pan({
        onBegin() {
            begins += 1
            if (!lifting && !element.hasPointerCapture(id.current))
                problems.push('no pointer capture at began')
        },
        onChange() {
            if (element.hasPointerCapture(id.current)) captured += 1
        },
        onEnd(event) {
            ended = { ...event.velocity }
        },
        onCancel(_, reason) {
            problems.push(`cancelled: ${reason}`)
        },
        onFail(reason) {
            problems.push(`failed: ${reason}`)
        },
    })
    pan.attach(element)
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
            await window.aniPointerTrace(
                [
                    { type: 'move', x: steps[0]!.x, y: steps[0]!.y, t: -50 },
                    ...steps,
                ],
                Date.now() / 1000
            )
            return finish(trace.samples.length > 3)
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
        return finish(trace.samples.length > 3)
    } finally {
        window.removeEventListener('pointerup', markLift, { capture: true })
        pan.attach(null)
        element.remove()
    }

    function finish(moved: boolean): string {
        if (begins !== 1) problems.push(`${begins} begins`)
        if (moved && captured === 0)
            problems.push('no change ran under pointer capture')
        if (element.hasPointerCapture(id.current))
            problems.push('capture not released')
        if (pan.state === 'began' || pan.state === 'changed')
            problems.push('the Pan is still live')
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

/** G1–G7: each reference trace, replayed through a Pan (mouse). */
export const G1 = (): Promise<string> => replay(TRACES[0]!)
export const G2 = (): Promise<string> => replay(TRACES[1]!)
export const G3 = (): Promise<string> => replay(TRACES[2]!)
export const G4 = (): Promise<string> => replay(TRACES[3]!)
export const G5 = (): Promise<string> => replay(TRACES[4]!)
export const G6 = (): Promise<string> => replay(TRACES[5]!)
export const G7 = (): Promise<string> => replay(TRACES[6]!)

/** GT1–GT7: each trace dispatched with its own event times (Chromium). */
export const GT1 = (): Promise<string> => replay(TRACES[0]!, 'timed')
export const GT2 = (): Promise<string> => replay(TRACES[1]!, 'timed')
export const GT3 = (): Promise<string> => replay(TRACES[2]!, 'timed')
export const GT4 = (): Promise<string> => replay(TRACES[3]!, 'timed')
export const GT5 = (): Promise<string> => replay(TRACES[4]!, 'timed')
export const GT6 = (): Promise<string> => replay(TRACES[5]!, 'timed')
export const GT7 = (): Promise<string> => replay(TRACES[6]!, 'timed')

/** The case list covers every trace (a new trace without a case fails). */
export async function G0(): Promise<string> {
    if (TRACES.length !== 7)
        throw new Error(
            `${TRACES.length} traces, 7 cases: add a case for the new trace`
        )
    return '7 traces, 7 cases'
}

/**
 * G8: `cancel()` mid-drag releases pointer capture while the button is still
 * down (a release at pointerup is implicit in browsers, so only a cancel can
 * show a capture left behind), and the later pointerup ends nothing.
 */
export async function G8(): Promise<string> {
    const element = surface('position:fixed;inset:0')
    const id = pointerIds(element)
    const { log, handlers } = journal()
    const pan = new Pan(handlers)
    pan.attach(element)
    try {
        await window.aniPointerInput('move', 200, 200)
        await window.aniPointerInput('down')
        await window.aniPointerInput('move', 240, 200)
        if (!element.hasPointerCapture(id.current))
            throw new Error('no capture while dragging')
        pan.cancel()
        const held = element.hasPointerCapture(id.current)
        await window.aniPointerInput('move', 260, 200)
        await window.aniPointerInput('up')
        if (held) throw new Error('capture kept after cancel()')
        const want = 'press,begin mouse,cancel owner'
        if (log.join(',') !== want)
            throw new Error(`events ${log.join(',')}, want ${want}`)
        return `${want}; capture released at cancel(); the later moves and lift end nothing`
    } finally {
        pan.attach(null)
        element.remove()
    }
}

/**
 * GC1 (G-2.3): no capture at press; capture at `began`; a drag that leaves
 * its element keeps reporting and ends where it lifts; released after.
 */
export async function GC1(): Promise<string> {
    const element = surface(
        'position:fixed;left:100px;top:100px;width:80px;height:80px'
    )
    const id = pointerIds(element)
    const { log, handlers } = journal()
    let last: GestureEvent | null = null
    let capturedAtBegin = false
    const pan = new Pan({
        ...handlers,
        onBegin(event) {
            handlers.onBegin(event)
            capturedAtBegin = element.hasPointerCapture(id.current)
        },
        onEnd(event) {
            handlers.onEnd()
            last = event
        },
    })
    pan.attach(element)
    try {
        await window.aniPointerInput('move', 140, 140)
        await window.aniPointerInput('down')
        if (element.hasPointerCapture(id.current))
            throw new Error(
                'captured at press: capture belongs to began (G-2.3)'
            )
        for (const x of [160, 220, 320, 420])
            await window.aniPointerInput('move', x, 140)
        await window.aniPointerInput('up')
        if (!capturedAtBegin) throw new Error('no capture at began')
        if (element.hasPointerCapture(id.current))
            throw new Error('capture kept after the lift')
        if (terminals(log).join(',') !== 'end')
            throw new Error(`terminals ${terminals(log)}`)
        if (changes(log) < 3)
            throw new Error(`${changes(log)} changes: moves outside were lost`)
        const end = last as GestureEvent | null
        if (!end || end.point.x !== 420 || end.translation.x !== 280)
            throw new Error(
                `lift reported at ${end?.point.x}, translation ${end?.translation.x}`
            )
        return `no capture at press; captured at began; ${changes(log)} changes, outside the element too; end at x=420 (translation 280); released`
    } finally {
        pan.attach(null)
        element.remove()
    }
}

/**
 * GC2 (G-5.6): the click after a drag inside a `<button>` is cancelled; a
 * plain click and a keyboard click (detail 0) still reach it.
 */
export async function GC2(): Promise<string> {
    const button = document.createElement('button')
    button.textContent = 'drag me'
    button.style.cssText =
        'position:fixed;left:100px;top:100px;width:200px;height:80px'
    document.body.append(button)
    const clicks: string[] = []
    button.addEventListener('click', (event) => {
        clicks.push(event.detail > 0 ? 'pointer' : 'keyboard')
    })
    const { log, handlers } = journal()
    const pan = new Pan(handlers)
    pan.attach(button)
    try {
        await window.aniPointerInput('move', 120, 140)
        await window.aniPointerInput('down')
        for (const x of [140, 170, 200])
            await window.aniPointerInput('move', x, 140)
        await window.aniPointerInput('up')
        if (terminals(log).join(',') !== 'end')
            throw new Error(`drag terminals ${terminals(log)}`)
        if (clicks.length !== 0)
            throw new Error(`the click after the drag arrived: ${clicks}`)
        await window.aniPointerInput('move', 150, 140)
        await window.aniPointerInput('down')
        await window.aniPointerInput('up')
        if (clicks.join(',') !== 'pointer')
            throw new Error(
                `a plain click gave ${clicks.join(',') || 'nothing'}`
            )
        button.click()
        if (clicks.join(',') !== 'pointer,keyboard')
            throw new Error(`clicks ${clicks.join(',')}`)
        return 'the click after the drag is cancelled; a plain click and a detail-0 (keyboard) click reach the button'
    } finally {
        pan.attach(null)
        button.remove()
    }
}

/** GC3 (G-2.3, G-1.4): a Tap never captures; it recognizes at the lift position. */
export async function GC3(): Promise<string> {
    const element = surface(
        'position:fixed;left:100px;top:100px;width:80px;height:80px'
    )
    const id = pointerIds(element)
    let capturedDuring = false
    element.addEventListener('pointermove', () => {
        capturedDuring ||= element.hasPointerCapture(id.current)
    })
    const recognized: GestureEvent[] = []
    const tap = new Tap({
        onRecognize: (event) => void recognized.push(event),
    })
    tap.attach(element)
    try {
        await window.aniPointerInput('move', 140, 140)
        await window.aniPointerInput('down')
        await window.aniPointerInput('move', 143, 141)
        await window.aniPointerInput('up')
        if (capturedDuring) throw new Error('the Tap captured its pointer')
        const event = recognized[0]
        if (recognized.length !== 1 || !event)
            throw new Error(`${recognized.length} recognitions`)
        if (event.point.x !== 143 || event.translation.x !== 3)
            throw new Error(
                `recognized at ${event.point.x}, translation ${event.translation.x}`
            )
        return `no capture; recognized once at the lift (${event.point.x}, ${event.point.y}), translation (3, 1), ${event.pointerType}`
    } finally {
        tap.attach(null)
        element.remove()
    }
}

/**
 * GL1 (G-5.4): the lease writes the `touch-action` each attached set needs,
 * read back from the engine's computed style; an author value is never
 * written over; detach restores the element.
 */
export async function GL1(): Promise<string> {
    const style = document.createElement('style')
    style.textContent = '.authored { touch-action: pan-x; }'
    document.head.append(style)
    type Attachable = { attach(element: Element | null): void }
    const rows: [string, () => Attachable[], string][] = [
        ['free Pan', () => [new Pan()], 'none'],
        ["Pan axis 'x'", () => [new Pan({ axis: 'x' })], 'pan-y'],
        ["Pan axis 'y'", () => [new Pan({ axis: 'y' })], 'pan-x'],
        ['Tap', () => [new Tap()], 'manipulation'],
        ['LongPress', () => [new LongPress()], 'manipulation'],
        ['LongPress track', () => [new LongPress({ track: true })], 'none'],
        [
            "Tap + Pan axis 'x'",
            () => [new Tap(), new Pan({ axis: 'x' })],
            'pan-y',
        ],
        [
            "Pan axis 'x' + Pan axis 'y'",
            () => [new Pan({ axis: 'x' }), new Pan({ axis: 'y' })],
            'none',
        ],
        [
            'Pan, touchAction: false',
            () => [new Pan({ touchAction: false })],
            'auto',
        ],
    ]
    const out: string[] = []
    try {
        for (const [label, make, want] of rows) {
            const element = surface(
                'position:fixed;left:0;top:0;width:10px;height:10px'
            )
            const recognizers = make()
            for (const r of recognizers) r.attach(element)
            const got = getComputedStyle(element).touchAction
            for (const r of recognizers) r.attach(null)
            await Promise.resolve()
            await Promise.resolve()
            const after = getComputedStyle(element).touchAction
            element.remove()
            if (got !== want)
                throw new Error(`${label}: touch-action ${got}, want ${want}`)
            if (after !== 'auto')
                throw new Error(`${label}: ${after} left after detach`)
            out.push(`${label} → ${got}`)
        }
        const authored = surface(
            'position:fixed;left:0;top:0;width:10px;height:10px'
        )
        authored.className = 'authored'
        const pan = new Pan()
        pan.attach(authored)
        const kept = getComputedStyle(authored).touchAction
        pan.attach(null)
        await Promise.resolve()
        authored.remove()
        if (kept !== 'pan-x')
            throw new Error(`the author's pan-x became ${kept}`)
        return `${out.join('; ')}; detach restores auto; an authored pan-x is kept`
    } finally {
        style.remove()
    }
}

/**
 * GL2 (G-5.8): LongPress `native: 'suppress'` sets the selection and callout
 * properties where the author left them at their defaults, read back from
 * the computed style (WebKit reports the default as `text`); `'keep'` and
 * author values are untouched; detach
 * restores them.
 */
export async function GL2(): Promise<string> {
    const userSelect = (element: Element) => {
        const computed = getComputedStyle(element)
        return (
            computed.getPropertyValue('user-select') ||
            computed.getPropertyValue('-webkit-user-select')
        )
    }
    const settle = async () => {
        await Promise.resolve()
        await Promise.resolve()
    }
    const callout = CSS.supports('-webkit-touch-callout', 'none')
    const element = surface(
        'position:fixed;left:0;top:0;width:10px;height:10px'
    )
    element.textContent = 'hold'
    try {
        const before = userSelect(element)
        const press = new LongPress()
        press.attach(element)
        const suppressed = userSelect(element)
        const calloutValue = callout
            ? getComputedStyle(element).getPropertyValue(
                  '-webkit-touch-callout'
              )
            : 'unsupported'
        press.attach(null)
        await settle()
        const restored = userSelect(element)
        const keep = new LongPress({ native: 'keep' })
        keep.attach(element)
        const kept = userSelect(element)
        keep.attach(null)
        await settle()
        // WebKit takes the prefixed spelling only
        element.style.setProperty('-webkit-user-select', 'all')
        element.style.setProperty('user-select', 'all')
        const authored = new LongPress()
        authored.attach(element)
        const author = userSelect(element)
        authored.attach(null)
        await settle()
        if (suppressed !== 'none')
            throw new Error(`user-select ${suppressed} under suppress`)
        if (callout && calloutValue !== 'none')
            throw new Error(`-webkit-touch-callout ${calloutValue}`)
        if (restored !== before)
            throw new Error(
                `detach left user-select ${restored}, was ${before}`
            )
        if (kept !== before)
            throw new Error(`native 'keep' changed user-select to ${kept}`)
        if (author !== 'all')
            throw new Error(`the author's user-select all became ${author}`)
        return `suppress → user-select none${callout ? ', -webkit-touch-callout none' : ' (this engine has no -webkit-touch-callout)'}; detach restores ${before}; keep and author values untouched`
    } finally {
        element.remove()
    }
}

/**
 * GM1 (G-5.5): a mouse drag on a Pan selects no text and starts no native
 * drag of a link or an image inside it.
 */
export async function GM1(): Promise<string> {
    const element = surface(
        'position:fixed;left:100px;top:100px;width:400px;height:120px;font:20px sans-serif'
    )
    element.innerHTML =
        'Some selectable text to drag across <a href="#x" id="gm1-link">a link</a> ' +
        '<img id="gm1-img" width="40" height="40" alt="" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2240%22 height=%2240%22/%3E">'
    const drags: string[] = []
    element.addEventListener('dragstart', (event) => {
        drags.push((event.target as Element).id || 'text')
    })
    const { log, handlers } = journal()
    const pan = new Pan(handlers)
    pan.attach(element)
    const drag = async (x: number, y: number) => {
        await window.aniPointerInput('move', x, y)
        await window.aniPointerInput('down')
        for (const dx of [10, 30, 60, 120])
            await window.aniPointerInput('move', x + dx, y + 5)
        await window.aniPointerInput('up')
    }
    try {
        await drag(110, 115)
        const selected = getSelection()?.toString() ?? ''
        const link = document
            .getElementById('gm1-link')!
            .getBoundingClientRect()
        await drag(link.left + 4, link.top + link.height / 2)
        const img = document.getElementById('gm1-img')!.getBoundingClientRect()
        await drag(img.left + 10, img.top + 10)
        if (selected !== '') throw new Error(`the drag selected "${selected}"`)
        if (drags.length > 0) throw new Error(`native drags started: ${drags}`)
        if (terminals(log).join(',') !== 'end,end,end')
            throw new Error(`terminals ${terminals(log)}`)
        return 'three mouse drags (text, link, image): no selection, no dragstart, three Pans ended'
    } finally {
        pan.attach(null)
        element.remove()
    }
}

/**
 * GW1 (every engine, real touch): a tap recognizes a Tap with
 * `pointerType` 'touch'; the Pan on the same element shares the pointer and
 * fails with 'arbitration' (G-5.2: the Tap, attached first, is granted at the
 * lift before the Pan sees it).
 */
export async function GW1(): Promise<string> {
    const element = surface(
        'position:fixed;left:100px;top:100px;width:120px;height:120px'
    )
    const recognized: GestureEvent[] = []
    const tap = new Tap({
        onRecognize: (event) => void recognized.push(event),
    })
    const { log, handlers } = journal()
    const pan = new Pan(handlers)
    tap.attach(element)
    pan.attach(element)
    try {
        await window.aniTouchTap(160, 160)
        await wait(50)
        if (recognized.length !== 1)
            throw new Error(`${recognized.length} recognitions`)
        if (recognized[0]!.pointerType !== 'touch')
            throw new Error(`pointerType ${recognized[0]!.pointerType}`)
        if (log.join(',') !== 'press,fail arbitration')
            throw new Error(`Pan ${log.join(',')}`)
        return `Tap recognized (touch) at (${recognized[0]!.point.x}, ${recognized[0]!.point.y}); Pan press, fail arbitration`
    } finally {
        tap.attach(null)
        pan.attach(null)
        element.remove()
    }
}

/**
 * GX1 (Chromium, CDP multi-touch, G-2.5): adding and lifting a second finger
 * re-anchors, so `translation − startTranslation` never jumps.
 */
export async function GX1(): Promise<string> {
    const element = surface(
        'position:fixed;left:0;top:0;width:800px;height:600px'
    )
    const offsets: number[] = []
    const fingers: number[] = []
    const record = (event: GestureEvent) => {
        offsets.push(event.translation.x - event.startTranslation.x)
        fingers.push(event.pointers)
    }
    const { log, handlers } = journal()
    const pan = new Pan({
        ...handlers,
        onBegin: record,
        onChange: record,
        onEnd(event) {
            record(event)
            handlers.onEnd()
        },
    })
    pan.attach(element)
    const a = (x: number) => ({ id: 1, x, y: 300 })
    const b = (x: number) => ({ id: 2, x, y: 300 })
    try {
        await window.aniTouch(
            [
                { type: 'start', points: [a(200)], t: 0 },
                { type: 'move', points: [a(210)], t: 16 },
                { type: 'move', points: [a(220)], t: 32 },
                { type: 'start', points: [a(220), b(400)], t: 48 },
                { type: 'move', points: [a(230), b(410)], t: 64 },
                { type: 'move', points: [a(240), b(420)], t: 80 },
                { type: 'move', points: [a(240)], t: 96 },
                { type: 'move', points: [a(250)], t: 112 },
                { type: 'end', points: [], t: 128 },
            ],
            Date.now() / 1000
        )
        await wait(50)
        const steps = offsets.slice(1).map((v, i) => v - offsets[i]!)
        if (terminals(log).join(',') !== 'end')
            throw new Error(`terminals ${terminals(log)}`)
        if (!fingers.includes(2))
            throw new Error(`never two pointers: ${fingers}`)
        if (steps.some((d) => d < -1e-9 || d > 10 + 1e-9))
            throw new Error(
                `translation − startTranslation jumped: ${offsets.join(', ')}`
            )
        return `translation − startTranslation ${offsets.join(', ')} with pointers ${fingers.join(',')}: continuous across the add and the lift`
    } finally {
        pan.attach(null)
        element.remove()
    }
}

/**
 * GX2 (Chromium, CDP touch, G-5.7): in a native scroller a vertical touch drag
 * scrolls, the browser sends `pointercancel`, and a waiting recognizer fails
 * once with 'browser'.
 */
export async function GX2(): Promise<string> {
    const scroller = surface(
        'position:fixed;left:100px;top:100px;width:300px;height:300px;overflow:auto'
    )
    const content = document.createElement('div')
    content.style.cssText = 'height:2000px'
    scroller.append(content)
    const failures: FailReason[] = []
    const recognized: GestureEvent[] = []
    const tap = new Tap({
        slop: 60,
        onRecognize: (event) => void recognized.push(event),
        onFail: (reason) => void failures.push(reason),
    })
    tap.attach(content)
    let cancels = 0
    scroller.addEventListener('pointercancel', () => {
        cancels += 1
    })
    try {
        const at = (y: number) => [{ id: 1, x: 250, y }]
        const steps: {
            type: 'start' | 'move' | 'end'
            points: TouchPoint[]
            t: number
        }[] = [{ type: 'start', points: at(350), t: 0 }]
        for (let i = 1; i <= 12; i++)
            steps.push({ type: 'move', points: at(350 - i * 4), t: i * 16 })
        steps.push({ type: 'end', points: [], t: 13 * 16 })
        await window.aniTouch(steps, Date.now() / 1000)
        await wait(150)
        if (scroller.scrollTop <= 0)
            throw new Error('the scroller did not scroll')
        if (cancels !== 1) throw new Error(`${cancels} pointercancel events`)
        if (failures.join(',') !== 'browser' || recognized.length !== 0)
            throw new Error(
                `Tap failures ${failures.join(',')}, recognitions ${recognized.length}`
            )
        return `scrolled to ${scroller.scrollTop}; one pointercancel; the Tap failed once with 'browser'`
    } finally {
        tap.attach(null)
        scroller.remove()
    }
}

/**
 * GX3 (Chromium, CDP touch): a free Pan writes `touch-action: none` before the
 * press, so the browser never takes the touch drag: it begins past the touch
 * slop, follows every move and ends with the contract's velocity.
 */
export async function GX3(): Promise<string> {
    const element = surface(
        'position:fixed;left:0;top:0;width:800px;height:600px'
    )
    const seen = observe(element, ['pointerdown', 'pointermove', 'pointerup'])
    const { log, handlers } = journal()
    let begin: GestureEvent | null = null
    let end: GestureEvent | null = null
    const pan = new Pan({
        ...handlers,
        onBegin(event) {
            handlers.onBegin(event)
            begin = event
        },
        onEnd(event) {
            handlers.onEnd()
            end = event
        },
    })
    pan.attach(element)
    try {
        const declared = getComputedStyle(element).touchAction
        if (declared !== 'none') throw new Error(`touch-action ${declared}`)
        const steps: {
            type: 'start' | 'move' | 'end'
            points: TouchPoint[]
            t: number
        }[] = [{ type: 'start', points: [{ id: 1, x: 200, y: 300 }], t: 0 }]
        for (let i = 1; i <= 15; i++)
            steps.push({
                type: 'move',
                points: [{ id: 1, x: 200 + 0.75 * i * i, y: 300 }],
                t: i * 8,
            })
        steps.push({ type: 'end', points: [], t: 16 * 8 })
        await window.aniTouch(steps, Date.now() / 1000)
        await wait(50)
        const b = begin as GestureEvent | null
        const e = end as GestureEvent | null
        if (!b || !e) throw new Error(`log ${log.join(',')}`)
        if (b.pointerType !== 'touch')
            throw new Error(`pointerType ${b.pointerType}`)
        if (b.startTranslation.x < 4 || b.startTranslation.x > 12)
            throw new Error(`began at ${b.startTranslation.x} px`)
        const want = contract(seen)
        const off = Math.hypot(e.velocity.x - want.x, e.velocity.y - want.y)
        if (!(off <= TOLERANCE_PX_S))
            throw new Error(
                `release (${e.velocity.x}, ${e.velocity.y}) ≠ contract (${want.x}, ${want.y})`
            )
        if (terminals(log).join(',') !== 'end')
            throw new Error(`terminals ${terminals(log)}`)
        return `touch-action none before the press; began at ${b.startTranslation.x.toFixed(2)} px (touch slop 4); ${changes(log)} changes; release ${e.velocity.x.toFixed(1)} px/s = contract on ${seen.length} observed samples`
    } finally {
        pan.attach(null)
        element.remove()
    }
}

/**
 * GX4 (Chromium, CDP touch, G-5.8): during a touch press on a LongPress with
 * `native: 'suppress'`, `contextmenu` and `selectstart` are cancelled; after
 * the press they are not.
 */
export async function GX4(): Promise<string> {
    const element = surface(
        'position:fixed;left:100px;top:100px;width:200px;height:200px'
    )
    element.textContent = 'hold'
    const { log, handlers } = journal()
    const press = new LongPress(handlers)
    press.attach(element)
    const probe = (type: string) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        element.dispatchEvent(event)
        return event.defaultPrevented
    }
    try {
        const base = Date.now() / 1000
        await window.aniTouch(
            [{ type: 'start', points: [{ id: 1, x: 200, y: 200 }], t: 0 }],
            base
        )
        await wait(650)
        const during = {
            menu: probe('contextmenu'),
            select: probe('selectstart'),
        }
        await window.aniTouch(
            [{ type: 'end', points: [], t: 0 }],
            Date.now() / 1000
        )
        await wait(50)
        const after = {
            menu: probe('contextmenu'),
            select: probe('selectstart'),
        }
        if (!log.includes('begin touch'))
            throw new Error(`LongPress ${log.join(',')}`)
        if (!during.menu || !during.select)
            throw new Error(
                `during the press: contextmenu ${during.menu}, selectstart ${during.select}`
            )
        if (after.menu || after.select)
            throw new Error(
                `after the press: contextmenu ${after.menu}, selectstart ${after.select}`
            )
        return `LongPress ${log.join(',')}; contextmenu and selectstart cancelled during the touch press only`
    } finally {
        press.attach(null)
        element.remove()
    }
}
