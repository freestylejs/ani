// G4 beds under touch (P6 R2, R4): the Photos viewer and the Maps sheet as
// the lab renders them (StrictMode, the /ios route's CSS, a manual clock),
// driven by touch. Chromium runs real touch through the DevTools protocol
// (one or two fingers, `aniTouch`); WebKit runs SYNTHETIC pointer events
// (labelled in each result), and real taps (`aniTouchTap`) where a row needs
// only taps. Every row fails on any console warning or error.
//
// Photos (R2a pinch, R2b continuous dismiss):
// - PhotosPinch      two fingers spread while their focal moves: the photo
//                    point under the focal stays under it (1 px) at every
//                    step; released inside the limits, the scale stays.
// - PhotosSettle     over-pinched past MAX_ZOOM it settles to MAX_ZOOM;
//                    pinched below fit it settles to fit.
// - PhotosDoubleTap  real taps: a double tap zooms to DOUBLE_TAP_SCALE toward
//                    the tap (the pose the model computes, 1 px), and back;
//                    neither toggles the chrome; a single tap does.
// - PhotosDismiss    one finger: the slop never steps the photo and its
//                    centre then follows the finger 1:1 (within the held
//                    re-layout bound, 2 × HOLD_OFFSET_QUANTUM); a second
//                    finger joining and lifting moves nothing; the flick
//                    dismisses.
// - PhotosDismissPinch  a pinch during the dismiss drag scales the photo
//                    about the focal (2 × HOLD_OFFSET_QUANTUM); pinched larger, the flick
//                    returns it (mutation: pinch ignored in dismiss).
// - PhotosZoomPan    zoomed, a drag past the bound shows UIScrollView's band
//                    and returns to the bound; a flick coasts and stops; a
//                    finger landing on the coast stops it where it is drawn.
// - PhotosCloseZoomed  closing a zoomed photo flies it home from its fit.
// Maps (R4, the G-7.5 binding with detents, D-G50):
// - MapsListAtLarge  at large a drag scrolls the list: 0 `pointercancel`, the
//                    page does not scroll, the sheet does not move.
// - MapsHandoffDown  a slow down-drag across the list's top into the sheet:
//                    each step's output is at most the finger's step + 1 px,
//                    and the lift lands the sheet on a detent.
// - MapsFlickUp      from medium a long flick up raises the sheet to large
//                    and the list takes the rest, then coasts.
// - MapsSearchField  a drag that starts on the search field never moves the
//                    sheet.
// - MapsDragAgain    the lab's sheet (no landing observer) dragged by its
//                    grabber four times: each drag follows the finger (± 1 px)
//                    and lands; a touch on a landing in flight catches it
//                    where it is drawn (2 × HOLD_OFFSET_QUANTUM).
// Maps, overlapping fingers (D-G8; CP4-D06):
// - MapsJoinSheet    from medium a finger drags the sheet down; a second
//                    finger joins mid-drag (90 px right, 60 px up: the
//                    centroid steps 30 px), both move, it lifts, the first
//                    goes on: every step moves the sheet by the finger's step
//                    (± 1 px), nothing lands while a finger is down, and the
//                    last lift lands it once (one detent change, then still).
// - MapsJoinList     at large a finger scrolls the list; a second joins and
//                    lifts: the list follows each step (± 1 px), the sheet
//                    never moves nor lands, and the last lift ends it.
// App Store 04 (P7 N3, folded N3-J-001/003: the article under the finger):
// - StorePull        at the top, a pull's first move is a move (within the
//                    finger's 12 px, no jump), the article scales down as it is
//                    pulled; released still it springs back to rest.
// - StoreFlickDismiss  a flick down dismisses with the finger's velocity (the
//                    next frame is already smaller); the card shows again.
// - StoreCatchReturn  a touch on the article springing back holds it where it
//                    is drawn (± 1 px) and pulls it from there.
// - StoreCatchOpening  a touch on the opening article holds it where it is
//                    drawn; lifted, it goes on to open.
// - StoreCatchClosing  a touch on the closing article holds it (30 frames,
//                    the dialog stays); lifted without a drag the close goes on.
// - StoreCatchClosingBack  caught closing and pulled, it lands open again at
//                    rest and the selection is told.
// - StoreScrollThenPull  (CDP) a drag up scrolls the article (the sheet-list
//                    binding gives the drag to the list and writes its real
//                    scrollTop) with the frame at rest; a drag down runs the
//                    scroll to 0, then pulls; under trusted touch the browser
//                    fires 0 pointercancel.
// Mail (P7 N4, UIKit swipe actions on every row):
// - MailSwipeFollow  a slow drag left: 1:1 (± 0.5 px) after the slop, the
//                    reveal shared evenly by the three actions (± 1 px);
//                    lifted still past half it rests open; no focus ring.
// - MailSwipeFromActions  an open row dragged back from its Flag action
//                    follows 1:1 and closes; Flag is not activated.
// - MailSwipeFullTrash  past the arming point (60 % of the width, and 3/4 of
//                    an action past the open width) Trash covers the reveal; the
//                    flick carries the content off with its velocity, the
//                    row leaves and the next takes its place; Undo shows.
// - MailOneOpen      a touch on another row closes the open one.
// Notifications (P7 N2, the Lock Screen stack in its expanded list):
// - NotificationsSwipe  a slow drag left: no slop jump (the first drawn step
//                    is at most one finger step), then every step moves the
//                    card by the finger's step (± 0.5 px); lifted still past
//                    half the actions it rests on them; 0 `pointercancel`.
// - NotificationsFlick  a short fast flick: the card keeps the release
//                    velocity (it moves on after the lift), clears, and
//                    leaves the DOM; the card below closes up.
// - NotificationsScroll  a vertical drag on a card never moves it sideways;
//                    in Chromium the list scrolls natively.
// - NotificationsLiftDecides  (SYNTHETIC pointer events in every engine: a
//                    DevTools touchEnd carries no position) the lift is the
//                    only sample past, or back inside, the clear threshold,
//                    200 ms after the last move: the card is drawn at the
//                    lift, and the lift decides (cleared / kept at rest).
// N5 beds (Chromium CDP touch; WebKit synthetic pointer events, capture
// stubbed on the control; the taps are touchscreen.tap in every engine):
// - BrightnessTouchDrag  nothing inside the slop, no step at the begin, then
//                    1:1; held at the top with a rubber-band pull and stretch
//                    that springs back; a recatch without a jump; Escape
//                    mid-drag cancels to the accepted value.
// - ExposureTouchDrag  nothing inside the slop, no step at the begin, one
//                    step per 2 px of travel.
// - FolderTouchTap   a tap opens the modal folder, a tap outside closes it.
// - PointerTouchHides  a touch hides the pointer at once; the control acts.
import type { Clock } from '@freestylejs/ani-core'
import { physics } from '@freestylejs/ani-core/adapter'
import {
    createManualClock,
    type ManualClock,
} from '@freestylejs/ani-core/testing'
import {
    type PointerSample,
    recordSample,
    rubberBand,
    sampleVelocity,
} from '@freestylejs/ani-gesture'
import { createElement as h, type ReactNode, StrictMode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { HOLD_OFFSET_QUANTUM } from '../../../packages/layout/src/dom'
// @ts-expect-error -- bundle.ts loads `.css` as text; tsc has no declaration for it
import LAB_CSS from '../../../packages/web/src/app/ios/style.css'
import { IosAppFolder } from '../../../packages/web/src/components/ios/ios_app_folder'
import { IosAppStore } from '../../../packages/web/src/components/ios/ios_app_store'
import { IosExposureSlider } from '../../../packages/web/src/components/ios/ios_exposure_slider'
import { IosMailInbox } from '../../../packages/web/src/components/ios/ios_mail_inbox'
import { IosMapsSheet } from '../../../packages/web/src/components/ios/ios_maps_sheet'
import { IosNotificationsStack } from '../../../packages/web/src/components/ios/ios_notifications_stack'
import {
    IosPhotos,
    PHOTOS,
} from '../../../packages/web/src/components/ios/ios_photos'
import { IosPointer } from '../../../packages/web/src/components/ios/ios_pointer'
import { IosSlider } from '../../../packages/web/src/components/ios/ios_slider'
import {
    CLEAR_AT,
    STACK,
} from '../../../packages/web/src/components/ios/notifications/stack_geometry'
import {
    clampPose,
    DOUBLE_TAP_SCALE,
    IDENTITY,
    MAX_ZOOM,
    panRange,
    type ZoomGeometry,
    zoomAbout,
} from '../../../packages/web/src/components/ios/photo_gesture'
import { STORE_ITEMS } from '../../../packages/web/src/components/ios/store_shared'
import { nextFrame } from './assert'
import { macrotask, microtasks } from './layout_frames'
import { articleDrawn } from './store_frames'
import {
    cdpTouch,
    type Driver,
    type Point,
    syntheticTouch,
    type TouchPoint,
} from './touch_drivers'

const VIEW = { hasTouch: true, viewport: { width: 600, height: 1000 } }
export const pageOptions = {
    PhotosPinch: VIEW,
    PhotosSettle: VIEW,
    PhotosDoubleTap: VIEW,
    PhotosDismiss: VIEW,
    PhotosDismissPinch: VIEW,
    PhotosZoomPan: VIEW,
    PhotosCloseZoomed: VIEW,
    MapsListAtLarge: VIEW,
    MapsHandoffDown: VIEW,
    MapsFlickUp: VIEW,
    MapsSearchField: VIEW,
    MapsDragAgain: VIEW,
    MapsJoinSheet: VIEW,
    MapsJoinList: VIEW,
    StorePull: VIEW,
    StoreFlickDismiss: VIEW,
    StoreCatchReturn: VIEW,
    StoreCatchOpening: VIEW,
    StoreSlowPhoto: VIEW,
    // a short view: the article is taller than it, so it scrolls
    StoreCatchClosing: VIEW,
    StoreCatchClosingBack: VIEW,
    StoreScrollThenPull: {
        hasTouch: true,
        viewport: { width: 600, height: 480 },
    },
    MailSwipeFollow: VIEW,
    MailSwipeFromActions: VIEW,
    MailSwipeFullTrash: VIEW,
    MailOneOpen: VIEW,
    NotificationsSwipe: VIEW,
    NotificationsFlick: VIEW,
    NotificationsScroll: VIEW,
    NotificationsLiftDecides: VIEW,
    BrightnessTouchDrag: VIEW,
    ExposureTouchDrag: VIEW,
    FolderTouchTap: VIEW,
    PointerTouchHides: VIEW,
}
export const knownFailures: Record<string, string> = {}
const NO_NATIVE_PAN =
    "Playwright's WebKit has no trusted touch drag (touchscreen.tap only): this row's 0-pointercancel observation needs the browser's own touch delivery, which synthetic events cannot stand in for"
/**
 * The article's hold, pull and catches are the sheet-list binding's
 * JavaScript (an axis-free Pan under `touch-action:none`, its allocation,
 * its own `scrollTop` writes), so WebKit runs them on synthetic pointer
 * events (captured on the dialog, the Pan's element). StoreScrollThenPull
 * adds what only a trusted touch shows: that the browser delivers the whole
 * scroll-then-pull drag to the page and never fires a pointercancel of its
 * own. That observation, not the allocation, is what WebKit cannot run here.
 */
export const engineSkips = {
    StoreScrollThenPull: { webkit: NO_NATIVE_PAN, firefox: NO_NATIVE_PAN },
}

const chromium = /Chrome\//.test(navigator.userAgent)
/**
 * A dismissing photo changes its real CSS size every move under the layout
 * drive's hold, and a held re-layout draws the origin within
 * `HOLD_OFFSET_QUANTUM` (1 CSS px per axis, not accumulating; layout ARCH
 * §5.10). A row comparing two drawn positions allows twice that.
 */
const HELD = HOLD_OFFSET_QUANTUM
const FRAME_MS = 16

/* ─────────────────────────────── harness ─────────────────────────────── */

function image(width: number, height: number, fill: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`
    return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
const PHOTO_SET = PHOTOS.map((photo, i) => ({
    ...photo,
    src: image(photo.width, photo.height, i % 2 ? '#5b8def' : '#f29d4b'),
}))

interface Box {
    readonly x: number
    readonly y: number
    readonly w: number
    readonly h: number
}
function rect(element: Element): Box {
    const r = element.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height }
}
const centre = (box: Box): Point => ({
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
})
function q<T extends Element = HTMLElement>(
    parent: ParentNode,
    selector: string
): T {
    const found = parent.querySelector<T>(selector)
    if (!found) throw new Error(`missing ${selector}`)
    return found
}
function near(
    actual: number,
    expected: number,
    tolerance: number,
    label: string
) {
    if (!(Math.abs(actual - expected) <= tolerance))
        throw new Error(
            `${label}: ${actual.toFixed(3)} vs ${expected.toFixed(3)} (±${tolerance})`
        )
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A DOM input, then its microtasks and one macrotask (as `ios_beds` acts). */
async function act(input: () => void): Promise<void> {
    input()
    await microtasks()
    await macrotask()
}

async function frame(mc: ManualClock): Promise<void> {
    mc.frame(FRAME_MS)
    await microtasks()
    await macrotask()
}
async function frames(mc: ManualClock, count: number): Promise<void> {
    for (let i = 0; i < count; i++) await frame(mc)
}

interface Scene {
    readonly mc: ManualClock
    readonly scene: HTMLElement
    /** Unmounts and fails on any console warning or error. */
    finish(result: string): Promise<string>
}

/** The bed in the lab's isolated stage, as `ios_beds` renders it. */
async function mount(
    id: string,
    render: (clock: Clock) => ReactNode
): Promise<Scene> {
    if (!document.querySelector('style[data-ios-lab-css]')) {
        const style = document.createElement('style')
        style.setAttribute('data-ios-lab-css', '')
        style.textContent = LAB_CSS as string
        document.head.append(style)
        document.body.style.margin = '0'
    }
    const logged: string[] = []
    const { warn, error } = console
    const text = (args: unknown[]) => args.map(String).join(' ')
    console.warn = (...args: unknown[]) => void logged.push(text(args))
    console.error = (...args: unknown[]) => void logged.push(text(args))
    const mc = createManualClock()
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:0;top:0'
    document.body.append(host)
    const root = createRoot(host)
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
                        { className: 'ios-lab-scene', 'data-ios-scene': id },
                        render(mc.clock)
                    )
                )
            )
        )
    )
    await microtasks()
    await frames(mc, 30)
    let done = false
    const restore = () => {
        if (done) return
        done = true
        flushSync(() => root.unmount())
        host.remove()
        console.warn = warn
        console.error = error
    }
    return {
        mc,
        scene: q(host, `[data-ios-scene="${id}"]`),
        async finish(result) {
            restore()
            await microtasks()
            await macrotask()
            if (logged.length > 0)
                throw new Error(`console: ${logged.join(' | ')}`)
            return result
        },
    }
}

/** Runs `body` on a mounted bed; any failure still unmounts it. */
async function withBed(
    id: string,
    render: (clock: Clock) => ReactNode,
    body: (bed: Scene) => Promise<string>
): Promise<string> {
    const bed = await mount(id, render)
    try {
        return await bed.finish(await body(bed))
    } catch (cause) {
        await bed.finish('').catch(() => undefined)
        throw cause
    }
}

const driverOn = (element: HTMLElement): Driver =>
    chromium ? cdpTouch : syntheticTouch(element)

/**
 * Moves through `path` and lifts every finger in one sequence, `stepMs`
 * apart: the lift comes right after the last move, as a flick ends (driven
 * step by step, the lift would trail by a round trip and carry no velocity).
 */
async function flick(
    driver: Driver,
    path: readonly (readonly TouchPoint[])[],
    stepMs = 8
): Promise<void> {
    await driver.gesture(
        [
            ...path.map((points) => ({ type: 'move' as const, points })),
            { type: 'end' as const, points: [] },
        ],
        stepMs
    )
}

/** One step at a time, so the case can read the page between steps. */
async function step(
    driver: Driver,
    type: 'start' | 'move' | 'end',
    points: readonly TouchPoint[]
): Promise<void> {
    await driver.gesture([{ type, points }], 0)
}

/* ─────────────────────────────── Photos ─────────────────────────────── */

interface Viewer {
    readonly bed: Scene
    readonly stage: HTMLElement
    readonly crop: HTMLElement
    readonly bitmap: HTMLElement
    /** The photo's box at fit (client px). */
    readonly fit: Box
    readonly geometry: ZoomGeometry
    readonly driver: Driver
    /** The zoom drawn now, from the bitmap's box. */
    zoom(): { scale: number; x: number; y: number }
    chrome(): number
}

async function openViewer(bed: Scene): Promise<Viewer> {
    await act(() =>
        q<HTMLButtonElement>(bed.scene, '[data-photo-thumb]').click()
    )
    await frames(bed.mc, 60)
    const stage = q(bed.scene, '[data-photo-stage]')
    const crop = q(bed.scene, '[data-photo-crop]')
    const bitmap = q(crop, 'img')
    const fit = rect(crop)
    const view = rect(stage)
    return {
        bed,
        stage,
        crop,
        bitmap,
        fit,
        geometry: {
            left: fit.x - view.x,
            top: fit.y - view.y,
            width: fit.w,
            height: fit.h,
            viewWidth: view.w,
            viewHeight: view.h,
        },
        driver: driverOn(stage),
        zoom() {
            const b = rect(bitmap)
            return { scale: b.w / fit.w, x: b.x - fit.x, y: b.y - fit.y }
        },
        chrome: () =>
            Number(
                getComputedStyle(q(bed.scene, '.ani-ios-photos-chrome-inner'))
                    .opacity
            ),
    }
}

const photos = (clock: Clock) => h(IosPhotos, { clock, photos: PHOTO_SET })

/** The content point (fit px) drawn under a client point. */
function under(v: Viewer, point: Point): Point {
    const z = v.zoom()
    return {
        x: (point.x - v.fit.x - z.x) / z.scale,
        y: (point.y - v.fit.y - z.y) / z.scale,
    }
}

/** Two fingers about `focal`, `half` px each side horizontally. */
function pair(focal: Point, half: number): TouchPoint[] {
    return [
        { id: 1, x: focal.x - half, y: focal.y },
        { id: 2, x: focal.x + half, y: focal.y },
    ]
}

async function pinch(
    v: Viewer,
    from: Point,
    halves: readonly number[],
    drift: Point,
    read?: (focal: Point) => void
): Promise<void> {
    await step(v.driver, 'start', pair(from, halves[0]!))
    for (let i = 1; i < halves.length; i++) {
        const focal = { x: from.x + drift.x * i, y: from.y + drift.y * i }
        await step(v.driver, 'move', pair(focal, halves[i]!))
        read?.(focal)
    }
    await step(v.driver, 'end', [])
}

/** A real double tap (every engine), its taps back to back. */
async function doubleTap(at: Point): Promise<void> {
    await window.aniTouchTap(at.x, at.y)
    await window.aniTouchTap(at.x, at.y)
}

export const PhotosPinch = () =>
    withBed('photos', photos, async (bed) => {
        const v = await openViewer(bed)
        const from = {
            x: v.fit.x + v.fit.w * 0.35,
            y: v.fit.y + v.fit.h * 0.55,
        }
        const halves = Array.from({ length: 15 }, (_, i) => 40 + 9 * i)
        let held: Point | null = null
        let worst = 0
        await pinch(v, from, halves, { x: 3, y: 2 }, (focal) => {
            const point = under(v, focal)
            if (v.zoom().scale <= 1.0001) return
            held ??= point
            const scale = v.zoom().scale
            worst = Math.max(
                worst,
                Math.hypot(point.x - held.x, point.y - held.y) * scale
            )
        })
        const lifted = v.zoom()
        if (!(lifted.scale > 2)) throw new Error(`scale ${lifted.scale}`)
        if (worst > 1) throw new Error(`focal drift ${worst.toFixed(3)} px`)
        await frames(bed.mc, 90)
        near(v.zoom().scale, lifted.scale, 1e-3, 'scale after the lift')
        return `${v.driver.label}: ×${lifted.scale.toFixed(2)}, focal drift ≤ ${worst.toFixed(3)} px`
    })

export const PhotosSettle = () =>
    withBed('photos', photos, async (bed) => {
        const v = await openViewer(bed)
        const c = centre(v.fit)
        // ×7 asked: the band shows less, the lift settles to MAX_ZOOM
        await pinch(
            v,
            c,
            Array.from({ length: 13 }, (_, i) => 20 + 10 * i),
            {
                x: 0,
                y: 0,
            }
        )
        const over = v.zoom().scale
        if (!(over > MAX_ZOOM)) throw new Error(`over-pinch ×${over}`)
        await frames(bed.mc, 120)
        near(v.zoom().scale, MAX_ZOOM, 0.01, 'settled scale')
        // back to fit with the keyboard's 0, then pinched in below fit
        await act(() =>
            q(bed.scene, '[data-photo-viewer]').dispatchEvent(
                new KeyboardEvent('keydown', { key: '0', bubbles: true })
            )
        )
        await frames(bed.mc, 120)
        near(v.zoom().scale, 1, 1e-3, 'fit')
        await pinch(
            v,
            c,
            Array.from({ length: 11 }, (_, i) => 150 - 10 * i),
            {
                x: 0,
                y: 0,
            }
        )
        const under1 = v.zoom().scale
        if (!(under1 < 1)) throw new Error(`under-pinch ×${under1}`)
        await frames(bed.mc, 120)
        const fit = v.zoom()
        near(fit.scale, 1, 1e-3, 'settled to fit')
        near(fit.x, 0, 0.5, 'fit x')
        near(fit.y, 0, 0.5, 'fit y')
        return `${v.driver.label}: ×${over.toFixed(2)} → ${MAX_ZOOM}; ×${under1.toFixed(2)} → 1`
    })

export const PhotosDoubleTap = () =>
    withBed('photos', photos, async (bed) => {
        const v = await openViewer(bed)
        // a whole-pixel point: an engine's tap lands on one
        const at = {
            x: Math.round(v.fit.x + v.fit.w * 0.3),
            y: Math.round(v.fit.y + v.fit.h * 0.5),
        }
        await doubleTap(at)
        await frames(bed.mc, 120)
        const expected = clampPose(
            v.geometry,
            zoomAbout(
                IDENTITY,
                { x: at.x - v.fit.x, y: at.y - v.fit.y },
                DOUBLE_TAP_SCALE
            )
        )
        const z = v.zoom()
        near(z.scale, DOUBLE_TAP_SCALE, 0.01, 'double-tap scale')
        near(z.x, expected.x, 1, 'double-tap x')
        near(z.y, expected.y, 1, 'double-tap y')
        if (!v.crop.hasAttribute('data-zoomed'))
            throw new Error('the zoomed photo is still clipped')
        await wait(400)
        await frames(bed.mc, 60)
        near(v.chrome(), 1, 0.01, 'chrome after a double tap')
        await doubleTap(at)
        await frames(bed.mc, 120)
        near(v.zoom().scale, 1, 1e-3, 'back to fit')
        await wait(400)
        await frames(bed.mc, 60)
        near(v.chrome(), 1, 0.01, 'chrome after the second double tap')
        await window.aniTouchTap(at.x, at.y)
        await wait(400)
        await frames(bed.mc, 60)
        near(v.chrome(), 0, 0.01, 'chrome after a single tap')
        return `real taps: ×${z.scale.toFixed(2)} at the model's pose (1 px), back to fit; the chrome toggles on a single tap only`
    })

export const PhotosDismiss = () =>
    withBed('photos', photos, async (bed) => {
        const v = await openViewer(bed)
        const press = centre(v.fit)
        const drawn = () => centre(rect(v.crop))
        const finger: TouchPoint = { id: 1, ...press }
        await step(v.driver, 'start', [finger])
        // inside the 4 px slop, then past it: the photo has not stepped
        await step(v.driver, 'move', [{ id: 1, x: press.x, y: press.y + 3 }])
        await step(v.driver, 'move', [{ id: 1, x: press.x, y: press.y + 9 }])
        await frame(bed.mc)
        const began = drawn()
        near(began.y, press.y, HELD, 'centre at the Pan began')
        let y = press.y + 9
        let worst = 0
        for (let i = 0; i < 6; i++) {
            y += 10
            await step(v.driver, 'move', [{ id: 1, x: press.x, y }])
            await frame(bed.mc)
            worst = Math.max(
                worst,
                Math.abs(drawn().y - began.y - (y - press.y - 9))
            )
        }
        // a second finger joins 90 px right; both move 10; it lifts; 10 more
        const before = drawn().y
        await step(v.driver, 'start', [
            { id: 1, x: press.x, y },
            { id: 2, x: press.x + 90, y },
        ])
        y += 10
        await step(v.driver, 'move', [
            { id: 1, x: press.x, y },
            { id: 2, x: press.x + 90, y },
        ])
        await step(v.driver, 'end', [{ id: 2, x: press.x + 90, y }])
        y += 10
        await step(v.driver, 'move', [{ id: 1, x: press.x, y }])
        await frame(bed.mc)
        near(drawn().y - before, 20, 2 * HELD, 'join and lift')
        near(drawn().x, press.x, HELD, 'join and lift across')
        await flick(
            v.driver,
            [1, 2, 3].map((i) => [{ id: 1, x: press.x, y: y + 14 * i }])
        )
        await frames(bed.mc, 120)
        if (bed.scene.querySelector('[data-photo-viewer]'))
            throw new Error('the flick did not dismiss the photo')
        if (worst > 2 * HELD)
            throw new Error(`1:1 step error ${worst.toFixed(3)} px`)
        return `${v.driver.label}: no slop step, 1:1 within ${worst.toFixed(3)} px, join/lift moved nothing, dismissed`
    })

export const PhotosDismissPinch = () =>
    withBed('photos', photos, async (bed) => {
        const v = await openViewer(bed)
        const press = centre(v.fit)
        let y = press.y
        await step(v.driver, 'start', [{ id: 1, ...press }])
        for (let i = 0; i < 6; i++) {
            y += 10
            await step(v.driver, 'move', [{ id: 1, x: press.x, y }])
        }
        await step(v.driver, 'start', [
            { id: 1, x: press.x, y },
            { id: 2, x: press.x + 80, y },
        ])
        const fraction = (focal: Point) => {
            const box = rect(v.crop)
            return {
                x: (focal.x - box.x) / box.w,
                y: (focal.y - box.y) / box.h,
                w: box.w,
                h: box.h,
            }
        }
        let held: { x: number; y: number } | null = null
        let worst = 0
        let widest = 0
        for (let i = 1; i <= 8; i++) {
            const a = { id: 1, x: press.x - 6 * i, y }
            const b = { id: 2, x: press.x + 80 + 6 * i, y }
            await step(v.driver, 'move', [a, b])
            await frame(bed.mc)
            const now = fraction({ x: (a.x + b.x) / 2, y })
            widest = Math.max(widest, now.w)
            if (i < 2) continue
            held ??= now
            worst = Math.max(
                worst,
                Math.abs(now.x - held.x) * now.w,
                Math.abs(now.y - held.y) * now.h
            )
        }
        if (!(widest > v.fit.w * 1.1))
            throw new Error(
                `the pinch did not scale the photo: ${widest} vs ${v.fit.w}`
            )
        if (worst > 2 * HELD)
            throw new Error(`focal drift ${worst.toFixed(3)} px`)
        // a flick down, pinched larger: the photo returns
        await step(v.driver, 'end', [{ id: 2, x: press.x + 128, y }])
        await flick(
            v.driver,
            [1, 2, 3].map((i) => [{ id: 1, x: press.x - 48, y: y + 20 * i }])
        )
        await frames(bed.mc, 120)
        q(bed.scene, '[data-photo-viewer]')
        near(rect(v.crop).w, v.fit.w, 0.5, 'returned width')
        return `${v.driver.label}: pinched to ${(widest / v.fit.w).toFixed(2)}× the fit, focal drift ≤ ${worst.toFixed(3)} px, returned`
    })

export const PhotosZoomPan = () =>
    withBed('photos', photos, async (bed) => {
        const v = await openViewer(bed)
        const at = centre(v.fit)
        await doubleTap(at)
        await frames(bed.mc, 120)
        await wait(400)
        const start = v.zoom()
        near(start.scale, DOUBLE_TAP_SCALE, 0.01, 'zoomed')
        const range = panRange(
            start.scale,
            v.geometry.width,
            v.geometry.left,
            v.geometry.viewWidth
        )
        // right by 4 + 300 px: past the left bound, the band shows
        let x = at.x
        await step(v.driver, 'start', [{ id: 1, x, y: at.y }])
        x += 4
        await step(v.driver, 'move', [{ id: 1, x, y: at.y }])
        for (let i = 0; i < 15; i++) {
            x += 20
            await step(v.driver, 'move', [{ id: 1, x, y: at.y }])
        }
        const raw = start.x + 300
        const over = raw - range.max
        if (!(over > 0)) throw new Error(`no overshoot: ${raw} vs ${range.max}`)
        near(
            v.zoom().x,
            range.max + 0.55 * rubberBand(over, v.geometry.viewWidth / 0.55),
            1,
            'band'
        )
        await wait(150)
        await step(v.driver, 'end', [])
        await frames(bed.mc, 120)
        near(v.zoom().x, range.max, 0.5, 'bounced to the bound')
        // a flick left coasts on, then rests
        x = at.x
        await step(v.driver, 'start', [{ id: 1, x, y: at.y }])
        await flick(
            v.driver,
            [1, 2, 3, 4, 5, 6].map((i) => [{ id: 1, x: x - 12 * i, y: at.y }])
        )
        const lifted = v.zoom().x
        await frames(bed.mc, 4)
        const coasting = v.zoom().x
        if (!(coasting < lifted - 1))
            throw new Error(`no momentum: ${lifted} → ${coasting}`)
        // a finger lands: it stops where it is drawn
        await step(v.driver, 'start', [{ id: 1, ...at }])
        const caught = v.zoom().x
        await frames(bed.mc, 10)
        near(v.zoom().x, caught, 0.01, 'caught')
        await step(v.driver, 'end', [])
        await frames(bed.mc, 120)
        return `${v.driver.label}: band to ${(over).toFixed(1)} px past the bound, bounce back, coast ${(lifted - coasting).toFixed(1)} px in 4 frames, caught`
    })

export const PhotosCloseZoomed = () =>
    withBed('photos', photos, async (bed) => {
        const v = await openViewer(bed)
        await doubleTap(centre(v.fit))
        await frames(bed.mc, 120)
        near(v.zoom().scale, DOUBLE_TAP_SCALE, 0.01, 'zoomed')
        const id = q(bed.scene, '[data-photo-viewer]').dataset.photoViewer!
        await act(() =>
            q<HTMLButtonElement>(
                bed.scene,
                '[aria-label="Back to Recents"]'
            ).click()
        )
        if (v.bitmap.style.transform.includes('scale(2'))
            throw new Error(`closing while zoomed: ${v.bitmap.style.transform}`)
        await frames(bed.mc, 150)
        if (bed.scene.querySelector('[data-photo-viewer]'))
            throw new Error('the viewer is still mounted')
        const thumb = q(bed.scene, `[data-photo-thumb="${id}"]`)
        const cell = rect(thumb.parentElement!)
        const home = rect(thumb)
        near(home.x, cell.x, 0.5, 'thumb x')
        near(home.w, cell.w, 0.5, 'thumb width')
        return 'real taps: closed from ×2.5, the photo landed in its cell'
    })

/* ──────────────────────────────── Maps ──────────────────────────────── */

interface Sheet {
    readonly bed: Scene
    readonly sheet: HTMLElement
    readonly body: HTMLElement
    readonly driver: Driver
    top(): number
}

async function openMaps(bed: Scene): Promise<Sheet> {
    const sheet = q(bed.scene, 'section[data-detent]')
    return {
        bed,
        sheet,
        body: q(sheet, '[data-sheet-body]'),
        driver: driverOn(sheet),
        top: () => rect(sheet).y,
    }
}

const maps =
    (defaultDetent: 'medium' | 'large') =>
    (clock: Clock): ReactNode =>
        h(IosMapsSheet, { clock, defaultDetent })

/** Counts `pointercancel` anywhere, and reads the page's scroll position. */
function watchPage() {
    let cancels = 0
    const count = () => void cancels++
    window.addEventListener('pointercancel', count, true)
    const page = document.scrollingElement ?? document.documentElement
    const scroll = page.scrollTop
    return {
        get cancels() {
            return cancels
        },
        scrolled: () => page.scrollTop - scroll,
        stop: () => window.removeEventListener('pointercancel', count, true),
    }
}

export const MapsListAtLarge = () =>
    withBed('maps', maps('large'), async (bed) => {
        const s = await openMaps(bed)
        const page = watchPage()
        const top = s.top()
        const list = rect(s.body)
        const x = list.x + list.w / 2
        let y = list.y + list.h - 40
        await step(s.driver, 'start', [{ id: 1, x, y }])
        for (let i = 0; i < 15; i++) {
            y -= 20
            await step(s.driver, 'move', [{ id: 1, x, y }])
            await frame(bed.mc)
        }
        const scrolled = s.body.scrollTop
        await wait(150)
        await step(s.driver, 'end', [])
        await frames(bed.mc, 30)
        page.stop()
        if (!(scrolled > 250))
            throw new Error(`the list scrolled ${scrolled} px`)
        near(s.top(), top, 0.5, 'sheet top')
        if (page.cancels !== 0) throw new Error(`${page.cancels} pointercancel`)
        near(page.scrolled(), 0, 0, 'page scroll')
        if (s.sheet.dataset.detent !== 'large')
            throw new Error(`detent ${s.sheet.dataset.detent}`)
        return `${s.driver.label}: list +${scrolled.toFixed(0)} px, sheet still, 0 pointercancel, page still`
    })

export const MapsHandoffDown = () =>
    withBed('maps', maps('large'), async (bed) => {
        const s = await openMaps(bed)
        s.body.scrollTop = 100
        await nextFrame()
        await frames(bed.mc, 2)
        const list = rect(s.body)
        const x = list.x + list.w / 2
        let y = list.y + 120
        const output = () => s.top() - s.body.scrollTop
        await step(s.driver, 'start', [{ id: 1, x, y }])
        await frame(bed.mc)
        let last = output()
        let worst = 0
        for (let i = 0; i < 60; i++) {
            y += 5
            await step(s.driver, 'move', [{ id: 1, x, y }])
            await frame(bed.mc)
            const now = output()
            worst = Math.max(worst, Math.abs(now - last) - 5)
            last = now
        }
        if (s.body.scrollTop !== 0)
            throw new Error(`the list stopped at ${s.body.scrollTop}`)
        const dragged = s.top()
        await wait(150)
        await step(s.driver, 'end', [])
        await frames(bed.mc, 90)
        if (worst > 1)
            throw new Error(
                `a step exceeded the finger by ${worst.toFixed(2)} px`
            )
        const detent = s.sheet.dataset.detent
        if (detent === 'large' && dragged - 56 < 100)
            throw new Error('the sheet did not move down')
        return `${s.driver.label}: list 100 → 0 then the sheet; each step ≤ finger + ${Math.max(0, worst).toFixed(2)} px; landed ${detent}`
    })

export const MapsFlickUp = () =>
    withBed('maps', maps('medium'), async (bed) => {
        const s = await openMaps(bed)
        const list = rect(s.body)
        const x = list.x + list.w / 2
        const y = list.y + 200
        const max = s.body.scrollHeight - s.body.clientHeight
        await step(s.driver, 'start', [{ id: 1, x, y }])
        // 400 px fast (the sheet to large, the list the rest), then 32 px at
        // 400 px/s: a coast of about 200 px that stays inside the list's range
        const fast = Array.from({ length: 16 }, (_, i) => y - 25 * (i + 1))
        const slow = Array.from({ length: 8 }, (_, i) => y - 400 - 4 * (i + 1))
        await flick(
            s.driver,
            [...fast, ...slow].map((at) => [{ id: 1, x, y: at }]),
            10
        )
        const lifted = s.body.scrollTop
        for (let i = 0; i < 10; i++) await nextFrame()
        const coasted = s.body.scrollTop
        await frames(bed.mc, 90)
        if (s.sheet.dataset.detent !== 'large')
            throw new Error(`detent ${s.sheet.dataset.detent}`)
        if (!(lifted > 30)) throw new Error(`the list took ${lifted} px`)
        if (!(coasted > lifted && coasted < max))
            throw new Error(
                `no coast inside [0, ${max}]: ${lifted} → ${coasted}`
            )
        return `${s.driver.label}: medium → large, the list took ${lifted.toFixed(0)} px and coasted to ${coasted.toFixed(0)}`
    })

export const MapsSearchField = () =>
    withBed('maps', maps('medium'), async (bed) => {
        const s = await openMaps(bed)
        const page = watchPage()
        const field = rect(q(s.sheet, '[data-sheet-search]'))
        const top = s.top()
        const at = centre(field)
        let y = at.y
        await step(s.driver, 'start', [{ id: 1, x: at.x, y }])
        for (let i = 0; i < 10; i++) {
            y += 15
            await step(s.driver, 'move', [{ id: 1, x: at.x, y }])
            await frame(bed.mc)
        }
        await step(s.driver, 'end', [])
        await frames(bed.mc, 60)
        page.stop()
        near(s.top(), top, 0.5, 'sheet top')
        if (s.sheet.dataset.detent !== 'medium')
            throw new Error(`detent ${s.sheet.dataset.detent}`)
        return `${s.driver.label}: 150 px on the search field, the sheet stayed`
    })

/**
 * Drags the sheet by its grabber: past the slop, then `count` steps of `dy`
 * a frame apart, then (unless `lift` is false) a still lift. Returns the
 * worst difference between a step of the drawn top and the finger's step,
 * and the top drawn before the touch and at the slop step.
 */
async function dragGrabber(
    s: Sheet,
    dy: number,
    count: number,
    lift = true
): Promise<{ worst: number; before: number; caught: number }> {
    const at = centre(rect(q(s.sheet, '[data-sheet-grabber]')))
    let y = at.y
    const before = s.top()
    await step(s.driver, 'start', [{ id: 1, x: at.x, y }])
    y += Math.sign(dy) * 8
    await step(s.driver, 'move', [{ id: 1, x: at.x, y }])
    await frame(s.bed.mc)
    const caught = s.top()
    let last = caught
    let worst = 0
    for (let i = 0; i < count; i++) {
        y += dy
        await step(s.driver, 'move', [{ id: 1, x: at.x, y }])
        await frame(s.bed.mc)
        const now = s.top()
        worst = Math.max(worst, Math.abs(now - last - dy))
        last = now
    }
    if (lift) {
        await wait(150)
        await step(s.driver, 'end', [])
    }
    return { worst, before, caught }
}

export const MapsDragAgain = () =>
    withBed('maps', maps('medium'), async (bed) => {
        const s = await openMaps(bed)
        const detents: string[] = []
        // the bed as the lab renders it: nobody observes the landings, so
        // each release must still end its hold for the next touch
        const down = await dragGrabber(s, 15, 10)
        await frames(bed.mc, 90)
        detents.push(s.sheet.dataset.detent ?? '')
        const up = await dragGrabber(s, -25, 10)
        await frames(bed.mc, 90)
        detents.push(s.sheet.dataset.detent ?? '')
        // a touch on a landing in flight catches the sheet where it is drawn
        await dragGrabber(s, 15, 6)
        await frames(bed.mc, 4)
        const moving = s.top()
        await frame(bed.mc)
        if (Math.abs(s.top() - moving) < 1)
            throw new Error('the landing was not in flight')
        const catching = await dragGrabber(s, -10, 6)
        await frames(bed.mc, 90)
        detents.push(s.sheet.dataset.detent ?? '')
        if (detents[0] !== 'collapsed' || detents[1] === 'collapsed')
            throw new Error(`detents: [${detents.join(', ')}]`)
        for (const [name, d] of [
            ['down', down],
            ['up', up],
            ['catch', catching],
        ] as const) {
            if (d.worst > 1)
                throw new Error(
                    `${name}: a step differed from the finger by ${d.worst.toFixed(2)} px`
                )
        }
        if (Math.abs(catching.caught - catching.before) > 2 * HELD)
            throw new Error(
                `the catch jumped ${(catching.caught - catching.before).toFixed(2)} px`
            )
        return `${s.driver.label}: four drags in a row, each within ${Math.max(down.worst, up.worst, catching.worst).toFixed(2)} px of the finger; detents [${detents.join(', ')}]; a landing in flight caught within ${Math.abs(catching.caught - catching.before).toFixed(2)} px`
    })

/* ────────────────────── Maps, overlapping fingers ────────────────────── */

/** The sheet bed, reporting every detent it lands on into `landed`. */
const mapsReporting =
    (defaultDetent: 'medium' | 'large', landed: string[]) =>
    (clock: Clock): ReactNode =>
        h(IosMapsSheet, {
            clock,
            defaultDetent,
            onDetentChange: (detent: string) => void landed.push(detent),
        })

/**
 * One finger, a second joining and lifting mid-drag, then the first alone:
 * every step moves `output` by the finger's step (`sign` maps the finger's
 * y to the output's direction), the join and the lift move nothing, and
 * while the first finger is still down after the lift nothing lands.
 */
async function joinAndLift(
    s: Sheet,
    output: () => number,
    sign: 1 | -1,
    landed: readonly string[],
    start: Point,
    dy: number
): Promise<{ worst: number; travelled: number }> {
    const { x } = start
    // 90 px right and 60 px up: the centroid steps 30 px in y at the join and
    // back at the lift, which the Pan's re-anchoring (G-2.5) must absorb
    const second = (y: number): TouchPoint => ({ id: 2, x: x + 90, y: y - 60 })
    let y = start.y
    let worst = 0
    let last = 0
    const settled = async (expected: number) => {
        await frame(s.bed.mc)
        const now = output()
        worst = Math.max(worst, Math.abs(now - last - sign * expected))
        last = now
    }
    await step(s.driver, 'start', [{ id: 1, x, y }])
    // past the 4 px slop: the Pan begins, absorbing it
    y += Math.sign(dy) * 8
    await step(s.driver, 'move', [{ id: 1, x, y }])
    await frame(s.bed.mc)
    last = output()
    const first = last
    for (let i = 0; i < 5; i++) {
        y += dy
        await step(s.driver, 'move', [{ id: 1, x, y }])
        await settled(dy)
    }
    // the second finger joins: nothing moves
    await step(s.driver, 'start', [{ id: 1, x, y }, second(y)])
    await settled(0)
    for (let i = 0; i < 5; i++) {
        y += dy
        await step(s.driver, 'move', [{ id: 1, x, y }, second(y)])
        await settled(dy)
    }
    // it lifts: nothing moves, and the first finger still owns the drag
    await step(s.driver, 'end', [second(y)])
    await settled(0)
    await frames(s.bed.mc, 30)
    for (let i = 0; i < 10; i++) await nextFrame()
    await settled(0)
    if (landed.length > 0)
        throw new Error(`landed ${landed.join(', ')} with a finger down`)
    for (let i = 0; i < 4; i++) {
        y += dy
        await step(s.driver, 'move', [{ id: 1, x, y }])
        await settled(dy)
    }
    return { worst, travelled: Math.abs(last - first) }
}

export const MapsJoinSheet = () => {
    const landed: string[] = []
    return withBed('maps', mapsReporting('medium', landed), async (bed) => {
        const s = await openMaps(bed)
        const page = watchPage()
        const list = rect(s.body)
        const { worst, travelled } = await joinAndLift(
            s,
            s.top,
            1,
            landed,
            { x: list.x + list.w / 2 - 45, y: list.y + 100 },
            10
        )
        // lifted still, past the midpoint toward collapsed: one landing
        await wait(150)
        await step(s.driver, 'end', [])
        await frames(bed.mc, 90)
        const rest = s.top()
        await frames(bed.mc, 30)
        page.stop()
        near(s.top(), rest, 0.5, 'still after the landing')
        if (worst > 1)
            throw new Error(`a step differed from the finger by ${worst} px`)
        if (landed.length !== 1 || landed[0] !== 'collapsed')
            throw new Error(`landings: [${landed.join(', ')}]`)
        if (s.sheet.dataset.detent !== 'collapsed')
            throw new Error(`detent ${s.sheet.dataset.detent}`)
        if (page.cancels !== 0) throw new Error(`${page.cancels} pointercancel`)
        return `${s.driver.label}: sheet ${travelled.toFixed(0)} px with a second finger joining and lifting, each step within ${worst.toFixed(2)} px, nothing landed while a finger was down, one landing (collapsed)`
    })
}

export const MapsJoinList = () => {
    const landed: string[] = []
    return withBed('maps', mapsReporting('large', landed), async (bed) => {
        const s = await openMaps(bed)
        const page = watchPage()
        const top = s.top()
        const list = rect(s.body)
        const { worst, travelled } = await joinAndLift(
            s,
            () => s.body.scrollTop,
            -1,
            landed,
            { x: list.x + list.w / 2 - 45, y: list.y + list.h - 40 },
            -10
        )
        await wait(150)
        await step(s.driver, 'end', [])
        await frames(bed.mc, 60)
        const rest = s.body.scrollTop
        for (let i = 0; i < 10; i++) await nextFrame()
        page.stop()
        near(s.body.scrollTop, rest, 0.5, 'the list at rest after the lift')
        near(s.top(), top, 0.5, 'sheet top')
        if (worst > 1)
            throw new Error(`a step differed from the finger by ${worst} px`)
        if (landed.length !== 0 || s.sheet.dataset.detent !== 'large')
            throw new Error(`landings: [${landed.join(', ')}]`)
        if (page.cancels !== 0) throw new Error(`${page.cancels} pointercancel`)
        near(page.scrolled(), 0, 0, 'page scroll')
        return `${s.driver.label}: list +${travelled.toFixed(0)} px with a second finger joining and lifting, each step within ${worst.toFixed(2)} px, the sheet still, no landing`
    })
}

/* ─────────────────────────── App Store (04) ─────────────────────────── */

const STORE_SET = STORE_ITEMS.map((item, i) => ({
    ...item,
    imageSrc: image(
        item.imageWidth ?? 800,
        item.imageHeight ?? 1000,
        i % 2 ? '#5b8def' : '#f29d4b'
    ),
}))
const store = (clock: Clock): ReactNode =>
    h(IosAppStore, {
        clock,
        items: STORE_SET,
        avatarSrc: image(64, 64, '#8e8e93'),
    })

interface Article {
    readonly bed: Scene
    readonly card: HTMLElement
    readonly detail: HTMLElement
    readonly scroller: HTMLElement
    readonly driver: Driver
    /** The article's drawn scale (1 when open at rest). */
    k(): number
    /** Where a finger lands on the article: the middle of the view. */
    point(): Point
}

async function openArticle(bed: Scene, settle = 120): Promise<Article> {
    const card = q(bed.scene, '[data-store-card]')
    const id = card.dataset.storeCard!
    await act(() => card.click())
    const detail = q(bed.scene, `[data-store-detail="${id}"]`)
    const scroller = q(bed.scene, '[data-store-scroller]')
    await articleDrawn(card, detail)
    await frames(bed.mc, settle)
    return {
        bed,
        card,
        detail,
        scroller,
        // the binding's Pan is the dialog's: its capture is the dialog's
        driver: driverOn(detail.closest('dialog') ?? detail),
        k: () =>
            Number(/scale\(([\d.]+)\)/.exec(detail.style.transform)?.[1] ?? 1),
        point: () => {
            const view = rect(scroller)
            return { x: view.x + view.w / 2, y: view.y + view.h * 0.45 }
        },
    }
}

/** Pulls the article down `count` steps of `dy` (past the slop first), a frame each. */
async function pullSteps(a: Article, from: Point, dy: number, count: number) {
    let y = from.y
    await step(a.driver, 'start', [{ id: 1, x: from.x, y }])
    y += 12
    await step(a.driver, 'move', [{ id: 1, x: from.x, y }])
    await frame(a.bed.mc)
    for (let i = 0; i < count; i++) {
        y += dy
        await step(a.driver, 'move', [{ id: 1, x: from.x, y }])
        await frame(a.bed.mc)
    }
    return { x: from.x, y }
}

/** The article drawn open at rest: no translation, scale 1 (as the browser serializes it). */
function atRest(detail: HTMLElement): boolean {
    const n = (
        detail.style.transform.replace('translate3d', '').match(/-?[\d.]+/g) ??
        []
    ).map(Number)
    // translate3d(x, y, z) scale(k)
    return (
        n.length >= 4 &&
        Math.abs(n[0]!) < 0.01 &&
        Math.abs(n[1]!) < 0.01 &&
        Math.abs(n[n.length - 1]! - 1) < 1e-4
    )
}

export const StorePull = () =>
    withBed('app-store', store, async (bed) => {
        const a = await openArticle(bed)
        const start = a.point()
        const before = rect(a.detail)
        await step(a.driver, 'start', [{ id: 1, ...start }])
        await step(a.driver, 'move', [{ id: 1, x: start.x, y: start.y + 12 }])
        await frame(bed.mc)
        // the first move is a move: no jump to another frame
        const first = rect(a.detail)
        if (
            Math.abs(first.y - before.y) > 12 ||
            Math.abs(first.w - before.w) > 6
        )
            throw new Error(
                `the first move jumped: ${JSON.stringify(before)} → ${JSON.stringify(first)}`
            )
        let last = a.k()
        let y = start.y + 12
        for (let i = 0; i < 8; i++) {
            y += 10
            await step(a.driver, 'move', [{ id: 1, x: start.x, y }])
            await frame(bed.mc)
            if (!(a.k() <= last + 1e-4))
                throw new Error(
                    `the pull grew the article (${last} → ${a.k()})`
                )
            last = a.k()
        }
        if (!(last < 0.97)) throw new Error(`pulled 92 px, scale ${last}`)
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 120)
        if (!atRest(a.detail))
            throw new Error(`not back at rest: ${a.detail.style.transform}`)
        if (!bed.scene.querySelector('dialog'))
            throw new Error('a short pull dismissed')
        return `${a.driver.label}: the first move within the finger's 12 px, the pull scales the article down (×${last.toFixed(3)} at 92 px), released still it springs back to rest`
    })

export const StoreFlickDismiss = () =>
    withBed('app-store', store, async (bed) => {
        const a = await openArticle(bed)
        const at = await pullSteps(a, a.point(), 12, 6)
        await flick(
            a.driver,
            [1, 2, 3, 4].map((i) => [{ id: 1, x: at.x, y: at.y + 25 * i }]),
            8
        )
        const lifted = a.k()
        await frame(bed.mc)
        const next = a.k()
        // the finger's velocity carries on into the close: from rest, the
        // close heads for the card at once (the scale grows); with the
        // finger's downward speed it first goes on shrinking (by how much
        // depends on the driver's speed: both drivers stamp a flick's steps
        // 8 ms apart)
        if (!(next < lifted - 1e-4))
            throw new Error(`the close started from rest (${lifted} → ${next})`)
        await frames(bed.mc, 150)
        if (bed.scene.querySelector('dialog'))
            throw new Error('the flick did not dismiss')
        if (getComputedStyle(a.card).visibility === 'hidden')
            throw new Error('the card stayed hidden')
        return `${a.driver.label}: a flick down dismisses with its velocity (×${lifted.toFixed(4)} at the lift, ×${next.toFixed(4)} the next frame); the card shows again`
    })

export const StoreCatchReturn = () =>
    withBed('app-store', store, async (bed) => {
        const a = await openArticle(bed)
        const at = await pullSteps(a, a.point(), 10, 8)
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 3)
        const k0 = a.k()
        await frame(bed.mc)
        if (!(a.k() > k0)) throw new Error('the return was not in flight')
        // a touch on the returning article catches it where it is drawn
        const before = rect(a.detail)
        await step(a.driver, 'start', [{ id: 1, ...at }])
        await frames(bed.mc, 3)
        const held = rect(a.detail)
        if (Math.abs(held.y - before.y) > 1 || Math.abs(held.w - before.w) > 1)
            throw new Error(
                `the catch did not hold it where drawn: ${JSON.stringify(before)} → ${JSON.stringify(held)}`
            )
        const caughtK = a.k()
        await step(a.driver, 'move', [{ id: 1, x: at.x, y: at.y + 14 }])
        await frame(bed.mc)
        await step(a.driver, 'move', [{ id: 1, x: at.x, y: at.y + 34 }])
        await frame(bed.mc)
        if (!(a.k() < caughtK))
            throw new Error('the caught article did not follow')
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 120)
        if (!atRest(a.detail))
            throw new Error(`not back at rest: ${a.detail.style.transform}`)
        return `${a.driver.label}: a touch on the returning article holds it where drawn (±1 px over 3 frames) and pulls it from there; released, it rests open`
    })

/**
 * A photo that cannot paint yet (a slow network, and every photo in Firefox)
 * holds the opening back, and the article opens once it can: also under
 * StrictMode, which replays the article's effects meanwhile.
 */
export const StoreSlowPhoto = () =>
    withBed('app-store', store, async (bed) => {
        const image = HTMLImageElement.prototype
        const complete = Object.getOwnPropertyDescriptor(image, 'complete')!
        const decode = image.decode
        const loaded: (() => void)[] = []
        Object.defineProperty(image, 'complete', {
            configurable: true,
            get: () => false,
        })
        image.decode = () =>
            new Promise<void>((resolve) => {
                loaded.push(resolve)
            })
        try {
            const card = q(bed.scene, '[data-store-card]')
            const detail = `[data-store-detail="${card.dataset.storeCard!}"]`
            const waiting = async (from: number) => {
                await frames(bed.mc, 30)
                if (loaded.length !== from + 1)
                    throw new Error(`${loaded.length - from} decodes, not 1`)
                if (
                    getComputedStyle(card).visibility !== 'visible' ||
                    getComputedStyle(q(bed.scene, detail)).visibility !==
                        'hidden'
                )
                    throw new Error('the article showed without its photo')
            }
            // closed again before the photo is there: nothing opens after
            await act(() => card.click())
            await waiting(0)
            await act(() => q(bed.scene, '[data-store-close]').click())
            loaded[0]!()
            await frames(bed.mc, 30)
            if (bed.scene.querySelector('dialog'))
                throw new Error('the article opened after it was closed')
            await act(() => card.click())
            await waiting(1)
            loaded[1]!()
            await articleDrawn(card, q(bed.scene, detail))
            await frames(bed.mc, 120)
            if (!atRest(q(bed.scene, detail)))
                throw new Error('the article did not open')
            return 'the card stays drawn until the photo can paint, then the article opens; closed before that, it never opens'
        } finally {
            Object.defineProperty(image, 'complete', complete)
            image.decode = decode
        }
    })

export const StoreCatchOpening = () =>
    withBed('app-store', store, async (bed) => {
        const a = await openArticle(bed, 0)
        // the article opens once its photo can paint: wait for its first frames
        let before = rect(a.detail)
        let started = false
        for (let i = 0; i < 60 && !started; i++) {
            await frame(bed.mc)
            const now = rect(a.detail)
            started =
                getComputedStyle(a.detail).visibility === 'visible' &&
                Math.abs(now.w - before.w) > 0.5
            before = now
        }
        if (!started) throw new Error('the article never started opening')
        await frames(bed.mc, 2)
        const opening = rect(a.detail)
        const centre = { x: opening.x + opening.w / 2, y: opening.y + 60 }
        await step(a.driver, 'start', [{ id: 1, ...centre }])
        await frames(bed.mc, 3)
        const held = rect(a.detail)
        if (
            Math.abs(held.w - opening.w) > 1 ||
            Math.abs(held.y - opening.y) > 1
        )
            throw new Error(
                `the opening went on under the finger: ${JSON.stringify(opening)} → ${JSON.stringify(held)}`
            )
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 150)
        if (!atRest(a.detail))
            throw new Error(
                `the article did not open: ${a.detail.style.transform}`
            )
        if (!bed.scene.querySelector('dialog'))
            throw new Error('the dialog left')
        return `${a.driver.label}: a touch on the opening article holds it where drawn (±1 px over 3 frames); lifted, it goes on to open`
    })

/** The store, reporting every selection change into `changes`. */
const storeReporting =
    (changes: (string | null)[]) =>
    (clock: Clock): ReactNode =>
        h(IosAppStore, {
            clock,
            items: STORE_SET,
            avatarSrc: image(64, 64, '#8e8e93'),
            onSelectionChange: (id: string | null) => void changes.push(id),
        })

/** Closes the open article with its button and runs `count` frames of the close. */
async function startClosing(a: Article, count: number) {
    await act(() => q(a.bed.scene, '[data-store-close]').click())
    await frames(a.bed.mc, count)
    const before = drawnFrame(a.detail)
    await frame(a.bed.mc)
    if (drawnFrame(a.detail) === before)
        throw new Error('the close was not in flight')
}

/** The article's drawn frame as written: its transform and its clip (a fill-width article closes through its clip). */
const drawnFrame = (detail: HTMLElement) =>
    `${detail.style.transform} | ${detail.style.clipPath}`

export const StoreCatchClosing = () =>
    withBed('app-store', store, async (bed) => {
        const a = await openArticle(bed)
        await startClosing(a, 3)
        const closing = rect(a.detail)
        const at = { x: closing.x + closing.w / 2, y: closing.y + 40 }
        await step(a.driver, 'start', [{ id: 1, ...at }])
        await frame(bed.mc)
        const caught = drawnFrame(a.detail)
        await frames(bed.mc, 30)
        // held: the close neither moves nor ends under the finger
        if (drawnFrame(a.detail) !== caught)
            throw new Error(
                `the close went on under the finger: ${caught} → ${drawnFrame(a.detail)}`
            )
        if (!bed.scene.querySelector('dialog'))
            throw new Error('the dialog left under the finger')
        // lifted without a drag, the close goes on
        await step(a.driver, 'end', [])
        await frames(bed.mc, 150)
        if (bed.scene.querySelector('dialog'))
            throw new Error('the close did not go on after the lift')
        return `${a.driver.label}: a touch on the closing article holds it where drawn for 30 frames (the dialog stays); lifted without a drag, the close goes on`
    })

export const StoreCatchClosingBack = () => {
    const changes: (string | null)[] = []
    return withBed('app-store', storeReporting(changes), async (bed) => {
        const a = await openArticle(bed)
        const id = changes.at(-1)
        if (!id) throw new Error(`no selection after the open: [${changes}]`)
        await startClosing(a, 3)
        if (changes.at(-1) !== null)
            throw new Error(`the close did not deselect: [${changes}]`)
        const closing = rect(a.detail)
        const at = { x: closing.x + closing.w / 2, y: closing.y + 40 }
        // caught and dragged a little: it lands open again
        await step(a.driver, 'start', [{ id: 1, ...at }])
        await step(a.driver, 'move', [{ id: 1, x: at.x, y: at.y + 14 }])
        await frame(bed.mc)
        await step(a.driver, 'move', [{ id: 1, x: at.x, y: at.y + 30 }])
        await frame(bed.mc)
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 150)
        if (!bed.scene.querySelector('dialog'))
            throw new Error('the caught article did not stay open')
        if (!atRest(a.detail))
            throw new Error(`not open at rest: ${a.detail.style.transform}`)
        if (changes.at(-1) !== id)
            throw new Error(`the selection was not told: [${changes}]`)
        return `${a.driver.label}: a closing article caught and pulled lands open again at rest; the selection follows ([${changes.map(String).join(', ')}])`
    })
}

export const StoreScrollThenPull = () =>
    withBed('app-store', store, async (bed) => {
        const a = await openArticle(bed)
        const page = watchPage()
        const view = rect(a.scroller)
        const x = view.x + view.w / 2
        let y = view.y + view.h - 80
        // a drag up scrolls the article (the binding writes the list's
        // scrollTop); the frame stays at rest
        await step(a.driver, 'start', [{ id: 1, x, y }])
        for (let i = 0; i < 14; i++) {
            y -= 20
            await step(a.driver, 'move', [{ id: 1, x, y }])
            await frame(bed.mc)
            if (!atRest(a.detail))
                throw new Error('the frame moved while the article scrolled')
        }
        const scrolled = a.scroller.scrollTop
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 60)
        if (!(scrolled > 150))
            throw new Error(
                `the article scrolled ${scrolled} px (range ${a.scroller.scrollHeight - a.scroller.clientHeight})`
            )
        // a drag down runs the scroll back to the top, then pulls the article
        y = view.y + 120
        await step(a.driver, 'start', [{ id: 1, x, y }])
        let pulledAt = -1
        // short of the dismiss detent: six steps past the first pulled one
        for (let i = 0; i < 60 && (pulledAt < 0 || i < pulledAt + 6); i++) {
            y += 8
            await step(a.driver, 'move', [{ id: 1, x, y }])
            await frame(bed.mc)
            if (pulledAt < 0 && a.k() < 0.999) {
                pulledAt = i
                if (a.scroller.scrollTop > 0.5)
                    throw new Error(
                        `pulled with the article scrolled ${a.scroller.scrollTop} px`
                    )
            }
        }
        if (pulledAt < 0) throw new Error('the drag never pulled the article')
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 120)
        page.stop()
        if (!atRest(a.detail))
            throw new Error(`not back at rest: ${a.detail.style.transform}`)
        if (page.cancels !== 0) throw new Error(`${page.cancels} pointercancel`)
        return `${a.driver.label}: the article scrolled ${scrolled.toFixed(0)} px with the frame at rest; a drag down ran it back to 0 and then pulled it (from step ${pulledAt}); released still, it rests open; 0 pointercancel`
    })

/* ─────────────────────────────── Mail ─────────────────────────────── */

const mail = (clock: Clock): ReactNode => h(IosMailInbox, { clock })

interface SwipeRow {
    readonly row: HTMLElement
    readonly root: HTMLElement
    readonly content: HTMLElement
    readonly driver: Driver
    /** The content's drawn offset from the row (px). */
    x(): number
    /** The trailing actions' drawn left edges, from the content outward. */
    starts(): number[]
}

function swipeRow(bed: Scene, id: string): SwipeRow {
    const row = q(bed.scene, `[data-mail-row="${id}"]`)
    const root = q(row, '[data-swipe-root]')
    const content = q(root, '[data-swipe-surface]')
    return {
        row,
        root,
        content,
        driver: driverOn(root),
        x: () => rect(content).x - rect(root).x,
        starts: () =>
            [
                ...root.querySelectorAll<HTMLElement>(
                    '[data-side="right"] [data-swipe-action]'
                ),
            ].map((button) => rect(button).x - rect(root).x),
    }
}

/** Drags a row by `dx` per step from `from`, a frame per step; returns the worst step error. */
async function swipeSteps(
    s: SwipeRow,
    bed: Scene,
    from: Point,
    dx: number,
    count: number
): Promise<{ worst: number; at: Point }> {
    let x = from.x
    const before = s.x()
    await step(s.driver, 'start', [{ id: 1, x, y: from.y }])
    // past the slop: the Pan begins and absorbs it, so the row is drawn
    // where it was (N4-J-001: travel from the recognizer's begin)
    x += Math.sign(dx) * 12
    await step(s.driver, 'move', [{ id: 1, x, y: from.y }])
    await frame(bed.mc)
    let last = s.x()
    if (Math.abs(last - before) > 0.5)
        throw new Error(
            `the begin stepped the row ${(last - before).toFixed(2)} px (the consumed slop)`
        )
    let worst = 0
    for (let i = 0; i < count; i++) {
        x += dx
        await step(s.driver, 'move', [{ id: 1, x, y: from.y }])
        await frame(bed.mc)
        const now = s.x()
        worst = Math.max(worst, Math.abs(now - last - dx))
        last = now
    }
    return { worst, at: { x, y: from.y } }
}

/** A focus the bed draws after a touch (iOS draws none). */
function ringAfterTouch(bed: Scene): string | null {
    const focused = document.activeElement
    if (!(focused instanceof HTMLElement) || !bed.scene.contains(focused))
        return null
    return getComputedStyle(focused).outlineStyle === 'none'
        ? null
        : (focused.dataset.swipeAction ?? focused.className)
}

export const MailSwipeFollow = () =>
    withBed('mail', mail, async (bed) => {
        const s = swipeRow(bed, 'maya')
        const page = watchPage()
        const box = rect(s.root)
        const width = box.w
        const { worst } = await swipeSteps(
            s,
            bed,
            { x: box.x + box.w - 40, y: box.y + box.h / 2 },
            -8,
            18
        )
        // the reveal is shared evenly among the three actions
        const reveal = -s.x()
        const starts = s.starts()
        starts.forEach((start, i) =>
            near(start, width - reveal + (i * reveal) / 3, 1, `action ${i}`)
        )
        // lifted still, past half the open width: it rests open
        await wait(150)
        await step(s.driver, 'end', [])
        await frames(bed.mc, 60)
        page.stop()
        near(s.x(), -3 * 74, 0.5, 'rests open')
        if (worst > 0.5)
            throw new Error(`a step differed from the finger by ${worst} px`)
        if (page.cancels !== 0) throw new Error(`${page.cancels} pointercancel`)
        near(page.scrolled(), 0, 0, 'page scroll')
        const ring = ringAfterTouch(bed)
        if (ring) throw new Error(`a focus ring after the touch on ${ring}`)
        return `${s.driver.label}: 1:1 within ${worst.toFixed(2)} px, the reveal shared evenly (±1 px), lifted still it rests open at -222; no ring, 0 pointercancel`
    })

export const MailSwipeFromActions = () =>
    withBed('mail', mail, async (bed) => {
        // a row in view (the toolbar covers the lower ones)
        const s = swipeRow(bed, 'northwind')
        const box = rect(s.root)
        await swipeSteps(
            s,
            bed,
            { x: box.x + box.w - 40, y: box.y + box.h / 2 },
            -10,
            20
        )
        await wait(150)
        await step(s.driver, 'end', [])
        await frames(bed.mc, 60)
        near(s.x(), -3 * 74, 0.5, 'open')
        // a touch that lands on Flag drags the row back: 1:1, then closed,
        // and Flag is not activated
        // each action is drawn as wide as the row from its slot outward (the
        // outer ones over it): its visible slot is the first 74 px
        const button = rect(q(s.root, '[data-swipe-action="flag"]'))
        const flag = { x: button.x + 37, y: button.y + button.h / 2 }
        if (
            document
                .elementFromPoint(flag.x, flag.y)
                ?.closest('[data-swipe-action]')
                ?.getAttribute('data-swipe-action') !== 'flag'
        )
            throw new Error('the touch point is not on Flag')
        // 12 + 120 px back: a still lift short of half the open width closes
        const { worst } = await swipeSteps(s, bed, flag, 12, 10)
        const dragged = s.x()
        await step(s.driver, 'end', [])
        await frames(bed.mc, 60)
        if (worst > 0.5)
            throw new Error(
                `a step differed from the finger by ${worst} px (dragged to ${dragged})`
            )
        near(s.x(), 0, 0.5, 'closed')
        if (q(s.row, '.ani-ios-mailrow').hasAttribute('data-flagged'))
            throw new Error('the drag activated Flag')
        return `${s.driver.label}: a drag from the Flag action moves the row 1:1 (within ${worst.toFixed(2)} px) and closes it; Flag not activated`
    })

export const MailSwipeFullTrash = () =>
    withBed('mail', mail, async (bed) => {
        const s = swipeRow(bed, 'maya')
        const next = q(bed.scene, '[data-mail-row="daniel"]')
        const slot = rect(s.row).y
        const box = rect(s.root)
        const from = { x: box.x + box.w - 20, y: box.y + box.h / 2 }
        const { at } = await swipeSteps(s, bed, from, -20, 15)
        await frames(bed.mc, 20)
        // armed (past 60 % and past the open width): Trash covers the reveal
        const reveal = -s.x()
        if (!(reveal > 3 * 74 + 56)) throw new Error(`reveal ${reveal}`)
        const trash = q(s.root, '[data-swipe-action="trash"]')
        near(
            rect(trash).x - box.x,
            box.w - reveal,
            1,
            'Trash covers the reveal'
        )
        // a flick lift: the content carries on with the finger's velocity
        await flick(
            s.driver,
            [1, 2, 3, 4].map((i) => [{ id: 1, x: at.x - 10 * i, y: at.y }]),
            8
        )
        const lifted = s.x()
        await frame(bed.mc)
        if (!(s.x() < lifted - 1))
            throw new Error(
                `the content stopped at the lift (${lifted} → ${s.x()})`
            )
        await frames(bed.mc, 120)
        if (bed.scene.querySelector('[data-mail-row="maya"]'))
            throw new Error('the trashed row is still mounted')
        near(rect(next).y, slot, 0.5, 'the next row in its place')
        q(bed.scene, '[data-mail-undo]')
        return `${s.driver.label}: armed, Trash covers the reveal (±1 px); the flick carries the content off the row, the row leaves, the next one takes its place, Undo shows`
    })

export const MailOneOpen = () =>
    withBed('mail', mail, async (bed) => {
        const a = swipeRow(bed, 'maya')
        const box = rect(a.root)
        await swipeSteps(
            a,
            bed,
            { x: box.x + box.w - 40, y: box.y + box.h / 2 },
            -10,
            20
        )
        await wait(150)
        await step(a.driver, 'end', [])
        await frames(bed.mc, 60)
        near(a.x(), -3 * 74, 0.5, 'maya open')
        // a touch on another row closes the open one
        const b = swipeRow(bed, 'daniel')
        const other = centre(rect(b.content))
        await step(b.driver, 'start', [{ id: 1, ...other }])
        await frame(bed.mc)
        await step(b.driver, 'end', [])
        await frames(bed.mc, 60)
        near(a.x(), 0, 0.5, 'maya closed')
        near(b.x(), 0, 0.5, 'daniel at rest')
        return `${a.driver.label}: a touch on another row closes the open one`
    })

/* ─────────────────────────────── Notifications ─────────────────────────────── */

interface Stack {
    readonly bed: Scene
    readonly scroller: HTMLElement
    card(id: string): HTMLElement | null
    /** A card's drawn swipe: its left edge against the front card's. */
    x(id: string): number
    /** A driver for a card: synthetic events go to the card's own Pan. */
    driver(id: string): Driver
}

async function openStack(bed: Scene): Promise<Stack> {
    await frames(bed.mc, 60)
    const scroller = q(bed.scene, '[data-stack-root]')
    if (scroller.dataset.expanded !== 'true')
        throw new Error('the list is not expanded')
    const card = (id: string) =>
        bed.scene.querySelector<HTMLElement>(`[data-notification="${id}"]`)
    return {
        bed,
        scroller,
        card,
        x: (id) =>
            rect(card(id)!).x - rect(q(bed.scene, '[data-stack-header]')).x + 4,
        driver: (id) => driverOn(card(id)!),
    }
}

const notifications = (clock: Clock): ReactNode =>
    h(IosNotificationsStack, { clock, defaultExpanded: true })

export const NotificationsSwipe = () =>
    withBed('notifications-stack', notifications, async (bed) => {
        const s = await openStack(bed)
        const page = watchPage()
        const card = s.card('mail')!
        const driver = s.driver('mail')
        const box = rect(card)
        let x = box.x + box.w - 40
        const y = box.y + box.h / 2
        near(s.x('mail'), 0, 0.5, 'rest')
        await step(driver, 'start', [{ id: 1, x, y }])
        await frame(bed.mc)
        const STEP = 4
        const drawn: number[] = []
        for (let i = 0; i < 30; i++) {
            x -= STEP
            await step(driver, 'move', [{ id: 1, x, y }])
            await frame(bed.mc)
            drawn.push(s.x('mail'))
        }
        const first = drawn.findIndex((v) => v < -0.25)
        if (first < 0) throw new Error('the card never moved')
        if (drawn[first]! < -STEP - 0.5)
            throw new Error(
                `slop jump: the first drawn step is ${drawn[first]!.toFixed(2)} px`
            )
        let worst = 0
        for (let i = first + 1; i < drawn.length; i++)
            worst = Math.max(worst, Math.abs(drawn[i]! - drawn[i - 1]! + STEP))
        if (worst > 0.5)
            throw new Error(
                `a step left the finger by ${worst.toFixed(2)} px: ${drawn.map((v) => v.toFixed(1)).join(', ')}`
            )
        const lifted = drawn.at(-1)!
        if (!(lifted < -STACK.actions / 2))
            throw new Error(`dragged only to ${lifted.toFixed(1)}`)
        await wait(150)
        await step(driver, 'end', [])
        await frames(bed.mc, 90)
        page.stop()
        near(s.x('mail'), -STACK.actions, 1, 'rests on the actions')
        const open = q(
            bed.scene,
            '[data-notification-actions="mail"]'
        ).getAttribute('data-open')
        if (open !== 'true') throw new Error(`actions data-open ${open}`)
        if (page.cancels !== 0) throw new Error(`${page.cancels} pointercancel`)
        return `${driver.label}: first step ${drawn[first]!.toFixed(2)} px, then 1:1 (worst ${worst.toFixed(2)} px); lifted at ${lifted.toFixed(0)}, rests at ${s.x('mail').toFixed(1)}; 0 pointercancel`
    })

export const NotificationsFlick = () =>
    withBed('notifications-stack', notifications, async (bed) => {
        const s = await openStack(bed)
        const card = s.card('calendar')!
        const driver = s.driver('calendar')
        const below = s.card('mail')!
        const belowTop = rect(below).y
        const box = rect(card)
        const x = box.x + box.w - 40
        const y = box.y + box.h / 2
        await step(driver, 'start', [{ id: 1, x, y }])
        // 168 px: short of clearing on distance (0.62 of the width), so only
        // the release velocity can clear it.
        await flick(
            driver,
            Array.from({ length: 12 }, (_, i) => [
                { id: 1, x: x - 14 * (i + 1), y },
            ]),
            6
        )
        // The lift reaches the page after the driver returns: a clearing card
        // turns inert at its release.
        for (let i = 0; i < 20 && !card.hasAttribute('inert'); i++)
            await nextFrame()
        if (!card.hasAttribute('inert'))
            throw new Error(
                `the flick did not clear (x ${s.x('calendar').toFixed(1)})`
            )
        const lifted = s.x('calendar')
        if (!(lifted > -STACK.actions * 1.4 && lifted < -STACK.actions / 2))
            throw new Error(`lifted at ${lifted.toFixed(1)}`)
        await frame(bed.mc)
        const after = s.x('calendar')
        // From rest, the flight spring alone moves it about 12 px in a frame.
        if (!(after < lifted - 16))
            throw new Error(
                `the release velocity was dropped: ${lifted.toFixed(1)} → ${after.toFixed(1)}`
            )
        await frames(bed.mc, 120)
        if (s.card('calendar'))
            throw new Error('the flicked card is still in the DOM')
        if (!(rect(below).y < belowTop - 40))
            throw new Error(
                `the card below did not close up: ${belowTop.toFixed(1)} → ${rect(below).y.toFixed(1)}`
            )
        return `${driver.label}: lifted at ${lifted.toFixed(0)}, next frame ${after.toFixed(0)} (velocity carried); cleared; the card below rose ${(belowTop - rect(below).y).toFixed(0)} px`
    })

/**
 * A lift at its own position, as a touch's last report can be (it is not
 * always preceded by a move there). Neither driver can: a DevTools touchEnd
 * carries no position and the synthetic driver lifts where its finger is,
 * so this row dispatches SYNTHETIC pointer events itself, in every engine,
 * with capture stubbed on the card (its Pan's element).
 */
export const NotificationsLiftDecides = () =>
    withBed('notifications-stack', notifications, async (bed) => {
        const s = await openStack(bed)
        const swipe = async (id: string, lastMove: number, lift: number) => {
            const card = s.card(id)!
            Object.assign(card, {
                setPointerCapture: () => undefined,
                releasePointerCapture: () => undefined,
                hasPointerCapture: () => false,
            })
            const box = rect(card)
            const x0 = box.x + box.w - 40
            const y = box.y + box.h / 2
            const fire = (type: string, x: number) =>
                card.dispatchEvent(
                    new PointerEvent(type, {
                        pointerId: 41,
                        pointerType: 'touch',
                        isPrimary: true,
                        clientX: x,
                        clientY: y,
                        buttons: type === 'pointerup' ? 0 : 1,
                        bubbles: true,
                        cancelable: true,
                        composed: true,
                    })
                )
            try {
                await act(() => fire('pointerdown', x0))
                // past the slop: the travel counts from this begin
                await nextFrame()
                await act(() => fire('pointermove', x0 - 10))
                const begun = s.x(id)
                await nextFrame()
                await act(() => fire('pointermove', x0 - 10 + lastMove))
                await frame(bed.mc)
                near(s.x(id) - begun, lastMove, 0.5, `${id}: the last move`)
                // no sample in the release window: only the lift's position
                // can decide
                await wait(200)
                await act(() => fire('pointerup', x0 - 10 + lift))
                const drawn = s.x(id) - begun
                near(drawn, lift, 0.5, `${id}: drawn at the lift`)
                return { begun, drawn }
            } finally {
                for (const key of [
                    'setPointerCapture',
                    'releasePointerCapture',
                    'hasPointerCapture',
                ])
                    delete (card as unknown as Record<string, unknown>)[key]
            }
        }
        const width = rect(s.card('mail')!).w
        const threshold = -CLEAR_AT * width
        // the lift alone crosses: cleared
        const crossing = await swipe('mail', -40, threshold - 30)
        await frames(bed.mc, 150)
        if (s.card('mail'))
            throw new Error(
                `a lift past the threshold kept the card (${crossing.drawn.toFixed(1)} of ${threshold.toFixed(1)} px)`
            )
        // the lift alone comes back inside: kept, closed
        const retreat = await swipe('calendar', threshold - 30, -10)
        await frames(bed.mc, 150)
        if (!s.card('calendar'))
            throw new Error(
                `a lift back inside cleared the card (${retreat.drawn.toFixed(1)} of ${threshold.toFixed(1)} px)`
            )
        near(s.x('calendar') - retreat.begun, 0, 0.5, 'calendar: back at rest')
        const open = q(
            bed.scene,
            '[data-notification-actions="calendar"]'
        ).getAttribute('data-open')
        if (open !== 'false') throw new Error(`actions data-open ${open}`)
        return `SYNTHETIC pointer events (lift at its own position): threshold ${threshold.toFixed(1)} px; a lift at ${crossing.drawn.toFixed(1)} after a last move at −40 cleared; a lift at ${retreat.drawn.toFixed(1)} after a last move at ${(threshold - 30).toFixed(1)} kept the card at rest`
    })

export const NotificationsScroll = () =>
    withBed('notifications-stack', notifications, async (bed) => {
        const s = await openStack(bed)
        // Two arrivals make the list longer than its scroller.
        for (let i = 0; i < 2; i++) {
            await act(() =>
                q<HTMLButtonElement>(bed.scene, '[data-stack-new]').click()
            )
            await frames(bed.mc, 60)
        }
        const max = s.scroller.scrollHeight - s.scroller.clientHeight
        if (!(max > 60)) throw new Error(`the list cannot scroll (${max} px)`)
        const card = s.card('mail')!
        const driver = s.driver('mail')
        const box = rect(card)
        const x = box.x + box.w / 2
        let y = box.y + box.h / 2
        await step(driver, 'start', [{ id: 1, x, y }])
        let moved = 0
        for (let i = 0; i < 12; i++) {
            y -= 10
            await step(driver, 'move', [{ id: 1, x, y }])
            await frame(bed.mc)
            moved = Math.max(moved, Math.abs(s.x('mail')))
        }
        await wait(150)
        await step(driver, 'end', [])
        await frames(bed.mc, 30)
        if (moved > 0.5)
            throw new Error(
                `a vertical drag moved the card ${moved} px sideways`
            )
        const scrolled = s.scroller.scrollTop
        if (chromium && !(scrolled > 40))
            throw new Error(`the list scrolled ${scrolled} px`)
        return `${driver.label}: the card stayed (${moved.toFixed(2)} px); list scrolled ${scrolled.toFixed(0)} px${chromium ? '' : ' (synthetic: no native scroll)'}`
    })

/* ─────────────────────────────── N5 beds ─────────────────────────────── */

const noop = () => undefined
/** A sized frame for a bed that fills its parent (the host is unsized). */
const framed = (child: ReactNode) =>
    h(
        'div',
        { style: { position: 'relative', width: 600, height: 900 } },
        child
    )
/** The slider's drawn pull and stretch (the follower's transform). */
function stretchOf(element: HTMLElement): { pull: number; sy: number } {
    const t = getComputedStyle(element).transform
    const m = new DOMMatrixReadOnly(t === 'none' ? undefined : t)
    return { pull: m.m42, sy: m.d }
}

/**
 * Brightness by touch: nothing inside the 4 px touch slop; from the begin
 * the level follows the finger 1:1 (the consumed slop never moves it); past
 * the top the value holds at 1 and the capsule pulls and stretches (rubber
 * band, ≤ 20 px, ≤ ×1.08); the lift springs it back; a press in the
 * capsule's drawn box while it is still springing back catches it where it
 * is drawn, holds it there, and the drag goes on from the caught pull;
 * Escape mid-drag cancels to the accepted value.
 */
export const BrightnessTouchDrag = () =>
    withBed(
        'ios-slider',
        (clock) => h(IosSlider, { clock, onValueCommit: noop }),
        async (bed) => {
            const slider = q(bed.scene, '[role="slider"]')
            const driver = driverOn(slider)
            const value = () => Number(slider.getAttribute('aria-valuenow'))
            const box = rect(slider)
            const height = slider.offsetHeight
            const c = centre(box)
            const start = value()
            await step(driver, 'start', [{ id: 1, ...c }])
            await step(driver, 'move', [{ id: 1, x: c.x, y: c.y - 2 }])
            await frames(bed.mc, 2)
            near(value(), start, 1e-4, 'inside the slop')
            // the first recognized move: the slop is consumed, no step
            await step(driver, 'move', [{ id: 1, x: c.x, y: c.y - 7 }])
            await frames(bed.mc, 2)
            near(value(), start, 2e-3, 'at the begin')
            let worst = 0
            for (let i = 1; i <= 9; i++) {
                await step(driver, 'move', [
                    { id: 1, x: c.x, y: c.y - 7 - 5 * i },
                ])
                await frames(bed.mc, 1)
                const want = start + (5 * i) / height
                worst = Math.max(worst, Math.abs(value() - want) * height)
            }
            if (worst > 0.6)
                throw new Error(`the level left the finger by ${worst} px`)
            // past the top: the value holds, the capsule pulls and stretches
            const top = c.y - 7 - (1 - start) * height
            await step(driver, 'move', [{ id: 1, x: c.x, y: top - 60 }])
            await frames(bed.mc, 2)
            near(value(), 1, 1e-4, 'held at the top')
            const pulled = stretchOf(slider)
            near(pulled.pull, -rubberBand(60, 20), 0.6, 'the rubber band pull')
            if (!(pulled.sy > 1 && pulled.sy <= 1.08 + 1e-6))
                throw new Error(`stretch ×${pulled.sy}`)
            await step(driver, 'end', [])
            // the release spring is overdamped (k 200, c 60): it creeps home
            const back: number[] = []
            for (let i = 0; i < 150; i++) {
                await frame(bed.mc)
                back.push(stretchOf(slider).pull)
            }
            if (!(back[0]! < -1 && Math.abs(back.at(-1)!) < 0.05))
                throw new Error(
                    `the pull springs back ${back[0]} → ${back.at(-1)}`
                )
            // a recatch while it springs back: a second over-pull, lifted,
            // is caught a few frames into its return, in its drawn box
            await step(driver, 'start', [{ id: 2, ...c }])
            await step(driver, 'move', [{ id: 2, x: c.x, y: c.y - 7 }])
            await step(driver, 'move', [{ id: 2, x: c.x, y: c.y - 67 }])
            await frames(bed.mc, 2)
            near(value(), 1, 1e-4, 'the second over-pull holds at the top')
            await step(driver, 'end', [])
            const returning: number[] = []
            for (let i = 0; i < 6; i++) {
                await frame(bed.mc)
                returning.push(stretchOf(slider).pull)
            }
            const moving = returning.at(-1)! - returning.at(-2)!
            if (!(returning.at(-1)! < -2 && moving > 0.05))
                throw new Error(
                    `not caught in flight: pull ${returning.map((v) => v.toFixed(2))}`
                )
            const inFlight = stretchOf(slider).pull
            const drawnBox = centre(rect(slider))
            if (slider.hasAttribute('data-dragging'))
                throw new Error('still dragging before the recatch')
            await step(driver, 'start', [{ id: 3, ...drawnBox }])
            if (!slider.hasAttribute('data-dragging'))
                throw new Error('the slider did not take the recatch press')
            near(
                stretchOf(slider).pull,
                inFlight,
                0.05,
                'the recatch takes the pose where it is drawn'
            )
            await frames(bed.mc, 4)
            near(
                stretchOf(slider).pull,
                inFlight,
                0.05,
                'the held pose stays caught (no spring under the finger)'
            )
            // the recognized begin moves nothing; the travel goes on from
            // the caught pull (its rubber band inverted), 10 px down first
            const caughtOver = (inFlight * 20) / (20 + inFlight)
            await step(driver, 'move', [
                { id: 3, x: drawnBox.x, y: drawnBox.y + 7 },
            ])
            await frames(bed.mc, 2)
            near(stretchOf(slider).pull, inFlight, 0.05, 'recatch at the begin')
            await step(driver, 'move', [
                { id: 3, x: drawnBox.x, y: drawnBox.y + 17 },
            ])
            await frames(bed.mc, 2)
            const followed = stretchOf(slider).pull
            near(
                followed,
                -rubberBand(-caughtOver - 10, 20),
                0.3,
                'the recatch drag follows from the caught pull'
            )
            if (!(followed > inFlight + 1))
                throw new Error(
                    `the recatch drag did not move the pull (${inFlight} → ${followed})`
                )
            // on below the top: the level is the caught over-pull less the
            // travel (a reset to rest would read the travel from 1)
            await step(driver, 'move', [
                { id: 3, x: drawnBox.x, y: drawnBox.y + 7 - caughtOver + 30 },
            ])
            await frames(bed.mc, 2)
            near(
                value(),
                1 - 30 / height,
                2e-3,
                'below the top the level reads from the caught pose'
            )
            near(stretchOf(slider).pull, 0, 0.05, 'no pull below the top')
            await step(driver, 'end', [])
            await frames(bed.mc, 60)
            // Escape mid-drag: the accepted value comes back
            const accepted = value()
            await step(driver, 'start', [{ id: 3, ...c }])
            await step(driver, 'move', [{ id: 3, x: c.x, y: c.y + 8 }])
            await step(driver, 'move', [{ id: 3, x: c.x, y: c.y + 60 }])
            await frames(bed.mc, 2)
            if (!(value() < accepted - 0.1))
                throw new Error(
                    `the drag down did not move the level (${value()})`
                )
            await act(() =>
                slider.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        key: 'Escape',
                        bubbles: true,
                        cancelable: true,
                    })
                )
            )
            await frames(bed.mc, 60)
            near(
                value(),
                accepted,
                1e-4,
                'Escape cancels to the accepted value'
            )
            await step(driver, 'end', [])
            await frames(bed.mc, 20)
            near(
                value(),
                accepted,
                1e-4,
                'and the lift after it changes nothing'
            )
            const ring = ringAfterTouch(bed)
            if (ring) throw new Error(`a focus ring after the touch on ${ring}`)
            return `${driver.label}: nothing inside the slop; no step at the begin; 1:1 within ${worst.toFixed(2)} px; held at 1 with a ${(-pulled.pull).toFixed(1)} px pull ×${pulled.sy.toFixed(3)}, springs back; caught in flight at a ${(-inFlight).toFixed(2)} px pull (moving ${moving.toFixed(2)} px/frame), held there, then followed from it (${followed.toFixed(2)} px, then ${(1 - 30 / height).toFixed(3)} below the top); Escape cancels to ${accepted}; no ring`
        }
    )

/** Exposure by touch: nothing inside the slop, no step at the begin, then one step per 2 px of travel. */
export const ExposureTouchDrag = () =>
    withBed(
        'carousel-ios-exposure-slider',
        (clock) =>
            h(IosExposureSlider, {
                clock,
                imageSrc: image(500, 300, '#334455'),
                onValueCommit: noop,
            }),
        async (bed) => {
            const track = q(bed.scene, '[role="slider"]')
            const driver = driverOn(track)
            const value = () => Number(track.getAttribute('aria-valuenow'))
            const box = rect(track)
            const perStep = box.w * 0.004
            const c = centre(box)
            await step(driver, 'start', [{ id: 1, ...c }])
            await step(driver, 'move', [{ id: 1, x: c.x - 2, y: c.y }])
            await frames(bed.mc, 2)
            near(value(), 0, 0, 'inside the slop')
            await step(driver, 'move', [{ id: 1, x: c.x - 7, y: c.y }])
            await frames(bed.mc, 2)
            near(value(), 0, 1, 'at the begin')
            for (const steps of [5, 10, 20]) {
                await step(driver, 'move', [
                    { id: 1, x: c.x - 7 - steps * perStep, y: c.y },
                ])
                await frames(bed.mc, 1)
                near(value(), steps, 1, `${steps} steps of travel`)
            }
            await step(driver, 'end', [])
            await frames(bed.mc, 90)
            const ring = ringAfterTouch(bed)
            if (ring) throw new Error(`a focus ring after the touch on ${ring}`)
            return `${driver.label}: nothing inside the slop, no step at the begin, 5/10/20 steps for their travel (±1); no ring`
        }
    )

/** The folder by a real tap (touchscreen.tap, every engine): it opens as the page’s modal; a tap outside closes it and the icon has the focus back. */
export const FolderTouchTap = () =>
    withBed(
        'ios-app-folder',
        (clock) => framed(h(IosAppFolder, { clock, onSelect: noop })),
        async (bed) => {
            const cell = q(bed.scene, '[data-folder-open]')
            const surface = q<HTMLDialogElement>(
                bed.scene,
                '[data-folder-surface]'
            )
            const at = centre(rect(cell))
            await window.aniTouchTap(at.x, at.y)
            await microtasks()
            if (!surface.matches(':modal'))
                throw new Error(
                    'a tap on the icon did not open the modal folder'
                )
            await frames(bed.mc, 60)
            // outside the drawn folder, on the dimmed Home Screen
            const open = rect(surface)
            await window.aniTouchTap(open.x + open.w / 2, open.y + open.h + 40)
            await microtasks()
            if (surface.open || surface.matches(':modal'))
                throw new Error('a tap outside did not close the folder')
            await frames(bed.mc, 60)
            if (document.activeElement !== cell)
                throw new Error(
                    `the icon does not have the focus back: ${document.activeElement?.tagName}.${String((document.activeElement as HTMLElement | null)?.className ?? '').slice(0, 40)}`
                )
            return 'real taps (touchscreen.tap): the icon opens the modal folder, a tap outside closes it, the focus is back on the icon'
        }
    )

/** A touch hides the iPadOS pointer at once, and the touched control acts as itself. */
export const PointerTouchHides = () =>
    withBed(
        'ios-pointer',
        (clock) => framed(h(IosPointer, { clock, onPress: noop })),
        async (bed) => {
            const dot = q(bed.scene, '.ani-pointer-dot')
            const surface = q(bed.scene, '[data-ios-pointer]')
            const tile = q(bed.scene, '[data-pointer-target="dark"]')
            const s = rect(surface)
            const at = {
                x: Math.round(s.x + s.w * 0.7),
                y: Math.round(s.y + s.h * 0.6),
            }
            // Playwright's Firefox sends a touch context's mouse as
            // `mousemove` alone, with no pointer event (a context without
            // touch has both, `ios_beds:Pointer`): the move is SYNTHETIC there
            let delivered = false
            const moved = () => {
                delivered = true
            }
            window.addEventListener('pointermove', moved, { once: true })
            await window.aniPointerInput('move', at.x, at.y)
            await microtasks()
            window.removeEventListener('pointermove', moved)
            if (!delivered) {
                const init: PointerEventInit = {
                    pointerType: 'mouse',
                    pointerId: 0,
                    isPrimary: true,
                    clientX: at.x,
                    clientY: at.y,
                    bubbles: true,
                    composed: true,
                }
                const under = document.elementFromPoint(at.x, at.y) ?? surface
                for (const type of ['pointerover', 'pointermove'])
                    under.dispatchEvent(new PointerEvent(type, init))
            }
            await frames(bed.mc, 30)
            const shown = Number(getComputedStyle(dot).opacity)
            if (!(shown > 0.3))
                throw new Error(`the pointer is not drawn (${shown})`)
            const t = centre(rect(tile))
            await window.aniTouchTap(t.x, t.y)
            await microtasks()
            // at once, before any frame
            near(
                Number(getComputedStyle(dot).opacity),
                0,
                1e-6,
                'a touch hides the pointer'
            )
            await frames(bed.mc, 30)
            near(
                Number(getComputedStyle(dot).opacity),
                0,
                1e-6,
                'and it stays hidden'
            )
            if (tile.getAttribute('aria-checked') !== 'true')
                throw new Error('the touched tile did not act')
            return `${delivered ? 'real' : 'SYNTHETIC'} mouse; a real tap hides the pointer at once (opacity ${shown.toFixed(2)} → 0, before any frame) and the Dark tile is chosen`
        }
    )

// A3: both engines use SYNTHETIC pointer events; desktop timing evidence,
// not evidence of a physical display or trusted touch delivery.
// The bed's manual clock is not on the document timeline, so it would draw
// inline: the native sheet takes the default clock, as the lab does.
const nativeMaps = (): ReactNode => h(IosMapsSheet, { defaultDetent: 'medium' })

async function nativeMapsFlick(s: Sheet, driver: Driver) {
    const stage = s.sheet.parentElement!
    near(
        s.top(),
        rect(stage).y + stage.clientHeight / 2,
        0.5,
        'initial medium detent'
    )
    near(s.sheet.offsetTop, 56, 0, 'native fixed large-detent layout base')
    if (!s.sheet.hasAttribute('data-native-ready'))
        throw new Error('missing native sheet ownership')
    const at = centre(rect(q(s.sheet, '[data-sheet-grabber]')))
    const samples: PointerSample[] = []
    const moves: { y: number; top: number; effects: number }[] = []
    const sample = (event: PointerEvent) => {
        recordSample(samples, {
            x: event.clientX,
            y: event.clientY,
            time: event.timeStamp,
        })
    }
    const held = (event: PointerEvent) => {
        moves.push({
            y: event.clientY,
            top: s.top(),
            effects: s.sheet.getAnimations().length,
        })
    }
    let from = 0
    const lift = (event: PointerEvent) => {
        sample(event)
        from = new DOMMatrixReadOnly(s.sheet.style.transform).m42
    }
    window.addEventListener('pointerdown', sample, true)
    window.addEventListener('pointermove', sample, true)
    window.addEventListener('pointermove', held)
    window.addEventListener('pointerup', lift, true)
    try {
        await driver.drag(
            Array.from({ length: 7 }, (_, i) => ({
                x: at.x,
                y: at.y - 18 * i,
            })),
            FRAME_MS
        )
    } finally {
        window.removeEventListener('pointerdown', sample, true)
        window.removeEventListener('pointermove', sample, true)
        window.removeEventListener('pointermove', held)
        window.removeEventListener('pointerup', lift, true)
    }
    if (moves.length !== 6 || moves.some((m) => m.effects !== 0))
        throw new Error('held moves must all be inline without native runs')
    for (let i = 1; i < moves.length; i++)
        near(
            moves[i]!.top - moves[i - 1]!.top,
            moves[i]!.y - moves[i - 1]!.y,
            0.5,
            'held 1:1 motion'
        )
    const velocity = sampleVelocity(samples).y
    if (!(velocity < -200))
        throw new Error(`expected an upward release seed, got ${velocity} px/s`)
    const [animation] = s.sheet.getAnimations()
    if (!animation || s.sheet.getAnimations().length !== 1)
        throw new Error('expected one native sheet effect after lift')
    const effect = animation.effect as KeyframeEffect
    const duration = effect.getComputedTiming().duration
    if (typeof duration !== 'number') throw new Error('missing numeric horizon')
    const spring = physics.spring({ duration: 0.5, bounce: 0 })
    // the browser's animation ends where the sheet shows nothing new: within
    // the 0.1 px a keyframe is held to for good, or at rest if that is sooner
    const rest = spring.settleTime(from, velocity, {
        position: 0.05,
        speed: 0.05,
    })
    const shown = spring.settleTime(from, velocity, {
        position: 0.1 * (1 - 1e-6),
        speed: Number.MAX_VALUE,
    })
    const horizon = Math.min(rest, shown)
    // cut short, it goes to where it comes to rest a millisecond later
    near(
        duration,
        horizon * 1000 + (shown < rest ? 1 : 0),
        1e-3,
        'seeded physical horizon'
    )
    const valueAt = (seconds: number) =>
        seconds >= horizon ? 0 : spring.at(Math.max(0, seconds), from, velocity)
    // the engine picks the times; what it says of each is the spring's
    const keys = effect.getKeyframes()
    near((keys[0]!.computedOffset * duration) / 1000, 0, 1e-6, 'first key at 0')
    for (let i = 0; i < 4; i++) {
        const key = keys[i]!
        const time = (key.computedOffset * duration) / 1000
        near(
            new DOMMatrixReadOnly(String(key.transform)).m42,
            valueAt(time),
            1e-3,
            'gesture-seeded native keyframe'
        )
    }
    const style = getComputedStyle(s.sheet)
    if (style.translate !== 'none' || style.scale !== 'none')
        throw new Error('native search sheet must not carry a layout pose')
    return { animation, velocity, valueAt }
}

async function nativeMapsLand(s: Sheet) {
    const deadline = performance.now() + 3000
    while (s.sheet.getAnimations().length > 0) {
        if (performance.now() > deadline)
            throw new Error('native sheet did not land')
        await nextFrame()
    }
    await microtasks()
    if (s.sheet.dataset.detent !== 'large')
        throw new Error(`detent ${s.sheet.dataset.detent}`)
    near(s.top(), rect(s.sheet.parentElement!).y + 56, 0.5, 'large detent')
}

export const MapsWaapiFlick = () =>
    withBed('maps', nativeMaps, async (bed) => {
        const s = await openMaps(bed)
        const driver = syntheticTouch(s.sheet)
        const initial = s.top()
        let held = initial
        const writes: MutationRecord[] = []
        const observer = new MutationObserver((records) =>
            writes.push(...records)
        )
        // Capture at window before the gesture's document-capture lift, so
        // held writes are excluded and the whole release is observed.
        const onLift = () => {
            held = s.top()
            observer.observe(s.sheet, {
                attributes: true,
                attributeFilter: ['style'],
            })
        }
        window.addEventListener('pointerup', onLift, {
            capture: true,
            once: true,
        })
        try {
            const { velocity } = await nativeMapsFlick(s, driver)
            const shade = q<HTMLElement>(bed.scene, '.ani-ios-maps-shade')
            if (!(initial - held > 50))
                throw new Error('sheet did not follow the drag')
            const animations = s.sheet.getAnimations()
            if (animations.length !== 1)
                throw new Error(
                    `expected one native element animation, got ${animations.length}`
                )
            // the shade is released by the same lift, on the same spring
            const shades = shade.getAnimations()
            if (shades.length !== 1)
                throw new Error(
                    `expected one native shade animation, got ${shades.length}`
                )
            const shadeKeys = (
                shades[0]!.effect as KeyframeEffect
            ).getKeyframes()
            if (!shadeKeys.every((key) => key.opacity !== undefined))
                throw new Error('the shade animation must animate opacity')
            const first = s.top()
            // The release is primed before the animation's pending play
            // resolves. Wait for observable motion, not a particular RAF.
            for (let i = 0; i < 10 && Math.abs(s.top() - first) <= 0.5; i++)
                await nextFrame()
            if (
                !(Math.abs(s.top() - first) > 0.5) ||
                s.sheet.getAnimations().length !== 1
            )
                throw new Error('native sheet did not move in flight')
            if (writes.length !== 0)
                throw new Error('style was written during native flight')
            await nativeMapsLand(s)
            writes.push(...observer.takeRecords())
            // The only allowed inline write is the final exact landing.
            // (`as number`: TS keeps the `=== 0` narrowing across push.)
            if ((writes.length as number) !== 1)
                throw new Error(
                    `${writes.length} style writes after release; expected only the landing`
                )
            for (
                let deadline = performance.now() + 3000;
                shade.getAnimations().length > 0;
            ) {
                if (performance.now() > deadline)
                    throw new Error('the native shade did not land')
                await nextFrame()
            }
            near(
                Number(getComputedStyle(shade).opacity),
                0.28,
                1e-3,
                'shade lands with the sheet'
            )
            return `${driver.label}: 1:1 inline hold, seeded at ${velocity.toFixed(1)} px/s (native keys and physical horizon checked), flick to large, one native animation, zero inline writes in flight and one landing write; the shade plays one native opacity animation from the same release and lands at 0.28`
        } finally {
            window.removeEventListener('pointerup', onLift, true)
            observer.disconnect()
        }
    })

export const MapsWaapiCatch = async () => {
    const evidence: string[] = []
    for (const stall of [0, 30])
        evidence.push(
            await withBed('maps', nativeMaps, async (bed) => {
                const s = await openMaps(bed)
                const driver = syntheticTouch(s.sheet)
                const { animation, valueAt } = await nativeMapsFlick(s, driver)
                await animation.ready
                for (let i = 0; i < 4; i++) await nextFrame()
                const previous = s.top()
                await nextFrame()
                const before = s.top()
                const oneFrame = Math.abs(before - previous)
                if (s.sheet.getAnimations().length !== 1 || oneFrame < 0.5)
                    throw new Error('the native landing was not in flight')
                // The stalled catch must not hit the search input as the sheet
                // moves under the old grabber coordinate. Use a point in its margin.
                const at =
                    stall === 0
                        ? centre(rect(q(s.sheet, '[data-sheet-grabber]')))
                        : { x: rect(s.sheet).x + 10, y: before + 70 }
                const start = animation.startTime
                if (typeof start !== 'number')
                    throw new Error('unresolved native start')
                const stageTop = rect(s.sheet.parentElement!).y + 56
                const stalledAt = performance.now()
                while (performance.now() - stalledAt < stall) {
                    // No frame callback or input handler executes inside this block.
                }
                const timelineTime = document.timeline.currentTime
                const beforePress = performance.now()
                const pressed = step(driver, 'start', [{ id: 1, ...at }])
                const afterPress = performance.now()
                const caught = s.top()
                const inline = new DOMMatrixReadOnly(s.sheet.style.transform)
                    .m42
                await pressed
                const expected = valueAt((beforePress - start) / 1000)
                const expectedAfter = valueAt((afterPress - start) / 1000)
                near(
                    inline,
                    expected,
                    Math.abs(expectedAfter - expected) + 0.01,
                    'inline catch at scheduled wall-time state'
                )
                near(caught, stageTop + inline, 0.5, 'geometry of inline catch')
                if (stall > 0) {
                    if (
                        typeof timelineTime !== 'number' ||
                        beforePress - timelineTime < 20
                    )
                        throw new Error(
                            'catch probe did not separate wall and sampled timeline'
                        )
                    const sampled = valueAt((timelineTime - start) / 1000)
                    if (
                        Math.abs(sampled - expected) <=
                        Math.abs(expectedAfter - expected) + 0.5
                    )
                        throw new Error(
                            'catch probe cannot discriminate sampled time from wall time'
                        )
                }
                if (stall === 0)
                    near(
                        caught,
                        before,
                        oneFrame + 0.5,
                        'catch within one observed frame'
                    )
                if (s.sheet.getAnimations().length !== 0)
                    throw new Error('catch left a native animation active')
                near(s.top(), caught, 0.5, 'held after catch')
                await step(driver, 'move', [{ id: 1, x: at.x, y: at.y + 8 }])
                const recognised = s.top()
                await step(driver, 'move', [{ id: 1, x: at.x, y: at.y + 28 }])
                near(s.top(), recognised + 20, 0.5, 'drag from catch')
                await nextFrame()
                near(s.top(), recognised + 20, 0.5, 'held pose stays still')
                await step(driver, 'end', [])
                return stall === 0
                    ? `${driver.label}: moving sheet caught within ${Math.abs(caught - before).toFixed(2)} px (one observed frame ${oneFrame.toFixed(2)} px); continued 1:1`
                    : `catch after ${stall} ms block: scheduled wall-time state (not a measured presented pixel); continued 1:1`
            })
        )
    return evidence.join('; ')
}
