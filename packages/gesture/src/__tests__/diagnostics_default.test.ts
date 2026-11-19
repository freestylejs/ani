// @vitest-environment jsdom
/**
 * The development build prints its own warnings (G-8.1). Named mutations, each
 * of which must fail a test here: print without the once-per-subject dedupe;
 * let `setDiagnostic(null)` leave the document silent; print although a sink
 * is set; print in a production build (`defaultRoute` stays on for DEV false).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Diagnostics } from '../diagnostics'
import { Pan, PointerTracker, Tap } from '../index'
import { Finger, installDomCleanup, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    Diagnostics.defaultRoute(true)
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
    warn.mockRestore()
    Diagnostics.defaultRoute(false)
})

/** A Tap whose slop is under a Pan's on one element: ANI_DEV_GESTURE_SLOP_ORDER at the press. */
function slopOrder() {
    const el = mount()
    el.className = 'card'
    use(new Pan()).attach(el)
    use(new Tap({ slop: 2 })).attach(el)
    return el
}

const press = (el: HTMLElement, at: number) => {
    const f = new Finger('touch')
    f.down(el, 0, 0, at)
    f.up(el, 0, 0, at + 8)
}

describe('the development default route (G-8.1)', () => {
    it('prints [CODE] message <docs url> through console.warn, once per document, code and subject', () => {
        const el = slopOrder()
        press(el, 0)
        press(el, 100)
        expect(warn).toHaveBeenCalledTimes(1)
        const line = String(warn.mock.calls[0]![0])
        expect(line).toMatch(
            /^\[ANI_DEV_GESTURE_SLOP_ORDER\] For touch pointers a Tap slop \(2 px\) is smaller than a Pan slop \(4 px\)/
        )
        expect(line).toMatch(
            / https:\/\/ani\.freestylejs\.dev\/docs\/errors#ani_dev_gesture_slop_order$/
        )
        // a different subject prints again
        const other = slopOrder()
        other.className = 'other'
        press(other, 300)
        expect(warn).toHaveBeenCalledTimes(2)
    })

    it('a sink overrides the route: it receives the diagnostic and nothing is printed; setDiagnostic(null) restores the print', () => {
        const seen: string[] = []
        PointerTracker.for(document).setDiagnostic(
            (code) => void seen.push(code)
        )
        const el = slopOrder()
        press(el, 0)
        expect(seen).toEqual(['ANI_DEV_GESTURE_SLOP_ORDER'])
        expect(warn).not.toHaveBeenCalled()
        PointerTracker.for(document).setDiagnostic(null)
        const other = slopOrder()
        other.className = 'again'
        press(other, 100)
        expect(warn).toHaveBeenCalledTimes(1)
    })

    it('a production page (default route off) prints nothing and runs no check', () => {
        Diagnostics.defaultRoute(false)
        const el = slopOrder()
        press(el, 0)
        expect(warn).not.toHaveBeenCalled()
        expect(Diagnostics.active(document)).toBe(false)
    })
})
