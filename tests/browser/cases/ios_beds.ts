// Bed smoke gate (P0 0.E): every iOS lab example, rendered as the lab renders it
// (StrictMode, as `next dev` does; the /ios route's own CSS plus each bed's
// embedded CSS), must draw something, log nothing, and still answer one
// scripted interaction on a manual clock. A bed that fails for a finding owned
// by a later task carries a named `knownFailure` that asserts the exact current
// warnings: it fails loudly once the fix lands, and is never a skip.
import type { Clock } from '@freestylejs/ani-core'
import { physics } from '@freestylejs/ani-core/adapter'
import {
    createManualClock,
    type ManualClock,
} from '@freestylejs/ani-core/testing'
import { createElement as h, type ReactNode, StrictMode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
// @ts-expect-error -- bundle.ts loads `.css` as text; tsc has no declaration for it
import LAB_CSS from '../../../packages/web/src/app/ios/style.css'
import {
    CLOSE as FOLDER_CLOSE,
    OPEN as FOLDER_OPEN,
} from '../../../packages/web/src/components/ios/folder/folder_engine'
import {
    appSlot,
    ICON_RADIUS,
    OPEN_RADIUS,
    openLayout,
} from '../../../packages/web/src/components/ios/folder/folder_geometry'
import {
    CREATOR_APPS,
    IosAppFolder,
} from '../../../packages/web/src/components/ios/ios_app_folder'
import { IosAppStore } from '../../../packages/web/src/components/ios/ios_app_store'
import {
    IosDynamicIsland,
    type IosDynamicIslandActivity,
} from '../../../packages/web/src/components/ios/ios_dynamic_island'
import { IosExposureSlider } from '../../../packages/web/src/components/ios/ios_exposure_slider'
import { IosMailInbox } from '../../../packages/web/src/components/ios/ios_mail_inbox'
import { IosMapsSheet } from '../../../packages/web/src/components/ios/ios_maps_sheet'
import { IosMessagesMenu } from '../../../packages/web/src/components/ios/ios_messages_menu'
import { IosNotificationsStack } from '../../../packages/web/src/components/ios/ios_notifications_stack'
import {
    IosPhotos,
    PHOTOS,
} from '../../../packages/web/src/components/ios/ios_photos'
import { IosPointer } from '../../../packages/web/src/components/ios/ios_pointer'
import { IosSlider } from '../../../packages/web/src/components/ios/ios_slider'
import { IosSwipeActions } from '../../../packages/web/src/components/ios/ios_swipe_actions'
import { IosViewAppStore } from '../../../packages/web/src/components/ios/ios_view_app_store'
import {
    ISLAND_METRICS,
    ISLAND_MOTION,
} from '../../../packages/web/src/components/ios/island/island_tables'
import {
    IOS_EXAMPLES,
    type IosExampleId,
} from '../../../packages/web/src/components/ios/lab'
import {
    bounceOf,
    type SwiftSpring,
} from '../../../packages/web/src/components/ios/motion'
import { STORE_ITEMS } from '../../../packages/web/src/components/ios/store_shared'
import { macrotask, microtasks } from './layout_frames'
import {
    articleDrawn,
    boxGap,
    drawnBitmap,
    drawnCard,
    uncovered,
} from './store_frames'

/** The closed form of a SwiftUI spring: what the beds' values follow. */
const physicalOf = ({ response, dampingFraction }: SwiftSpring) =>
    physics.spring({ duration: response, bounce: bounceOf(dampingFraction) })

declare global {
    interface Window {
        aniPointerInput: (
            kind: 'move' | 'down' | 'up',
            x?: number,
            y?: number
        ) => Promise<void>
        aniKeyInput: (name: string) => Promise<void>
    }
}

const FRAME_MS = 16

/* ───────────────────────── deterministic assets ───────────────────────── */

// The beds' default images are remote (apple.com, unsplash, motion.dev) or an
// app-relative path the harness does not serve. Each bed takes its images as
// props, so the gate passes local SVG data URIs of the same intrinsic size.
function image(width: number, height: number, fill: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`
    return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
const FILLS = ['#5b8def', '#f29d4b', '#58b368', '#c75fd1', '#e5534b']
const FOLDER_ITEMS = CREATOR_APPS.map((item, i) => ({
    id: item.id,
    label: item.label,
    iconSrc: image(120, 120, FILLS[i % FILLS.length]!),
}))
const STORE = STORE_ITEMS.map((item, i) => ({
    ...item,
    imageSrc: image(
        item.imageWidth ?? 800,
        item.imageHeight ?? 1000,
        FILLS[i % FILLS.length]!
    ),
}))
const AVATAR = image(64, 64, '#8e8e93')
const PHOTO_SET = PHOTOS.map((photo, i) => ({
    ...photo,
    src: image(photo.width, photo.height, FILLS[i % FILLS.length]!),
}))
const EXPOSURE_IMAGE = image(1200, 800, '#6d7a86')

/* ─────────────────────────── page measurement ─────────────────────────── */

interface Box {
    x: number
    y: number
    w: number
    h: number
}
function rect(element: Element): Box {
    const r = element.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height }
}
function q<T extends Element = HTMLElement>(
    parent: ParentNode,
    selector: string
): T {
    const element = parent.querySelector<T>(selector)
    if (!element) throw new Error(`${selector} is not rendered`)
    return element
}

/** The element's box as drawn: cut by every clipping ancestor up to the page. */
function clipped(element: Element): Box {
    const r = element.getBoundingClientRect()
    let left = r.left
    let top = r.top
    let right = r.right
    let bottom = r.bottom
    for (
        let node = element.parentElement;
        node && node !== document.documentElement;
        node = node.parentElement
    ) {
        const style = getComputedStyle(node)
        if (style.overflowX === 'visible' && style.overflowY === 'visible')
            continue
        const c = node.getBoundingClientRect()
        if (style.overflowX !== 'visible') {
            left = Math.max(left, c.left)
            right = Math.min(right, c.right)
        }
        if (style.overflowY !== 'visible') {
            top = Math.max(top, c.top)
            bottom = Math.min(bottom, c.bottom)
        }
    }
    return {
        x: left,
        y: top,
        w: Math.max(0, right - left),
        h: Math.max(0, bottom - top),
    }
}
function drawnOpacity(element: Element): number {
    let opacity = 1
    for (let node: Element | null = element; node; node = node.parentElement)
        opacity *= Number(getComputedStyle(node).opacity)
    return opacity
}
function shows(element: Element): boolean {
    const box = clipped(element)
    return (
        box.w > 0 &&
        box.h > 0 &&
        getComputedStyle(element).visibility !== 'hidden' &&
        drawnOpacity(element) > 0
    )
}

/** Non-empty render: the bed's root and some of its content are on screen. */
function expectDrawn(scene: HTMLElement, rootSelector: string): string {
    const root = q(scene, rootSelector)
    const box = clipped(root)
    if (!shows(root)) {
        throw new Error(
            `non-empty render: ${rootSelector} draws nothing (clipped ${JSON.stringify(box)}, opacity ${drawnOpacity(root)})`
        )
    }
    let visible = 0
    for (const element of root.querySelectorAll('*')) {
        if (element instanceof HTMLStyleElement) continue
        if (shows(element)) visible++
    }
    if (visible < 3) {
        throw new Error(
            `non-empty render: only ${visible} visible descendants under ${rootSelector}`
        )
    }
    return `${Math.round(box.w)}×${Math.round(box.h)}, ${visible} visible`
}

/* ───────────────────────────── the manual clock ───────────────────────────── */

async function frame(mc: ManualClock): Promise<void> {
    mc.frame(FRAME_MS)
    await microtasks()
    await macrotask()
}
/** Runs `count` frames and samples `read` after each one. */
async function sample(
    mc: ManualClock,
    count: number,
    read: () => number
): Promise<number[]> {
    const values = [read()]
    for (let i = 0; i < count; i++) {
        await frame(mc)
        values.push(read())
    }
    return values
}
/**
 * The run animated on the manual clock and settled at the end: the last
 * samples agree, and some frame drew a value strictly between the first and
 * the last (a jump or a run that never started has none).
 */
function expectAnimated(values: readonly number[], label: string): string {
    const first = values[0]!
    const last = values[values.length - 1]!
    const tail = values.slice(-5)
    if (Math.max(...tail) - Math.min(...tail) > 0.05) {
        throw new Error(
            `${label}: not settled after ${values.length - 1} frames (last ${tail.map((v) => v.toFixed(2)).join(', ')})`
        )
    }
    const low = Math.min(first, last) + 0.5
    const high = Math.max(first, last) - 0.5
    const between = values.findIndex((v) => v > low && v < high)
    if (between < 0) {
        throw new Error(
            `${label}: no frame between ${first.toFixed(2)} and ${last.toFixed(2)} (a jump, not a run): ${values
                .slice(0, 12)
                .map((v) => v.toFixed(2))
                .join(', ')}`
        )
    }
    return `${label} ${first.toFixed(1)}→${last.toFixed(1)} (frame ${between} between)`
}
function expectNear(
    got: number,
    want: number,
    tolerance: number,
    label: string
) {
    if (!(Math.abs(got - want) <= tolerance)) {
        throw new Error(
            `${label}: ${got.toFixed(2)}, want ${want.toFixed(2)} ±${tolerance}`
        )
    }
}
function expectState(actual: string | null, want: string, label: string) {
    if (actual !== want) {
        throw new Error(`${label}: ${JSON.stringify(actual)}, want "${want}"`)
    }
}
/**
 * The velocity (per second) of a drawn value just before and just after
 * `command`, at the same instant: second-order one-sided differences of the
 * values written every 2 ms of the manual clock (the CSSOM keeps 6
 * significant digits, so 0.01 ms differences would only read rounding).
 */
async function velocityAcross(
    mc: ManualClock,
    read: () => number,
    command: () => void
): Promise<{ before: number; after: number; at: number; caught: number }> {
    const H = 2
    const a = read()
    mc.frame(H)
    const b = read()
    mc.frame(H)
    const at = read()
    command()
    await microtasks()
    const caught = read()
    mc.frame(H)
    const e = read()
    mc.frame(H)
    const f = read()
    return {
        before: ((3 * at - 4 * b + a) * 1000) / (2 * H),
        after: ((-3 * caught + 4 * e - f) * 1000) / (2 * H),
        at,
        caught,
    }
}
/** A command keeps the velocity: within 10 px/s and 1 %. */
function expectKept(
    v: { before: number; after: number; at: number; caught: number },
    label: string
): string {
    if (Math.abs(v.caught - v.at) > 0.01)
        throw new Error(`${label}: the value jumped ${v.at} → ${v.caught}`)
    if (Math.abs(v.after - v.before) > 10 + 0.01 * Math.abs(v.before))
        throw new Error(
            `${label}: the velocity went ${v.before.toFixed(1)} → ${v.after.toFixed(1)} px/s`
        )
    return `${label} ${v.before.toFixed(0)} → ${v.after.toFixed(0)} px/s`
}

/** A real mouse tap at the element's centre, on whole pixels. */
async function realTap(target: HTMLElement): Promise<void> {
    const box = rect(target)
    await window.aniPointerInput(
        'move',
        Math.round(box.x + box.w / 2),
        Math.round(box.y + box.h / 2)
    )
    await window.aniPointerInput('down')
    await window.aniPointerInput('up')
    await act(() => undefined)
}

function key(target: HTMLElement, name: string): void {
    target.focus({ preventScroll: true })
    target.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: name,
            bubbles: true,
            cancelable: true,
        })
    )
}
/** A discrete input, then its commit (and the commit's flush). */
async function act(input: () => void): Promise<void> {
    input()
    await microtasks()
    await macrotask()
}
const customProperty = (element: HTMLElement, name: string) =>
    Number.parseFloat(element.style.getPropertyValue(name))

/* ─────────────────────────────── the table ─────────────────────────────── */

/**
 * One warning a bed logs today because of an open finding. The row asserts it
 * exactly: it fails when the warning is gone (the fix landed: delete the
 * entry) as loudly as when another warning appears.
 */
interface KnownFailure {
    /** The P1 task that owns the fix. */
    readonly owner: string
    /** The findings ledger row (strategy/findings.md). */
    readonly finding: string
    /** The exact console line. */
    readonly warning: string
    /** How many times (development warnings dedup per code and subject). */
    readonly count: number
}

interface Probe {
    /** The bed's own root inside the lab scene. */
    readonly root: string
    readonly probe: string
    readonly assertion: string
    render(clock: Clock): ReactNode
    run(scene: HTMLElement, mc: ManualClock): Promise<string>
    readonly knownFailure?: readonly KnownFailure[]
}

const noop = () => undefined

const PROBES: Partial<Record<IosExampleId, Probe>> = {
    'ios-app-folder': {
        root: '[data-ios-folder]',
        probe: 'click the folder icon ([data-folder-open]); Escape; open and turn it around after 5 frames; then both under reduced motion',
        assertion:
            'the folder is drawn on its icon at rest; the click starts the native modal session at once (:modal, focus in the folder) and Escape ends it at once (focus on the icon); every frame the folder is one zoom of its open grid (square, each app at the same fraction of its side, ±0.5 px) whose corner keeps its screen radius (the icon’s to the folder’s with the zoom, ±0.5 px), no 16 ms step exceeds what its springs can move (a turn mid-flight included), it lands on the open box of the stage and back on its icon; no material is under a backdrop root in any frame; under reduced motion it never zooms: it fades in and out on the open box',
        render: (clock) =>
            h(IosAppFolder, { clock, items: FOLDER_ITEMS, onSelect: noop }),
        async run(scene, mc) {
            const stage = q(scene, '[data-ios-folder]')
            const surface = q<HTMLDialogElement>(scene, '[data-folder-surface]')
            const cell = q(scene, '[data-folder-open]')
            const icons = [
                ...surface.querySelectorAll<HTMLElement>('[data-folder-icon]'),
            ]
            const home = rect(cell)
            const where = rect(stage)
            const layout = openLayout({ width: where.w, height: where.h })
            const open: Box = {
                x: where.x + layout.box.x,
                y: where.y + layout.box.y,
                w: layout.box.size,
                h: layout.box.size,
            }
            const near = (a: Box, b: Box, label: string) => {
                for (const k of ['x', 'y', 'w', 'h'] as const)
                    expectNear(a[k], b[k], 0.5, `${label} ${k}`)
            }
            // each app's place in the folder, as a fraction of its side
            const fractions = icons.map((_, i) => {
                const slot = appSlot(i, layout)
                return {
                    x: slot.x / layout.box.size,
                    y: slot.y / layout.box.size,
                    w: slot.size / layout.box.size,
                }
            })
            const zoomed = (label: string): Box => {
                const box = rect(surface)
                if (Math.abs(box.w - box.h) > 0.5)
                    throw new Error(
                        `${label}: the folder is ${box.w.toFixed(2)}×${box.h.toFixed(2)}, not square`
                    )
                // the drawn corner: the CSS radius seen through the zoom
                const progress = Math.min(
                    1,
                    Math.max(0, (box.w - home.w) / (open.w - home.w))
                )
                const corner =
                    home.w * ICON_RADIUS +
                    (open.w * OPEN_RADIUS - home.w * ICON_RADIUS) * progress
                const drawnCorner =
                    Number.parseFloat(
                        getComputedStyle(surface).borderTopLeftRadius
                    ) *
                    (box.w / layout.box.size)
                if (Math.abs(drawnCorner - corner) > 0.5)
                    throw new Error(
                        `${label}: the corner is drawn ${drawnCorner.toFixed(2)} px, want ${corner.toFixed(2)}`
                    )
                icons.forEach((icon, i) => {
                    const f = fractions[i]!
                    near(
                        rect(icon),
                        {
                            x: box.x + f.x * box.w,
                            y: box.y + f.y * box.w,
                            w: f.w * box.w,
                            h: f.w * box.w,
                        },
                        `${label}: ${icon.dataset.folderIcon} in the zoom`
                    )
                })
                const rooted = backdropRooted(scene)
                if (rooted.length)
                    throw new Error(
                        `${label}: material under a backdrop root: ${rooted.join('; ')}`
                    )
                return box
            }
            // the steepest the two springs move a unit progress, per frame (+25 %)
            let fastest = 0
            for (const config of [FOLDER_OPEN, FOLDER_CLOSE]) {
                const spring = physicalOf(config)
                for (let t = 0; t <= 1; t += 0.001)
                    fastest = Math.max(
                        fastest,
                        Math.abs(spring.velocity(t, 1, 0))
                    )
            }
            const span = Math.max(
                Math.abs(open.x - home.x),
                Math.abs(open.y - home.y),
                open.w - home.w
            )
            // a turn keeps its velocity: at most twice the fastest
            const bound = 2 * fastest * span * (FRAME_MS / 1000) * 1.25 + 0.5
            let worst = 0
            const run = async (count: number, label: string) => {
                const boxes = [zoomed(`${label} 0`)]
                for (let i = 1; i <= count; i++) {
                    await frame(mc)
                    boxes.push(zoomed(`${label} ${i}`))
                }
                for (let i = 1; i < boxes.length; i++)
                    for (const k of ['x', 'y', 'w'] as const) {
                        const step = Math.abs(boxes[i]![k] - boxes[i - 1]![k])
                        worst = Math.max(worst, step)
                        if (step > bound)
                            throw new Error(
                                `${label}: the folder's ${k} stepped ${step.toFixed(2)} px in a frame (bound ${bound.toFixed(2)})`
                            )
                    }
                return boxes
            }
            near(zoomed('at rest'), home, 'at rest, on its icon')
            await act(() => cell.click())
            if (!surface.matches(':modal'))
                throw new Error('the open folder is not the page’s modal')
            if (document.activeElement !== surface)
                throw new Error(`open: the focus is on ${describeFocus()}`)
            const opening = await run(70, 'open')
            near(opening[0]!, home, 'the first frame, on its icon')
            near(opening.at(-1)!, open, 'open, on the open box')
            const widths = opening.map((b) => b.w)
            await act(() => key(surface, 'Escape'))
            if (surface.open || surface.matches(':modal'))
                throw new Error('Escape: the modal session did not end at once')
            if (document.activeElement !== cell)
                throw new Error(`Escape: the focus is on ${describeFocus()}`)
            near((await run(70, 'close')).at(-1)!, home, 'closed, on its icon')
            // turned around mid-flight
            await act(() => cell.click())
            const reopening = await run(5, 'reopen')
            await act(() => key(surface, 'Escape'))
            const turned = await run(70, 'turned')
            // the turn keeps the zoom's speed: the next frame still widens
            // before the close spring brings it back
            if (!(turned[1]!.w > reopening.at(-1)!.w))
                throw new Error(
                    `turned: the zoom stopped dead (${reopening.at(-1)!.w.toFixed(2)} → ${turned[1]!.w.toFixed(2)} px)`
                )
            near(turned.at(-1)!, home, 'turned, on its icon')
            // reduced motion: no zoom, a fade on the open box
            mc.setReducedMotion(true)
            try {
                await act(() => cell.click())
                const fade: number[] = []
                for (let i = 0; i < 20; i++) {
                    near(zoomed(`reduced open ${i}`), open, `reduced open ${i}`)
                    fade.push(Number(getComputedStyle(surface).opacity))
                    await frame(mc)
                }
                if (fade[0]! > 0.05 || fade.at(-1)! < 0.999)
                    throw new Error(
                        `reduced open: opacity ${fade[0]} → ${fade.at(-1)}`
                    )
                for (let i = 1; i < fade.length; i++)
                    if (fade[i]! < fade[i - 1]! - 1e-6)
                        throw new Error('reduced open: the fade went back')
                await act(() => key(surface, 'Escape'))
                for (let i = 0; i < 8; i++) {
                    await frame(mc)
                    if (Number(getComputedStyle(surface).opacity) > 0.02)
                        near(
                            zoomed(`reduced close ${i}`),
                            open,
                            `reduced close ${i}`
                        )
                }
                await sample(mc, 20, () => 0)
                near(
                    zoomed('reduced closed'),
                    home,
                    'reduced, closed on its icon'
                )
            } finally {
                mc.setReducedMotion(false)
            }
            return `${expectAnimated(widths, 'folder width')}; one zoom (square, apps in place ±0.5 px) in every frame of the open, the close and a turn after 5 frames (which carries its speed), the corner at its screen radius; steps ≤ ${worst.toFixed(2)} of ${bound.toFixed(2)} px per frame; the modal session starts and ends with the change; reduced motion fades on the open box`
        },
    },
    'ios-pointer': {
        root: '[data-ios-pointer]',
        probe: 'the real mouse: free over the page, onto the back button, onto the Light tile, onto the name field, then away; a press on the back button',
        assertion:
            'free, the pointer is drawn at the mouse (±0.5 px) after every move, before any frame; on the back button it morphs into a platter behind it (the button box plus its padding, ±0.5 px at rest), entered off-centre it starts at the mouse (±0.6 px before any frame) and travels to the platter with no 16 ms step over 35 % of the way; on the Light tile it fades out as the tile rises to ×1.08; on the field it is a 2 px I-beam, one line tall, on the field’s one text line (its content box) with the mouse in the upper padding, the middle or the lower padding (±0.6 px); leaving, it is a circle at the mouse again once the morph settles; a press sinks the back button to ×0.95 and back; leaving the highlight before it settles, the drawn centre keeps its value and velocity (±10 px/s); the document’s cursor is never written',
        render: (clock) => h(IosPointer, { clock, onPress: noop }),
        async run(scene, mc) {
            const surface = q(scene, '[data-ios-pointer]')
            const dot = q(scene, '.ani-pointer-dot')
            const back = q(scene, '[data-pointer-target="back"]')
            const tile = q(scene, '[data-pointer-target="light"]')
            const field = q(scene, '[data-pointer-target="name"]')
            const cursor = document.documentElement.style.cursor
            const centre = () => {
                const r = rect(dot)
                return { x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w, h: r.h }
            }
            const alpha = () => Number(getComputedStyle(dot).opacity)
            const scaleOf = (el: HTMLElement) =>
                new DOMMatrixReadOnly(getComputedStyle(el).transform).a
            const s = rect(surface)
            // the mouse lands on whole pixels (WebKit rounds them): every
            // target point is one
            const at = async (x: number, y: number) => {
                await window.aniPointerInput(
                    'move',
                    Math.round(x),
                    Math.round(y)
                )
                await untilFrame(() => true, 1)
            }
            // free: at the mouse after each move, before any frame, on a
            // run of points clear of every control (below the lowest one,
            // whatever the width lays out)
            const lowest = Math.max(
                ...[...scene.querySelectorAll('[data-pointer-target]')].map(
                    (target) => {
                        const r = rect(target)
                        return r.y + r.h
                    }
                )
            )
            const freeY = lowest + 16
            if (!(freeY + 8 * 5 < s.y + s.h - 4))
                throw new Error(
                    `no free run below the controls (${lowest} in ${s.y}..${s.y + s.h})`
                )
            let worstFree = 0
            for (let i = 0; i < 8; i++) {
                const x = Math.round(s.x + s.w * 0.3 + i * 9)
                const y = Math.round(freeY + i * 5)
                await window.aniPointerInput('move', x, y)
                if (
                    !(await untilFrame(
                        () =>
                            Math.abs(centre().x - x) < 0.6 &&
                            Math.abs(centre().y - y) < 0.6
                    ))
                )
                    throw new Error(
                        `free: drawn at ${JSON.stringify(centre())}, the mouse at ${x}, ${y}`
                    )
                worstFree = Math.max(
                    worstFree,
                    Math.abs(centre().x - x),
                    Math.abs(centre().y - y)
                )
                expectNear(centre().w, 19, 0.5, 'free size')
            }
            await sample(mc, 20, () => 0)
            if (!surface.hasAttribute('data-custom-pointer'))
                throw new Error('the surface does not hide the system cursor')
            // the back button: a platter behind it
            const b = rect(back)
            // entered near its leading edge: the pointer is drawn at the
            // mouse, then moves on its spring to the platter (no pop)
            const mouse = {
                x: Math.round(b.x + 12),
                y: Math.round(b.y + b.h / 2),
            }
            await at(mouse.x, mouse.y)
            const entered = centre()
            if (Math.hypot(entered.x - mouse.x, entered.y - mouse.y) > 0.6)
                throw new Error(
                    `the morph jumped: the mouse at ${mouse.x}, ${mouse.y}, drawn at ${JSON.stringify(entered)} before a frame`
                )
            const distance = Math.hypot(
                b.x + b.w / 2 - mouse.x,
                b.y + b.h / 2 - mouse.y
            )
            let last = entered
            let worstMorph = 0
            const widths = await sample(mc, 60, () => {
                const now = centre()
                worstMorph = Math.max(
                    worstMorph,
                    Math.hypot(now.x - last.x, now.y - last.y)
                )
                last = now
                return now.w
            })
            if (worstMorph > distance * 0.35)
                throw new Error(
                    `the morph stepped ${worstMorph.toFixed(1)} px in a frame over ${distance.toFixed(1)} px`
                )
            const platter = centre()
            expectNear(platter.w, b.w + 20, 0.6, 'platter width')
            expectNear(platter.h, b.h + 12, 0.6, 'platter height')
            const morph = expectAnimated(widths, 'pointer width')
            // a press sinks it, its end brings it back
            await window.aniPointerInput('down')
            await sample(mc, 30, () => 0)
            expectNear(scaleOf(back), 0.95, 0.01, 'pressed back button')
            await window.aniPointerInput('up')
            await sample(mc, 30, () => 0)
            expectNear(scaleOf(back), 1, 0.01, 'released back button')
            // the Light tile lifts; the pointer fades into it
            const t = rect(tile)
            await at(t.x + t.w / 2, t.y + t.h / 2)
            await sample(mc, 60, () => 0)
            expectNear(scaleOf(tile), 1.08, 0.01, 'lifted tile')
            if (alpha() > 0.01)
                throw new Error(
                    `over the tile the pointer is drawn at ${alpha()}`
                )
            // the field: an I-beam on its one text line, wherever in the
            // padded field the mouse is (the line: the content box, from
            // the field's own computed box)
            const f = rect(field)
            const fs = getComputedStyle(field)
            const px = (v: string) => Number.parseFloat(v) || 0
            const top = px(fs.paddingTop) + px(fs.borderTopWidth)
            const bottom = px(fs.paddingBottom) + px(fs.borderBottomWidth)
            const lineY = f.y + top + (f.h - top - bottom) / 2
            const lineH = px(fs.lineHeight)
            let beam = centre()
            for (const y of [f.y + 3, f.y + f.h / 2, f.y + f.h - 3]) {
                await at(f.x + f.w * 0.6, y)
                await sample(mc, 60, () => 0)
                beam = centre()
                expectNear(beam.w, 2, 0.5, 'beam width')
                expectNear(
                    beam.x,
                    Math.round(f.x + f.w * 0.6),
                    0.6,
                    'beam across'
                )
                expectNear(
                    beam.y,
                    lineY,
                    0.6,
                    `beam on the line (mouse at ${Math.round(y)})`
                )
                expectNear(beam.h, lineH, 0.6, 'beam height')
            }
            // out of the highlight before its drift settles: the drawn
            // centre keeps its velocity, read from the transforms written
            // every 2 ms either side of the move (second-order one-sided
            // differences: the CSSOM keeps 6 significant digits)
            const written = () => {
                const m = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(
                    dot.style.transform
                )
                if (!m) throw new Error(`no transform: ${dot.style.transform}`)
                return {
                    x: Number(m[1]) + Number.parseFloat(dot.style.width) / 2,
                    y: Number(m[2]) + Number.parseFloat(dot.style.height) / 2,
                }
            }
            const H = 2
            const three = () => {
                const a = written()
                mc.frame(H)
                const b = written()
                mc.frame(H)
                return [a, b, written()] as const
            }
            const slope = (
                [a, b, c]: readonly { x: number; y: number }[],
                sign: 1 | -1
            ) => ({
                x: (sign * (3 * c!.x - 4 * b!.x + a!.x) * 1000) / (2 * H),
                y: (sign * (3 * c!.y - 4 * b!.y + a!.y) * 1000) / (2 * H),
            })
            const bb = rect(back)
            await at(bb.x + 14, bb.y + bb.h / 2)
            for (let i = 0; i < 4; i++) await frame(mc)
            // backward: the last three samples end at the move
            const into = slope(three(), 1)
            const fromBack = written()
            await at(bb.x + bb.w + 60, bb.y + bb.h + 40)
            const caught = written()
            // forward: the first three start at the move
            const [a0, b0, c0] = three()
            const outof = slope([c0, b0, a0], -1)
            if (Math.hypot(caught.x - fromBack.x, caught.y - fromBack.y) > 0.01)
                throw new Error(
                    `leaving the highlight the pointer jumped: ${JSON.stringify(fromBack)} → ${JSON.stringify(caught)}`
                )
            const kick = Math.hypot(outof.x - into.x, outof.y - into.y)
            // the CSSOM's 6 digits leave ~3 px/s at 3000 px/s; the old seed
            // (the drift's velocity dropped) kicks 36 px/s here
            if (kick > 10)
                throw new Error(
                    `leaving the highlight the pointer's velocity jumped ${kick.toFixed(1)} px/s (${JSON.stringify(into)} → ${JSON.stringify(outof)})`
                )
            await sample(mc, 60, () => 0)
            // away: a circle at the mouse again; the tile settled back
            await at(s.x + s.w * 0.75, s.y + s.h - 40)
            await sample(mc, 60, () => 0)
            expectNear(centre().w, 19, 0.5, 'free again')
            expectNear(
                centre().x,
                Math.round(s.x + s.w * 0.75),
                0.6,
                'at the mouse again'
            )
            expectNear(scaleOf(tile), 1, 0.01, 'tile back')
            if (document.documentElement.style.cursor !== cursor)
                throw new Error('the document cursor was written')
            return `free within ${worstFree.toFixed(2)} px of the mouse at every move; ${morph}; platter ${platter.w.toFixed(1)}×${platter.h.toFixed(1)} behind the ${b.w.toFixed(0)}×${b.h.toFixed(0)} button; press ×0.95 and back; tile ×1.08 with the pointer faded into it; I-beam ${beam.w.toFixed(1)}×${beam.h.toFixed(1)} on the line; free again at the mouse`
        },
    },
    'ios-slider': {
        root: '[data-ios-slider]',
        probe: 'a real mouse tap on the slider, then a real End key',
        assertion:
            'the tap focuses the slider and draws no ring; the key draws it; aria-valuenow="1"; --ani-level runs from 50% to 100% on the manual clock',
        render: (clock) => h(IosSlider, { clock, onValueCommit: noop }),
        async run(scene, mc) {
            const slider = q(scene, '[role="slider"]')
            const ring = () => getComputedStyle(slider).boxShadow
            await realTap(slider)
            if (document.activeElement !== slider)
                throw new Error('the tap does not focus the slider')
            if (ring() !== 'none')
                throw new Error(`a tap draws a ring: ${ring()}`)
            await window.aniKeyInput('End')
            await act(() => undefined)
            if (ring() === 'none') throw new Error('a key draws no ring')
            expectState(
                slider.getAttribute('aria-valuenow'),
                '1',
                'aria-valuenow'
            )
            const levels = await sample(mc, 120, () =>
                customProperty(slider, '--ani-level')
            )
            expectNear(levels.at(-1)!, 100, 0.2, '--ani-level')
            return expectAnimated(levels, '--ani-level')
        },
    },
    'app-store': {
        root: '[data-ios-store]',
        probe: 'click the first card ([data-store-card]), then the close button ([data-store-close])',
        assertion:
            'one surface opens: its first drawn frame is the card (0.5 px) and the card is hidden, not faded; every frame the photo covers the drawn hero at its own aspect and the text is scaled only by the spring overshoot (uniformly); the drawn width runs from the card to the article on the manual clock and rests unclipped; closing lands on the card, the card shows in that frame and the dialog leaves; under reduced motion the article crossfades in place and out, and in no frame of either is a `backdrop-filter` material under an ancestor backdrop root (the close button fades itself)',
        render: (clock) =>
            h(IosAppStore, { clock, items: STORE, avatarSrc: AVATAR }),
        async run(scene, mc) {
            const card = q(scene, '[data-store-card]')
            const id = card.dataset.storeCard!
            const before = rect(card)
            await act(() => card.click())
            const detail = q(scene, `[data-store-detail="${id}"]`)
            const photo = q<HTMLImageElement>(detail, 'img')
            await articleDrawn(card, detail)
            const first = drawnCard(detail)
            if (boxGap(first, before) > 0.5)
                throw new Error(
                    `first frame is not the card: ${JSON.stringify(first)} vs ${JSON.stringify(before)}`
                )
            if (getComputedStyle(card).visibility !== 'hidden')
                throw new Error('the card shows under the opening article')
            if (drawnOpacity(card) < 1)
                throw new Error('the card is faded, not hidden')
            let worstCover = 0
            let worstScale = 1
            const check = () => {
                if (getComputedStyle(detail).visibility !== 'visible')
                    throw new Error('the article is not drawn')
                const drawn = drawnCard(detail)
                const bitmap = drawnBitmap(photo)
                if (!drawn.uniform || !bitmap.uniform)
                    throw new Error('a non-uniform scale was drawn')
                const ratio = photo.naturalHeight / photo.naturalWidth
                if (Math.abs(bitmap.h / bitmap.w - ratio) > 1e-3)
                    throw new Error('the photo is distorted')
                const hero = {
                    x: drawn.x,
                    y: drawn.y,
                    w: drawn.w,
                    h: Math.min(
                        drawn.h,
                        Math.max(0, 420 - drawn.top) * drawn.k
                    ),
                }
                worstCover = Math.max(worstCover, uncovered(bitmap, hero))
                worstScale = Math.max(worstScale, drawn.k)
                return drawn.w
            }
            const widths = await sample(mc, 150, check)
            if (worstCover > 0.5)
                throw new Error(
                    `the photo left ${worstCover.toFixed(2)} px of the hero uncovered`
                )
            if (worstScale > 1.03)
                throw new Error(`the text was scaled ×${worstScale.toFixed(3)}`)
            if (getComputedStyle(detail).clipPath !== 'none')
                throw new Error('the open article is still clipped')
            const opened = expectAnimated(widths, 'drawn width')
            await act(() => q(scene, '[data-store-close]').click())
            let last = drawnCard(detail)
            let frames = 0
            while (scene.querySelector('dialog') && frames < 240) {
                last = drawnCard(detail)
                // The card shows only where the article has landed on it
                // (the dialog leaves on React's next commit).
                if (
                    getComputedStyle(card).visibility !== 'hidden' &&
                    boxGap(last, rect(card)) > 1
                )
                    throw new Error(
                        'the card showed while the article flew home'
                    )
                await frame(mc)
                frames++
            }
            if (scene.querySelector('dialog'))
                throw new Error('the dialog did not leave')
            if (boxGap(last, rect(card)) > 1)
                throw new Error(
                    `the close did not land on the card: ${JSON.stringify(last)} vs ${JSON.stringify(rect(card))}`
                )
            if (getComputedStyle(card).visibility === 'hidden')
                throw new Error('the card stayed hidden')
            // Reduced motion: the article crossfades in place and out. In no
            // frame of either is a material (the close button's blur) under
            // an opacity ancestor: the surface's children fade themselves.
            mc.setReducedMotion(true)
            const rooted: string[] = []
            const faded: number[] = []
            const scan = () => {
                rooted.push(...backdropRooted(scene))
                const article = scene.querySelector<HTMLElement>(
                    `[data-store-detail="${id}"]`
                )
                const shown = article?.firstElementChild
                if (shown) faded.push(Number(getComputedStyle(shown).opacity))
                return 0
            }
            const open = async () => {
                await act(() => card.click())
                await articleDrawn(
                    card,
                    q(scene, `[data-store-detail="${id}"]`)
                )
                await sample(mc, 30, scan)
            }
            await open()
            await act(() => q(scene, '[data-store-close]').click())
            let reduced = 0
            while (scene.querySelector('dialog') && reduced < 120) {
                scan()
                await frame(mc)
                reduced++
            }
            // N3-RJ-001: interrupted, the close turned back (the card pressed
            // three frames into the crossfade out), then closed again: the
            // scan runs every frame of both
            await open()
            await act(() => q(scene, '[data-store-close]').click())
            await sample(mc, 3, scan)
            if (!scene.querySelector('dialog'))
                throw new Error(
                    'reduced motion: the closing article left before the turn'
                )
            await act(() => card.click())
            await sample(mc, 30, scan)
            if (!scene.querySelector(`[data-store-detail="${id}"]`))
                throw new Error(
                    'reduced motion: the turned close did not reopen'
                )
            await act(() => q(scene, '[data-store-close]').click())
            let interrupted = 0
            while (scene.querySelector('dialog') && interrupted < 120) {
                scan()
                await frame(mc)
                interrupted++
            }
            mc.setReducedMotion(false)
            if (rooted.length)
                throw new Error(
                    `reduced motion: a material under a backdrop root: ${[...new Set(rooted)].slice(0, 3).join('; ')}`
                )
            if (!faded.some((o) => o > 0.05 && o < 0.95))
                throw new Error('reduced motion: the article did not crossfade')
            if (scene.querySelector('dialog'))
                throw new Error('reduced motion: the dialog did not leave')
            return `${opened}; photo covered (worst ${worstCover.toFixed(2)} px), text ×${worstScale.toFixed(3)} at most; landed on the card in ${frames} frames; reduced open/close crossfade, and a close turned back after 3 frames then closed, with no material under an opacity ancestor in any frame`
        },
    },
    'notifications-stack': {
        root: '[data-ios-lock]',
        probe: 'click the front notification ([data-stack-expand]); ArrowLeft then Delete on the second card',
        assertion:
            'collapsed: the rear materials are clipped to what the card in front leaves; expanded: data-expanded="true", the list spreads on the manual clock without overlap; in no frame of the expansion, the actions reveal or the fly-off is any `backdrop-filter` material (cards, header buttons, action buttons, controls) under an ancestor that is a backdrop root (opacity < 1, a filter, or `will-change` of either); ArrowLeft rests the card on its actions; Delete on the focused card flies it off while the cards below close up in the same frames, then it leaves the DOM and the focus is on the next card (not the page); Escape on a focused rear card collapses the stack and the focus is on the front card; the header\u2019s Show less makes the header inert before its next frame and gives the focus to the front card; the actions\u2019 Clear makes the actions inert at once and gives the focus to the next card; Delete on the last card gives it to the card before; Clear All makes the header inert, the list holds the focus while the cards fly, Restore takes it once the list is empty, and the front card once Restore has brought them back; the material scan runs every frame of the settles, collapses, Clear All and Restore as well',
        render: (clock) => h(IosNotificationsStack, { clock }),
        async run(scene, mc) {
            const cards = () => [
                ...scene.querySelectorAll<HTMLElement>('[data-notification]'),
            ]
            const glass = (card: HTMLElement) => q(card, '.ani-ios-notif-glass')
            // A material blurs what is behind it only while no ancestor is a
            // backdrop root: every backdrop-filter element of the bed, each frame.
            const rooted: string[] = []
            const scanMaterials = (label: string) =>
                void rooted.push(
                    ...backdropRooted(scene).map((m) => `${label}: ${m}`)
                )
            const scan = (label: string) => {
                scanMaterials(label)
                return 0
            }
            const materialsClear = () => {
                if (rooted.length)
                    throw new Error(
                        `a material under a backdrop root: ${[...new Set(rooted)].slice(0, 3).join('; ')}`
                    )
            }
            scanMaterials('collapsed')
            const rear = glass(cards()[1]!)
            const clip = getComputedStyle(rear).clipPath
            if (!clip.startsWith('path('))
                throw new Error(
                    `collapsed rear material is not clipped (clip-path ${clip})`
                )
            if (getComputedStyle(glass(cards()[0]!)).clipPath !== 'none')
                throw new Error('the front material is clipped')
            await act(() => q(scene, '[data-stack-expand]').click())
            expectState(
                q(scene, '[data-stack-root]').getAttribute('data-expanded'),
                'true',
                'data-expanded'
            )
            const items = cards()
            const last = items.at(-1)!
            const tops = await sample(mc, 150, () => {
                scanMaterials('expanding')
                return rect(last).y
            })
            materialsClear()
            const headerButtons = scene.querySelectorAll(
                '[data-stack-header] button'
            )
            for (const button of headerButtons)
                if (Number(getComputedStyle(button).opacity) < 0.99)
                    throw new Error('the open header does not show its buttons')
            const boxes = items.map(rect)
            for (let i = 1; i < boxes.length; i++) {
                if (boxes[i]!.y < boxes[i - 1]!.y + boxes[i - 1]!.h - 0.5)
                    throw new Error(
                        `notification ${i} overlaps the one above (${JSON.stringify(boxes[i - 1])} / ${JSON.stringify(boxes[i])})`
                    )
            }
            for (const card of items)
                if (getComputedStyle(glass(card)).clipPath !== 'none')
                    throw new Error(
                        `${card.dataset.notification}: a list card is clipped`
                    )
            const spread = expectAnimated(tops, `last of ${items.length} top`)
            // The actions: ArrowLeft opens, the card runs to them.
            const second = items[1]!
            const id = second.dataset.notification!
            const hit = q(second, '.ani-ios-notif-hit')
            const left = () => rect(second).x - rect(items[0]!).x
            await act(() => key(hit, 'ArrowLeft'))
            const xs = await sample(mc, 90, () => {
                scanMaterials('actions')
                return left()
            })
            materialsClear()
            for (const button of scene.querySelectorAll(
                `[data-notification-actions="${id}"] button`
            ))
                if (Number(getComputedStyle(button).opacity) < 0.99)
                    throw new Error('the open actions are not drawn')
            expectState(
                q(scene, `[data-notification-actions="${id}"]`).getAttribute(
                    'data-open'
                ),
                'true',
                'actions data-open'
            )
            const opened = expectAnimated(xs, 'card x')
            expectNear(xs.at(-1)!, -156, 1, 'card rests on its actions')
            // Delete: it flies off, and the card below closes up in the same frames.
            const below = items[2]!
            const belowTop = rect(below).y
            hit.focus()
            await act(() => key(hit, 'Delete'))
            let overlapFrame = -1
            const rises = await sample(mc, 6, () => {
                scanMaterials('fly-off')
                return rect(below).y
            })
            materialsClear()
            for (let i = 1; i < rises.length; i++)
                if (rises[i]! < belowTop - 0.5 && scene.contains(second)) {
                    overlapFrame = i
                    break
                }
            if (overlapFrame < 0)
                throw new Error(
                    `the card below waited for the flight: ${rises.map((v) => v.toFixed(1)).join(', ')}`
                )
            await sample(mc, 120, () => scan('settle'))
            materialsClear()
            if (scene.contains(second))
                throw new Error('the cleared card is still in the DOM')
            // The focus went on to the card below, not to the page (the
            // cleared card went inert under it).
            const belowHit = q(below, '.ani-ios-notif-hit')
            if (document.activeElement !== belowHit)
                throw new Error(
                    `after Delete the focus is on ${describeFocus()}, not the next card`
                )
            // Collapsing over a focused rear card: the front card takes it.
            const rearHit = q(items[3]!, '.ani-ios-notif-hit')
            rearHit.focus()
            await act(() => key(rearHit, 'Escape'))
            await sample(mc, 60, () => scan('collapse'))
            materialsClear()
            expectState(
                q(scene, '[data-stack-root]').getAttribute('data-expanded'),
                'false',
                'collapsed by Escape'
            )
            const front = q(cards()[0]!, '.ani-ios-notif-hit')
            if (document.activeElement !== front)
                throw new Error(
                    `after the collapse the focus is on ${describeFocus()}, not the front card`
                )
            const hitOf = (card: HTMLElement) => q(card, '.ani-ios-notif-hit')
            const focusIs = (want: Element, label: string) => {
                if (document.activeElement !== want)
                    throw new Error(
                        `${label}: the focus is on ${describeFocus()}`
                    )
            }
            const header = q(scene, '[data-stack-header]')
            const expand = async (label: string) => {
                await act(() => q(scene, '[data-stack-expand]').click())
                await sample(mc, 150, () => scan(label))
                materialsClear()
            }
            // The header's Show less: from the change on, before any frame,
            // the going header takes no input and the front card has the focus.
            await expand('expanding again')
            // the open header takes input (it is not left inert from the collapse)
            if (
                header.hasAttribute('inert') ||
                getComputedStyle(header).pointerEvents === 'none'
            )
                throw new Error('the open header takes no input')
            const showLess = q(scene, '[data-stack-collapse]')
            showLess.focus()
            focusIs(showLess, 'Show less, focused')
            await act(() => showLess.click())
            expectState(
                q(scene, '[data-stack-root]').getAttribute('data-expanded'),
                'false',
                'collapsed by Show less'
            )
            if (!header.hasAttribute('inert'))
                throw new Error(
                    'Show less: the going header takes input until its next frame'
                )
            focusIs(hitOf(cards()[0]!), 'Show less, at once')
            await sample(mc, 60, () => scan('header collapse'))
            materialsClear()
            // Clear in a card's actions: the actions go inert with the card at
            // once and the next card has the focus, through the flight.
            await expand('expanding for the actions')
            const listed = cards()
            const cleared = listed[1]!
            const next = listed[2]!
            const clearedId = cleared.dataset.notification!
            await act(() => key(hitOf(cleared), 'ArrowLeft'))
            await sample(mc, 90, () => scan('actions again'))
            const clear = q(scene, `[data-notification-clear="${clearedId}"]`)
            clear.focus()
            await act(() => clear.click())
            if (
                !q(
                    scene,
                    `[data-notification-actions="${clearedId}"]`
                ).hasAttribute('inert')
            )
                throw new Error(
                    'the actions\u2019 Clear: the cleared card\u2019s actions still take input'
                )
            focusIs(hitOf(next), 'the actions\u2019 Clear, at once')
            await sample(mc, 120, () => scan('actions clear'))
            materialsClear()
            if (scene.contains(cleared))
                throw new Error(
                    'the card cleared by its actions is still in the DOM'
                )
            focusIs(hitOf(next), 'the actions\u2019 Clear, landed')
            // The last card of the list: the one before takes the focus.
            const remaining = cards()
            const lastCard = remaining.at(-1)!
            const before = remaining.at(-2)!
            await act(() => key(hitOf(lastCard), 'Delete'))
            focusIs(hitOf(before), 'Delete on the last card')
            await sample(mc, 120, () => scan('last clear'))
            materialsClear()
            // Clear All: the going header and its button take no input, the
            // list holds the focus while the cards fly, Restore takes it when
            // the list is empty, and the front card once they are back.
            const all = q(scene, '[data-stack-clear]')
            all.focus()
            focusIs(all, 'Clear All, focused')
            await act(() => all.click())
            if (!header.hasAttribute('inert'))
                throw new Error('Clear All: the going header takes input')
            const holder = q(scene, '[data-stack-root] [role="list"]')
            focusIs(holder, 'Clear All, at once')
            await sample(mc, 300, () => scan('clear all'))
            materialsClear()
            if (cards().length)
                throw new Error(`Clear All left ${cards().length} cards`)
            const restore = q(scene, '[data-stack-restore]')
            focusIs(restore, 'Clear All, the list empty')
            await act(() => restore.click())
            await sample(mc, 150, () => scan('restore'))
            materialsClear()
            if (cards().length === 0)
                throw new Error('Restore brought no notification back')
            focusIs(hitOf(cards()[0]!), 'Restore, the cards back')
            // A-RJ-003 and A-RJ-002, on the expanded list
            if (q(scene, '[data-stack-root]').dataset.expanded !== 'true')
                await expand('expanding for the commands')
            const subject = cards()[1]!
            const sid = subject.dataset.notification!
            const swipeX = () =>
                Number(
                    /translate3d\(([-\d.e]+)px/.exec(
                        subject.style.transform
                    )?.[1] ?? 0
                )
            // a command over a moving card keeps its velocity
            await act(() => key(hitOf(subject), 'ArrowLeft'))
            await sample(mc, 4, () => 0)
            const turning = swipeX()
            await act(() => key(hitOf(subject), 'Escape'))
            await frame(mc)
            if (!(swipeX() < turning - 0.5))
                throw new Error(
                    `Escape while the actions open: the card stopped (${turning.toFixed(2)} → ${swipeX().toFixed(2)})`
                )
            await sample(mc, 90, () => scan('command turn'))
            materialsClear()
            expectNear(swipeX(), 0, 0.1, 'the card back at rest')
            // a focus in the closing actions goes to their card at once
            for (const control of ['options', 'clear'] as const) {
                await act(() => key(hitOf(subject), 'ArrowLeft'))
                await sample(mc, 60, () => 0)
                await act(() =>
                    key(
                        q(scene, `[data-notification-${control}="${sid}"]`),
                        'Escape'
                    )
                )
                focusIs(hitOf(subject), `Escape on ${control}, at once`)
                await sample(mc, 60, () => 0)
                focusIs(hitOf(subject), `Escape on ${control}, settled`)
            }
            // A-RJ-003: the departure commands keep a moving card's
            // velocity: Delete, the actions' Clear, and Clear All
            const xOf = (card: HTMLElement) => () =>
                Number(
                    /translate3d\(([-\d.e]+)px/.exec(
                        card.style.transform
                    )?.[1] ?? 0
                )
            const departures: string[] = []
            for (const how of ['Delete', 'Clear'] as const) {
                const card = cards()[0]!
                const cid = card.dataset.notification!
                await act(() => key(hitOf(card), 'ArrowLeft'))
                await sample(mc, 4, () => 0)
                const v = await velocityAcross(mc, xOf(card), () =>
                    how === 'Delete'
                        ? key(hitOf(card), 'Delete')
                        : q<HTMLButtonElement>(
                              scene,
                              `[data-notification-clear="${cid}"]`
                          ).click()
                )
                if (!(v.before < -100))
                    throw new Error(
                        `${how}: the card is not opening (${v.before})`
                    )
                departures.push(expectKept(v, how))
                await sample(mc, 120, () => scan(`${how} departure`))
                materialsClear()
            }
            if (q(scene, '[data-stack-root]').dataset.expanded !== 'true')
                await expand('expanding for Clear All')
            const moving = cards()[0]!
            await act(() => key(hitOf(moving), 'ArrowLeft'))
            await sample(mc, 4, () => 0)
            const sweep = await velocityAcross(mc, xOf(moving), () =>
                q<HTMLButtonElement>(scene, '[data-stack-clear]').click()
            )
            departures.push(expectKept(sweep, 'Clear All'))
            await sample(mc, 300, () => scan('Clear All departure'))
            materialsClear()
            return `${spread}; ${opened}; departures over a moving card keep its velocity (${departures.join('; ')}); close-up from frame ${overlapFrame} while flying; Escape four frames into an open goes on with the card's velocity; Escape on Options or Clear gives the focus to the card at once; no material under a backdrop root in any frame of the expansions, actions, fly-offs, settles, collapses (Escape, Show less), Clear All and Restore; focus handed to the next card on Delete and on the actions\u2019 Clear (the actions inert at once), to the card before from the last card, to the front card on collapse and on Show less (the header inert at once), to the list on Clear All, Restore when empty, and the front card once restored`
        },
    },
    'carousel-ios-exposure-slider': {
        root: '[data-ios-exposure]',
        probe: 'a real mouse drag on the exposure track (past the slop, then 10 steps), Reset; a real tap, then a real End key',
        assertion:
            'the drag is measured from the recognizer’s begin: past the 6 px mouse slop the value has not stepped (±1), 10 steps of travel later it is 10 (±1); the tap focuses the track, keeps the value and draws no ring; the key draws it; the centre indicator stays at the track centre; aria-valuenow="100"; --ani-rail-value runs from 0 to 100 on the manual clock',
        render: (clock) =>
            h(IosExposureSlider, {
                clock,
                imageSrc: EXPOSURE_IMAGE,
                onValueCommit: noop,
            }),
        async run(scene, mc) {
            const slider = q(scene, '[role="slider"]')
            const rail = q(scene, '[data-ios-exposure]')
            const owner =
                [rail, ...rail.querySelectorAll<HTMLElement>('*')].find(
                    (element) =>
                        element.style.getPropertyValue('--ani-rail-value') !==
                        ''
                ) ?? null
            if (!owner) throw new Error('no element carries --ani-rail-value')
            const ring = () => getComputedStyle(slider).outlineStyle
            // a real drag: the slop the recognizer consumed never steps the rail
            const value = () => Number(slider.getAttribute('aria-valuenow'))
            const t = rect(slider)
            const x0 = Math.round(t.x + t.w / 2)
            const y0 = Math.round(t.y + t.h / 2)
            const perStep = t.w * 0.004
            await window.aniPointerInput('move', x0, y0)
            await window.aniPointerInput('down')
            await window.aniPointerInput('move', x0 - 8, y0)
            await untilFrame(() => false, 3)
            const begun = value()
            await window.aniPointerInput(
                'move',
                Math.round(x0 - 8 - 10 * perStep),
                y0
            )
            await untilFrame(() => value() !== begun)
            const dragged = value()
            await window.aniPointerInput('up')
            await sample(mc, 60, () => 0)
            if (Math.abs(begun) > 1)
                throw new Error(
                    `the slop stepped the rail: ${begun} at the begin`
                )
            expectNear(dragged, 10, 1, '10 steps of travel')
            await act(() =>
                q<HTMLButtonElement>(scene, '[data-exposure-reset]').click()
            )
            await sample(mc, 90, () => 0)
            await realTap(slider)
            if (document.activeElement !== slider)
                throw new Error('the tap does not focus the track')
            expectState(
                slider.getAttribute('aria-valuenow'),
                '0',
                'after a tap'
            )
            if (ring() !== 'none')
                throw new Error(`a tap draws a ring: ${ring()}`)
            await window.aniKeyInput('End')
            await act(() => undefined)
            if (ring() === 'none') throw new Error('a key draws no ring')
            const centre = q(scene, '[data-exposure-centre]')
            const track = rect(slider)
            const mark = () => {
                const box = rect(centre)
                return box.x + box.w / 2 - (track.x + track.w / 2)
            }
            expectState(
                slider.getAttribute('aria-valuenow'),
                '100',
                'aria-valuenow'
            )
            let drift = 0
            const values = await sample(mc, 120, () => {
                drift = Math.max(drift, Math.abs(mark()))
                return customProperty(owner, '--ani-rail-value')
            })
            if (drift > 0.5)
                throw new Error(`the centre indicator moves: ${drift} px`)
            expectNear(values.at(-1)!, 100, 0.2, '--ani-rail-value')
            return expectAnimated(values, '--ani-rail-value')
        },
    },
    'swipe-actions': {
        root: '[data-swipe-root]',
        probe: 'keyboard ArrowRight on the first row surface ([data-swipe-surface])',
        assertion:
            'root data-open="left"; the surface runs right by more than 40 px on the manual clock',
        render: (clock) => h(IosSwipeActions, { clock, onAction: noop }),
        async run(scene, mc) {
            const root = q(scene, '[data-swipe-root]')
            const surface = q(root, '[data-swipe-surface]')
            const before = rect(surface).x
            await act(() => key(surface, 'ArrowRight'))
            const xs = await sample(mc, 120, () => rect(surface).x)
            // painted from the follower's updates, so read after the frames
            expectState(root.getAttribute('data-open'), 'left', 'data-open')
            if (!(xs.at(-1)! > before + 40))
                throw new Error(`surface x ${xs.at(-1)} from ${before}`)
            return expectAnimated(xs, 'surface x')
        },
    },
    'animate-view-app-store': {
        root: '[data-ios-store]',
        probe: 'in a 600 px scene scroller (the lab page), scroll the store 160 px, click a card in view (a native view transition), then close it',
        assertion:
            'data-transition-result settles to "finished" ("unsupported" where the engine lacks startViewTransition); the open sheet is wider than the card; the feed stays mounted under the article (every card in the DOM, the grid inert, the opened card hidden in it); where the engine runs it, the card group is clipped to its 20 px rounded frame above the scrim, the leaving image fades out over the opaque arriving one, and the scrim fades on its own snapshot; in every sampled frame of the open and of the close the card\u2019s two snapshots together cover it (1 − (1 − old)(1 − new) ≥ 0.95, computed pseudo-element opacity and visibility), the arriving one is drawn opaque (≥ 0.99), and the open\u2019s frames include those after the leaving image faded out; after the close the scroll position and the card are where they were',
        render: (clock) =>
            h(IosViewAppStore, { clock, items: STORE, avatarSrc: AVATAR }),
        async run(scene, mc) {
            const store = q(scene, '[data-ios-store]')
            const count = scene.querySelectorAll('[data-store-card]').length
            // The lab page's scene: a 600 px scroller over the feed (where the
            // scroll was lost, F4). Scroll it, then open the first card in view.
            scene.style.height = '600px'
            scene.style.overflowY = 'auto'
            const scroller = scene
            scroller.scrollTop = 160
            const top = scroller.scrollTop
            if (!(top > 100))
                throw new Error(`the feed did not scroll (${top})`)
            const view = scroller.getBoundingClientRect()
            const card = [
                ...scene.querySelectorAll<HTMLElement>('[data-store-card]'),
            ].find((el) => {
                const r = el.getBoundingClientRect()
                return r.top >= view.top && r.bottom <= view.bottom + 200
            })
            if (!card) throw new Error('no card in view')
            const id = card.dataset.storeCard!
            const before = rect(card)
            const supported = typeof document.startViewTransition === 'function'
            /** What the running transition draws, read from its pseudo-element animations. */
            const seen = {
                card: null as null | {
                    name: string
                    overflow: string
                    radius: string
                    z: string
                },
                scrim: 0,
                scrimZ: '',
                fade: 0,
                grid: Number.POSITIVE_INFINITY,
            }
            /**
             * The card's two snapshots: their computed opacity (0 when hidden)
             * and what they cover together, for the direction running. Taken
             * in each frame drawn, and once along the whole flight.
             */
            let direction: 'open' | 'close' = 'open'
            const cover: Record<
                'open' | 'close',
                { old: number; new: number; both: number }[]
            > = { open: [], close: [] }
            const snapshot = (part: 'old' | 'new', name: string) => {
                const style = getComputedStyle(
                    document.documentElement,
                    `::view-transition-${part}(${name})`
                )
                return style.visibility === 'hidden' ? 0 : Number(style.opacity)
            }
            const take = (name: string) => {
                const old = snapshot('old', name)
                const arriving = snapshot('new', name)
                cover[direction].push({
                    old,
                    new: arriving,
                    both: 1 - (1 - old) * (1 - arriving),
                })
            }
            /**
             * The whole flight, by the animations' own time: a slow machine
             * draws too few frames of it to judge. The times go back in the
             * same task, so nothing ends early and nothing is drawn.
             */
            const sweep = (name: string, duration: number) => {
                const flight = document
                    .getAnimations()
                    .filter((a) =>
                        (
                            a.effect as KeyframeEffect | null
                        )?.pseudoElement?.startsWith('::view-transition')
                    )
                const at = flight.map((a) => a.currentTime)
                for (let i = 0; i < 20; i++) {
                    for (const a of flight) a.currentTime = (duration * i) / 20
                    take(name)
                }
                flight.forEach((a, i) => {
                    a.currentTime = at[i]!
                })
            }
            const watch = () => {
                seen.grid = Math.min(
                    seen.grid,
                    scene.querySelectorAll('[data-store-card]').length
                )
                for (const a of document.getAnimations()) {
                    const effect = a.effect as KeyframeEffect | null
                    const pseudo = effect?.pseudoElement ?? ''
                    const m =
                        /^::view-transition-(group|old|new)\((.+)\)$/.exec(
                            pseudo
                        )
                    if (!m) continue
                    const [, part, name] = m as unknown as [
                        string,
                        string,
                        string,
                    ]
                    const duration = Number(effect!.getTiming().duration)
                    if (name.endsWith('-scrim')) {
                        if (part !== 'group') seen.scrim = duration
                        seen.scrimZ = getComputedStyle(
                            document.documentElement,
                            `::view-transition-group(${name})`
                        ).zIndex
                    } else if (part === 'group' && name !== 'root') {
                        const style = getComputedStyle(
                            document.documentElement,
                            pseudo
                        )
                        seen.card = {
                            name,
                            overflow: style.overflow,
                            radius: style.borderTopLeftRadius,
                            z: style.zIndex,
                        }
                        if (cover[direction].length === 0) sweep(name, duration)
                        take(name)
                    } else if (
                        part === 'old' &&
                        name !== 'root' &&
                        (a as CSSAnimation).animationName ===
                            'ani-store-view-out'
                    )
                        seen.fade = duration
                }
            }
            const settle = async () => {
                // the native animation runs on the document timeline, not the
                // manual clock: wait for its promise (bounded), driving frames
                const deadline = performance.now() + 4000
                while (
                    ['idle', 'running'].includes(
                        store.getAttribute('data-transition-result') ?? ''
                    ) &&
                    performance.now() < deadline
                ) {
                    watch()
                    await frame(mc)
                    await new Promise((resolve) =>
                        requestAnimationFrame(resolve)
                    )
                }
                // a browser without the API ends before the first look
                watch()
                const result = store.getAttribute('data-transition-result')
                expectState(
                    result,
                    supported ? 'finished' : 'unsupported',
                    'data-transition-result'
                )
                return result
            }
            await act(() => card.click())
            const result = await settle()
            const open = rect(q(scene, `[data-store-detail="${id}"]`))
            if (!(open.w > before.w))
                throw new Error(`open width ${open.w} vs card ${before.w}`)
            if (
                scene.querySelectorAll('[data-store-card]').length !== count ||
                seen.grid !== count
            )
                throw new Error(
                    `the feed unmounted under the article (${seen.grid} of ${count} cards)`
                )
            if (!q(scene, '.ani-ios-store-grid').hasAttribute('inert'))
                throw new Error('the feed under the article is not inert')
            // The article is the card: no copy of it is left in the feed.
            if (getComputedStyle(card).visibility !== 'hidden')
                throw new Error('the opened card is still drawn in the feed')
            let drawn = 'no native transition'
            if (supported) {
                if (!seen.card) throw new Error('no card group was captured')
                if (
                    seen.card.overflow !== 'clip' ||
                    seen.card.radius !== '20px'
                )
                    throw new Error(
                        `the card group is not clipped to its frame: ${JSON.stringify(seen.card)}`
                    )
                if (!(seen.scrim > 0))
                    throw new Error('the scrim has no snapshot of its own')
                if (!(Number(seen.card.z) > Number(seen.scrimZ)))
                    throw new Error(
                        `the scrim (z ${seen.scrimZ}) is not under the card (z ${seen.card.z})`
                    )
                if (!(seen.fade > 0))
                    throw new Error('the leaving card image does not fade out')
                drawn = `card group clipped (${seen.card.radius}), z ${seen.card.z} over the scrim's ${seen.scrimZ}; scrim ${seen.scrim} ms; leaving image fades ${seen.fade} ms`
            }
            // Close: back to the same scroll, the card where it was.
            seen.grid = Number.POSITIVE_INFINITY
            direction = 'close'
            await act(() => q(scene, '[data-store-close]').click())
            await settle()
            if (scene.querySelector('[data-store-detail]'))
                throw new Error('the article is still mounted')
            // Coverage, both ways: at every sampled time of the card's flight
            // its snapshots together cover it (no empty frame), the arriving one
            // is drawn opaque, and the open's frames include the time after the
            // leaving image has faded out.
            let covered = ''
            if (supported) {
                for (const way of ['open', 'close'] as const) {
                    const samples = cover[way]
                    if (samples.length < 3)
                        throw new Error(
                            `${way}: ${samples.length} samples of the card's snapshots`
                        )
                    const least = Math.min(...samples.map((c) => c.both))
                    const arriving = Math.min(...samples.map((c) => c.new))
                    if (least < 0.95)
                        throw new Error(
                            `${way}: the card's snapshots cover ${least.toFixed(3)} in a frame (an empty crossfade)`
                        )
                    if (arriving < 0.99)
                        throw new Error(
                            `${way}: the arriving snapshot is drawn at ${arriving.toFixed(3)}`
                        )
                }
                if (!cover.open.some((c) => c.old < 0.1))
                    throw new Error(
                        'open: no frame after the leaving image faded was sampled'
                    )
                covered = `; snapshots cover ≥ ${Math.min(...[...cover.open, ...cover.close].map((c) => c.both)).toFixed(3)} in ${cover.open.length}/${cover.close.length} open/close frames, the arriving one opaque, the leaving one faded to ${Math.min(...cover.open.map((c) => c.old)).toFixed(3)}`
            }
            if (Math.abs(scroller.scrollTop - top) > 0.5)
                throw new Error(
                    `the scroll moved: ${top} -> ${scroller.scrollTop}`
                )
            expectNear(rect(card).y, before.y, 0.5, 'the card after the close')
            expectNear(rect(card).x, before.x, 0.5, 'the card after the close')
            return `result ${result}; sheet ${Math.round(before.w)}→${Math.round(open.w)} px; feed mounted (${count} cards); ${drawn}${covered}; scroll ${top} px kept`
        },
    },
    photos: {
        root: '[data-ios-photos]',
        probe: 'click the first thumbnail ([data-photo-thumb])',
        assertion:
            'the viewer ([data-photo-viewer]) mounts; its photo crop runs from the thumbnail width to at least twice it on the manual clock',
        render: (clock) => h(IosPhotos, { clock, photos: PHOTO_SET }),
        async run(scene, mc) {
            const thumb = q(scene, '[data-photo-thumb]')
            const id = thumb.dataset.photoThumb!
            const before = rect(thumb)
            await act(() => thumb.click())
            const crop = q(
                scene,
                `[data-photo-viewer="${id}"] [data-photo-crop]`
            )
            const widths = await sample(mc, 150, () => rect(crop).w)
            if (!(widths.at(-1)! >= before.w * 2))
                throw new Error(
                    `viewer crop ${widths.at(-1)} vs thumbnail ${before.w}`
                )
            return expectAnimated(widths, 'crop width')
        },
    },
    messages: {
        root: '[data-ios-messages]',
        probe: 'real mouse: press and hold a bubble, drag onto Copy, release; then ContextMenu on a bubble, ArrowDown, Escape',
        assertion:
            'the rows do not overlap and no bubble clips its text; as drawn, a bubble sits 2 px under one of its sender\u2019s and 10 px under the other\u2019s, and only the last bubble of a run has the tail; after the hold the sheet, the lifted copy and the backdrop mount, the lifted bubble\u2019s row keeps its height, and the backdrop opacity runs 0 → 1 on the manual clock with no `backdrop-filter` material under an ancestor backdrop root in any frame; the bar pops on a spring (its drawn scale passes 1, then rests at 1); the dragged-over item is highlighted (within the frames a pointer move takes to arrive); release on Copy chooses it and the sheet leaves, and no focus ring is drawn after the pointer; the keyboard path opens with focus on the first item and Escape returns focus to the bubble, with its ring drawn',
        render: (clock) => h(IosMessagesMenu, { clock, onChoose: noop }),
        async run(scene, mc) {
            // The conversation: rows in order, none over the next, no text cut.
            const rows = [
                ...scene.querySelectorAll<HTMLElement>('[data-message-row]'),
            ]
            for (let i = 1; i < rows.length; i++) {
                const a = rect(rows[i - 1]!)
                const b = rect(rows[i]!)
                if (b.y < a.y + a.h - 0.5)
                    throw new Error(
                        `row ${rows[i]!.dataset.messageRow} overlaps the one above by ${(a.y + a.h - b.y).toFixed(1)} px`
                    )
            }
            for (const el of scene.querySelectorAll<HTMLElement>(
                '[data-message-bubble]'
            ))
                if (el.scrollHeight > el.clientHeight + 1)
                    throw new Error(
                        `${el.dataset.messageBubble} clips its text`
                    )
            // Runs, as drawn: a bubble 2 px under one of its sender's, 10 px
            // under the other's; only the last of a run carries the tail.
            const drawn = rows.map((row) => q(row, '[data-message-bubble]'))
            let runs = 0
            for (const [i, row] of rows.entries()) {
                const from = row.dataset.from
                const next = rows[i + 1]?.dataset.from
                const tail = drawn[i]!.querySelector('.ani-msg-tail')
                if ((tail !== null) !== (next !== from))
                    throw new Error(
                        `${row.dataset.messageRow}: tail ${tail ? 'drawn' : 'missing'} (next from ${next ?? 'none'})`
                    )
                if (i === 0) continue
                const above = rect(drawn[i - 1]!)
                const gap = rect(drawn[i]!).y - (above.y + above.h)
                const same = rows[i - 1]!.dataset.from === from
                if (same) runs++
                expectNear(
                    gap,
                    same ? 2 : 10,
                    0.75,
                    `the gap above ${row.dataset.messageRow}`
                )
            }
            if (runs === 0) throw new Error('the conversation has no runs')
            const slot = q(scene, '[data-message-row="m3"]')
            const slotBefore = rect(slot).h
            const bubble = q(scene, '[data-message-bubble="m3"]')
            const b = rect(bubble)
            await window.aniPointerInput('move', b.x + b.w / 2, b.y + b.h / 2)
            await window.aniPointerInput('down')
            // the long press is a real timer (LongPress's default, 0.5 s)
            await new Promise((done) => setTimeout(done, 600))
            await microtasks()
            const sheet = q(scene, '[data-messages-sheet="m3"]')
            q(sheet, '[data-message-lifted="m3"]')
            expectNear(
                rect(slot).h,
                slotBefore,
                0.5,
                'the lifted bubble\u2019s row'
            )
            const backdrop = q(sheet, '.ani-msg-backdrop')
            const bar = q(sheet, '.ani-msg-bar')
            const rooted: string[] = []
            const pops: number[] = []
            const opacity = await sample(mc, 40, () => {
                rooted.push(...backdropRooted(scene))
                const t = getComputedStyle(bar).transform
                pops.push(t === 'none' ? 1 : new DOMMatrixReadOnly(t).a)
                return (
                    Number.parseFloat(getComputedStyle(backdrop).opacity) * 100
                )
            })
            if (rooted.length)
                throw new Error(
                    `a material under a backdrop root: ${[...new Set(rooted)].slice(0, 3).join('; ')}`
                )
            const faded = expectAnimated(opacity, 'backdrop opacity %')
            // the pop is a spring with a little bounce: no ease-out passes 1
            const peak = Math.max(...pops)
            if (!(peak > 1.0005) || Math.abs(pops.at(-1)! - 1) > 1e-3)
                throw new Error(
                    `the bar's pop peaked at ${peak.toFixed(5)} and ended at ${pops.at(-1)!.toFixed(5)}`
                )
            const love = rect(q(sheet, '[data-menu-item="reaction:love"]'))
            await window.aniPointerInput(
                'move',
                love.x + love.w / 2,
                love.y + love.h / 2
            )
            if (
                !(await untilFrame(() =>
                    q(sheet, '[data-menu-item="reaction:love"]').hasAttribute(
                        'data-highlighted'
                    )
                ))
            )
                throw new Error('the dragged-over reaction is not highlighted')
            const copy = rect(q(sheet, '[data-menu-item="action:copy"]'))
            await window.aniPointerInput(
                'move',
                copy.x + copy.w / 2,
                copy.y + copy.h / 2
            )
            if (
                !(await untilFrame(() =>
                    q(sheet, '[data-menu-item="action:copy"]').hasAttribute(
                        'data-highlighted'
                    )
                ))
            )
                throw new Error('the dragged-over action is not highlighted')
            await window.aniPointerInput('up')
            await microtasks()
            const status = q(scene, '[role="status"]')
            expectState(status.textContent, 'Copy chosen', 'status')
            await sample(mc, 40, () => 0)
            if (scene.querySelector('[data-messages-sheet]'))
                throw new Error('the sheet is still mounted after the choice')
            // after a pointer, focus is never drawn (iOS draws none)
            const after = document.activeElement
            if (
                after instanceof HTMLElement &&
                scene.contains(after) &&
                getComputedStyle(after).outlineStyle !== 'none'
            )
                throw new Error(
                    `a focus ring after a pointer on ${after.dataset.messageBubble ?? after.className}`
                )
            // keyboard path: the bed moves focus, Escape returns it
            const second = q(scene, '[data-message-bubble="m2"]')
            await act(() => key(second, 'ContextMenu'))
            const first = q(scene, '[data-menu-item="reaction:love"]')
            if (document.activeElement !== first)
                throw new Error('focus did not move to the first menu item')
            await act(() => key(first, 'ArrowDown'))
            if (
                document.activeElement !==
                q(scene, '[data-menu-item="reaction:like"]')
            )
                throw new Error('ArrowDown did not move focus')
            await act(() =>
                key(document.activeElement as HTMLElement, 'Escape')
            )
            await sample(mc, 40, () => 0)
            if (scene.querySelector('[data-messages-sheet]'))
                throw new Error('Escape did not dismiss the sheet')
            if (
                document.activeElement !==
                q(scene, '[data-message-bubble="m2"]')
            )
                throw new Error('focus did not return to the bubble')
            const ring = getComputedStyle(second)
            if (ring.outlineStyle === 'none')
                throw new Error('no focus ring after keys')
            return `${rows.length} rows apart, no text cut, ${runs} grouped, tails on run ends; pop peak ${peak.toFixed(4)}; lifted row kept ${slotBefore.toFixed(1)} px; ${faded}, no rooted material; reaction + action highlight; Copy chosen, no ring after the pointer; keyboard open/ArrowDown/Escape, ring after keys`
        },
    },
    maps: {
        root: '[data-ios-maps]',
        probe: 'keyboard ArrowUp on the sheet grabber ([data-sheet-grabber])',
        assertion:
            'the sheet data-detent goes medium → large; its top runs up by more than 50 px on the manual clock',
        render: (clock) => h(IosMapsSheet, { clock, onDetentChange: noop }),
        async run(scene, mc) {
            const sheet = q(scene, 'section[data-detent]')
            expectState(
                sheet.getAttribute('data-detent'),
                'medium',
                'data-detent'
            )
            const before = rect(sheet).y
            await act(() => key(q(sheet, '[data-sheet-grabber]'), 'ArrowUp'))
            expectState(
                sheet.getAttribute('data-detent'),
                'large',
                'data-detent'
            )
            const tops = await sample(mc, 150, () => rect(sheet).y)
            if (!(tops.at(-1)! < before - 50))
                throw new Error(`sheet top ${tops.at(-1)} from ${before}`)
            return expectAnimated(tops, 'sheet top')
        },
    },
    mail: {
        root: '[data-ios-mail]',
        probe: 'keyboard ArrowLeft on the first row, then its Trash action; Escape four frames into an open; Flag and Escape on More from the keyboard; the only message a search leaves deleted from the keyboard; Undo; Trash four frames into a close; Read/Unread on Tom with the clock reduced, then not',
        assertion:
            'the row leaves; the second row runs up into the first row’s place on the manual clock; a command keeps the row’s velocity; focus on an action goes to the row when the action closes it; the last visible message deleted hands the focus to Undo; the restored row has no horizontal geometry in any frame and fades in; Trash over a closing row keeps its value and rightward velocity (±10 px/s and 1 %); Unread and Read, with Ani’s clock reduced and not, draw the unread dot at the identity transform with no animation but its opacity in each of 24 real frames, the fade monotone to 1 and 0',
        render: (clock) => h(IosMailInbox, { clock }),
        async run(scene, mc) {
            const rows = [
                ...scene.querySelectorAll<HTMLElement>('[data-mail-row]'),
            ]
            const [first, second] = rows
            if (!first || !second) throw new Error('fewer than two mail rows')
            const id = first.dataset.mailRow!
            const slot = rect(first).y
            await act(() => key(q(first, '[data-swipe-surface]'), 'ArrowLeft'))
            await sample(mc, 60, () => 0)
            await act(() => q(first, '[data-swipe-action="trash"]').click())
            const tops = await sample(mc, 150, () => rect(second).y)
            if (scene.querySelector(`[data-mail-row="${id}"]`))
                throw new Error('the trashed row is still mounted')
            expectNear(tops.at(-1)!, slot, 0.5, 'second row top')
            const moved = expectAnimated(tops, 'second row top')
            const surfaceOf = (row: HTMLElement) =>
                q(row, '[data-swipe-surface]')
            const offset = (row: HTMLElement) =>
                Number(
                    /translate3d\(([-\d.e]+)px/.exec(
                        surfaceOf(row).style.transform
                    )?.[1] ?? 0
                )
            // N4-J-003: Escape four frames into an open keeps the velocity:
            // the row goes on left for a moment, then home
            await act(() => key(surfaceOf(second), 'ArrowLeft'))
            await sample(mc, 4, () => 0)
            const turning = offset(second)
            await act(() => key(surfaceOf(second), 'Escape'))
            await frame(mc)
            if (!(offset(second) < turning - 0.5))
                throw new Error(
                    `Escape while opening: the row stopped (${turning.toFixed(2)} → ${offset(second).toFixed(2)})`
                )
            await sample(mc, 60, () => 0)
            expectNear(offset(second), 0, 0.05, 'closed again')
            // N4-J-002: an activated action gives its focus to the row at
            // once; so does Escape on an action
            await act(() => key(surfaceOf(second), 'ArrowLeft'))
            await sample(mc, 40, () => 0)
            const flag = q<HTMLButtonElement>(
                second,
                '[data-swipe-action="flag"]'
            )
            flag.focus()
            await act(() => flag.click())
            if (document.activeElement !== surfaceOf(second))
                throw new Error(`Flag: the focus is on ${describeFocus()}`)
            await sample(mc, 40, () => 0)
            if (document.activeElement !== surfaceOf(second))
                throw new Error(
                    `Flag, settled: the focus is on ${describeFocus()}`
                )
            await act(() => key(surfaceOf(second), 'ArrowLeft'))
            await sample(mc, 40, () => 0)
            await act(() =>
                key(q(second, '[data-swipe-action="more"]'), 'Escape')
            )
            if (document.activeElement !== surfaceOf(second))
                throw new Error(
                    `Escape on More: the focus is on ${describeFocus()}`
                )
            await sample(mc, 40, () => 0)
            // the only message a search leaves, deleted from the keyboard:
            // the focus goes to Undo
            const search = q<HTMLInputElement>(scene, 'input[type="search"]')
            const type = (text: string) => {
                Object.getOwnPropertyDescriptor(
                    HTMLInputElement.prototype,
                    'value'
                )!.set!.call(search, text)
                search.dispatchEvent(new Event('input', { bubbles: true }))
            }
            await act(() => type('Northwind'))
            const only = q(scene, '[data-mail-row="northwind"]')
            await act(() => key(surfaceOf(only), 'ArrowLeft'))
            await sample(mc, 40, () => 0)
            const trash = q<HTMLButtonElement>(
                only,
                '[data-swipe-action="trash"]'
            )
            trash.focus()
            await act(() => trash.click())
            const undo = q<HTMLButtonElement>(scene, '[data-mail-undo]')
            if (document.activeElement !== undo)
                throw new Error(
                    `the last message deleted: the focus is on ${describeFocus()}`
                )
            await sample(mc, 150, () => 0)
            await act(() => type(''))
            // N4-J-004: Undo puts it back in place; its presence writes no
            // horizontal geometry in any frame, it fades in
            await act(() => undo.click())
            const restored = q(scene, '[data-mail-row="northwind"]')
            const fades: number[] = []
            for (let i = 0; i < 40; i++) {
                const style = getComputedStyle(restored)
                const tx =
                    style.translate === 'none'
                        ? 0
                        : Number.parseFloat(style.translate.split(' ')[0]!)
                const m = new DOMMatrixReadOnly(
                    style.transform === 'none' ? undefined : style.transform
                )
                if (Math.abs(tx) > 0.01 || Math.abs(m.m41) > 0.01)
                    throw new Error(
                        `Undo frame ${i}: the restored row is drawn ${(tx + m.m41).toFixed(2)} px across`
                    )
                fades.push(Number(style.opacity))
                await frame(mc)
            }
            if (!(fades[0]! < 0.5 && fades.at(-1)! > 0.999))
                throw new Error(`Undo: opacity ${fades[0]} → ${fades.at(-1)}`)
            // the last Undo leaves the toolbar; its message is filtered out
            // by the search: the focus goes to Search
            await act(() => type('zzz'))
            const lastUndo = q<HTMLButtonElement>(scene, '[data-mail-undo]')
            lastUndo.focus()
            await act(() => lastUndo.click())
            if (scene.querySelector('[data-mail-undo]'))
                throw new Error(
                    'Undo is still in the toolbar with nothing to undo'
                )
            if (document.activeElement !== search)
                throw new Error(
                    `the last Undo, filtered out: the focus is on ${describeFocus()}`
                )
            await sample(mc, 60, () => 0)
            await act(() => type(''))
            await sample(mc, 60, () => 0)
            // N4-J-003: Trash while the row closes keeps its velocity, even
            // heading right, away from where Trash takes it
            const closing = q(scene, '[data-mail-row]')
            await act(() => key(surfaceOf(closing), 'ArrowLeft'))
            await sample(mc, 60, () => 0)
            await act(() => key(surfaceOf(closing), 'Escape'))
            await sample(mc, 4, () => 0)
            const v = await velocityAcross(
                mc,
                () => offset(closing),
                () => q(closing, '[data-swipe-action="trash"]').click()
            )
            if (!(v.before > 100))
                throw new Error(`the row is not closing (${v.before} px/s)`)
            const kept = expectKept(v, 'Trash while closing')
            await sample(mc, 150, () => 0)
            // FJ-P7-002: Unread and Read only fade the dot, in either motion
            // mode. A CSS transition runs on the document's timeline, not on
            // Ani's clock: it is sampled on real frames, as drawn.
            const tom = q(scene, '[data-mail-row="tom"]')
            const dot = q(tom, '.ani-ios-mailrow-dot')
            const toggle = q<HTMLButtonElement>(
                tom,
                '[data-swipe-action="read"]'
            )
            const fadesOf: string[] = []
            for (const reducedMotion of [true, false])
                for (const target of [1, 0]) {
                    mc.setReducedMotion(reducedMotion)
                    const way = `${reducedMotion ? 'reduced' : 'full'} motion, ${target ? 'Unread' : 'Read'}`
                    await act(() => toggle.click())
                    const opacities: number[] = []
                    for (let i = 0; i < 24; i++) {
                        const style = getComputedStyle(dot)
                        const m = new DOMMatrixReadOnly(
                            style.transform === 'none'
                                ? undefined
                                : style.transform
                        )
                        if (
                            !m.isIdentity ||
                            (style.scale !== 'none' && style.scale !== '1')
                        )
                            throw new Error(
                                `${way}, frame ${i}: the dot is drawn at ${style.transform} / scale ${style.scale}`
                            )
                        const moving = dot
                            .getAnimations()
                            .map((a) =>
                                'transitionProperty' in a
                                    ? String(a.transitionProperty)
                                    : a.constructor.name
                            )
                            .filter((name) => name !== 'opacity')
                        if (moving.length)
                            throw new Error(
                                `${way}, frame ${i}: the dot animates ${moving.join(', ')}`
                            )
                        opacities.push(Number(style.opacity))
                        await new Promise((resolve) =>
                            requestAnimationFrame(resolve)
                        )
                    }
                    for (let i = 1; i < opacities.length; i++)
                        if (
                            (opacities[i]! - opacities[i - 1]!) *
                                (target ? 1 : -1) <
                            -1e-6
                        )
                            throw new Error(
                                `${way}: the fade turned back (${opacities.join(', ')})`
                            )
                    expectNear(opacities.at(-1)!, target, 1e-3, way)
                    const unread = tom.querySelector('[data-unread]') !== null
                    if (unread !== (target === 1))
                        throw new Error(`${way}: data-unread ${unread}`)
                    fadesOf.push(
                        `${way} ${opacities[0]!.toFixed(2)}→${opacities.at(-1)}`
                    )
                }
            mc.setReducedMotion(false)
            return `${moved}; ${kept} (heading away from where Trash takes it); the unread dot only fades (identity transform and no other animation in 24 real frames each: ${fadesOf.join('; ')}); the last Undo with its message filtered out gives the focus to Search; Escape while opening goes on with the row's velocity; Flag and Escape on More give the focus to the row at once; the last message the search leaves, deleted, gives it to Undo; the restored row comes back in place (no horizontal step in 40 frames) and fades in`
        },
    },
    'dynamic-island': {
        root: '[data-ios-island]',
        probe: 'click the Timer row, then Now Playing and its island (expand), then Escape (collapse)',
        assertion:
            'the outline grows from the sensor and lands on the hit area; on the real clock, the equalizer of the expanding layer runs in phase with the compact layer it replaces (each bar’s active time, its animation time less its seeded negative delay, agrees modulo its period within 40 ms); every frame shows some content (no empty island): through the timer → music swap, the expansion and the collapse, the most visible slot is drawn (its opacity times every ancestor’s) at 0.25 or more; the outline height moves no more per 16 ms frame than its springs can (no corner/height pop); a long press that swells and expands draws its corner radius (the path’s `A r` arc) at 2 ms frames with no step in value or velocity (second difference within the springs’ acceleration); blur is `none` at rest; the status bar is hidden under the open island and back after it closes',
        render: (clock) =>
            h(IosDynamicIsland, { clock, onActivityChange: noop }),
        async run(scene, mc) {
            const pill = q(scene, '[data-island-pill]')
            const hit = q(scene, '[data-island-hit]')
            const status = q(
                scene.closest('.ani-ios-device-screen') ?? scene,
                '.ani-ios-statusbar'
            )
            const idle = rect(pill).w
            const slots = () => [
                ...scene.querySelectorAll<HTMLElement>(
                    '[data-layer] [data-slot]'
                ),
            ]
            // A slot as drawn: its opacity times every ancestor's.
            const shown = () => Math.max(0, ...slots().map(drawnOpacity))
            const covered = (values: number[], label: string) => {
                const least = Math.min(...values)
                if (least < 0.25)
                    throw new Error(
                        `${label}: an empty island frame, most visible slot drawn at ${least.toFixed(3)}`
                    )
                return least
            }
            const atRest = (label: string) => {
                for (const el of slots()) {
                    const filter = getComputedStyle(el).filter
                    if (filter !== 'none')
                        throw new Error(
                            `${label}: a slot draws filter ${filter} at rest`
                        )
                }
            }
            await act(() => q(scene, '[data-island-control="timer"]').click())
            expectState(
                q(scene, '[data-ios-island]').getAttribute('data-activity'),
                'timer',
                'data-activity'
            )
            const widths = await sample(mc, 150, () => rect(pill).w)
            if (!(widths.at(-1)! > idle + 40))
                throw new Error(
                    `compact width ${widths.at(-1)} not wider than idle ${idle}`
                )
            expectNear(
                widths.at(-1)!,
                rect(hit).w,
                0.6,
                'outline vs hit area width'
            )
            atRest('timer')
            // timer -> music: the content changes, never an empty island
            await act(() => q(scene, '[data-island-control="music"]').click())
            covered(await sample(mc, 90, shown), 'timer → music')
            await sample(mc, 60, () => 0)
            // expand and collapse: the outline height never jumps
            await act(() =>
                q<HTMLButtonElement>(scene, '[data-island-hit]').click()
            )
            expectState(
                q(scene, '[data-ios-island]').getAttribute('data-activity'),
                'music-expanded',
                'after tap'
            )
            const coverage: number[] = []
            const opening = await sample(mc, 150, () => {
                coverage.push(shown())
                return rect(pill).h
            })
            covered(coverage, 'expand')
            const expandedBox = rect(pill)
            if (Number(getComputedStyle(status).opacity) > 0.02)
                throw new Error('the status bar shows under the open island')
            atRest('expanded')
            await act(() =>
                key(q(scene, '[data-island-control="play"]'), 'Escape')
            )
            expectState(
                q(scene, '[data-ios-island]').getAttribute('data-activity'),
                'music',
                'after Escape'
            )
            coverage.length = 0
            const closing = await sample(mc, 150, () => {
                coverage.push(shown())
                return rect(pill).h
            })
            covered(coverage, 'collapse')
            // The largest step the fitted height spring makes in one frame (+25 %):
            // a corner or height pop on the way is a step of the whole span.
            const span = Math.max(...opening) - Math.min(...opening)
            const steepest = (config: {
                response: number
                dampingFraction: number
            }) => {
                const s = physicalOf(config)
                let v = 0
                for (let t = 0; t <= 1; t += 0.001)
                    v = Math.max(v, Math.abs(s.velocity(t, span, 0)))
                return v
            }
            const bound =
                Math.max(
                    steepest(ISLAND_MOTION.body.expand),
                    steepest(ISLAND_MOTION.body.collapse)
                ) *
                    (FRAME_MS / 1000) *
                    1.25 +
                0.5
            const heights = [...opening, ...closing]
            for (let i = 1; i < heights.length; i++)
                if (Math.abs(heights[i]! - heights[i - 1]!) > bound)
                    throw new Error(
                        `outline height jumped ${heights[i - 1]!.toFixed(1)} -> ${heights[i]!.toFixed(1)} at frame ${i} (bound ${bound.toFixed(1)} px)`
                    )
            if (!(Math.max(...opening) > 80))
                throw new Error(`expanded height ${Math.max(...opening)}`)
            if (Number(getComputedStyle(status).opacity) < 0.98)
                throw new Error('the status bar did not come back')
            atRest('collapsed')
            const corner = await islandPressCorner(scene, mc)
            // back to compact Now Playing for the handoffs below
            await act(() =>
                key(q(scene, '[data-island-control="play"]'), 'Escape')
            )
            await sample(mc, 120, () => 0)
            // J-001: the incoming-call alert collapses into the call (accept):
            // every frame shows some content
            await act(() => q(scene, '[data-island-control="call"]').click())
            await sample(mc, 120, () => 0)
            await act(() => q(scene, '[data-island-control="accept"]').click())
            const alert = covered(
                await sample(mc, 150, shown),
                'alert collapse'
            )
            // an interrupted handoff: timer, then the alert three frames later,
            // before the first change has finished
            await act(() => q(scene, '[data-island-control="music"]').click())
            await sample(mc, 120, () => 0)
            await act(() => q(scene, '[data-island-control="timer"]').click())
            const interrupted = await sample(mc, 3, shown)
            await act(() => q(scene, '[data-island-control="call"]').click())
            interrupted.push(...(await sample(mc, 150, shown)))
            const handoff = covered(interrupted, 'interrupted handoff')
            // back to the call's end, then the split's capsule
            await act(() => q(scene, '[data-island-control="decline"]').click())
            await sample(mc, 120, () => 0)
            const capsule = await islandCapsulePress(scene, mc, expandedBox)
            const phase = await islandEqualizerPhase()
            return `${expectAnimated(widths, 'compact width')}; ${expectAnimated(closing, 'collapse height')}; ${corner}; alert collapse ≥ ${alert.toFixed(3)}, interrupted handoff ≥ ${handoff.toFixed(3)}; ${capsule}; ${phase}`
        },
    },
}

/**
 * Every `backdrop-filter` element of `scene` whose ancestor (up to the page)
 * is a backdrop root (opacity < 1, a filter, or `will-change` of either): its
 * blur would sample that ancestor's layer, not what is behind the page.
 */
function backdropRooted(scene: Element): string[] {
    const found: string[] = []
    for (const el of scene.querySelectorAll<HTMLElement>('*')) {
        const own = getComputedStyle(el)
        const filter =
            own.backdropFilter ||
            own.getPropertyValue('-webkit-backdrop-filter')
        if (!filter || filter === 'none') continue
        for (
            let n = el.parentElement;
            n && n !== document.documentElement;
            n = n.parentElement
        ) {
            const style = getComputedStyle(n)
            const why =
                Number(style.opacity) < 1
                    ? `opacity ${style.opacity}`
                    : style.filter === 'none'
                      ? /opacity|filter/.test(style.willChange)
                          ? `will-change ${style.willChange}`
                          : null
                      : `filter ${style.filter}`
            if (why) {
                found.push(
                    `${el.className || el.tagName} under ${n.className || n.tagName} (${why})`
                )
                break
            }
        }
    }
    return found
}

/** Frames until `ok()` (pointer moves are dispatched at a frame, not at once). */
async function untilFrame(ok: () => boolean, frames = 10): Promise<boolean> {
    for (let i = 0; i < frames && !ok(); i++)
        await new Promise((resolve) => requestAnimationFrame(resolve))
    return ok()
}

function describeFocus(): string {
    const el = document.activeElement
    if (!el || el === document.body) return 'the page'
    return `${el.tagName.toLowerCase()}.${el.className}`
}

/**
 * The equalizer's phase across layers, on the real clock (CSS animations run
 * on the document timeline, which the default Ani clock shares): an island
 * plays for a while, then expands; while both layers are mounted, each bar
 * of the new layer must agree with the same bar of the old one modulo its
 * period (within 40 ms: a frame each for the two animations to start).
 */
async function islandEqualizerPhase(): Promise<string> {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
        flushSync(() =>
            root.render(
                h(IosDynamicIsland, {
                    defaultActivity: 'music',
                    onActivityChange: noop,
                })
            )
        )
        await new Promise((resolve) => setTimeout(resolve, 700))
        flushSync(() => q<HTMLButtonElement>(host, '[data-island-hit]').click())
        for (let i = 0; i < 3; i++)
            await new Promise((resolve) => requestAnimationFrame(resolve))
        const bars = (key: string) =>
            [
                ...host.querySelectorAll<HTMLElement>(
                    `[data-layer="${key}"] .ani-island-eq i`
                ),
            ].map((bar) => {
                const [animation] = bar.getAnimations()
                if (!animation) throw new Error(`${key}: a bar is not animated`)
                const timing = animation.effect!.getTiming()
                // The phase is the effect's active time: the animation's
                // time less its (negative) delay, the seeded phase.
                return {
                    time:
                        Number(animation.currentTime) -
                        Number(timing.delay ?? 0),
                    period: Number(timing.duration),
                }
            })
        const was = bars('music.compact.0')
        const now = bars('music.expanded.0')
        if (was.length !== 4 || now.length !== 4)
            throw new Error(
                `equalizers: ${was.length} compact bars, ${now.length} expanded bars`
            )
        let worst = 0
        now.forEach((bar, i) => {
            const d =
                (((bar.time - was[i]!.time) % bar.period) + bar.period) %
                bar.period
            worst = Math.max(worst, Math.min(d, bar.period - d))
        })
        if (worst > 40)
            throw new Error(
                `the expanded equalizer is ${worst.toFixed(0)} ms out of phase with the compact one`
            )
        const split = await equalizerScenario('split', async (scope) => {
            flushSync(() =>
                q<HTMLButtonElement>(scope, '[data-island-bubble-hit]').click()
            )
        })
        const paused = await equalizerScenario(
            'music-expanded',
            async (scope) => {
                // a pause holds the time played; the layer that mounts
                // after the resume starts from it
                const play = () =>
                    flushSync(() =>
                        q<HTMLButtonElement>(
                            scope,
                            '[data-island-control="play"]'
                        ).click()
                    )
                play()
                await new Promise((resolve) => setTimeout(resolve, 400))
                play()
                await new Promise((resolve) => setTimeout(resolve, 300))
                flushSync(() =>
                    q(scope, '[data-island-control="play"]').dispatchEvent(
                        new KeyboardEvent('keydown', {
                            key: 'Escape',
                            bubbles: true,
                            cancelable: true,
                        })
                    )
                )
            }
        )
        return `equalizer phase across layers within ${worst.toFixed(1)} ms; split capsule → expanded within ${split.toFixed(1)} ms; across a 400 ms pause, resume and remount within ${paused.toFixed(1)} ms`
    } finally {
        root.unmount()
        host.remove()
    }
}

/**
 * The island mounted at `from` on the real clock: after `change` (which
 * mounts a new music layer while another is still drawn), the two layers'
 * equalizer bars must run in one phase (each bar's active time, its
 * animation time less its seeded negative delay, agrees modulo its period).
 * Returns the worst disagreement (ms); fails past 40 ms.
 */
async function equalizerScenario(
    from: IosDynamicIslandActivity,
    change: (scope: HTMLElement) => Promise<void>
): Promise<number> {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
        flushSync(() =>
            root.render(
                h(IosDynamicIsland, {
                    defaultActivity: from,
                    onActivityChange: noop,
                })
            )
        )
        await new Promise((resolve) => setTimeout(resolve, 700))
        await change(host)
        for (let i = 0; i < 3; i++)
            await new Promise((resolve) => requestAnimationFrame(resolve))
        const layers = [
            ...host.querySelectorAll<HTMLElement>('[data-layer^="music."]'),
        ].filter((layer) => layer.querySelector('.ani-island-eq'))
        if (layers.length !== 2)
            throw new Error(
                `${from}: ${layers.length} music layers with an equalizer (${layers.map((l) => l.dataset.layer).join(', ')})`
            )
        const bars = (layer: HTMLElement) =>
            [...layer.querySelectorAll<HTMLElement>('.ani-island-eq i')].map(
                (bar) => {
                    const [animation] = bar.getAnimations()
                    if (!animation)
                        throw new Error(
                            `${layer.dataset.layer}: a bar is not animated`
                        )
                    const timing = animation.effect!.getTiming()
                    return {
                        time:
                            Number(animation.currentTime) -
                            Number(timing.delay ?? 0),
                        period: Number(timing.duration),
                    }
                }
            )
        const [a, b] = layers.map(bars) as [
            ReturnType<typeof bars>,
            ReturnType<typeof bars>,
        ]
        let worst = 0
        b.forEach((bar, i) => {
            const d =
                (((bar.time - a[i]!.time) % bar.period) + bar.period) %
                bar.period
            worst = Math.max(worst, Math.min(d, bar.period - d))
        })
        if (worst > 40)
            throw new Error(
                `${from}: the new music layer's equalizer is ${worst.toFixed(0)} ms out of phase (${layers.map((l) => l.dataset.layer).join(' vs ')})`
            )
        return worst
    } finally {
        root.unmount()
        host.remove()
    }
}

/**
 * The island never draws over a status-bar glyph: each glyph (the time, then
 * every icon) within 2 px of a drawn shape has faded out under it (drawn at
 * 0), each 2 px or more clear of every shape is drawn opaque: none rests
 * half drawn.
 */
function statusGlyphs(scene: HTMLElement, shapes: readonly Box[]): string {
    const bar = q(
        scene.closest('.ani-ios-device-screen') ?? scene,
        '.ani-ios-statusbar'
    )
    const glyphs = [...bar.children].flatMap((child) =>
        child.classList.contains('ani-ios-statusbar-icons')
            ? [...child.children]
            : [child]
    )
    const drawn = shapes.filter((b) => b.w > 0 && b.h > 0)
    let hidden = 0
    for (const glyph of glyphs) {
        const g = rect(glyph)
        let gap = Number.POSITIVE_INFINITY
        for (const b of drawn) {
            if (b.y + b.h <= g.y || b.y >= g.y + g.h) continue
            gap = Math.min(gap, Math.max(g.x - (b.x + b.w), b.x - (g.x + g.w)))
        }
        const opacity = drawnOpacity(glyph)
        if (gap < 2 && opacity > 0.01)
            throw new Error(
                `a status glyph near the island is drawn at ${opacity.toFixed(3)} (gap ${gap.toFixed(1)} px)`
            )
        if (gap >= 2 && opacity < 0.99)
            throw new Error(
                `a status glyph ${gap.toFixed(1)} px clear of the island is drawn at ${opacity.toFixed(3)}`
            )
        if (opacity < 0.01) hidden++
    }
    return `split: ${hidden} of ${glyphs.length} status glyphs under the island not drawn, the rest opaque`
}

/**
 * J-007: the split's detached capsule (Now Playing) pressed and held past the
 * decision (0.1 s) and lifted at 0.15 s: it is the capsule that swells (not
 * the pill), the decided press expands the island at 0.216 s, merging the
 * capsule into it, and the outline lands on the geometry the pill's own
 * expansion drew; no 2 ms step of the outline's width or height exceeds what
 * its springs can move.
 */
async function islandCapsulePress(
    scene: HTMLElement,
    mc: ManualClock,
    expanded: Box
): Promise<string> {
    const DT = 2
    await act(() => q(scene, '[data-island-control="split"]').click())
    await sample(mc, 150, () => 0)
    expectState(
        q(scene, '[data-ios-island]').getAttribute('data-activity'),
        'split',
        'before the capsule press'
    )
    const pill = q(scene, '[data-island-pill]')
    const bubble = q(scene, '[data-island-bubble]')
    const hit = q(scene, '[data-island-bubble-hit]')
    const glyphs = statusGlyphs(scene, [rect(pill), rect(bubble)])
    Object.assign(hit, {
        setPointerCapture: () => undefined,
        releasePointerCapture: () => undefined,
        hasPointerCapture: () => false,
    })
    const fire = (type: 'pointerdown' | 'pointerup') => {
        const box = hit.getBoundingClientRect()
        hit.dispatchEvent(
            new PointerEvent(type, {
                pointerId: 62,
                pointerType: 'touch',
                isPrimary: true,
                button: 0,
                buttons: type === 'pointerup' ? 0 : 1,
                clientX: box.left + box.width / 2,
                clientY: box.top + box.height / 2,
                bubbles: true,
                cancelable: true,
                composed: true,
            })
        )
    }
    const pillRest = rect(pill)
    const bubbleRest = rect(bubble)
    const boxes: Box[] = []
    let bubbleMax = 0
    let pillMax = 0
    // what is drawn: the pill, the capsule and the neck between them
    const neck = q(scene, '[data-island-neck]')
    const drawnBox = (): Box => {
        const parts = [pill, bubble, neck]
            .map(rect)
            .filter((b) => b.w > 0 && b.h > 0)
        const x = Math.min(...parts.map((b) => b.x))
        const y = Math.min(...parts.map((b) => b.y))
        return {
            x,
            y,
            w: Math.max(...parts.map((b) => b.x + b.w)) - x,
            h: Math.max(...parts.map((b) => b.y + b.h)) - y,
        }
    }
    const step = async () => {
        mc.frame(DT)
        await microtasks()
        await macrotask()
        boxes.push(drawnBox())
    }
    await act(() => fire('pointerdown'))
    for (let t = 0; t < 90; t += DT) {
        await step()
        bubbleMax = Math.max(bubbleMax, rect(bubble).w - bubbleRest.w)
        pillMax = Math.max(pillMax, Math.abs(rect(pill).w - pillRest.w))
    }
    for (let t = 90; t < 150; t += DT) await step()
    await act(() => fire('pointerup'))
    for (let t = 150; t < 1600; t += DT) await step()
    expectState(
        q(scene, '[data-ios-island]').getAttribute('data-activity'),
        'music-expanded',
        'after the capsule long press'
    )
    // the press is the capsule's: it swells, the pill does not move
    if (!(bubbleMax > 0.2))
        throw new Error(
            `the capsule did not swell (+${bubbleMax.toFixed(2)} px; the pill ${pillMax.toFixed(2)} px; capsule ${JSON.stringify(bubbleRest)} → ${JSON.stringify(rect(bubble))})`
        )
    if (pillMax > 0.05)
        throw new Error(
            `the pill moved ${pillMax.toFixed(2)} px under the capsule's press`
        )
    const end = boxes.at(-1)!
    for (const k of ['x', 'y', 'w', 'h'] as const)
        expectNear(end[k], expanded[k], 0.5, `the merged outline ${k}`)
    // the steepest the fitted body springs move over the span, per 2 ms (+25 %)
    const span = Math.max(expanded.w - pillRest.w, expanded.h - pillRest.h)
    let fastest = 0
    for (const config of [
        ISLAND_MOTION.body.expand,
        ISLAND_MOTION.body.collapse,
    ]) {
        const spring = physicalOf(config)
        for (let t = 0; t <= 1; t += 0.001)
            fastest = Math.max(fastest, Math.abs(spring.velocity(t, span, 0)))
    }
    const bound = fastest * (DT / 1000) * 1.25 + 0.5
    let worst = 0
    let at = 0
    for (let i = 1; i < boxes.length; i++) {
        const d = Math.max(
            Math.abs(boxes[i]!.w - boxes[i - 1]!.w),
            Math.abs(boxes[i]!.h - boxes[i - 1]!.h)
        )
        if (d > worst) [worst, at] = [d, i]
    }
    if (worst > bound)
        throw new Error(
            `the outline stepped ${worst.toFixed(2)} px in 2 ms at ${at * DT} ms (bound ${bound.toFixed(2)} px): ${JSON.stringify(boxes[at - 1])} → ${JSON.stringify(boxes[at])}`
        )
    return `${glyphs}; capsule press: the capsule swells +${bubbleMax.toFixed(2)} px (the pill ${pillMax.toFixed(2)}), the decided press merges into the pill's expanded outline (±0.5 px), steps ≤ ${worst.toFixed(2)} of ${bound.toFixed(2)} px per 2 ms`
}

/**
 * A long press on the compact Now Playing island, drawn at 2 ms: it swells
 * from touch-down, is decided at 0.1 s, lifts at 0.15 s and expands at
 * 0.216 s, the swell folding into the expansion. The corner radius read
 * from the outline's arc must have no step in value or velocity: its second
 * difference stays within what the springs that move it can reach in 2 ms
 * (the expansion's corner spring over the drawn span, plus the swell's).
 */
async function islandPressCorner(
    scene: HTMLElement,
    mc: ManualClock
): Promise<string> {
    const DT = 2
    const pill = q(scene, '[data-island-pill]')
    const hit = q(scene, '[data-island-hit]')
    Object.assign(hit, {
        setPointerCapture: () => undefined,
        releasePointerCapture: () => undefined,
        hasPointerCapture: () => false,
    })
    const radius = () => {
        const m = /A ([\d.]+) /.exec(pill.getAttribute('d') ?? '')
        if (!m) throw new Error('the outline draws no corner arc')
        return Number(m[1])
    }
    const fire = (type: 'pointerdown' | 'pointerup') => {
        const box = hit.getBoundingClientRect()
        hit.dispatchEvent(
            new PointerEvent(type, {
                pointerId: 61,
                pointerType: 'touch',
                isPrimary: true,
                button: 0,
                buttons: type === 'pointerup' ? 0 : 1,
                clientX: box.left + box.width / 2,
                clientY: box.top + box.height / 2,
                bubbles: true,
                cancelable: true,
                composed: true,
            })
        )
    }
    const step = async () => {
        mc.frame(DT)
        await microtasks()
        await macrotask()
        return radius()
    }
    const rest = radius()
    const rs: number[] = [rest]
    await act(() => fire('pointerdown'))
    for (let t = 0; t < 150; t += DT) rs.push(await step())
    await act(() => fire('pointerup'))
    for (let t = 150; t < 700; t += DT) rs.push(await step())
    expectState(
        q(scene, '[data-ios-island]').getAttribute('data-activity'),
        'music-expanded',
        'after the long press'
    )
    const open = rs.at(-1)!
    if (!(open > rest + 4))
        throw new Error(`the corner did not open: ${rest} -> ${open}`)
    if (!(Math.max(...rs.slice(0, 50)) > rest + 0.2))
        throw new Error('the swell did not round the corner out')
    /** The largest |x''| a spring from rest reaches over a unit span. */
    const accel = (config: { response: number; dampingFraction: number }) => {
        const s = physicalOf(config)
        let a = 0
        for (let t = 0; t <= 1; t += 0.0005)
            a = Math.max(
                a,
                Math.abs(s.velocity(t + 0.0005, 1, 0) - s.velocity(t, 1, 0)) /
                    0.0005
            )
        return a
    }
    const swellSpan = rest * ISLAND_METRICS.press.swell
    const reach =
        (accel(ISLAND_MOTION.corner.pressExpand) * Math.abs(open - rest) +
            (accel(ISLAND_MOTION.press.swell) +
                accel(ISLAND_MOTION.press.release)) *
                swellSpan) *
        (DT / 1000) ** 2
    // 25 % over the springs, and the path's 0.001 px rounding three times.
    const bound = reach * 1.25 + 0.003
    let worst = 0
    let at = 0
    for (let i = 1; i < rs.length - 1; i++) {
        const d2 = Math.abs(rs[i + 1]! - 2 * rs[i]! + rs[i - 1]!)
        if (d2 > worst) {
            worst = d2
            at = i
        }
    }
    if (worst > bound)
        throw new Error(
            `the corner radius steps at ${(at * DT).toFixed(0)} ms from touch-down: second difference ${worst.toFixed(4)} px (bound ${bound.toFixed(4)} px)`
        )
    return `press corner ${rest.toFixed(2)} → ${open.toFixed(2)} px, worst second difference ${worst.toFixed(4)} ≤ ${bound.toFixed(4)} px at 2 ms`
}

/* ─────────────────────────────── the case ─────────────────────────────── */

/** Console warnings, errors and uncaught errors while the bed runs. */
function captureLogs() {
    const logged: string[] = []
    const { warn, error } = console
    const text = (args: unknown[]) => args.map(String).join(' ')
    console.warn = (...args: unknown[]) => void logged.push(text(args))
    console.error = (...args: unknown[]) =>
        void logged.push(`console.error: ${text(args)}`)
    const uncaught = (event: ErrorEvent) =>
        void logged.push(`pageerror: ${event.message}`)
    const rejected = (event: PromiseRejectionEvent) =>
        void logged.push(`pageerror: ${String(event.reason)}`)
    addEventListener('error', uncaught)
    addEventListener('unhandledrejection', rejected)
    return {
        logged,
        restore() {
            console.warn = warn
            console.error = error
            removeEventListener('error', uncaught)
            removeEventListener('unhandledrejection', rejected)
        },
    }
}

/** Zero logs, or exactly the known failure's warnings: nothing else, none missing. */
function expectLogs(
    id: string,
    logged: readonly string[],
    known: readonly KnownFailure[] = []
): string {
    const counts = new Map<string, number>()
    for (const line of logged) counts.set(line, (counts.get(line) ?? 0) + 1)
    const problems: string[] = []
    for (const { owner, finding, warning, count } of known) {
        const got = counts.get(warning) ?? 0
        counts.delete(warning)
        if (got === count) continue
        problems.push(
            got === 0
                ? `knownFailure ${finding} (owner ${owner}) no longer reproduces: "${warning}" was not logged. Fixed? Delete this knownFailure entry of ${id}.`
                : `knownFailure ${finding} (owner ${owner}): logged ${got}×, the entry says ${count}×: "${warning}"`
        )
    }
    for (const [text, count] of counts)
        problems.push(`unexpected log (${count}×): ${text}`)
    if (problems.length > 0) throw new Error(problems.join('\n'))
    if (known.length === 0) return 'no logs'
    return `KNOWN FAILURE asserted: ${known
        .map(
            (k) =>
                `${k.finding}/${k.owner} ${k.warning.slice(1, k.warning.indexOf(']'))}×${k.count}`
        )
        .join(', ')}`
}

function injectLabCss(): void {
    if (document.querySelector('style[data-ios-lab-css]')) return
    const style = document.createElement('style')
    style.setAttribute('data-ios-lab-css', '')
    style.textContent = LAB_CSS as string
    document.head.append(style)
    document.body.style.margin = '0'
}

/** Everything the bed drew came from the page or a data URI. */
function expectNoRemoteRequests(): void {
    const remote = performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((name) => !name.startsWith(location.origin))
    if (remote.length > 0)
        throw new Error(`remote requests: ${remote.join(', ')}`)
}

/**
 * S1's type: every element that draws text in a scene resolves to the
 * platform's system face first (the lab chrome's brand face never reaches
 * a scene). Returns how many text elements were read.
 */
function expectSystemFont(scene: HTMLElement): number {
    const SYSTEM = /^\s*(-apple-system|system-ui|BlinkMacSystemFont)\b/
    let read = 0
    const wrong: string[] = []
    for (const element of scene.querySelectorAll<HTMLElement>('*')) {
        const own = [...element.childNodes].some(
            (node) =>
                node.nodeType === Node.TEXT_NODE &&
                (node.textContent ?? '').trim() !== ''
        )
        if (!own && !(element instanceof HTMLInputElement)) continue
        read++
        const family = getComputedStyle(element).fontFamily
        if (!SYSTEM.test(family))
            wrong.push(
                `${element.tagName.toLowerCase()}.${element.className} "${(element.textContent ?? '').trim().slice(0, 20)}": ${family}`
            )
    }
    if (wrong.length)
        throw new Error(
            `${wrong.length} text elements not in the system face: ${wrong.slice(0, 4).join('; ')}`
        )
    return read
}

async function bed(id: IosExampleId): Promise<string> {
    const example = IOS_EXAMPLES.find((item) => item.id === id)
    if (!example) throw new Error(`${id} is not an IOS_EXAMPLES id`)
    const probe = PROBES[id]
    if (!probe) throw new Error(`${id} has no probe`)
    injectLabCss()
    const logs = captureLogs()
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    let mounted = true
    try {
        // the lab's isolated stage (lab.tsx), keyed per example
        flushSync(() =>
            root.render(
                h(
                    StrictMode,
                    null,
                    h(
                        'main',
                        {
                            className: 'ios-lab-isolated',
                            'data-ios-lab': 'isolated',
                        },
                        h(
                            'div',
                            {
                                className: `ios-lab-scene ${example.light ? 'is-light' : 'is-dark'} ${id.includes('app-store') ? 'is-store' : ''}`,
                                'data-ios-scene': id,
                            },
                            probe.render(mc.clock)
                        )
                    )
                )
            )
        )
        await microtasks()
        await sample(mc, 30, () => 0)
        const scene = q(host, `[data-ios-scene="${id}"]`)
        const drawn = expectDrawn(scene, probe.root)
        const typed = expectSystemFont(scene)
        const result = await probe.run(scene, mc)
        flushSync(() => root.unmount())
        mounted = false
        await microtasks()
        await macrotask()
        logs.restore()
        const logged = expectLogs(id, logs.logged, probe.knownFailure)
        expectNoRemoteRequests()
        return `drawn ${drawn}; ${typed} text elements in the system face; ${result}; ${logged}`
    } finally {
        logs.restore()
        if (mounted) flushSync(() => root.unmount())
        host.remove()
    }
}

/** Every lab example has a probe, and every probe names a lab example. */
export async function Table(): Promise<string> {
    const ids = IOS_EXAMPLES.map((example) => example.id as string)
    const probed = Object.keys(PROBES)
    const missing = ids.filter((id) => !probed.includes(id))
    const stale = probed.filter((id) => !ids.includes(id))
    if (missing.length > 0 || stale.length > 0) {
        throw new Error(
            `bed table: ${missing.length > 0 ? `no probe for ${missing.join(', ')}` : ''}${stale.length > 0 ? ` probes for unknown ids ${stale.join(', ')}` : ''}`
        )
    }
    const cases = Object.keys(BEDS)
    if (cases.length !== ids.length)
        throw new Error(`bed cases ${cases.length} != examples ${ids.length}`)
    return `${ids.length} examples, ${ids.length} probes`
}

const BEDS = {
    AppFolder: 'ios-app-folder',
    Pointer: 'ios-pointer',
    Slider: 'ios-slider',
    AppStore: 'app-store',
    Notifications: 'notifications-stack',
    Exposure: 'carousel-ios-exposure-slider',
    Swipe: 'swipe-actions',
    ViewAppStore: 'animate-view-app-store',
    Photos: 'photos',
    Messages: 'messages',
    Maps: 'maps',
    Mail: 'mail',
    DynamicIsland: 'dynamic-island',
} as const satisfies Record<string, IosExampleId>

export const AppFolder = () => bed(BEDS.AppFolder)
export const Pointer = () => bed(BEDS.Pointer)
/** The same row at phone width (the back title drops to "Back"; the beam and the morphs are measured from the drawn boxes). */
export const PointerPhone = () => bed(BEDS.Pointer)
export const Slider = () => bed(BEDS.Slider)
export const AppStore = () => bed(BEDS.AppStore)
export const Notifications = () => bed(BEDS.Notifications)
export const Exposure = () => bed(BEDS.Exposure)
export const Swipe = () => bed(BEDS.Swipe)
export const ViewAppStore = () => bed(BEDS.ViewAppStore)
export const Photos = () => bed(BEDS.Photos)
export const Messages = () => bed(BEDS.Messages)
export const Maps = () => bed(BEDS.Maps)
export const Mail = () => bed(BEDS.Mail)
export const DynamicIsland = () => bed(BEDS.DynamicIsland)

/* ───────────────────── Messages: touch and hold, slide, lift ───────────────────── */

/** The bed mounted as the lab mounts it (StrictMode, the lab CSS), on a manual clock. */
function mountMessages(chosen: string[]) {
    injectLabCss()
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    let mounted = true
    flushSync(() =>
        root.render(
            h(
                StrictMode,
                null,
                h(IosMessagesMenu, {
                    clock: mc.clock,
                    onChoose: (choice) =>
                        chosen.push(`${choice.kind}:${choice.id}`),
                })
            )
        )
    )
    return {
        mc,
        host,
        root,
        async ready() {
            await microtasks()
            await sample(mc, 30, () => 0)
        },
        unmount() {
            if (!mounted) return
            mounted = false
            flushSync(() => root.unmount())
        },
        dispose() {
            this.unmount()
            host.remove()
        },
    }
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** The scale a press wrapper is drawn at (the transform's `a`; `none` is 1). */
function drawnScale(element: Element): number {
    const transform = getComputedStyle(element).transform
    if (transform === 'none' || transform === '') return 1
    const match = /^matrix\(\s*([-\d.e]+)/.exec(transform)
    if (!match) throw new Error(`unreadable press transform ${transform}`)
    return Number(match[1])
}
const centreOf = (element: Element) => {
    const box = rect(element)
    return { id: 1, x: box.x + box.w / 2, y: box.y + box.h / 2 }
}
/** A point on the open menu's backdrop: bottom-left of the stage, clear of the lifted copy, bar and menu. */
function backdropPoint(host: HTMLElement) {
    const stage = rect(q(host, '[data-ios-messages]'))
    const point = { id: 1, x: stage.x + 14, y: stage.y + stage.h - 56 }
    const hit = document.elementFromPoint(point.x, point.y)
    if (!hit?.closest('.ani-msg-backdrop'))
        throw new Error(
            `the backdrop point is ${hit?.className ?? 'nothing'}, not the backdrop`
        )
    return point
}
/** The transitions of `data-pressing` on an element, in order ('press', 'release'). */
function watchPressing(element: Element) {
    const seen: string[] = []
    const observer = new MutationObserver((records) => {
        for (const record of records)
            seen.push(record.oldValue === null ? 'press' : 'release')
    })
    observer.observe(element, {
        attributes: true,
        attributeFilter: ['data-pressing'],
        attributeOldValue: true,
    })
    return {
        seen,
        stop() {
            for (const record of observer.takeRecords())
                seen.push(record.oldValue === null ? 'press' : 'release')
            observer.disconnect()
        },
    }
}

/**
 * A highlight is React state set from a `pointermove`: React commits it at
 * continuous priority in its scheduler's task, which a loaded machine can
 * split over several macrotasks. Waits for the commit, bounded by a count of
 * macrotasks (no wall-clock bound), and reports whether it came.
 */
async function committed(check: () => boolean, tasks = 50): Promise<boolean> {
    for (let i = 0; i < tasks && !check(); i++) await macrotask()
    return check()
}

/**
 * Messages by touch (Chromium, DevTools touch; the owner's R3 scenario): touch
 * and hold a bubble: it shrinks toward 0.95 while held (about 250 ms in it is
 * below 1 and not below 0.94, the menu is not yet open), and at the 500 ms
 * default hold the menu opens with the lifted copy at the bubble's REST size.
 * Keep holding, slide onto Love and Copy and lift: Copy is chosen. A second
 * run slides, then lifts OUTSIDE every item: the menu stays open with nothing
 * highlighted, and a CDP touch on the backdrop dismisses on the LIFT, not on
 * the touch-down. The hold is a tracking LongPress (G-4.3): the touch press is
 * never prevented (G-5.5), the slide after the hold is the recognizer's (the
 * list's `touch-action: none` leaves no native pan to take it), and the
 * highlight is the `elementFromPoint` hit test of the README recipe.
 * `window.aniTouch` is declared with the gesture module's cases.
 */
export async function MessagesTouch(): Promise<string> {
    const logs = captureLogs()
    const chosen: string[] = []
    const presses: string[] = []
    const onDown = (event: PointerEvent) =>
        void presses.push(
            `${event.pointerType}${event.defaultPrevented ? ' prevented' : ''}`
        )
    addEventListener('pointerdown', onDown)
    const bed = mountMessages(chosen)
    try {
        await bed.ready()
        const { mc, host } = bed
        const item = (id: string) => q(host, `[data-menu-item="${id}"]`)
        const restWidth = rect(q(host, '[data-message-bubble="m3"]')).w

        // run 1: hold, slide Love -> Copy, lift on Copy
        const base = Date.now() / 1000
        const t0 = Date.now()
        await window.aniTouch(
            [
                {
                    type: 'start',
                    points: [centreOf(q(host, '[data-message-bubble="m3"]'))],
                    t: 0,
                },
            ],
            base
        )
        const wrapper = q(host, '[data-message-press="m3"]')
        await sleep(250 - (Date.now() - t0))
        // the manual clock runs the press spring: 16 frames are ~256 ms of it
        await sample(mc, 16, () => 0)
        const mid = drawnScale(wrapper)
        if (!(mid < 0.99 && mid > 0.94))
            throw new Error(
                `the press scale at ~250 ms is ${mid}, want (0.94, 0.99)`
            )
        if (!wrapper.hasAttribute('data-pressing'))
            throw new Error('no data-pressing while held')
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the menu opened before the hold elapsed')
        await sleep(560 - (Date.now() - t0))
        await microtasks()
        const sheet = q(host, '[data-messages-sheet="m3"]')
        await sample(mc, 40, () => 0)
        const liftedWidth = rect(q(sheet, '[data-message-lifted="m3"]')).w
        // reset at begin: the copy is the rest size plus the 12 px lift, not the pressed one
        expectNear(liftedWidth, restWidth + 12, 1.5, 'lifted copy width')
        const at = () => Date.now() - t0
        for (const id of ['reaction:love', 'action:copy'] as const) {
            await window.aniTouch(
                [{ type: 'move', points: [centreOf(item(id))], t: at() }],
                base
            )
            if (
                !(await committed(() =>
                    item(id).hasAttribute('data-highlighted')
                ))
            )
                throw new Error(`the touch slide did not highlight ${id}`)
        }
        await window.aniTouch([{ type: 'end', points: [], t: at() }], base)
        await microtasks()
        expectState(chosen.join(', '), 'action:copy', 'choice')
        expectState(presses.join(', '), 'touch', 'touch presses')
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the sheet is still mounted after the choice')
        if (host.querySelector('[data-pressing]'))
            throw new Error('a bubble is still pressed after the lift')
        expectNear(
            drawnScale(q(host, '[data-message-press="m3"]')),
            1,
            0.001,
            'rest scale after the choice'
        )

        // run 2: slide, then lift OUTSIDE every item: the menu stays
        const base2 = Date.now() / 1000
        const t1 = Date.now()
        const outside = () => ({
            id: 1,
            x: rect(q(host, '[data-ios-messages]')).x + 14,
            y: rect(q(host, '[data-ios-messages]')).y + 120,
        })
        await window.aniTouch(
            [
                {
                    type: 'start',
                    points: [centreOf(q(host, '[data-message-bubble="m3"]'))],
                    t: 0,
                },
            ],
            base2
        )
        await sleep(560 - (Date.now() - t1))
        await microtasks()
        const again = q(host, '[data-messages-sheet="m3"]')
        await sample(mc, 40, () => 0)
        await window.aniTouch(
            [
                {
                    type: 'move',
                    points: [
                        centreOf(q(again, '[data-menu-item="reaction:love"]')),
                    ],
                    t: Date.now() - t1,
                },
            ],
            base2
        )
        await macrotask()
        if (
            !q(again, '[data-menu-item="reaction:love"]').hasAttribute(
                'data-highlighted'
            )
        )
            throw new Error('run 2: Love is not highlighted')
        const away = outside()
        const hit = document.elementFromPoint(away.x, away.y)
        if (hit?.closest('[data-menu-item]'))
            throw new Error('the outside point is on an item')
        await window.aniTouch(
            [{ type: 'move', points: [away], t: Date.now() - t1 }],
            base2
        )
        await macrotask()
        if (again.querySelector('[data-highlighted]'))
            throw new Error('run 2: an item is still highlighted outside')
        await window.aniTouch(
            [{ type: 'end', points: [], t: Date.now() - t1 }],
            base2
        )
        await microtasks()
        await sample(mc, 40, () => 0)
        if (!host.querySelector('[data-messages-sheet="m3"]'))
            throw new Error('a lift outside every item dismissed the menu')
        expectState(
            chosen.join(', '),
            'action:copy',
            'choices after the outside lift'
        )

        // a CDP touch on the backdrop: down alone does nothing, the lift dismisses
        const tap = backdropPoint(host)
        const base3 = Date.now() / 1000
        const t2 = Date.now()
        await window.aniTouch([{ type: 'start', points: [tap], t: 0 }], base3)
        await sleep(120)
        await sample(mc, 10, () => 0)
        if (!host.querySelector('[data-messages-sheet]:not([data-exiting])'))
            throw new Error('the backdrop dismissed the menu on the touch-down')
        await window.aniTouch(
            [{ type: 'end', points: [], t: Date.now() - t2 }],
            base3
        )
        await microtasks()
        expectState(
            q(host, '[role="status"]').textContent,
            'Menu closed',
            'status after the backdrop tap'
        )
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the backdrop tap did not dismiss the menu')
        bed.unmount()
        await microtasks()
        await macrotask()
        logs.restore()
        return `touch press scale ${mid.toFixed(3)} at ~250 ms (menu closed), hold 500 ms opens it, lifted copy ${liftedWidth.toFixed(1)} px = rest ${restWidth.toFixed(1)} + 12; slide Love to Copy, lift: Copy chosen; run 2 lifts outside: menu stays, nothing highlighted; backdrop touch-down keeps it, the lift dismisses; touch press not prevented; ${expectLogs('MessagesTouch', logs.logged)}`
    } finally {
        removeEventListener('pointerdown', onDown)
        logs.restore()
        bed.dispose()
    }
}

/**
 * Messages by a REAL touch tap (every engine, a `hasTouch` context, Playwright
 * `touchscreen.tap`): a tap on a bubble shows the press and the release and
 * opens nothing; a menu opened from the keyboard is dismissed by a real tap on
 * the backdrop (on the lift). This is the WebKit real-input evidence: WebKit
 * cannot hold or multi-touch (CDP: Chromium only), so the hold, slide and lift
 * there are the SYNTHETIC `MessagesSynthetic`.
 */
/**
 * A-RJ-002 on the product: two stacks with the same item ids. A focus in
 * stack B's open actions stays there, at once and settled: Options while
 * stack A expands and collapses; Clear while A opens and (collapsing) closes
 * actions of its own, takes a new notification (its order changes) and clears
 * the shared id, each list change read on A's mounted cards and driven by
 * A's own controls without focusing them. B's own Escape still hands the
 * focus to B's card.
 */
const TWIN_ITEMS = ['messages', 'calendar', 'mail', 'fitness', 'weather'].map(
    (id) => ({ id, app: id, title: `${id} in A`, body: 'A', time: 'now' })
)
export async function NotificationsTwoStacks(): Promise<string> {
    injectLabCss()
    const logs = captureLogs()
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const scene = (expandedA: boolean, itemsA = TWIN_ITEMS) =>
        h(
            StrictMode,
            null,
            h(
                'div',
                { 'data-stack-a': '' },
                h(IosNotificationsStack, {
                    clock: mc.clock,
                    expanded: expandedA,
                    items: itemsA,
                })
            ),
            h(
                'div',
                { 'data-stack-b': '' },
                h(IosNotificationsStack, {
                    clock: mc.clock,
                    defaultExpanded: true,
                })
            )
        )
    try {
        flushSync(() => root.render(scene(false)))
        await microtasks()
        await sample(mc, 60, () => 0)
        const b = q(host, '[data-stack-b]')
        const hit = q(b, '[data-notification="calendar"] .ani-ios-notif-hit')
        await act(() => key(hit, 'ArrowLeft'))
        await sample(mc, 60, () => 0)
        const options = q(b, '[data-notification-options="calendar"]')
        options.focus()
        if (document.activeElement !== options)
            throw new Error('B’s Options did not take the focus')
        for (const expandedA of [true, false]) {
            flushSync(() => root.render(scene(expandedA)))
            await microtasks()
            if (document.activeElement !== options)
                throw new Error(
                    `A ${expandedA ? 'expanding' : 'collapsing'}: the focus left B’s actions for ${describeFocus()}`
                )
            await sample(mc, 90, () => 0)
            if (document.activeElement !== options)
                throw new Error(
                    `A ${expandedA ? 'expanded' : 'collapsed'}, settled: the focus is on ${describeFocus()}`
                )
        }
        // the focus goes to B's Clear and never into A: A's own controls are
        // driven without focusing them (a key dispatched on A's card, a
        // click on A's New notification), each change read on A's mounted
        // list before B's focus is checked
        const clear = q(b, '[data-notification-clear="calendar"]')
        clear.focus()
        if (document.activeElement !== clear)
            throw new Error('B’s Clear did not take the focus')
        const a = q(host, '[data-stack-a]')
        const idsA = () =>
            [...a.querySelectorAll<HTMLElement>('[data-notification]')].map(
                (card) => card.dataset.notification!
            )
        const keyAt = (target: HTMLElement, name: string) =>
            target.dispatchEvent(
                new KeyboardEvent('keydown', {
                    key: name,
                    bubbles: true,
                    cancelable: true,
                })
            )
        const hitA = (id: string) =>
            q(a, `[data-notification="${id}"] .ani-ios-notif-hit`)
        const actionsA = () =>
            q(a, '[data-notification-actions="calendar"]').dataset.open
        const twin = TWIN_ITEMS.map((item) => item.id)
        const same = (x: readonly string[], y: readonly string[]) =>
            x.length === y.length && x.every((id, i) => id === y[i])
        let arrived = ''
        const steps: [string, () => void, () => void][] = [
            ['A expanding', () => root.render(scene(true)), () => undefined],
            [
                'A opening its own calendar actions',
                () => keyAt(hitA('calendar'), 'ArrowLeft'),
                () => {
                    if (actionsA() !== 'true')
                        throw new Error('A’s calendar actions did not open')
                },
            ],
            [
                'A collapsing over its open actions',
                () => root.render(scene(false)),
                () => {
                    if (actionsA() === 'true')
                        throw new Error('A’s actions stayed open collapsed')
                },
            ],
            [
                'A bringing in a new notification (its order changes)',
                () => {
                    root.render(scene(true))
                    q(a, '[data-stack-new]').click()
                },
                () => {
                    const ids = idsA()
                    arrived = ids[0]!
                    if (twin.includes(arrived) || !same(ids.slice(1), twin))
                        throw new Error(
                            `A’s list did not take the arrival: [${ids}]`
                        )
                },
            ],
            [
                'A clearing the shared id',
                () => keyAt(hitA('calendar'), 'Delete'),
                () => {
                    const ids = idsA()
                    const want = [
                        arrived,
                        ...twin.filter((id) => id !== 'calendar'),
                    ]
                    if (!same(ids, want))
                        throw new Error(`A’s list is [${ids}], want [${want}]`)
                },
            ],
        ]
        const changes: string[] = []
        for (const [label, change, settled] of steps) {
            flushSync(change)
            await microtasks()
            if (document.activeElement !== clear)
                throw new Error(
                    `${label}: the focus left B’s Clear for ${describeFocus()}`
                )
            await sample(mc, 90, () => 0)
            settled()
            if (document.activeElement !== clear)
                throw new Error(
                    `${label}, settled: the focus is on ${describeFocus()}`
                )
            changes.push(label)
        }
        if (!same(idsA(), [arrived, ...twin.filter((id) => id !== 'calendar')]))
            throw new Error(`A’s final list: [${idsA()}]`)
        const idsB = [...b.querySelectorAll<HTMLElement>('[data-notification]')]
        if (!idsB.some((card) => card.dataset.notification === 'calendar'))
            throw new Error('B lost its calendar card')
        await act(() => key(clear, 'Escape'))
        if (document.activeElement !== hit)
            throw new Error(`B’s Escape: the focus is on ${describeFocus()}`)
        await sample(mc, 60, () => 0)
        flushSync(() => root.unmount())
        await microtasks()
        await macrotask()
        logs.restore()
        const logged = expectLogs('notifications-stack', logs.logged, undefined)
        return `B’s Options kept through A expanding and collapsing; B’s Clear kept (at once and settled) through ${changes.join('; ')}; A’s list went [${twin}] → [${idsA()}]; B’s Escape hands the focus to B’s card; ${logged}`
    } finally {
        logs.restore()
        host.remove()
    }
}

export async function MessagesTap(): Promise<string> {
    const logs = captureLogs()
    const chosen: string[] = []
    const bed = mountMessages(chosen)
    try {
        await bed.ready()
        const { mc, host } = bed
        const wrapper = q(host, '[data-message-press="m3"]')
        const watch = watchPressing(wrapper)
        const c = centreOf(q(host, '[data-message-bubble="m3"]'))
        await window.aniTouchTap(c.x, c.y)
        await microtasks()
        await sample(mc, 40, () => 0)
        watch.stop()
        expectState(
            watch.seen.join(','),
            'press,release',
            'press transitions of a tap'
        )
        expectNear(drawnScale(wrapper), 1, 0.001, 'scale after the tap')
        await sleep(650)
        await microtasks()
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('a tap opened the menu')
        if (chosen.length > 0) throw new Error(`a tap chose ${chosen}`)

        // keyboard open, then a real tap on the backdrop
        await act(() =>
            key(q(host, '[data-message-bubble="m2"]'), 'ContextMenu')
        )
        await sample(mc, 40, () => 0)
        q(host, '[data-messages-sheet="m2"]')
        const point = backdropPoint(host)
        await window.aniTouchTap(point.x, point.y)
        await microtasks()
        expectState(
            q(host, '[role="status"]').textContent,
            'Menu closed',
            'status after the backdrop tap'
        )
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the backdrop tap did not dismiss the menu')
        bed.unmount()
        await microtasks()
        await macrotask()
        logs.restore()
        return `real touch tap on a bubble: press then release, scale back to 1, nothing opened; keyboard open, real tap on the backdrop dismisses; ${expectLogs('MessagesTap', logs.logged)}`
    } finally {
        logs.restore()
        bed.dispose()
    }
}

/**
 * Messages by SYNTHETIC touch pointer events (every engine). `PointerEvent`s
 * with `pointerType: 'touch'` and pointerId 41 are dispatched by the page, with
 * pointer capture stubbed on the list (the engine knows no pointer 41: a real
 * capture would throw NotFoundError and end the press; the pattern is GN1's in
 * gesture.ts). This runs the bed's hold, press response, slide (the engine's
 * own `elementFromPoint`), lift-to-choose and the list's style lease inside
 * WebKit as well as Chromium; it is NOT real input, and does not prove the
 * engine's own touch-hold behaviour (selection, callout, context menu).
 */
export async function MessagesSynthetic(): Promise<string> {
    const logs = captureLogs()
    const chosen: string[] = []
    const bed = mountMessages(chosen)
    try {
        await bed.ready()
        const { mc, host } = bed
        const list = q(host, '.ani-msg-list')
        // pointer 41 does not exist in the engine: capture is not what this tests
        Object.assign(list, {
            setPointerCapture: () => undefined,
            releasePointerCapture: () => undefined,
            hasPointerCapture: () => false,
        })
        const fire = (
            type: 'pointerdown' | 'pointermove' | 'pointerup',
            at: Element,
            x: number,
            y: number
        ) =>
            void at.dispatchEvent(
                new PointerEvent(type, {
                    pointerId: 41,
                    pointerType: 'touch',
                    isPrimary: true,
                    button: 0,
                    buttons: type === 'pointerup' ? 0 : 1,
                    clientX: x,
                    clientY: y,
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                })
            )
        const inlineSelect = () =>
            list.style.getPropertyValue('user-select') ||
            list.style.getPropertyValue('-webkit-user-select')
        const selectstart = () => {
            const event = new Event('selectstart', {
                bubbles: true,
                cancelable: true,
            })
            q(host, '[data-message-bubble="m3"]').dispatchEvent(event)
            return event.defaultPrevented
        }
        // the lease: written at attach, where the bed styles nothing of its own
        expectState(inlineSelect(), 'none', 'list user-select while attached')
        if (selectstart())
            throw new Error('selectstart cancelled before any press')

        const bubble = q(host, '[data-message-bubble="m3"]')
        const wrapper = q(host, '[data-message-press="m3"]')
        const c = centreOf(bubble)
        const t0 = Date.now()
        fire('pointerdown', bubble, c.x, c.y)
        await microtasks()
        if (!wrapper.hasAttribute('data-pressing'))
            throw new Error('no data-pressing after the synthetic press')
        if (!selectstart())
            throw new Error('selectstart not cancelled during the hold')
        await sleep(250 - (Date.now() - t0))
        await sample(mc, 16, () => 0)
        const mid = drawnScale(wrapper)
        if (!(mid < 0.99 && mid > 0.94))
            throw new Error(
                `the press scale at ~250 ms is ${mid}, want (0.94, 0.99)`
            )
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the menu opened before the hold elapsed')
        await sleep(600 - (Date.now() - t0))
        await microtasks()
        const sheet = q(host, '[data-messages-sheet="m3"]')
        await sample(mc, 40, () => 0)
        const item = (id: string) => q(sheet, `[data-menu-item="${id}"]`)
        for (const id of ['reaction:love', 'action:copy'] as const) {
            const p = centreOf(item(id))
            fire('pointermove', list, p.x, p.y)
            if (
                !(await committed(() =>
                    item(id).hasAttribute('data-highlighted')
                ))
            )
                throw new Error(`the synthetic slide did not highlight ${id}`)
        }
        const copy = centreOf(item('action:copy'))
        fire('pointerup', list, copy.x, copy.y)
        await microtasks()
        expectState(chosen.join(', '), 'action:copy', 'choice')
        if (selectstart())
            throw new Error('selectstart still cancelled after the lift')
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the sheet is still mounted after the choice')
        expectState(inlineSelect(), 'none', 'list user-select after the lift')

        // a browser cancel (pointercancel) after the hold keeps the menu open
        // and clears the highlight; Escape then dismisses it
        const second = q(host, '[data-message-bubble="m2"]')
        const c2 = centreOf(second)
        fire('pointerdown', second, c2.x, c2.y)
        await sleep(600)
        await microtasks()
        const open2 = q(host, '[data-messages-sheet="m2"]')
        await sample(mc, 40, () => 0)
        const love = centreOf(q(open2, '[data-menu-item="reaction:love"]'))
        fire('pointermove', list, love.x, love.y)
        // WebKit dispatches a synthetic pointermove at its next frame (R1)
        if (
            !(await untilFrame(
                () => !!open2.querySelector('[data-highlighted]')
            ))
        )
            throw new Error('the second slide did not highlight')
        list.dispatchEvent(
            new PointerEvent('pointercancel', {
                pointerId: 41,
                pointerType: 'touch',
                isPrimary: true,
                bubbles: true,
                cancelable: true,
                composed: true,
            })
        )
        await microtasks()
        await sample(mc, 20, () => 0)
        if (
            !host.querySelector(
                '[data-messages-sheet="m2"]:not([data-exiting])'
            )
        )
            throw new Error('a browser cancel dismissed the menu')
        if (open2.querySelector('[data-highlighted]'))
            throw new Error('a browser cancel left an item highlighted')
        if (host.querySelector('[data-pressing]'))
            throw new Error('a browser cancel left a bubble pressed')
        // the library's own development diagnostic for exactly this cancel
        // (a touch the browser took after moving on an axis touch-action
        // reserves to script): expected once, and the only log allowed
        const cancelLog = logs.logged.findIndex((line) =>
            line.startsWith('[ANI_DEV_GESTURE_BROWSER_CANCEL]')
        )
        if (cancelLog < 0)
            throw new Error('the browser-cancel diagnostic was not logged')
        logs.logged.splice(cancelLog, 1)
        await act(() => key(open2 as HTMLElement, 'Escape'))
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('Escape did not dismiss the menu after the cancel')

        // lift OUTSIDE every item: the menu stays; then a backdrop tap (pointer
        // 42, capture stubbed on the backdrop): the touch-down keeps the menu,
        // the lift dismisses
        const third = q(host, '[data-message-bubble="m4"]')
        const c3 = centreOf(third)
        fire('pointerdown', third, c3.x, c3.y)
        await sleep(600)
        await microtasks()
        const open3 = q(host, '[data-messages-sheet="m4"]')
        await sample(mc, 40, () => 0)
        const pin = centreOf(q(open3, '[data-menu-item="reaction:pin"]'))
        fire('pointermove', list, pin.x, pin.y)
        // WebKit dispatches a synthetic pointermove at its next frame (R1)
        if (
            !(await untilFrame(
                () => !!open3.querySelector('[data-highlighted]')
            ))
        )
            throw new Error('the third slide did not highlight')
        const away = backdropPoint(host)
        fire('pointermove', list, away.x, away.y)
        if (
            !(await untilFrame(
                () => !open3.querySelector('[data-highlighted]')
            ))
        )
            throw new Error('an item is highlighted outside every item')
        fire('pointerup', list, away.x, away.y)
        await microtasks()
        await sample(mc, 20, () => 0)
        if (
            !host.querySelector(
                '[data-messages-sheet="m4"]:not([data-exiting])'
            )
        )
            throw new Error('a lift outside every item dismissed the menu')
        expectState(
            chosen.join(', '),
            'action:copy',
            'choices after the outside lift'
        )
        const backdrop = q(open3, '.ani-msg-backdrop')
        Object.assign(backdrop, {
            setPointerCapture: () => undefined,
            releasePointerCapture: () => undefined,
            hasPointerCapture: () => false,
        })
        const tapEvent = (type: 'pointerdown' | 'pointerup') =>
            void backdrop.dispatchEvent(
                new PointerEvent(type, {
                    pointerId: 42,
                    pointerType: 'touch',
                    isPrimary: true,
                    button: 0,
                    buttons: type === 'pointerdown' ? 1 : 0,
                    clientX: away.x,
                    clientY: away.y,
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                })
            )
        tapEvent('pointerdown')
        await sleep(100)
        await sample(mc, 10, () => 0)
        if (
            !host.querySelector(
                '[data-messages-sheet="m4"]:not([data-exiting])'
            )
        )
            throw new Error('the backdrop dismissed the menu on the touch-down')
        tapEvent('pointerup')
        await microtasks()
        expectState(
            q(host, '[role="status"]').textContent,
            'Menu closed',
            'status after the backdrop tap'
        )
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the backdrop tap did not dismiss the menu')
        bed.unmount()
        await microtasks()
        expectState(inlineSelect(), '', 'list user-select after unmount')
        await macrotask()
        logs.restore()
        return `SYNTHETIC touch events (capture stubbed): press scale ${mid.toFixed(3)} at ~250 ms, hold opens the menu, slide Love to Copy by elementFromPoint, lift chooses Copy; selectstart cancelled only during the press; a pointercancel after the hold keeps the menu open and clears the highlight, Escape dismisses; a lift outside every item keeps the menu, a backdrop tap keeps it on the touch-down and dismisses on the lift; list user-select none while attached, restored at unmount; ${expectLogs('MessagesSynthetic', logs.logged)}`
    } finally {
        logs.restore()
        bed.dispose()
    }
}

/**
 * The Messages bed's second-finger policy (CP4-D06), documented in the bed's
 * doc comment: the FIRST finger owns the press. LongPress follows its first
 * pointer and ignores a second one (it neither fails nor restarts the hold and
 * its moves move nothing, G-4.3), so (1) a second finger landing during the
 * hold changes nothing: the menu still opens at 500 ms for the first finger's
 * bubble and the second finger's bubble is never pressed; (2) while the first
 * finger is still down on the open menu, a second finger's tap on the backdrop
 * does not dismiss it, and the first finger's slide and lift still choose; (3)
 * nothing is left behind: no `data-pressing`, scale 1, the list's user-select
 * lease intact, no second sheet.
 */
function expectClean(host: HTMLElement, label: string): void {
    if (host.querySelector('[data-pressing]'))
        throw new Error(`${label}: a bubble is still pressed`)
    for (const wrapper of host.querySelectorAll('[data-message-press]'))
        expectNear(
            drawnScale(wrapper),
            1,
            0.001,
            `${label}: ${wrapper.getAttribute('data-message-press')} scale`
        )
    const list = q(host, '.ani-msg-list')
    const lease =
        list.style.getPropertyValue('user-select') ||
        list.style.getPropertyValue('-webkit-user-select')
    expectState(lease, 'none', `${label}: the list's user-select lease`)
    if (host.querySelectorAll('[data-messages-sheet]').length > 1)
        throw new Error(`${label}: more than one sheet`)
}

/**
 * Messages with TWO fingers at once (Chromium, CDP multi-touch, CP4-D06):
 * run 1 lands a second finger on another bubble 200 ms into the hold; run 2
 * lands a second finger on the backdrop while the first slides on the open
 * menu. Sequential presses with new pointer ids are not this case: the fingers
 * overlap. See `expectClean` for the policy.
 */
export async function MessagesMultiTouch(): Promise<string> {
    const logs = captureLogs()
    const chosen: string[] = []
    const bed = mountMessages(chosen)
    try {
        await bed.ready()
        const { mc, host } = bed
        const item = (scope: ParentNode, id: string) =>
            q(scope, `[data-menu-item="${id}"]`)
        const rest = (id: string) =>
            centreOf(q(host, `[data-message-bubble="${id}"]`))

        // run 1: a second finger on another bubble, 200 ms into the hold
        const base = Date.now() / 1000
        const t0 = Date.now()
        const at = () => Date.now() - t0
        const f1 = { ...rest('m3'), id: 1 }
        const f2 = { ...rest('m5'), id: 2 }
        const watch5 = watchPressing(q(host, '[data-message-press="m5"]'))
        await window.aniTouch([{ type: 'start', points: [f1], t: 0 }], base)
        await sleep(200 - at())
        await window.aniTouch(
            [{ type: 'start', points: [f1, f2], t: at() }],
            base
        )
        await sample(mc, 6, () => 0)
        if (!q(host, '[data-message-press="m3"]').hasAttribute('data-pressing'))
            throw new Error('run 1: the first finger is no longer pressing')
        if (q(host, '[data-message-press="m5"]').hasAttribute('data-pressing'))
            throw new Error('run 1: the second finger pressed its bubble')
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('run 1: the menu opened before the hold elapsed')
        await sleep(600 - at())
        await microtasks()
        const sheet1 = q(host, '[data-messages-sheet="m3"]')
        await sample(mc, 40, () => 0)
        if (host.querySelectorAll('[data-messages-sheet]').length !== 1)
            throw new Error('run 1: not exactly one sheet')
        watch5.stop()
        if (watch5.seen.length > 0)
            throw new Error(
                `run 1: the second bubble was pressed (${watch5.seen})`
            )
        const slideTo = async (id: string, scope: ParentNode) => {
            await window.aniTouch(
                [
                    {
                        type: 'move',
                        points: [{ ...centreOf(item(scope, id)), id: 1 }, f2],
                        t: at(),
                    },
                ],
                base
            )
            if (
                !(await committed(() =>
                    item(scope, id).hasAttribute('data-highlighted')
                ))
            )
                throw new Error(
                    `the first finger's slide did not highlight ${id}`
                )
        }
        await slideTo('reaction:love', sheet1)
        await slideTo('action:copy', sheet1)
        // the first finger lifts on Copy while the second is still down
        await window.aniTouch(
            [
                {
                    type: 'end',
                    points: [
                        { ...centreOf(item(sheet1, 'action:copy')), id: 1 },
                    ],
                    t: at(),
                },
            ],
            base
        )
        await microtasks()
        expectState(chosen.join(', '), 'action:copy', 'run 1 choice')
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error(
                'run 1: the sheet is still mounted after the choice'
            )
        await window.aniTouch([{ type: 'end', points: [], t: at() }], base)
        await microtasks()
        await sample(mc, 20, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error(
                'run 1: the second finger lifting opened or kept a menu'
            )
        expectClean(host, 'run 1')

        // run 2: a second finger on the backdrop while the first slides
        const base2 = Date.now() / 1000
        const u0 = Date.now()
        const at2 = () => Date.now() - u0
        const g1 = { ...rest('m3'), id: 1 }
        await window.aniTouch([{ type: 'start', points: [g1], t: 0 }], base2)
        await sleep(600 - at2())
        await microtasks()
        const sheet2 = q(host, '[data-messages-sheet="m3"]')
        await sample(mc, 40, () => 0)
        const move1 = async (
            id: string,
            others: { id: number; x: number; y: number }[] = []
        ) => {
            await window.aniTouch(
                [
                    {
                        type: 'move',
                        points: [
                            { ...centreOf(item(sheet2, id)), id: 1 },
                            ...others,
                        ],
                        t: at2(),
                    },
                ],
                base2
            )
            if (
                !(await committed(() =>
                    item(sheet2, id).hasAttribute('data-highlighted')
                ))
            )
                throw new Error(`run 2: ${id} is not highlighted`)
        }
        await move1('reaction:love')
        const away = { ...backdropPoint(host), id: 2 }
        const loveAt = { ...centreOf(item(sheet2, 'reaction:love')), id: 1 }
        await window.aniTouch(
            [{ type: 'start', points: [loveAt, away], t: at2() }],
            base2
        )
        await sleep(100)
        await sample(mc, 6, () => 0)
        await window.aniTouch(
            [{ type: 'end', points: [away], t: at2() }],
            base2
        )
        await microtasks()
        await sample(mc, 20, () => 0)
        if (
            !host.querySelector(
                '[data-messages-sheet="m3"]:not([data-exiting])'
            )
        )
            throw new Error(
                "run 2: a second finger's backdrop tap dismissed the menu"
            )
        if (host.querySelectorAll('[data-messages-sheet]').length !== 1)
            throw new Error('run 2: a second finger opened another sheet')
        if (!item(sheet2, 'reaction:love').hasAttribute('data-highlighted'))
            throw new Error(
                "run 2: the second finger's tap cleared the first finger's highlight"
            )
        await move1('action:copy')
        await window.aniTouch(
            [
                {
                    type: 'end',
                    points: [
                        { ...centreOf(item(sheet2, 'action:copy')), id: 1 },
                    ],
                    t: at2(),
                },
            ],
            base2
        )
        await microtasks()
        expectState(
            chosen.join(', '),
            'action:copy, action:copy',
            'run 2 choice'
        )
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error(
                'run 2: the sheet is still mounted after the choice'
            )
        expectClean(host, 'run 2')
        bed.unmount()
        await microtasks()
        await macrotask()
        logs.restore()
        return `CDP multi-touch: a second finger on another bubble 200 ms into the hold changes nothing (the first finger's menu opens at 500 ms, the second bubble is never pressed), the first slides Love to Copy and lifts: Copy chosen with the second still down; run 2: a second finger tapping the backdrop mid-slide does not dismiss, highlight kept, no second sheet, the first finger's lift chooses Copy; both runs clean (no data-pressing, scale 1, user-select lease intact); ${expectLogs('MessagesMultiTouch', logs.logged)}`
    } finally {
        logs.restore()
        bed.dispose()
    }
}

/**
 * The same two-finger policy with SYNTHETIC overlapping `PointerEvent`s
 * (every engine; the WebKit supplement, since Playwright's WebKit cannot
 * multi-touch): pointer 41 is the first finger (primary), pointer 43 the
 * second (not primary), capture stubbed on the list and backdrop (the engine
 * knows neither pointer). Not real input.
 */
export async function MessagesMultiSynthetic(): Promise<string> {
    const logs = captureLogs()
    const chosen: string[] = []
    const bed = mountMessages(chosen)
    try {
        await bed.ready()
        const { mc, host } = bed
        const list = q(host, '.ani-msg-list')
        const stub = (element: Element) =>
            Object.assign(element, {
                setPointerCapture: () => undefined,
                releasePointerCapture: () => undefined,
                hasPointerCapture: () => false,
            })
        stub(list)
        const fire = (
            id: 41 | 43,
            type: 'pointerdown' | 'pointermove' | 'pointerup',
            at: Element,
            x: number,
            y: number
        ) =>
            void at.dispatchEvent(
                new PointerEvent(type, {
                    pointerId: id,
                    pointerType: 'touch',
                    isPrimary: id === 41,
                    button: 0,
                    buttons: type === 'pointerup' ? 0 : 1,
                    clientX: x,
                    clientY: y,
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                })
            )
        const bubble3 = centreOf(q(host, '[data-message-bubble="m3"]'))
        const bubble5 = centreOf(q(host, '[data-message-bubble="m5"]'))
        const watch5 = watchPressing(q(host, '[data-message-press="m5"]'))
        const t0 = Date.now()
        fire(
            41,
            'pointerdown',
            q(host, '[data-message-bubble="m3"]'),
            bubble3.x,
            bubble3.y
        )
        await sleep(200 - (Date.now() - t0))
        fire(
            43,
            'pointerdown',
            q(host, '[data-message-bubble="m5"]'),
            bubble5.x,
            bubble5.y
        )
        await microtasks()
        await sample(mc, 6, () => 0)
        if (!q(host, '[data-message-press="m3"]').hasAttribute('data-pressing'))
            throw new Error('the first finger is no longer pressing')
        if (q(host, '[data-message-press="m5"]').hasAttribute('data-pressing'))
            throw new Error('the second finger pressed its bubble')
        await sleep(600 - (Date.now() - t0))
        await microtasks()
        const sheet = q(host, '[data-messages-sheet="m3"]')
        await sample(mc, 40, () => 0)
        watch5.stop()
        if (watch5.seen.length > 0)
            throw new Error(`the second bubble was pressed (${watch5.seen})`)
        const item = (id: string) => q(sheet, `[data-menu-item="${id}"]`)
        const love = centreOf(item('reaction:love'))
        fire(41, 'pointermove', list, love.x, love.y)
        if (
            !(await committed(() =>
                item('reaction:love').hasAttribute('data-highlighted')
            ))
        )
            throw new Error('the first finger did not highlight Love')
        // the second finger taps the backdrop while the first is down
        const backdrop = q(sheet, '.ani-msg-backdrop')
        stub(backdrop)
        const away = backdropPoint(host)
        fire(43, 'pointerdown', backdrop, away.x, away.y)
        await sleep(80)
        fire(43, 'pointerup', backdrop, away.x, away.y)
        await microtasks()
        await sample(mc, 20, () => 0)
        if (
            !host.querySelector(
                '[data-messages-sheet="m3"]:not([data-exiting])'
            )
        )
            throw new Error(
                "the second finger's backdrop tap dismissed the menu"
            )
        if (!item('reaction:love').hasAttribute('data-highlighted'))
            throw new Error("the second finger's tap cleared the highlight")
        const copy = centreOf(item('action:copy'))
        fire(41, 'pointermove', list, copy.x, copy.y)
        await macrotask()
        fire(41, 'pointerup', list, copy.x, copy.y)
        await microtasks()
        expectState(chosen.join(', '), 'action:copy', 'choice')
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the sheet is still mounted after the choice')
        expectClean(host, 'synthetic two fingers')
        bed.unmount()
        await microtasks()
        await macrotask()
        logs.restore()
        return `SYNTHETIC overlapping pointers 41 (primary) and 43: the second finger 200 ms into the hold changes nothing, its tap on the backdrop mid-slide does not dismiss, the first finger's lift chooses Copy; clean (no data-pressing, scale 1, lease intact); ${expectLogs('MessagesMultiSynthetic', logs.logged)}`
    } finally {
        logs.restore()
        bed.dispose()
    }
}

export const pageOptions = {
    ...Object.fromEntries(
        Object.keys(BEDS).map((name) => [
            name,
            { viewport: { width: 1280, height: 900 } },
        ])
    ),
    MessagesTouch: { viewport: { width: 1280, height: 900 }, hasTouch: true },
    MessagesTap: { viewport: { width: 1280, height: 900 }, hasTouch: true },
    MessagesSynthetic: { viewport: { width: 1280, height: 900 } },
    MessagesMultiTouch: {
        viewport: { width: 1280, height: 900 },
        hasTouch: true,
    },
    MessagesMultiSynthetic: { viewport: { width: 1280, height: 900 } },
    // the pointer's predicates at the iPad and the phone width
    Pointer: { viewport: { width: 1180, height: 820 } },
    PointerPhone: { viewport: { width: 390, height: 844 } },
}
/** `MessagesTouch` dispatches through Chromium's DevTools protocol. */
export const chromiumOnly = ['MessagesTouch', 'MessagesMultiTouch']
/** The island row runs three real-clock equalizer scenarios (about 3.5 s of real time) on top of its frames. */
// the island's and the notifications' rows drive long ordered scenarios
export const caseTimeouts: Record<string, number> = {
    DynamicIsland: 30_000,
    Notifications: 30_000,
}
