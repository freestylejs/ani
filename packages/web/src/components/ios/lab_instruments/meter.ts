import {
    type FrameSnapshot,
    FrameStats,
    type LatencySnapshot,
    LatencyStats,
} from './stats'
import type { TraceHud } from './trace_format'

/** What the meter needs from the page: frames and pointer events, as ports. */
export interface MeterHost {
    /** `requestAnimationFrame`: the callback receives the frame's timestamp (ms). */
    requestFrame(callback: (time: number) => void): number
    /** `cancelAnimationFrame`. */
    cancelFrame(handle: number): void
    /** Where `pointermove` is observed (the document). */
    readonly target: Pick<
        EventTarget,
        'addEventListener' | 'removeEventListener'
    >
    /** Events for which this is true are not measured (the HUD's own controls). */
    ignore?(target: EventTarget | null): boolean
}

export interface MeterSnapshot {
    readonly frame: FrameSnapshot
    readonly latency: LatencySnapshot
}

export type FrameListener = (time: number) => void

/** The most pending pointermove stamps kept between two frames. */
const MAX_PENDING = 2048

/**
 * Measures the page's frame cadence and its input-to-update latency while it
 * is started. Nothing is listened to and no frame is requested before
 * {@link HudMeter.start} or after {@link HudMeter.stop}: a lab without the HUD
 * pays nothing.
 */
export class HudMeter {
    private readonly frames = new FrameStats()
    private readonly latency = new LatencyStats()
    private readonly listeners = new Set<FrameListener>()
    private pending: number[] = []
    private handle: number | null = null
    private running = false

    constructor(private readonly host: MeterHost) {}

    get active(): boolean {
        return this.running
    }

    start(): void {
        if (this.running) return
        this.running = true
        this.host.target.addEventListener('pointermove', this.onMove, {
            capture: true,
            passive: true,
        })
        this.schedule()
    }

    stop(): void {
        if (!this.running) return
        this.running = false
        this.host.target.removeEventListener('pointermove', this.onMove, {
            capture: true,
        })
        if (this.handle !== null) this.host.cancelFrame(this.handle)
        this.handle = null
        this.pending = []
    }

    /** Calls `listener` with every frame's timestamp until the returned function runs. */
    subscribeFrames(listener: FrameListener): () => void {
        this.listeners.add(listener)
        return () => void this.listeners.delete(listener)
    }

    snapshot(): MeterSnapshot {
        return {
            frame: this.frames.snapshot(),
            latency: this.latency.snapshot(),
        }
    }

    /** Clears the accumulated histogram, long frames and latency. */
    reset(): void {
        this.frames.reset()
        this.latency.reset()
        this.pending = []
    }

    private readonly onMove = (event: Event): void => {
        if (this.host.ignore?.(event.target)) return
        if (this.pending.length < MAX_PENDING)
            this.pending.push(event.timeStamp)
    }

    private readonly onFrame = (time: number): void => {
        this.handle = null
        if (!this.running) return
        this.frames.push(time)
        // `time` is the frame the pending moves first reach: the next rAF after each
        for (const stamp of this.pending) this.latency.add(time - stamp)
        this.pending = []
        for (const listener of this.listeners) listener(time)
        this.schedule()
    }

    private schedule(): void {
        this.handle = this.host.requestFrame(this.onFrame)
    }
}

/** The HUD's reading as the trace stores it (see `TraceHud`). */
export function toTraceHud(snapshot: MeterSnapshot): TraceHud {
    return {
        hz: snapshot.frame.hz,
        histogram: snapshot.frame.histogram,
        longFrames: snapshot.frame.longFrames,
        latency: snapshot.latency,
    }
}
