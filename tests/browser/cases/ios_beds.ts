// Bed smoke gate (P0 0.E): every iOS lab example, rendered as the lab renders it
// (StrictMode, as `next dev` does; the /ios route's own CSS plus each bed's
// embedded CSS), must draw something, log nothing, and still answer one
// scripted interaction on a manual clock. A bed that fails for a finding owned
// by a later task carries a named `knownFailure` that asserts the exact current
// warnings: it fails loudly once the fix lands, and is never a skip.
import type { Clock } from '@freestylejs/ani-core'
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
    CREATOR_APPS,
    IosAppFolder,
} from '../../../packages/web/src/components/ios/ios_app_folder'
import { IosAppStore } from '../../../packages/web/src/components/ios/ios_app_store'
import { IosDynamicIsland } from '../../../packages/web/src/components/ios/ios_dynamic_island'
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
    IOS_EXAMPLES,
    type IosExampleId,
} from '../../../packages/web/src/components/ios/lab'
import { STORE_ITEMS } from '../../../packages/web/src/components/ios/store_shared'
import { macrotask, microtasks } from './layout_frames'

declare global {
    interface Window {
        aniPointerInput: (
            kind: 'move' | 'down' | 'up',
            x?: number,
            y?: number
        ) => Promise<void>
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
        probe: 'click the folder preview ([data-folder-open])',
        assertion:
            'surface data-expanded="true" and open; its drawn width runs from the 100 px preview to the expanded panel (≥ 300 px) on the manual clock',
        render: (clock) =>
            h(IosAppFolder, { clock, items: FOLDER_ITEMS, onSelect: noop }),
        async run(scene, mc) {
            const surface = q<HTMLDialogElement>(scene, 'dialog')
            await act(() => q(scene, '[data-folder-open]').click())
            expectState(
                surface.dataset.expanded ?? null,
                'true',
                'data-expanded'
            )
            if (!surface.open) throw new Error('the folder dialog is not open')
            const widths = await sample(mc, 120, () => rect(surface).w)
            if (!(widths.at(-1)! >= 300))
                throw new Error(`expanded width ${widths.at(-1)}`)
            return expectAnimated(widths, 'surface width')
        },
    },
    'ios-pointer': {
        root: '[data-ios-pointer]',
        probe: 'real mouse: move far inside the surface, then near the Appearance anchor',
        assertion:
            'root gets data-custom-pointer; the dot follower runs from 16 px to the anchor width + 8 px on the manual clock',
        render: (clock) => h(IosPointer, { clock, onPress: noop }),
        async run(scene, mc) {
            const surface = q(scene, '[data-ios-pointer]')
            const anchor = q(scene, '.ani-ios-pointer-anchor')
            const dot = q(scene, '.ani-ios-pointer-dot')
            const s = rect(surface)
            const a = rect(anchor)
            await window.aniPointerInput('move', s.x + 12, s.y + 12)
            await sample(mc, 60, () => 0)
            await window.aniPointerInput(
                'move',
                a.x + a.w / 2 + 6,
                a.y + a.h / 2 + 2
            )
            if (!surface.hasAttribute('data-custom-pointer'))
                throw new Error('data-custom-pointer was not set')
            const widths = await sample(mc, 90, () => rect(dot).w)
            expectNear(widths.at(-1)!, a.w + 8, 0.5, 'dot width')
            return expectAnimated(widths, 'dot width')
        },
    },
    'ios-slider': {
        root: '[data-ios-slider]',
        probe: 'keyboard End on the slider',
        assertion:
            'aria-valuenow="1"; --ani-level runs from 50% to 100% on the manual clock',
        render: (clock) => h(IosSlider, { clock, onValueCommit: noop }),
        async run(scene, mc) {
            const slider = q(scene, '[role="slider"]')
            await act(() => key(slider, 'End'))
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
        probe: 'click the first card ([data-store-card])',
        assertion:
            'the detail ([data-store-detail]) mounts; its drawn width runs from the card width to the open sheet on the manual clock; the grid card exits',
        render: (clock) =>
            h(IosAppStore, { clock, items: STORE, avatarSrc: AVATAR }),
        async run(scene, mc) {
            const card = q(scene, '[data-store-card]')
            const id = card.dataset.storeCard!
            const before = rect(card)
            await act(() => card.click())
            const detail = q(scene, `[data-store-detail="${id}"]`)
            const widths = await sample(mc, 150, () => rect(detail).w)
            if (scene.querySelector(`[data-store-card="${id}"]`))
                throw new Error('the grid card did not exit')
            if (!(widths.at(-1)! > before.w))
                throw new Error(
                    `open width ${widths.at(-1)} is not above the card's ${before.w}`
                )
            return expectAnimated(widths, 'sheet width')
        },
    },
    'notifications-stack': {
        root: '[data-ios-lock]',
        probe: 'click the front notification ([data-stack-expand])',
        assertion:
            'data-expanded="true"; the stacked notifications spread into a list without overlap, the last one running down on the manual clock',
        render: (clock) => h(IosNotificationsStack, { clock }),
        async run(scene, mc) {
            await act(() => q(scene, '[data-stack-expand]').click())
            expectState(
                q(scene, '[data-stack-root]').getAttribute('data-expanded'),
                'true',
                'data-expanded'
            )
            const items = [
                ...scene.querySelectorAll<HTMLElement>('[data-notification]'),
            ]
            const last = items.at(-1)!
            const tops = await sample(mc, 150, () => rect(last).y)
            const boxes = items.map(rect)
            for (let i = 1; i < boxes.length; i++) {
                if (boxes[i]!.y < boxes[i - 1]!.y + boxes[i - 1]!.h - 0.5)
                    throw new Error(
                        `notification ${i} overlaps the one above (${JSON.stringify(boxes[i - 1])} / ${JSON.stringify(boxes[i])})`
                    )
            }
            return expectAnimated(tops, `last of ${items.length} top`)
        },
    },
    'carousel-ios-exposure-slider': {
        root: '[data-ios-exposure]',
        probe: 'keyboard End on the exposure slider',
        assertion:
            'aria-valuenow="100"; --ani-rail-value runs from 0 to 100 on the manual clock',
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
            await act(() => key(slider, 'End'))
            expectState(
                slider.getAttribute('aria-valuenow'),
                '100',
                'aria-valuenow'
            )
            const values = await sample(mc, 120, () =>
                customProperty(owner, '--ani-rail-value')
            )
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
        probe: 'click the first card (a native view transition)',
        assertion:
            'data-transition-result settles to "finished" ("unsupported" where the engine lacks startViewTransition); the open sheet is wider than the card',
        render: (clock) =>
            h(IosViewAppStore, { clock, items: STORE, avatarSrc: AVATAR }),
        async run(scene, mc) {
            const store = q(scene, '[data-ios-store]')
            const card = q(scene, '[data-store-card]')
            const id = card.dataset.storeCard!
            const before = rect(card)
            await act(() => card.click())
            // the native animation runs on the document timeline, not the
            // manual clock: wait for its promise (bounded), driving frames
            const deadline = performance.now() + 4000
            while (
                ['idle', 'running'].includes(
                    store.getAttribute('data-transition-result') ?? ''
                ) &&
                performance.now() < deadline
            ) {
                await frame(mc)
                await new Promise((resolve) => requestAnimationFrame(resolve))
            }
            const result = store.getAttribute('data-transition-result')
            const want =
                typeof document.startViewTransition === 'function'
                    ? 'finished'
                    : 'unsupported'
            expectState(result, want, 'data-transition-result')
            const open = rect(q(scene, `[data-store-detail="${id}"]`))
            if (!(open.w > before.w))
                throw new Error(`open width ${open.w} vs card ${before.w}`)
            return `result ${result}; sheet ${Math.round(before.w)}→${Math.round(open.w)} px`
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
            'after the hold the sheet, the lifted copy and the backdrop mount and the backdrop opacity runs 0 → 1 on the manual clock; the dragged-over item is highlighted; release on Copy chooses it and the sheet leaves; the keyboard path opens with focus on the first item and Escape returns focus to the bubble',
        render: (clock) => h(IosMessagesMenu, { clock, onChoose: noop }),
        async run(scene, mc) {
            const bubble = q(scene, '[data-message-bubble="m3"]')
            const b = rect(bubble)
            await window.aniPointerInput('move', b.x + b.w / 2, b.y + b.h / 2)
            await window.aniPointerInput('down')
            // the long press is a real timer (bed policy: 450 ms)
            await new Promise((done) => setTimeout(done, 560))
            await microtasks()
            const sheet = q(scene, '[data-messages-sheet="m3"]')
            q(sheet, '[data-message-lifted="m3"]')
            const backdrop = q(sheet, '.ani-msg-backdrop')
            const opacity = await sample(
                mc,
                40,
                () =>
                    Number.parseFloat(getComputedStyle(backdrop).opacity) * 100
            )
            const faded = expectAnimated(opacity, 'backdrop opacity %')
            const love = rect(q(sheet, '[data-menu-item="reaction:love"]'))
            await window.aniPointerInput(
                'move',
                love.x + love.w / 2,
                love.y + love.h / 2
            )
            await macrotask()
            if (
                !q(sheet, '[data-menu-item="reaction:love"]').hasAttribute(
                    'data-highlighted'
                )
            )
                throw new Error('the dragged-over reaction is not highlighted')
            const copy = rect(q(sheet, '[data-menu-item="action:copy"]'))
            await window.aniPointerInput(
                'move',
                copy.x + copy.w / 2,
                copy.y + copy.h / 2
            )
            await macrotask()
            if (
                !q(sheet, '[data-menu-item="action:copy"]').hasAttribute(
                    'data-highlighted'
                )
            )
                throw new Error('the dragged-over action is not highlighted')
            await window.aniPointerInput('up')
            await microtasks()
            const status = q(scene, '[role="status"]')
            expectState(status.textContent, 'Copy chosen', 'status')
            await sample(mc, 40, () => 0)
            if (scene.querySelector('[data-messages-sheet]'))
                throw new Error('the sheet is still mounted after the choice')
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
            return `${faded}; reaction + action highlight; Copy chosen; keyboard open/ArrowDown/Escape`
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
        probe: 'keyboard ArrowLeft on the first row, then its Trash action',
        assertion:
            'the row leaves; the second row runs up into the first row’s place on the manual clock',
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
            return expectAnimated(tops, 'second row top')
        },
    },
    'dynamic-island': {
        root: '[data-ios-island]',
        probe: 'click the Timer row ([data-island-control="timer"])',
        assertion:
            'data-activity="timer"; the pill runs from 126 px to 216 px on the manual clock',
        render: (clock) =>
            h(IosDynamicIsland, { clock, onActivityChange: noop }),
        async run(scene, mc) {
            const pill = q(scene, '[data-island-pill]')
            await act(() => q(scene, '[data-island-control="timer"]').click())
            expectState(
                q(scene, '[data-ios-island]').getAttribute('data-activity'),
                'timer',
                'data-activity'
            )
            const widths = await sample(mc, 120, () => rect(pill).w)
            expectNear(widths.at(-1)!, 216, 0.5, 'pill width')
            return expectAnimated(widths, 'pill width')
        },
    },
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
        const result = await probe.run(scene, mc)
        flushSync(() => root.unmount())
        mounted = false
        await microtasks()
        await macrotask()
        logs.restore()
        const logged = expectLogs(id, logs.logged, probe.knownFailure)
        expectNoRemoteRequests()
        return `drawn ${drawn}; ${result}; ${logged}`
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

/**
 * Messages by touch (Chromium, DevTools touch; the owner's R3 scenario): touch
 * and hold a bubble, keep holding, slide onto Copy and lift. The hold is a
 * tracking LongPress (G-4.3): the touch press is never prevented (G-5.5), the
 * slide after the hold is the recognizer's (the list's `touch-action: none`
 * leaves no native pan to take it), and the lift chooses the item under the
 * finger. `window.aniTouch` is declared with the gesture module's cases.
 */
export async function MessagesTouch(): Promise<string> {
    injectLabCss()
    const logs = captureLogs()
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const chosen: string[] = []
    const presses: string[] = []
    const onDown = (event: PointerEvent) =>
        void presses.push(
            `${event.pointerType}${event.defaultPrevented ? ' prevented' : ''}`
        )
    addEventListener('pointerdown', onDown)
    let mounted = true
    try {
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
        await microtasks()
        await sample(mc, 30, () => 0)
        const centre = (element: Element) => {
            const box = rect(element)
            return { id: 1, x: box.x + box.w / 2, y: box.y + box.h / 2 }
        }
        const base = Date.now() / 1000
        await window.aniTouch(
            [
                {
                    type: 'start',
                    points: [centre(q(host, '[data-message-bubble="m3"]'))],
                    t: 0,
                },
            ],
            base
        )
        // the hold is a real timer (bed policy: 450 ms)
        await new Promise((done) => setTimeout(done, 560))
        await microtasks()
        const sheet = q(host, '[data-messages-sheet="m3"]')
        await sample(mc, 40, () => 0)
        const item = (id: string) => q(sheet, `[data-menu-item="${id}"]`)
        for (const [id, t] of [
            ['reaction:love', 600],
            ['action:copy', 616],
        ] as const) {
            await window.aniTouch(
                [{ type: 'move', points: [centre(item(id))], t }],
                base
            )
            await macrotask()
            if (!item(id).hasAttribute('data-highlighted'))
                throw new Error(`the touch slide did not highlight ${id}`)
        }
        await window.aniTouch([{ type: 'end', points: [], t: 632 }], base)
        await microtasks()
        expectState(chosen.join(', '), 'action:copy', 'choice')
        expectState(presses.join(', '), 'touch', 'touch presses')
        await sample(mc, 40, () => 0)
        if (host.querySelector('[data-messages-sheet]'))
            throw new Error('the sheet is still mounted after the choice')
        flushSync(() => root.unmount())
        mounted = false
        await microtasks()
        await macrotask()
        logs.restore()
        return `touch hold 560 ms, slide over Love to Copy, lift: Copy chosen; the touch press was not prevented; ${expectLogs('MessagesTouch', logs.logged)}`
    } finally {
        removeEventListener('pointerdown', onDown)
        logs.restore()
        if (mounted) flushSync(() => root.unmount())
        host.remove()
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
}
/** `MessagesTouch` dispatches through Chromium's DevTools protocol. */
export const chromiumOnly = ['MessagesTouch']
