// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { sampleVelocity } from '@freestylejs/ani-gesture'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toPointerTraces } from '../lab_instruments/convert'

/** The converter's trace shape (the gesture package's fixture shape; no deep import). */
type PointerTrace = ReturnType<typeof toPointerTraces>[number]

import {
    bedOf,
    domRecorderHost,
    HUD_ATTRIBUTE,
    insideHud,
    pressChainOf,
    readIdentity,
} from '../lab_instruments/dom_reader'
import { DEFAULT_LIMITS, TraceRecorder } from '../lab_instruments/recorder'
import {
    type DeviceTrace,
    EMPTY_OWNER,
    parseDeviceTrace,
    sanitizeSegment,
    TRACE_FORMAT,
    TRACE_FORMAT_V1,
    type TraceEvent,
    type TraceHud,
} from '../lab_instruments/trace_format'

interface Fields {
    id?: number
    kind?: string
    primary?: boolean
    button?: number
    buttons?: number
    pressure?: number
    width?: number
    height?: number
    coalesced?: { x: number; y: number; t: number }[]
    failCoalesced?: boolean
}

/** A pointer event with explicit fields (jsdom has no PointerEvent). */
function pointer(
    type: string,
    x: number,
    y: number,
    t: number,
    fields: Fields = {}
): Event {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true })
    Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: y },
        timeStamp: { value: t },
        pointerId: { value: fields.id ?? 1 },
        pointerType: { value: fields.kind ?? 'touch' },
        isPrimary: { value: fields.primary ?? true },
        button: { value: fields.button ?? 0 },
        buttons: { value: fields.buttons ?? 1 },
        pressure: { value: fields.pressure ?? 0.5 },
        width: { value: fields.width ?? 1 },
        height: { value: fields.height ?? 1 },
        getCoalescedEvents: {
            value: () => {
                if (fields.failCoalesced) throw new Error('unavailable')
                return (fields.coalesced ?? []).map((s) => ({
                    clientX: s.x,
                    clientY: s.y,
                    timeStamp: s.t,
                    pressure: 0.4,
                    width: 2,
                    height: 2,
                }))
            },
        },
    })
    return event
}

const HUD: TraceHud = {
    hz: 120,
    histogram: [1, 0, 0, 0, 0],
    longFrames: 0,
    latency: { count: 0, median: null, p95: null },
}

let scene: HTMLElement
let list: HTMLElement
let target: HTMLElement
let hud: HTMLElement

beforeEach(() => {
    document.body.innerHTML = `
        <div data-ios-scene="maps" style="touch-action: none">
          <div id="scroller" class="body">
            <button id="row" class="row">row</button>
          </div>
        </div>
        <aside ${HUD_ATTRIBUTE}><button id="rec">Record</button></aside>`
    Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', {
        configurable: true,
        value: () => page.capture,
    })
    scene = document.querySelector('[data-ios-scene]')!
    list = document.getElementById('scroller')!
    target = document.getElementById('row')!
    hud = document.getElementById('rec')!
    // jsdom has no matchMedia
    Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: (query: string) => ({ matches: query.includes('coarse') }),
    })
    Object.defineProperties(list, {
        scrollTop: { configurable: true, value: 37 },
        scrollHeight: { configurable: true, value: 900 },
        clientHeight: { configurable: true, value: 400 },
    })
})
afterEach(() => {
    document.body.innerHTML = ''
    Object.assign(page, { now: 0, scale: 1, capture: false })
})

/** The page state the host reads for the v2 fields; jsdom has none of it. */
const page = { now: 0, scale: 1, capture: false }
const host = (revision: string | null = 'abc123') =>
    domRecorderHost(
        document,
        {
            navigator: window.navigator,
            devicePixelRatio: window.devicePixelRatio,
            screen: window.screen,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            matchMedia: window.matchMedia,
            performance: {
                timeOrigin: window.performance.timeOrigin,
                now: () => page.now,
            },
            visualViewport: {
                get scale() {
                    return page.scale
                },
            },
        },
        revision
    )

describe('dom_reader', () => {
    it('finds the bed and the HUD around a target', () => {
        expect(bedOf(target)).toBe('maps')
        expect(bedOf(document.body)).toBeNull()
        expect(bedOf(null)).toBeNull()
        expect(insideHud(hud)).toBe(true)
        expect(insideHud(target)).toBe(false)
        expect(insideHud(null)).toBe(false)
    })
    it('lists the target and every ancestor that sets touch-action, can scroll or is scrolled', () => {
        const original = window.getComputedStyle.bind(window)
        const touch = (element: Element) =>
            element === scene ? 'none' : element === list ? 'pan-y' : 'auto'
        const saved = window.getComputedStyle
        window.getComputedStyle = ((element: Element) =>
            ({
                ...original(element),
                touchAction: touch(element),
            }) as CSSStyleDeclaration) as typeof window.getComputedStyle
        try {
            expect(pressChainOf(target).entries).toEqual([
                {
                    node: 'button#row.row',
                    touchAction: 'auto',
                    scrollTop: 0,
                    scrollRange: 0,
                },
                {
                    node: 'div#scroller.body',
                    touchAction: 'pan-y',
                    scrollTop: 37,
                    scrollRange: 500,
                },
                {
                    node: 'div',
                    touchAction: 'none',
                    scrollTop: 0,
                    scrollRange: 0,
                },
            ])
        } finally {
            window.getComputedStyle = saved
        }
        expect(pressChainOf(null).entries).toEqual([])
    })
    it('reads the identity from the window it is given', () => {
        const identity = readIdentity(
            {
                navigator: {
                    userAgent: 'UA',
                    maxTouchPoints: 5,
                    language: 'ko',
                },
                devicePixelRatio: 2,
                screen: { width: 1024, height: 1366 },
                innerWidth: 1000,
                innerHeight: 1300,
                performance: { timeOrigin: 1700000000000 },
                matchMedia: (query: string) => ({
                    matches: query.includes('reduce'),
                }),
            },
            null
        )
        expect(identity).toEqual({
            userAgent: 'UA',
            devicePixelRatio: 2,
            screen: { width: 1024, height: 1366 },
            viewport: { width: 1000, height: 1300 },
            reducedMotion: true,
            pointerCoarse: false,
            maxTouchPoints: 5,
            language: 'ko',
            timeOrigin: 1700000000000,
            revision: null,
        })
    })
})

describe('TraceRecorder', () => {
    function gesture(recorder: TraceRecorder) {
        recorder.start('maps', new Date('2026-11-16T10:00:00.000Z'))
        recorder.recordFrame(1000)
        target.dispatchEvent(pointer('pointerdown', 10, 20, 1001))
        target.dispatchEvent(
            pointer('pointermove', 12, 30, 1017, {
                coalesced: [
                    { x: 11, y: 24, t: 1009 },
                    { x: 12, y: 30, t: 1017 },
                ],
            })
        )
        target.dispatchEvent(pointer('pointerup', 14, 40, 1033))
        recorder.recordFrame(1016.7)
        recorder.stop()
    }

    it('captures every pointer event with its fields, coalesced samples and chain', () => {
        const recorder = new TraceRecorder(host())
        gesture(recorder)
        const trace = recorder.build(EMPTY_OWNER, HUD)
        expect(trace.format).toBe(TRACE_FORMAT)
        expect(trace.bed).toBe('maps')
        expect(trace.startedAt).toBe('2026-11-16T10:00:00.000Z')
        expect(trace.frames).toEqual([1000, 1016.7])
        expect(trace.durationMs).toBeCloseTo(33, 6)
        expect(trace.truncated).toBe(false)
        expect(trace.identity.revision).toBe('abc123')
        expect(trace.events.map((e) => e.type)).toEqual([
            'pointerdown',
            'pointermove',
            'pointerup',
        ])
        const [down, move, up] = trace.events
        expect(down).toMatchObject({
            x: 10,
            y: 20,
            t: 1001,
            pointerId: 1,
            pointerType: 'touch',
            isPrimary: true,
            button: 0,
            buttons: 1,
            pressure: 0.5,
            width: 1,
            height: 1,
            bed: 'maps',
        })
        expect(down!.chain?.[0]).toMatchObject({ node: 'button#row.row' })
        expect(down!.coalesced).toBeUndefined()
        expect(move!.coalesced).toHaveLength(2)
        expect(move!.coalesced![0]).toEqual({
            x: 11,
            y: 24,
            t: 1009,
            pressure: 0.4,
            width: 2,
            height: 2,
        })
        expect(move!.chain).toBeUndefined()
        expect(up!.t).toBe(1033)
    })

    it('records the v2 fields: received, capture, scroll of the press chain, viewport scale', () => {
        const recorder = new TraceRecorder(host())
        recorder.start('maps', new Date('2026-11-16T10:00:00.000Z'))
        const at = (now: number, event: Event) => {
            page.now = now
            target.dispatchEvent(event)
        }
        page.capture = true
        at(1010, pointer('pointerdown', 10, 20, 1001))
        at(1011, pointer('gotpointercapture', 10, 20, 1001))
        at(1030, pointer('pointermove', 12, 30, 1017))
        Object.defineProperty(list, 'scrollTop', {
            configurable: true,
            value: 52,
        })
        Object.defineProperty(list, 'scrollLeft', {
            configurable: true,
            value: 4,
        })
        page.scale = 1.5
        at(1050, pointer('pointermove', 12, 40, 1033))
        page.capture = false
        at(1051, pointer('lostpointercapture', 12, 40, 1033))
        at(1070, pointer('pointerup', 12, 40, 1049))
        // a move after the lift is not a press: no scroll read
        at(1090, pointer('pointermove', 13, 41, 1070, { buttons: 0 }))
        recorder.stop()
        const [down, got, move1, move2, lost, up, hover] = recorder.build(
            EMPTY_OWNER,
            HUD
        ).events as [
            TraceEvent,
            TraceEvent,
            TraceEvent,
            TraceEvent,
            TraceEvent,
            TraceEvent,
            TraceEvent,
        ]
        expect(
            [down, got, move1, move2, lost, up, hover].map((e) => e.received)
        ).toEqual([1010, 1011, 1030, 1050, 1051, 1070, 1090])
        // down: capture, chain (scrollLeft absent while zero), scale
        expect(down.hasPointerCapture).toBe(true)
        expect(down.chain?.map((c) => c.scrollLeft)).toEqual([
            undefined,
            undefined,
            undefined,
        ])
        expect(down.viewportScale).toBe(1)
        // capture target only on got/lost
        expect(got.captureTarget).toBe('button#row.row')
        expect(lost.captureTarget).toBe('button#row.row')
        expect(got.hasPointerCapture).toBeUndefined()
        expect(up.captureTarget).toBeUndefined()
        // moves: scroll aligned to the press chain [row, scroller, scene]
        expect(move1.scrollTops).toEqual([0, 37, 0])
        expect(move1.scrollLefts).toBeUndefined()
        expect(move1.viewportScale).toBeUndefined()
        expect(move2.scrollTops).toEqual([0, 52, 0])
        expect(move2.scrollLefts).toEqual([0, 4, 0])
        expect(move2.viewportScale).toBe(1.5)
        expect(move2.hasPointerCapture).toBe(true)
        expect(lost.scrollTops).toBeUndefined()
        // the lift that ends the press carries the final offsets
        expect(up.scrollTops).toEqual([0, 52, 0])
        expect(up.scrollLefts).toEqual([0, 4, 0])
        expect(hover.scrollTops).toBeUndefined()
        expect(hover.hasPointerCapture).toBe(false)
    })

    it('reads scroll positions only while a press is live', () => {
        const reads: string[] = []
        const base = host()
        const recorder = new TraceRecorder({
            ...base,
            press: (t) => {
                const press = base.press(t)
                return {
                    entries: press.entries,
                    scroll: () => {
                        reads.push('scroll')
                        return press.scroll()
                    },
                }
            },
        })
        recorder.start('maps', new Date(0))
        target.dispatchEvent(pointer('pointermove', 1, 1, 1, { buttons: 0 }))
        target.dispatchEvent(pointer('pointerdown', 1, 1, 2))
        target.dispatchEvent(pointer('pointermove', 2, 2, 3))
        target.dispatchEvent(pointer('pointermove', 3, 3, 4))
        target.dispatchEvent(pointer('pointercancel', 3, 3, 5))
        target.dispatchEvent(pointer('pointermove', 4, 4, 6))
        recorder.stop()
        // two moves, plus the cancel that ends the press
        expect(reads).toHaveLength(3)
    })

    it('records the final scroll offsets on pointercancel too, then forgets the press', () => {
        const recorder = new TraceRecorder(host())
        recorder.start('maps', new Date(0))
        target.dispatchEvent(pointer('pointerdown', 1, 1, 1))
        target.dispatchEvent(pointer('pointercancel', 1, 1, 2))
        target.dispatchEvent(pointer('pointercancel', 1, 1, 3))
        recorder.stop()
        const [, cancel, again] = recorder.build(EMPTY_OWNER, HUD).events
        expect(cancel!.scrollTops).toEqual([0, 37, 0])
        expect(again!.scrollTops).toBeUndefined()
    })

    it('does not record the HUD, nor anything after stop, nor before start', () => {
        const recorder = new TraceRecorder(host())
        target.dispatchEvent(pointer('pointerdown', 1, 1, 1))
        recorder.start('maps', new Date(0))
        hud.dispatchEvent(pointer('pointerdown', 2, 2, 2))
        recorder.recordFrame(5)
        expect(recorder.eventCount).toBe(0)
        recorder.stop()
        target.dispatchEvent(pointer('pointerdown', 3, 3, 3))
        recorder.recordFrame(6)
        const trace = recorder.build(EMPTY_OWNER, HUD)
        expect(trace.events).toHaveLength(0)
        expect(trace.frames).toEqual([5])
    })

    it('survives a failing getCoalescedEvents and restarts from empty', () => {
        const recorder = new TraceRecorder(host())
        recorder.start('maps', new Date(0))
        target.dispatchEvent(
            pointer('pointermove', 1, 1, 1, { failCoalesced: true })
        )
        expect(
            recorder.build(EMPTY_OWNER, HUD).events[0]!.coalesced
        ).toBeUndefined()
        recorder.start('photos', new Date(0))
        expect(recorder.eventCount).toBe(0)
        expect(recorder.build(EMPTY_OWNER, HUD).bed).toBe('photos')
        recorder.stop()
    })

    it('stops collecting at the structural caps and says so', () => {
        const recorder = new TraceRecorder(host(), { events: 2, frames: 1 })
        recorder.start('maps', new Date(0))
        for (let i = 0; i < 4; i += 1)
            target.dispatchEvent(pointer('pointermove', i, i, i))
        recorder.recordFrame(1)
        recorder.recordFrame(2)
        const trace = recorder.build(EMPTY_OWNER, HUD)
        expect(trace.events).toHaveLength(2)
        expect(trace.frames).toEqual([1])
        expect(trace.truncated).toBe(true)
        recorder.stop()
    })

    // CP-G0 J-004: the duration is found without spreading the buffers into
    // arguments, so a recording at its caps still builds.
    it('builds a recording at the default caps, and an empty one', () => {
        const full = new TraceRecorder(host())
        full.start('maps', new Date(0))
        for (let i = 0; i <= DEFAULT_LIMITS.frames; i += 1) full.recordFrame(i)
        const trace = full.build(EMPTY_OWNER, HUD)
        expect(trace.frames).toHaveLength(DEFAULT_LIMITS.frames)
        expect(trace.truncated).toBe(true)
        expect(trace.durationMs).toBe(DEFAULT_LIMITS.frames - 1)
        full.stop()
        const wide = new TraceRecorder(host(), { events: 1, frames: 250_000 })
        wide.start('maps', new Date(0))
        for (let i = 0; i < 250_000; i += 1) wide.recordFrame(i / 2)
        expect(wide.build(EMPTY_OWNER, HUD).durationMs).toBe(124_999.5)
        wide.stop()
        const empty = new TraceRecorder(host())
        empty.start('maps', new Date(0))
        empty.stop()
        expect(empty.build(EMPTY_OWNER, HUD).durationMs).toBe(0)
    })

    it('records with the capture phase and passively', () => {
        const added: unknown[] = []
        const fake = {
            ...host(),
            target: {
                addEventListener: (_t: string, _l: unknown, o: unknown) =>
                    void added.push(o),
                removeEventListener: () => undefined,
            },
        }
        new TraceRecorder(fake).start('maps', new Date(0))
        expect(added.length).toBeGreaterThan(0)
        for (const options of added)
            expect(options).toEqual({ capture: true, passive: true })
    })
})

describe('parseDeviceTrace', () => {
    function valid(): DeviceTrace {
        const recorder = new TraceRecorder(host())
        recorder.start('maps', new Date('2026-11-16T10:00:00.000Z'))
        target.dispatchEvent(pointer('pointerdown', 1, 2, 3))
        target.dispatchEvent(
            pointer('pointermove', 2, 3, 4, {
                coalesced: [{ x: 2, y: 3, t: 4 }],
            })
        )
        target.dispatchEvent(pointer('pointerup', 3, 4, 5))
        recorder.recordFrame(5)
        recorder.stop()
        return recorder.build(EMPTY_OWNER, HUD)
    }
    it('round-trips a recorded trace through JSON unchanged', () => {
        const trace = valid()
        const parsed = parseDeviceTrace(JSON.parse(JSON.stringify(trace)))
        expect(parsed).toEqual({ ok: true, trace })
    })
    it('writes @2, with every v2 field present and typed after a JSON round trip', () => {
        const trace = valid()
        expect(trace.format).toBe('ani-device-trace@2')
        const parsed = parseDeviceTrace(JSON.parse(JSON.stringify(trace)))
        if (!parsed.ok) throw new Error(parsed.error)
        const [down, move] = parsed.trace.events
        for (const e of parsed.trace.events)
            expect(typeof e.received).toBe('number')
        expect(down!.hasPointerCapture).toBe(false)
        expect(down!.viewportScale).toBe(1)
        expect(move!.hasPointerCapture).toBe(false)
        expect(move!.scrollTops).toEqual([0, 37, 0])
        expect(toPointerTraces(parsed.trace)).toHaveLength(1)
    })
    it('accepts a @1 trace unchanged and does not read v2 fields from it', () => {
        const v1 = {
            ...valid(),
            format: TRACE_FORMAT_V1,
            events: valid().events.map(({ received, ...rest }) => ({
                ...rest,
                hasPointerCapture: 'not a boolean',
            })),
        }
        const parsed = parseDeviceTrace(JSON.parse(JSON.stringify(v1)))
        if (!parsed.ok) throw new Error(parsed.error)
        expect(parsed.trace.format).toBe(TRACE_FORMAT_V1)
        expect(parsed.trace.events[0]!.received).toBeUndefined()
        expect(parsed.trace.events[0]!.hasPointerCapture).toBeUndefined()
    })
    it('refuses an unknown major with the unsupported-major code', () => {
        for (const format of ['ani-device-trace@3', 'ani-device-trace@0']) {
            const result = parseDeviceTrace({ ...valid(), format })
            expect(result).toMatchObject({
                ok: false,
                code: 'unsupported-major',
            })
            expect(!result.ok && result.error).toContain(format)
        }
        for (const format of ['ani-device-trace@x', 'other@1', 7, undefined])
            expect(parseDeviceTrace({ ...valid(), format })).toMatchObject({
                ok: false,
                code: 'invalid-trace',
            })
    })
    it('ignores unknown fields at every level', () => {
        const trace = valid()
        const noisy = {
            ...trace,
            future: 1,
            identity: { ...trace.identity, gpu: 'x' },
            events: trace.events.map((e) => ({
                ...e,
                tilt: 3,
                chain: e.chain?.map((c) => ({ ...c, extra: true })),
            })),
        }
        expect(parseDeviceTrace(JSON.parse(JSON.stringify(noisy)))).toEqual({
            ok: true,
            trace,
        })
    })
    it.each<[string, (trace: DeviceTrace) => unknown]>([
        [
            'a @2 event without received',
            (t) => ({
                ...t,
                events: [{ ...t.events[0], received: undefined }],
            }),
        ],
        [
            'a mistyped scrollTops',
            (t) => ({
                ...t,
                events: [{ ...t.events[1], scrollTops: [1, 'x'] }],
            }),
        ],
        [
            'too long a scrollLefts',
            (t) => ({
                ...t,
                events: [
                    { ...t.events[1], scrollLefts: new Array(41).fill(0) },
                ],
            }),
        ],
        [
            'a mistyped hasPointerCapture',
            (t) => ({
                ...t,
                events: [{ ...t.events[0], hasPointerCapture: 1 }],
            }),
        ],
    ])('rejects %s', (_name, mutate) => {
        expect(parseDeviceTrace(mutate(valid()))).toMatchObject({
            ok: false,
            code: 'invalid-trace',
        })
    })
    it.each<[string, (trace: DeviceTrace) => unknown]>([
        ['a non-object', () => 5],
        ['a wrong format', (t) => ({ ...t, format: 'other@1' })],
        [
            'too many events',
            (t) => ({ ...t, events: new Array(100_001).fill(t.events[0]) }),
        ],
        [
            'too long a chain',
            (t) => ({
                ...t,
                events: [
                    {
                        ...t.events[0],
                        chain: new Array(41).fill(t.events[0]!.chain![0]),
                    },
                ],
            }),
        ],
        ['a bad date', (t) => ({ ...t, startedAt: 'yesterday' })],
        ['a non-finite time', (t) => ({ ...t, frames: [1, 'x'] })],
        [
            'an unknown event type',
            (t) => ({ ...t, events: [{ ...t.events[0], type: 'click' }] }),
        ],
        ['a missing identity', (t) => ({ ...t, identity: undefined })],
        [
            'too many frames',
            (t) => ({ ...t, frames: new Array(100_001).fill(1) }),
        ],
    ])('rejects %s', (_name, mutate) => {
        expect(parseDeviceTrace(mutate(valid())).ok).toBe(false)
    })
    it('sanitizes names to a safe segment', () => {
        expect(sanitizeSegment('maps')).toBe('maps')
        expect(sanitizeSegment('../../etc/passwd')).toBe('etc-passwd')
        expect(sanitizeSegment('A b\\c:d')).toBe('a-b-c-d')
        expect(sanitizeSegment('')).toBe('unknown')
        expect(sanitizeSegment('....')).toBe('unknown')
        expect(sanitizeSegment('x'.repeat(100))).toHaveLength(40)
    })
})

describe('toPointerTraces', () => {
    /** A device trace built by hand: one 1 px/ms drag with coalesced samples, a hover, a cancel. */
    function recorded(): DeviceTrace {
        const base = {
            pointerType: 'touch',
            isPrimary: true,
            button: 0,
            buttons: 1,
            pressure: 0.5,
            width: 1,
            height: 1,
            bed: 'photos',
        }
        const at = (t: number, x: number) => ({
            x,
            y: 300,
            t,
            pressure: 0.5,
            width: 1,
            height: 1,
        })
        const events = [
            {
                ...base,
                ...at(0, 100),
                type: 'pointermove',
                pointerId: 9,
                pointerType: 'mouse',
                buttons: 0,
            },
            { ...base, ...at(1000, 100), type: 'pointerdown', pointerId: 1 },
            {
                ...base,
                ...at(1016, 116),
                type: 'pointermove',
                pointerId: 1,
                coalesced: [
                    at(1004, 104),
                    at(1008, 108),
                    at(1012, 112),
                    at(1016, 116),
                ],
            },
            {
                ...base,
                ...at(1032, 132),
                type: 'pointermove',
                pointerId: 1,
                coalesced: [
                    at(1020, 120),
                    at(1024, 124),
                    at(1028, 128),
                    at(1032, 132),
                ],
            },
            { ...base, ...at(1040, 140), type: 'pointerup', pointerId: 1 },
            { ...base, ...at(2000, 50), type: 'pointerdown', pointerId: 2 },
            { ...base, ...at(2010, 60), type: 'pointercancel', pointerId: 2 },
            { ...base, ...at(3000, 50), type: 'pointerdown', pointerId: 3 },
        ]
        const parsed = parseDeviceTrace({
            format: TRACE_FORMAT_V1,
            bed: 'photos',
            startedAt: '2026-11-16T10:00:00.000Z',
            durationMs: 3000,
            truncated: false,
            identity: readIdentity(window, null),
            owner: EMPTY_OWNER,
            hud: HUD,
            frames: [1000, 1016],
            events,
        })
        if (!parsed.ok) throw new Error(parsed.error)
        return parsed.trace
    }

    it('splits by pointer gesture, merges coalesced samples in time order and computes the contract velocity', () => {
        const traces = toPointerTraces(recorded())
        expect(traces.map((t) => [t.name, t.terminal, t.pointerId])).toEqual([
            ['photos-p1-g0', 'up', 1],
            ['photos-p2-g1', 'cancel', 2],
        ])
        const drag = traces[0]!
        expect(drag.samples.map((s) => s.time)).toEqual([
            1000, 1004, 1008, 1012, 1016, 1020, 1024, 1028, 1032, 1040,
        ])
        // 1 px/ms, then the lift at 1040: window [960..1040] -> from 1000 to 1040: 40 px / 40 ms
        expect(drag.expected.x).toBeCloseTo(1000, 6)
        expect(drag.expected.y).toBe(0)
        expect(drag.pointerType).toBe('touch')
        expect(drag.bed).toBe('photos')
    })

    it('yields values assignable to the gesture package test-trace shape', () => {
        const fixtures: readonly PointerTrace[] = toPointerTraces(recorded())
        expect(fixtures).toHaveLength(2)
        for (const fixture of fixtures)
            expect(sampleVelocity(fixture.samples)).toBeDefined()
    })

    it('orders same-time samples (the move and its last coalesced sample) once', () => {
        const [drag] = toPointerTraces(recorded())
        const times = drag!.samples.map((s) => s.time)
        expect(new Set(times).size).toBe(times.length)
    })

    it('returns nothing for a trace without a complete gesture', () => {
        const trace = { ...recorded(), events: recorded().events.slice(0, 1) }
        expect(toPointerTraces(trace)).toEqual([])
    })
})

/** The program's device evidence: read in place, skipped where the repo's `.trace` is absent. */
const DEVICE_DIR =
    '/Users/june/Documents/project/freestylejs/ani/.trace/ani_native_gesture/device'
const hasDeviceDir = existsSync(DEVICE_DIR)

describe('the recorded @1 device traces', () => {
    it.skipIf(!hasDeviceDir)(
        `all parse and convert unchanged (skipped when ${DEVICE_DIR} is absent)`,
        () => {
            const files = readdirSync(DEVICE_DIR).filter((f) =>
                f.endsWith('.json')
            )
            expect(files.length).toBeGreaterThanOrEqual(9)
            let converted = 0
            for (const file of files) {
                const parsed = parseDeviceTrace(
                    JSON.parse(
                        readFileSync(path.join(DEVICE_DIR, file), 'utf8')
                    )
                )
                if (!parsed.ok) throw new Error(`${file}: ${parsed.error}`)
                converted += toPointerTraces(parsed.trace).length
                // a file keeps the format it was recorded in
                expect(parsed.trace.format).toMatch(/^ani-device-trace@[12]$/)
            }
            expect(converted).toBeGreaterThan(0)
        }
    )
})
