import {
    type ChainEntry,
    type DeviceTrace,
    MAX_COALESCED,
    MAX_EVENTS,
    MAX_FRAMES,
    RECORDED_TYPES,
    type RecordedType,
    TRACE_FORMAT,
    type TraceEvent,
    type TraceHud,
    type TraceIdentity,
    type TraceOwner,
    type TraceSample,
} from './trace_format'

/** `scrollTop` and `scrollLeft` of each element of a press chain, in chain order. */
export interface ChainScroll {
    readonly tops: readonly number[]
    /** `null` when every `scrollLeft` is zero. */
    readonly lefts: readonly number[] | null
}

/**
 * The target chain of a pointerdown, kept for the life of the press: its
 * descriptors (recorded once, at the down) and a way to read the scroll
 * position of the same elements again (at every move).
 */
export interface PressChain {
    readonly entries: readonly ChainEntry[]
    /** Reads the scroll positions now (layout-dependent: call only during a press). */
    scroll(): ChainScroll
}

/** What the recorder asks of the page: events and what is under the finger. */
export interface RecorderHost {
    /** Where pointer events are observed (the document), in the capture phase. */
    readonly target: Pick<
        EventTarget,
        'addEventListener' | 'removeEventListener'
    >
    /** Events for which this is true are not recorded (the HUD's own controls). */
    ignore?(target: EventTarget | null): boolean
    /** The bed (scene id) that contains `target`, else `null`. */
    bedOf(target: EventTarget | null): string | null
    /** The press chain of `target`: its `touch-action` and scroll state. */
    press(target: EventTarget | null): PressChain
    /** `performance.now()`: the clock of `Event.timeStamp`. */
    now(): number
    /** `target` described like a chain node, `null` when it is not an element. */
    describe(target: EventTarget | null): string | null
    /** Whether `target` holds the pointer capture of `pointerId`. */
    hasCapture(target: EventTarget | null, pointerId: number): boolean
    /** `visualViewport.scale`, `null` where it is unavailable. */
    viewportScale(): number | null
    /** What the page and browser report by themselves. */
    identity(): TraceIdentity
}

/** Structural caps (the route's byte cap is the real limit). */
export interface RecorderLimits {
    readonly events: number
    readonly frames: number
}

export const DEFAULT_LIMITS: RecorderLimits = {
    events: MAX_EVENTS,
    frames: MAX_FRAMES,
}

function sampleOf(event: {
    clientX: number
    clientY: number
    timeStamp: number
    pressure?: number
    width?: number
    height?: number
}): TraceSample {
    return {
        x: event.clientX,
        y: event.clientY,
        t: event.timeStamp,
        pressure: event.pressure ?? 0,
        width: event.width ?? 0,
        height: event.height ?? 0,
    }
}

/** The coalesced samples of a pointermove; `[]` when absent or when the call fails. */
function coalescedOf(event: PointerEvent): readonly TraceSample[] {
    try {
        if (typeof event.getCoalescedEvents !== 'function') return []
        return event
            .getCoalescedEvents()
            .slice(0, MAX_COALESCED)
            .map((item) => sampleOf(item))
    } catch {
        return []
    }
}

/**
 * Captures every pointer event of the document while recording (capture phase,
 * passive: it never changes how the page handles input), and the frame
 * timestamps it is fed. It owns no clock and no timer: times are the events'
 * own `timeStamp` and the frames' timestamps.
 */
export class TraceRecorder {
    private events: TraceEvent[] = []
    private frames: number[] = []
    private truncated = false
    private recording = false
    private bed = ''
    private startedAt = ''
    /** Presses in progress, by pointer: the only chains whose scroll is read. */
    private readonly presses = new Map<number, PressChain>()
    private lastScale: number | null = null

    constructor(
        private readonly host: RecorderHost,
        private readonly limits: RecorderLimits = DEFAULT_LIMITS
    ) {}

    get active(): boolean {
        return this.recording
    }

    get eventCount(): number {
        return this.events.length
    }

    /** Starts a new recording (discarding an unsent one). */
    start(bed: string, startedAt: Date): void {
        this.stop()
        this.events = []
        this.frames = []
        this.truncated = false
        this.presses.clear()
        this.lastScale = null
        this.bed = bed
        this.startedAt = startedAt.toISOString()
        this.recording = true
        for (const type of RECORDED_TYPES)
            this.host.target.addEventListener(type, this.onEvent, {
                capture: true,
                passive: true,
            })
    }

    /** Stops observing; what was captured stays until the next start. */
    stop(): void {
        if (!this.recording) return
        this.recording = false
        for (const type of RECORDED_TYPES)
            this.host.target.removeEventListener(type, this.onEvent, {
                capture: true,
            })
    }

    /** Adds one `requestAnimationFrame` timestamp (ignored when not recording). */
    recordFrame(time: number): void {
        if (!this.recording) return
        if (this.frames.length >= this.limits.frames) {
            this.truncated = true
            return
        }
        this.frames.push(time)
    }

    /** The finished trace. Call after {@link TraceRecorder.stop}. */
    build(owner: TraceOwner, hud: TraceHud): DeviceTrace {
        // one pass, no argument spread: the buffers reach their caps (100 000)
        let min = Number.POSITIVE_INFINITY
        let max = Number.NEGATIVE_INFINITY
        const span = (time: number) => {
            if (time < min) min = time
            if (time > max) max = time
        }
        for (const event of this.events) span(event.t)
        for (const time of this.frames) span(time)
        const durationMs = min <= max ? max - min : 0
        return {
            format: TRACE_FORMAT,
            bed: this.bed,
            startedAt: this.startedAt,
            durationMs,
            truncated: this.truncated,
            identity: this.host.identity(),
            owner,
            hud,
            frames: this.frames,
            events: this.events,
        }
    }

    /** The scale to record now, `undefined` when there is none or it is unchanged. */
    private scaleToRecord(force: boolean): number | undefined {
        const scale = this.host.viewportScale()
        if (scale === null || (!force && scale === this.lastScale))
            return undefined
        this.lastScale = scale
        return scale
    }

    private readonly onEvent = (raw: Event): void => {
        if (!this.recording) return
        const received = this.host.now()
        if (this.host.ignore?.(raw.target)) return
        if (this.events.length >= this.limits.events) {
            this.truncated = true
            return
        }
        const event = raw as PointerEvent
        const type = event.type as RecordedType
        const id = event.pointerId
        const coalesced = type === 'pointermove' ? coalescedOf(event) : []
        let press: PressChain | undefined
        if (type === 'pointerdown') {
            press = this.host.press(raw.target)
            this.presses.set(id, press)
        } else if (type === 'pointermove') press = this.presses.get(id)
        else if (type === 'pointerup' || type === 'pointercancel') {
            press = this.presses.get(id)
            this.presses.delete(id)
        }
        const scroll = type === 'pointerdown' ? undefined : press?.scroll()
        const scale = this.scaleToRecord(type === 'pointerdown')
        this.events.push({
            ...sampleOf(event),
            type,
            pointerId: id,
            pointerType: event.pointerType,
            isPrimary: event.isPrimary,
            button: event.button,
            buttons: event.buttons,
            bed: this.host.bedOf(raw.target),
            received,
            ...(coalesced.length > 0 && { coalesced }),
            ...(type === 'pointerdown' && press && { chain: press.entries }),
            ...((type === 'gotpointercapture' ||
                type === 'lostpointercapture') && {
                captureTarget: this.host.describe(raw.target),
            }),
            ...((type === 'pointerdown' || type === 'pointermove') && {
                hasPointerCapture: this.host.hasCapture(raw.target, id),
            }),
            ...(scroll && { scrollTops: scroll.tops }),
            ...(scroll?.lefts && { scrollLefts: scroll.lefts }),
            ...(scale !== undefined && { viewportScale: scale }),
        })
    }
}
