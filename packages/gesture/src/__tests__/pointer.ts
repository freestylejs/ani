/**
 * jsdom has no pointer capture and its events carry their creation time, so
 * the tests build pointer events with explicit positions and timestamps and
 * stub capture on `Element.prototype` (restored after each test). The tools
 * are the public testing entry's (G-1.6); this file adds only the runner hooks.
 */
import { afterEach, beforeEach } from 'vitest'
import { stubPointerCapture as installPointerCaptureStub } from '../testing'

export {
    type CoalescedSample,
    captures,
    type PointerOptions,
    pointerEvent,
} from '../testing'

/** Installs the capture stub around every test of the calling file. */
export function stubPointerCapture(
    options: Parameters<typeof installPointerCaptureStub>[0] = {}
): void {
    let restore: (() => void) | null = null
    beforeEach(() => {
        restore = installPointerCaptureStub(options)
    })
    afterEach(() => {
        restore?.()
        restore = null
    })
}
