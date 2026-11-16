/**
 * The development-warning recipes of `@freestylejs/ani-react/gesture`: each
 * meets one `ANI_DEV_GESTURE_*` condition through the real gesture package
 * and the adapter's channel (`wireDiagnostics`), on a fresh element, so the
 * registry's once-per-(document, participant) rule can be checked.
 */
import { LongPress, Pan, Tap } from '@freestylejs/ani-gesture'
import { vi } from 'vitest'
import type { Recipe } from '../../../../core/src/__tests__/dev_catalogue_kit'
import { pointerEvent } from '../../../../gesture/src/__tests__/pointer'
import { wireDiagnostics } from '../diagnostics'

/** Read by the capture stub of the calling test file. */
export const capture = { refuse: false }

let serial = 0
let pointerId = 100
let clock = 0

function fresh(style?: string): HTMLElement {
    const element = document.createElement('div')
    serial += 1
    element.id = `gesture-${serial}`
    if (style) element.setAttribute('style', style)
    document.body.append(element)
    return element
}

/** A touch drag of 20 px on `element`, ended by `pointerup` or `pointercancel`. */
function drag(
    element: HTMLElement,
    end: 'pointerup' | 'pointercancel' = 'pointerup'
): void {
    pointerId += 1
    const id = pointerId
    const at = (clock += 1000)
    element.dispatchEvent(
        pointerEvent('pointerdown', 0, 0, at, { kind: 'touch', id })
    )
    element.dispatchEvent(
        pointerEvent('pointermove', 0, 20, at + 16, { kind: 'touch', id })
    )
    element.dispatchEvent(
        pointerEvent(end, 0, 20, at + 32, { kind: 'touch', id })
    )
}

export const gestureRecipes: Record<string, Recipe> = {
    // a second copy's slot on a document; subject: that document
    async ANI_DEV_GESTURE_DUPLICATE_COPY() {
        const other = document.implementation.createHTMLDocument('copy')
        ;(other as unknown as Record<symbol, unknown>)[
            Symbol.for('@freestylejs/ani-gesture.tracker')
        ] = { version: '0.0.0-other' }
        wireDiagnostics(other)
        return { fire: () => wireDiagnostics(other) }
    },
    // the browser refuses capture at began; subject: the Pan's element
    async ANI_DEV_GESTURE_CAPTURE_REFUSED() {
        wireDiagnostics(document)
        const element = fresh()
        new Pan().attach(element)
        const refused = () => {
            capture.refuse = true
            try {
                drag(element)
            } finally {
                capture.refuse = false
            }
        }
        refused()
        return { fire: refused }
    },
    // the author declares pan-y where a free Pan needs none; subject: the element
    async ANI_DEV_GESTURE_TOUCH_ACTION() {
        wireDiagnostics(document)
        const element = fresh('touch-action: pan-y')
        new Pan().attach(element)
        return { fire: () => new Pan().attach(element) }
    },
    // the browser cancels a touch on an axis touch-action reserved; subject: the element
    async ANI_DEV_GESTURE_BROWSER_CANCEL() {
        wireDiagnostics(document)
        const element = fresh()
        new Pan().attach(element)
        drag(element, 'pointercancel')
        return { fire: () => drag(element, 'pointercancel') }
    },
    // a Tap slop below the Pan slop on one element; subject: the Tap's element
    async ANI_DEV_GESTURE_SLOP_ORDER() {
        wireDiagnostics(document)
        const element = fresh()
        new Tap({ slop: 2 }).attach(element)
        new Pan().attach(element)
        drag(element)
        return { fire: () => drag(element) }
    },
    // an author user-select in the way of a LongPress; subject: the element
    async ANI_DEV_GESTURE_NATIVE_UI() {
        wireDiagnostics(document)
        const element = fresh()
        const real = window.getComputedStyle.bind(window)
        const spy = vi
            .spyOn(window, 'getComputedStyle')
            .mockImplementation((target: Element) => {
                const style = real(target)
                if (target !== element) return style
                return new Proxy(style, {
                    get(raw, prop) {
                        if (prop === 'getPropertyValue')
                            return (name: string) =>
                                name === 'user-select'
                                    ? 'all'
                                    : raw.getPropertyValue(name)
                        const value = Reflect.get(raw, prop)
                        return typeof value === 'function'
                            ? value.bind(raw)
                            : value
                    },
                })
            })
        try {
            new LongPress().attach(element)
        } finally {
            spy.mockRestore()
        }
        return { fire: () => new LongPress().attach(element) }
    },
}
