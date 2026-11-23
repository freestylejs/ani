// Stateless clock frame-source resolution/request/cancel helpers; imported only by loop/clock.
export type FrameRequest = (callback: (timestamp: number) => void) => number
export type FrameCancel = (id: number) => void

export interface FrameSource {
    readonly owner: unknown
    readonly request: FrameRequest
    readonly cancel: FrameCancel | undefined
}

/** A pending frame older than this is considered possibly dropped. */
const STALE_FRAME_MS = 1000

export function sourceOf(
    armed: FrameSource | null,
    owner: unknown,
    request: FrameRequest,
    cancel: FrameCancel | undefined
): FrameSource {
    if (
        armed &&
        armed.owner === owner &&
        armed.request === request &&
        armed.cancel === cancel
    ) {
        return armed
    }
    return { owner, request, cancel }
}

export function resolveFrameSource(
    requestFrame: FrameRequest | undefined,
    cancelFrame: FrameCancel | undefined,
    armed: FrameSource | null
): FrameSource | null {
    if (requestFrame) return sourceOf(armed, null, requestFrame, cancelFrame)

    const g = globalThis as {
        window?: {
            requestAnimationFrame?: FrameRequest
            cancelAnimationFrame?: FrameCancel
        }
        requestAnimationFrame?: FrameRequest
        cancelAnimationFrame?: FrameCancel
    }
    // `window` first: keeps stubbed windows (tests, embedded realms) in charge.
    const owner =
        g.window && typeof g.window.requestAnimationFrame === 'function'
            ? g.window
            : typeof g.requestAnimationFrame === 'function'
              ? g
              : null
    if (!owner) return null
    return sourceOf(
        armed,
        owner,
        owner.requestAnimationFrame!,
        cancelFrame ?? owner.cancelAnimationFrame
    )
}

export function frameNow(now: (() => number) | undefined): number {
    if (now) return now()
    const perf = (globalThis as { performance?: Performance }).performance
    return perf ? perf.now() : Date.now()
}

export function isFrameStale(
    armed: FrameSource | null,
    source: FrameSource,
    armedAt: number,
    now: (() => number) | undefined
): boolean {
    if (
        !armed ||
        armed.request !== source.request ||
        armed.owner !== source.owner
    ) {
        return true
    }
    return frameNow(now) - armedAt > STALE_FRAME_MS
}

export function requestFrame(
    source: FrameSource,
    callback: (timestamp: number) => void
): number {
    return source.owner
        ? source.request.call(source.owner, callback)
        : source.request(callback)
}

export function cancelFrame(source: FrameSource, id: number): void {
    const cancel = source.cancel
    if (!cancel) return
    if (source.owner) cancel.call(source.owner, id)
    else cancel(id)
}
