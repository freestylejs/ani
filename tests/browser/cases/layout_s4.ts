// P2 2.E (O7, logic W5, finding S4): the held re-layout read tells a layout
// move from a screen shift by the integer offsetLeft/offsetTop. These rows
// measure, at DPR 1, 2 and 3 in a fractional parent, (a) the engine's drawn
// origin error against H under sub-pixel re-layouts, which the named bound
// HOLD_OFFSET_QUANTUM caps, (b) the integer read's own error, and (c) the
// exactness of the parent-relative candidate read (rect − written pose −
// offsetParent rect), against an untransformed twin that marks the element's
// fractional layout position. A second scene scrolls an inner container (not
// the offsetParent) under the hold: the integer read keeps H exact there, the
// candidate misreads the scroll as layout unless it walks every scroll
// container between the element and its offsetParent.
import { timing } from '@freestylejs/ani-core'
import { HOLD_OFFSET_QUANTUM } from '../../../packages/layout/src/dom'
import { expectClose, expectEqual } from './assert'
import { harness, settleMicrotasks } from './layout_kit'

export const pageOptions = {
    S4_DPR1: { viewport: { width: 900, height: 700 }, deviceScaleFactor: 1 },
    S4_DPR2: { viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 },
    S4_DPR3: { viewport: { width: 900, height: 700 }, deviceScaleFactor: 3 },
}
export const knownFailures: Record<string, string> = {}

const STEP = 0.37
const STEPS = 12

/** The written drive translate of `element`, in px (`translate: x y`). */
function writtenTranslate(element: HTMLElement): { x: number; y: number } {
    const parts = element.style.translate.trim().split(/\s+/)
    const px = (part: string | undefined) =>
        part === undefined || part === '' ? 0 : Number.parseFloat(part)
    return { x: px(parts[0]), y: px(parts[1]) }
}

function centre(element: Element): { x: number; y: number } {
    const r = element.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

async function scene(dpr: number): Promise<string> {
    expectEqual(devicePixelRatio, dpr, 'device pixel ratio')
    const h = harness({ motion: { duration: 0.3, timing: timing.linear() } })
    try {
        // a fractional parent; the held element follows a growing spacer, and
        // an untransformed zero-height twin marks its layout position
        const parent = document.createElement('div')
        parent.style.cssText =
            'position: absolute; left: 10.37px; top: 7.61px; width: 400px; padding: 0; margin: 0'
        h.root.append(parent)
        const spacer = document.createElement('div')
        spacer.style.cssText = 'height: 20px; margin: 0'
        const marker = document.createElement('div')
        marker.style.cssText = 'height: 0; width: 80px; margin: 0'
        const a = document.createElement('div')
        a.style.cssText = 'height: 40px; width: 80px; margin: 0'
        parent.append(spacer, marker, a)
        h.add(a, { radius: false })
        h.group.capture()
        await h.group.flush()

        const handle = h.group.take(a)
        handle.move({ x: 30, y: 15 })
        h.mc.frame(16)
        await settleMicrotasks()
        const H = centre(a)
        const top0 = marker.getBoundingClientRect().top
        const offset0 = a.offsetTop
        let drawnWorst = 0
        let integerWorst = 0
        let candidateWorst = 0
        for (let k = 1; k <= STEPS; k++) {
            // a sub-pixel re-layout under the hold, no capture (held-node
            // commits may be uncaptured, §5.10)
            spacer.style.height = `${20 + k * STEP}px`
            h.mc.frame(16)
            await settleMicrotasks()
            const c = centre(a)
            drawnWorst = Math.max(
                drawnWorst,
                Math.abs(c.x - H.x),
                Math.abs(c.y - H.y)
            )
            const layoutTop = marker.getBoundingClientRect().top
            integerWorst = Math.max(
                integerWorst,
                Math.abs(a.offsetTop - offset0 - (layoutTop - top0))
            )
            const t = writtenTranslate(a)
            const rect = a.getBoundingClientRect()
            candidateWorst = Math.max(
                candidateWorst,
                Math.abs(rect.top - t.y - layoutTop),
                Math.abs(rect.left - t.x - marker.getBoundingClientRect().left)
            )
        }
        expectClose(
            drawnWorst,
            0,
            HOLD_OFFSET_QUANTUM,
            'held origin within HOLD_OFFSET_QUANTUM of H under sub-pixel re-layouts'
        )
        void handle.release()

        // an inner scroller that is not the offsetParent, scrolled under a hold
        const scroller = document.createElement('div')
        scroller.style.cssText =
            'position: absolute; left: 500.5px; top: 20.25px; width: 200px; height: 120px; overflow: auto'
        const content = document.createElement('div')
        content.style.cssText = 'height: 600px'
        const b = document.createElement('div')
        b.style.cssText = 'height: 40px; width: 80px; margin-top: 30px'
        content.append(b)
        scroller.append(content)
        h.root.append(scroller)
        h.add(b, { radius: false })
        h.group.capture()
        await h.group.flush()
        const hb = h.group.take(b)
        hb.move({ x: 10, y: 0 })
        h.mc.frame(16)
        await settleMicrotasks()
        const Hb = centre(b)
        const offsetParent = b.offsetParent as HTMLElement
        const relative = () =>
            b.getBoundingClientRect().top -
            writtenTranslate(b).y -
            offsetParent.getBoundingClientRect().top -
            offsetParent.clientTop
        const before = relative()
        scroller.scrollTop = 2.6
        const scrolled = scroller.scrollTop
        h.mc.frame(16)
        await settleMicrotasks()
        const cb = centre(b)
        // a camera move under the hold: H stays where the finger is, in view
        // space (§5.10, L-DRIVE-3)
        const scrollDrawn = Math.max(
            Math.abs(cb.x - Hb.x),
            Math.abs(cb.y - Hb.y)
        )
        expectClose(
            scrollDrawn,
            0,
            0.01,
            'an inner scroll under the hold is a camera move (integer read)'
        )
        const candidateMisread = Math.abs(relative() - before)
        void hb.release()
        await settleMicrotasks()
        return [
            `DPR ${dpr}`,
            `drawn ≤ ${drawnWorst.toFixed(4)} px (bound ${HOLD_OFFSET_QUANTUM})`,
            `integer read ≤ ${integerWorst.toFixed(4)} px`,
            `parent-relative candidate ≤ ${candidateWorst.toFixed(4)} px (flat parent)`,
            `inner scroll ${scrolled.toFixed(4)} px: engine ${scrollDrawn.toFixed(4)} px, candidate misreads ${candidateMisread.toFixed(4)} px as layout`,
        ].join('; ')
    } finally {
        h.dispose()
    }
}

export const S4_DPR1 = () => scene(1)
export const S4_DPR2 = () => scene(2)
export const S4_DPR3 = () => scene(3)
