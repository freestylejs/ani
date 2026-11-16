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
    /** `touch-action` and scroll state of the target's chain. */
    chainOf(target: EventTarget | null): readonly ChainEntry[]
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
        const times = [...this.events.map((event) => event.t), ...this.frames]
        const durationMs =
            times.length === 0 ? 0 : Math.max(...times) - Math.min(...times)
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

    private readonly onEvent = (raw: Event): void => {
        if (!this.recording || this.host.ignore?.(raw.target)) return
        if (this.events.length >= this.limits.events) {
            this.truncated = true
            return
        }
        const event = raw as PointerEvent
        const type = event.type as RecordedType
        const coalesced = type === 'pointermove' ? coalescedOf(event) : []
        this.events.push({
            ...sampleOf(event),
            type,
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            isPrimary: event.isPrimary,
            button: event.button,
            buttons: event.buttons,
            bed: this.host.bedOf(raw.target),
            ...(coalesced.length > 0 && { coalesced }),
            ...(type === 'pointerdown' && {
                chain: this.host.chainOf(raw.target),
            }),
        })
    }
}
