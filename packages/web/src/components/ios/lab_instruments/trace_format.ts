/**
 * `ani-device-trace@1`: what the lab's recorder captures on a real device and
 * what the `/api/lab-trace` route accepts. Pure types and a strict validator,
 * shared by the browser (recorder) and the server (route).
 *
 * All times are `performance.now()`-domain milliseconds (the clock of
 * `Event.timeStamp` and of `requestAnimationFrame`'s argument), relative to
 * `identity.timeOrigin`.
 */

export const TRACE_FORMAT = 'ani-device-trace@1'

/** The largest request body the route accepts (bytes). */
export const MAX_TRACE_BYTES = 4 * 1024 * 1024

/** Generous structural caps; the byte cap is the real limit. */
export const MAX_EVENTS = 100_000
export const MAX_FRAMES = 100_000
export const MAX_COALESCED = 64
export const MAX_CHAIN = 40
export const MAX_TEXT = 300

/** The pointer event types the recorder captures. */
export const RECORDED_TYPES = [
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
    'gotpointercapture',
    'lostpointercapture',
] as const
export type RecordedType = (typeof RECORDED_TYPES)[number]

/** One coalesced sample of a pointermove. */
export interface TraceSample {
    readonly x: number
    readonly y: number
    readonly t: number
    readonly pressure: number
    readonly width: number
    readonly height: number
}

/** One element of the target chain at a pointerdown. */
export interface ChainEntry {
    /** `tag#id.class` of the element, for reading the trace. */
    readonly node: string
    /** Computed `touch-action`. */
    readonly touchAction: string
    readonly scrollTop: number
    /** `scrollHeight - clientHeight`: how far it can scroll. */
    readonly scrollRange: number
}

export interface TraceEvent extends TraceSample {
    readonly type: RecordedType
    readonly pointerId: number
    readonly pointerType: string
    readonly isPrimary: boolean
    readonly button: number
    readonly buttons: number
    /** `data-ios-scene` of the closest scene, else `null`. */
    readonly bed: string | null
    /** Coalesced samples of a pointermove (`getCoalescedEvents`), oldest first. */
    readonly coalesced?: readonly TraceSample[]
    /** The target chain, on a pointerdown only. */
    readonly chain?: readonly ChainEntry[]
}

/** What the page and browser report by themselves. */
export interface TraceIdentity {
    readonly userAgent: string
    readonly devicePixelRatio: number
    readonly screen: { readonly width: number; readonly height: number }
    readonly viewport: { readonly width: number; readonly height: number }
    readonly reducedMotion: boolean
    readonly pointerCoarse: boolean
    readonly maxTouchPoints: number
    readonly language: string
    /** `performance.timeOrigin` (epoch ms), to date the relative times. */
    readonly timeOrigin: number
    /** The page build or revision when the server exposes one. */
    readonly revision: string | null
}

/** Free text the owner fills in (NATIVE_QUALITY identity fields). */
export interface TraceOwner {
    readonly deviceModel: string
    readonly osVersion: string
    /** "Prefer Page Rendering Updates near 60fps" state. */
    readonly fps60Flag: string
    readonly lowPowerMode: string
    readonly thermalState: string
    readonly notes: string
}

/** The HUD's reading when the recording stopped. */
export interface TraceHud {
    readonly hz: number | null
    readonly histogram: readonly number[]
    readonly longFrames: number
    readonly latency: {
        readonly count: number
        readonly median: number | null
        readonly p95: number | null
    }
}

export interface DeviceTrace {
    readonly format: typeof TRACE_FORMAT
    /** The bed that was on screen when the recording started. */
    readonly bed: string
    /** ISO time the recording started. */
    readonly startedAt: string
    /** Milliseconds from the first to the last recorded time. */
    readonly durationMs: number
    /** The recorder stopped early at a structural cap. */
    readonly truncated: boolean
    readonly identity: TraceIdentity
    readonly owner: TraceOwner
    readonly hud: TraceHud
    /** requestAnimationFrame timestamps. */
    readonly frames: readonly number[]
    readonly events: readonly TraceEvent[]
}

export const EMPTY_OWNER: TraceOwner = {
    deviceModel: '',
    osVersion: '',
    fps60Flag: '',
    lowPowerMode: '',
    thermalState: '',
    notes: '',
}

export type ParseResult =
    | { readonly ok: true; readonly trace: DeviceTrace }
    | { readonly ok: false; readonly error: string }

type Record_ = Readonly<Record<string, unknown>>

const isRecord = (value: unknown): value is Record_ =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

class Invalid extends Error {}

function fail(path: string, expected: string): never {
    throw new Invalid(`${path}: expected ${expected}`)
}

function num(value: unknown, path: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(path, 'a finite number')
    return value
}

function nullableNum(value: unknown, path: string): number | null {
    return value === null ? null : num(value, path)
}

function text(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.length > MAX_TEXT * 4)
        fail(path, `a string of at most ${MAX_TEXT * 4} characters`)
    return value
}

function bool(value: unknown, path: string): boolean {
    if (typeof value !== 'boolean') fail(path, 'a boolean')
    return value
}

function record(value: unknown, path: string): Record_ {
    if (!isRecord(value)) fail(path, 'an object')
    return value
}

function list(value: unknown, path: string, max: number): readonly unknown[] {
    if (!Array.isArray(value) || value.length > max)
        fail(path, `an array of at most ${max} items`)
    return value
}

function sample(value: unknown, path: string): TraceSample {
    const v = record(value, path)
    return {
        x: num(v.x, `${path}.x`),
        y: num(v.y, `${path}.y`),
        t: num(v.t, `${path}.t`),
        pressure: num(v.pressure, `${path}.pressure`),
        width: num(v.width, `${path}.width`),
        height: num(v.height, `${path}.height`),
    }
}

function chainEntry(value: unknown, path: string): ChainEntry {
    const v = record(value, path)
    return {
        node: text(v.node, `${path}.node`),
        touchAction: text(v.touchAction, `${path}.touchAction`),
        scrollTop: num(v.scrollTop, `${path}.scrollTop`),
        scrollRange: num(v.scrollRange, `${path}.scrollRange`),
    }
}

function event(value: unknown, path: string): TraceEvent {
    const v = record(value, path)
    const type = v.type
    if (!(RECORDED_TYPES as readonly unknown[]).includes(type))
        fail(`${path}.type`, `one of ${RECORDED_TYPES.join(', ')}`)
    const bed = v.bed === null ? null : text(v.bed, `${path}.bed`)
    return {
        ...sample(v, path),
        type: type as RecordedType,
        pointerId: num(v.pointerId, `${path}.pointerId`),
        pointerType: text(v.pointerType, `${path}.pointerType`),
        isPrimary: bool(v.isPrimary, `${path}.isPrimary`),
        button: num(v.button, `${path}.button`),
        buttons: num(v.buttons, `${path}.buttons`),
        bed,
        ...(v.coalesced !== undefined && {
            coalesced: list(
                v.coalesced,
                `${path}.coalesced`,
                MAX_COALESCED
            ).map((item, i) => sample(item, `${path}.coalesced[${i}]`)),
        }),
        ...(v.chain !== undefined && {
            chain: list(v.chain, `${path}.chain`, MAX_CHAIN).map((item, i) =>
                chainEntry(item, `${path}.chain[${i}]`)
            ),
        }),
    }
}

function identity(value: unknown): TraceIdentity {
    const v = record(value, 'identity')
    const size = (raw: unknown, path: string) => {
        const s = record(raw, path)
        return {
            width: num(s.width, `${path}.width`),
            height: num(s.height, `${path}.height`),
        }
    }
    return {
        userAgent: text(v.userAgent, 'identity.userAgent'),
        devicePixelRatio: num(v.devicePixelRatio, 'identity.devicePixelRatio'),
        screen: size(v.screen, 'identity.screen'),
        viewport: size(v.viewport, 'identity.viewport'),
        reducedMotion: bool(v.reducedMotion, 'identity.reducedMotion'),
        pointerCoarse: bool(v.pointerCoarse, 'identity.pointerCoarse'),
        maxTouchPoints: num(v.maxTouchPoints, 'identity.maxTouchPoints'),
        language: text(v.language, 'identity.language'),
        timeOrigin: num(v.timeOrigin, 'identity.timeOrigin'),
        revision:
            v.revision === null ? null : text(v.revision, 'identity.revision'),
    }
}

function owner(value: unknown): TraceOwner {
    const v = record(value, 'owner')
    return {
        deviceModel: text(v.deviceModel, 'owner.deviceModel'),
        osVersion: text(v.osVersion, 'owner.osVersion'),
        fps60Flag: text(v.fps60Flag, 'owner.fps60Flag'),
        lowPowerMode: text(v.lowPowerMode, 'owner.lowPowerMode'),
        thermalState: text(v.thermalState, 'owner.thermalState'),
        notes: text(v.notes, 'owner.notes'),
    }
}

function hud(value: unknown): TraceHud {
    const v = record(value, 'hud')
    const latency = record(v.latency, 'hud.latency')
    return {
        hz: nullableNum(v.hz, 'hud.hz'),
        histogram: list(v.histogram, 'hud.histogram', 16).map((item, i) =>
            num(item, `hud.histogram[${i}]`)
        ),
        longFrames: num(v.longFrames, 'hud.longFrames'),
        latency: {
            count: num(latency.count, 'hud.latency.count'),
            median: nullableNum(latency.median, 'hud.latency.median'),
            p95: nullableNum(latency.p95, 'hud.latency.p95'),
        },
    }
}

/**
 * Validates an unknown JSON value as a {@link DeviceTrace} and returns a
 * normalized copy (unknown properties are dropped). Never throws.
 */
export function parseDeviceTrace(value: unknown): ParseResult {
    try {
        const v = record(value, 'trace')
        if (v.format !== TRACE_FORMAT) fail('format', `"${TRACE_FORMAT}"`)
        const startedAt = text(v.startedAt, 'startedAt')
        if (Number.isNaN(Date.parse(startedAt)))
            fail('startedAt', 'an ISO date string')
        return {
            ok: true,
            trace: {
                format: TRACE_FORMAT,
                bed: text(v.bed, 'bed'),
                startedAt,
                durationMs: num(v.durationMs, 'durationMs'),
                truncated: bool(v.truncated, 'truncated'),
                identity: identity(v.identity),
                owner: owner(v.owner),
                hud: hud(v.hud),
                frames: list(v.frames, 'frames', MAX_FRAMES).map((t, i) =>
                    num(t, `frames[${i}]`)
                ),
                events: list(v.events, 'events', MAX_EVENTS).map((e, i) =>
                    event(e, `events[${i}]`)
                ),
            },
        }
    } catch (error) {
        if (error instanceof Invalid) return { ok: false, error: error.message }
        throw error
    }
}

/**
 * A bed id as a file-name segment: lowercase letters, digits and hyphens,
 * at most 40 characters, never empty. Path separators and dots cannot survive.
 */
export function sanitizeSegment(value: string): string {
    const cleaned = value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
        .replace(/-+$/g, '')
    return cleaned === '' ? 'unknown' : cleaned
}
