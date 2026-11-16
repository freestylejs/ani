/**
 * jsdom has no pointer capture and its events carry their creation time, so
 * the tests build pointer events with explicit positions and timestamps and
 * stub capture on `Element.prototype` (restored after each test).
 */
import { afterEach, beforeEach } from 'vitest'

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

/** Who holds which pointer, per element (the stubbed capture state). */
export const captures = new WeakMap<Element, number>()

/** Installs the capture stub around every test of the calling file. */
export function stubPointerCapture(
    options: {
        /** `true` throws `NotFoundError`; a string throws a `DOMException` of that name. */
        throwOnSet?: () => boolean | string
    } = {}
): void {
    const saved = new Map<string, PropertyDescriptor | undefined>()
    beforeEach(() => {
        for (const key of [
            'setPointerCapture',
            'hasPointerCapture',
            'releasePointerCapture',
        ])
            saved.set(
                key,
                Object.getOwnPropertyDescriptor(Element.prototype, key)
            )
        Object.defineProperties(Element.prototype, {
            setPointerCapture: {
                configurable: true,
                value(this: Element, id: number) {
                    const failure = options.throwOnSet?.()
                    if (failure)
                        throw new DOMException(
                            'capture refused',
                            typeof failure === 'string'
                                ? failure
                                : 'NotFoundError'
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
    })
    afterEach(() => {
        for (const [key, descriptor] of saved) {
            if (descriptor)
                Object.defineProperty(Element.prototype, key, descriptor)
            else Reflect.deleteProperty(Element.prototype, key)
        }
        saved.clear()
    })
}
