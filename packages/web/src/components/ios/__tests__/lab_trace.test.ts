// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PointerTrace } from '../../../../../gesture/src/__tests__/traces'
import { sampleVelocity } from '../../../../../gesture/src/velocity'
import { toPointerTraces } from '../lab_instruments/convert'
import {
    bedOf,
    chainOf,
    domRecorderHost,
    HUD_ATTRIBUTE,
    insideHud,
    readIdentity,
} from '../lab_instruments/dom_reader'
import { TraceRecorder } from '../lab_instruments/recorder'
import {
    type DeviceTrace,
    EMPTY_OWNER,
    parseDeviceTrace,
    sanitizeSegment,
    TRACE_FORMAT,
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
})

const host = (revision: string | null = 'abc123') =>
    domRecorderHost(document, window, revision)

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
            expect(chainOf(target)).toEqual([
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
        expect(chainOf(null)).toEqual([])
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
        recorder.recordFrame(5)
        recorder.stop()
        return recorder.build(EMPTY_OWNER, HUD)
    }
    it('round-trips a recorded trace through JSON unchanged', () => {
        const trace = valid()
        const parsed = parseDeviceTrace(JSON.parse(JSON.stringify(trace)))
        expect(parsed).toEqual({ ok: true, trace })
    })
    it.each<[string, (trace: DeviceTrace) => unknown]>([
        ['a non-object', () => 5],
        ['a wrong format', (t) => ({ ...t, format: 'other@1' })],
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
            format: TRACE_FORMAT,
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
