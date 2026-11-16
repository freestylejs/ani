/**
 * The binding's frame loop: one callback per frame while there is motion,
 * nothing scheduled while idle. The scheduler is injectable so the unit tests
 * step frames by hand; the browser uses `requestAnimationFrame`.
 */

/** Requests one callback at the next frame, with the frame's time (ms). */
export interface FrameScheduler {
    request(callback: (now: number) => void): number
    cancel(handle: number): void
}

/** `requestAnimationFrame` of `view`. */
export function animationFrames(view: Window): FrameScheduler {
    return {
        request: (callback) => view.requestAnimationFrame(callback),
        cancel: (handle) => view.cancelAnimationFrame(handle),
    }
}

/** Calls `tick` once per frame until it returns `false` or the loop stops. */
export class FrameLoop {
    private handle: number | null = null

    constructor(
        private readonly scheduler: FrameScheduler,
        private readonly tick: (now: number) => boolean
    ) {}

    /** Whether a frame is scheduled. */
    get running(): boolean {
        return this.handle !== null
    }

    /** Schedules the next frame, unless one is already scheduled. */
    start(): void {
        if (this.handle === null)
            this.handle = this.scheduler.request(this.frame)
    }

    stop(): void {
        if (this.handle === null) return
        this.scheduler.cancel(this.handle)
        this.handle = null
    }

    private readonly frame = (now: number): void => {
        this.handle = null
        if (this.tick(now)) this.start()
    }
}
