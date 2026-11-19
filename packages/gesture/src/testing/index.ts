/**
 * `@freestylejs/ani-gesture/testing` (G-1.6): the one way to drive recognizers
 * in a test. jsdom has neither a `PointerEvent` nor pointer capture, and its
 * events carry their creation time, so a test needs events with explicit
 * positions and timestamps and a capture stub. This entry imports no test
 * runner and no other Ani package; timestamps come from an injected clock
 * (any `{ now() }`, for example a core manual clock's `now`) or from the call,
 * never from the wall.
 */
/** One coalesced sample of a `pointermove` (`getCoalescedEvents()`). */
export interface CoalescedSample {
    readonly x: number
    readonly y: number
    readonly time: number
    readonly id?: number
    readonly kind?: string
}

export interface PointerOptions {
    readonly id?: number
    readonly kind?: string
    readonly button?: number
    readonly primary?: boolean
    /** Defaults to 1 while pressed (down, move) and 0 at up and cancel. */
    readonly buttons?: number
    readonly coalesced?: readonly CoalescedSample[]
    /** `getCoalescedEvents` throws (an optional capability that failed). */
    readonly failCoalesced?: boolean
    /** No `getCoalescedEvents` at all. */
    readonly noCoalesced?: boolean
}

/** A `PointerEvent` with an explicit position and `timeStamp` (ms). */
export function pointerEvent(
    type: string,
    x: number,
    y: number,
    time: number,
    options: PointerOptions = {}
): PointerEvent {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: options.button ?? 0,
    })
    const kind = options.kind ?? 'mouse'
    const id = options.id ?? 1
    Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: y },
        timeStamp: { value: time },
        pointerId: { value: id },
        pointerType: { value: kind },
        isPrimary: { value: options.primary ?? true },
        buttons: {
            value:
                options.buttons ??
                (type === 'pointerup' || type === 'pointercancel' ? 0 : 1),
        },
    })
    if (!options.noCoalesced)
        Object.defineProperty(event, 'getCoalescedEvents', {
            value: () => {
                if (options.failCoalesced)
                    throw new Error('coalesced events unavailable')
                return (options.coalesced ?? []).map((s) => ({
                    clientX: s.x,
                    clientY: s.y,
                    timeStamp: s.time,
                    pointerId: s.id ?? id,
                    pointerType: s.kind ?? kind,
                }))
            },
        })
    return event as PointerEvent
}

export interface FingerOptions {
    /** `'touch'` (default), `'mouse'` or `'pen'`. */
    readonly kind?: string
    readonly id?: number
    readonly primary?: boolean
    /** Supplies the timestamp of a call that gives none. */
    readonly clock?: { now(): number }
}

/**
 * A scripted pointer: `down`, `move`, `up` and `cancel` at explicit positions.
 * The timestamp of a call is its `time` argument (ms), else `clock.now()`;
 * neither is a `TypeError`.
 */
export class Finger {
    readonly kind: string
    readonly id: number
    private readonly primary: boolean
    private readonly clock: { now(): number } | undefined

    constructor(options: FingerOptions = {}) {
        this.kind = options.kind ?? 'touch'
        this.id = options.id ?? 1
        this.primary = options.primary ?? true
        this.clock = options.clock
    }

    private stamp(time: number | undefined): number {
        if (time !== undefined) return time
        if (this.clock) return this.clock.now()
        throw new TypeError(
            'Finger: give the call a time, or the Finger a clock (no wall time is read).'
        )
    }

    private options(extra: PointerOptions = {}): PointerOptions {
        return { kind: this.kind, id: this.id, primary: this.primary, ...extra }
    }

    private send(
        at: EventTarget,
        type: string,
        x: number,
        y: number,
        time: number | undefined,
        extra: PointerOptions | undefined
    ): PointerEvent {
        const event = pointerEvent(
            type,
            x,
            y,
            this.stamp(time),
            this.options(extra)
        )
        at.dispatchEvent(event)
        return event
    }

    down(
        at: EventTarget,
        x: number,
        y: number,
        time?: number,
        options?: PointerOptions
    ): PointerEvent {
        return this.send(at, 'pointerdown', x, y, time, options)
    }

    move(
        at: EventTarget,
        x: number,
        y: number,
        time?: number,
        options?: PointerOptions
    ): PointerEvent {
        return this.send(at, 'pointermove', x, y, time, options)
    }

    up(
        at: EventTarget,
        x: number,
        y: number,
        time?: number,
        options?: PointerOptions
    ): PointerEvent {
        return this.send(at, 'pointerup', x, y, time, options)
    }

    /** `pointercancel` carries (0, 0), as on iPadOS Safari (G-2.4). */
    cancel(
        at: EventTarget,
        time?: number,
        options?: PointerOptions
    ): PointerEvent {
        return this.send(at, 'pointercancel', 0, 0, time, options)
    }

    /** `lostpointercapture` carries (0, 0) and no time of its own. */
    lostCapture(at: EventTarget): PointerEvent {
        const event = pointerEvent(
            'lostpointercapture',
            0,
            0,
            0,
            this.options()
        )
        at.dispatchEvent(event)
        return event
    }
}

/** Who holds which pointer, per element (the stubbed capture state). */
export const captures = new WeakMap<Element, number>()

/**
 * Installs a pointer-capture stub on `Element.prototype` and returns its
 * restore function (call it in the test's teardown). `throwOnSet` makes
 * `setPointerCapture` refuse: `true` throws `NotFoundError`, a string throws a
 * `DOMException` of that name.
 */
export function stubPointerCapture(
    options: { throwOnSet?: () => boolean | string } = {}
): () => void {
    const keys = [
        'setPointerCapture',
        'hasPointerCapture',
        'releasePointerCapture',
    ]
    const saved = new Map<string, PropertyDescriptor | undefined>()
    for (const key of keys)
        saved.set(key, Object.getOwnPropertyDescriptor(Element.prototype, key))
    Object.defineProperties(Element.prototype, {
        setPointerCapture: {
            configurable: true,
            value(this: Element, id: number) {
                const failure = options.throwOnSet?.()
                if (failure)
                    throw new DOMException(
                        'capture refused',
                        typeof failure === 'string' ? failure : 'NotFoundError'
                    )
                captures.set(this, id)
            },
        },
        hasPointerCapture: {
            configurable: true,
            value(this: Element, id: number) {
                return captures.get(this) === id
            },
        },
        releasePointerCapture: {
            configurable: true,
            value(this: Element, id: number) {
                if (captures.get(this) !== id) return
                captures.delete(this)
                this.dispatchEvent(
                    pointerEvent('lostpointercapture', 0, 0, 0, { id })
                )
            },
        },
    })
    return () => {
        for (const [key, descriptor] of saved) {
            if (descriptor)
                Object.defineProperty(Element.prototype, key, descriptor)
            else Reflect.deleteProperty(Element.prototype, key)
        }
    }
}
