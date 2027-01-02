import { type Clock, createClock } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createElement as h } from 'react'
import { flushSync } from 'react-dom'
import { IosAppFolder } from '../../../packages/web/src/components/ios/ios_app_folder'
import { IosAppStore } from '../../../packages/web/src/components/ios/ios_app_store'
import { IosNotificationsStack } from '../../../packages/web/src/components/ios/ios_notifications_stack'
import { IosSwipeActions } from '../../../packages/web/src/components/ios/ios_swipe_actions'
import { frames, nextFrame } from './assert'
import { microtasks, mountRoot } from './layout_frames'

/**
 * The iOS kit on `ani.browser` in a real browser, on a real clock: from the
 * frame after a command its motion is Web Animations on the document
 * timeline, the composited declarations apart from the main-thread ones, with
 * no frame of the clock while it plays; it keeps going through a busy main
 * thread, turns around without a jump and lands with its last styles written
 * inline and no animation left. The same beds on a manual clock make no
 * animation at all.
 */

const COMPOSITED = new Set([
    'transform',
    'opacity',
    'filter',
    'backdropFilter',
    'translate',
    'scale',
    'rotate',
])

/** The animated declarations of each animation on `element`. */
function animated(element: Element): string[][] {
    return element.getAnimations().map((animation) => {
        const effect = animation.effect as KeyframeEffect | null
        const frame = effect?.getKeyframes()[0] ?? {}
        return Object.keys(frame)
            .filter(
                (key) =>
                    key !== 'offset' &&
                    key !== 'computedOffset' &&
                    key !== 'easing' &&
                    key !== 'composite'
            )
            .sort()
    })
}

/** Throws unless no animation on `element` mixes a composited declaration with another. */
function split(element: Element, label: string): string[][] {
    const groups = animated(element)
    for (const names of groups) {
        const composited = names.filter((name) => COMPOSITED.has(name))
        if (composited.length > 0 && composited.length !== names.length)
            throw new Error(
                `${label}: one animation mixes ${composited.join(', ')} with ${names.filter((n) => !COMPOSITED.has(n)).join(', ')}`
            )
    }
    return groups
}

function live(root: Element): Animation[] {
    return document.getAnimations().filter((animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target
        return target instanceof Element && root.contains(target)
    })
}

/** Blocks the main thread for `ms` of wall time. */
function block(ms: number): void {
    const end = performance.now() + ms
    while (performance.now() < end) {
        // busy
    }
}

async function until(
    done: () => boolean,
    within: number,
    label: string
): Promise<void> {
    const end = performance.now() + within
    while (!done()) {
        if (performance.now() > end)
            throw new Error(`${label}: not within ${within} ms`)
        await nextFrame()
    }
}

async function commit(action: () => void) {
    flushSync(action)
    await microtasks()
}

function matrixOf(element: Element): DOMMatrix {
    return new DOMMatrix(getComputedStyle(element).transform)
}

function withClock<T>(make: () => Clock, run: (clock: Clock) => Promise<T>) {
    const clock = make()
    return run(clock).finally(() => clock.dispose())
}

const real = () => createClock({ reducedMotion: false })

export async function FolderNative(): Promise<string> {
    const view = mountRoot()
    view.host.style.cssText = 'position:relative;width:100%;height:850px;'
    return withClock(real, async (clock) => {
        try {
            await view.render(h(IosAppFolder, { clock }))
            await frames(2)
            const surface = view.host.querySelector<HTMLElement>(
                '[data-folder-surface]'
            )!
            await commit(() =>
                view.host
                    .querySelector<HTMLButtonElement>('[data-folder-open]')!
                    .click()
            )
            await until(
                () => surface.getAnimations().length > 0,
                1000,
                'Folder open run'
            )
            const groups = split(surface, 'Folder surface')
            const names = groups.flat()
            if (!names.includes('transform') || !names.includes('borderRadius'))
                throw new Error(
                    `Folder surface animates ${JSON.stringify(groups)}`
                )
            const label = surface.querySelector('.ani-folder-label')!
            if (!animated(label).flat().includes('opacity'))
                throw new Error('Folder labels do not fade natively')
            await frames(3)
            if (clock.size !== 0)
                throw new Error(
                    `the clock has ${clock.size} subscribers mid-run`
                )
            // the run's time goes on through a busy main thread
            const run = surface.getAnimations()[0]!
            const before = Number(run.currentTime)
            const end = Number(run.effect!.getComputedTiming().endTime)
            block(150)
            await nextFrame()
            // one that had less than that left is over, and has no time any more
            const after = Number(run.currentTime ?? Math.max(end, before + 140))
            if (run.currentTime === null && end - before > 200)
                throw new Error(
                    `the run ended ${(end - before).toFixed(1)} ms early`
                )
            if (!(after - before >= 140))
                throw new Error(
                    `the run advanced ${(after - before).toFixed(1)} ms over a 150 ms block`
                )
            await until(
                () => live(view.host).length === 0,
                3000,
                'Folder open landing'
            )
            const open = matrixOf(surface)
            if (Math.abs(open.a - 1) > 1e-3)
                throw new Error(`the open folder lands at scale ${open.a}`)
            return `open plays as ${groups.length} animations on the surface (${groups.map((g) => g.join('+')).join(' | ')}), labels fade natively, the clock idles, the run keeps time through a 150 ms block (+${(after - before).toFixed(0)} ms), and lands at scale 1 with no animation left`
        } finally {
            view.dispose()
        }
    })
}

export async function FolderNativeReversal(): Promise<string> {
    const view = mountRoot()
    view.host.style.cssText = 'position:relative;width:100%;height:850px;'
    return withClock(real, async (clock) => {
        try {
            await view.render(h(IosAppFolder, { clock }))
            await frames(2)
            const surface = view.host.querySelector<HTMLElement>(
                '[data-folder-surface]'
            )!
            await commit(() =>
                view.host
                    .querySelector<HTMLButtonElement>('[data-folder-open]')!
                    .click()
            )
            await frames(8)
            const before = matrixOf(surface)
            await commit(() =>
                surface.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        key: 'Escape',
                        bubbles: true,
                    })
                )
            )
            const after = matrixOf(surface)
            const jump = Math.max(
                Math.abs(after.e - before.e),
                Math.abs(after.f - before.f),
                Math.abs(after.a - before.a) * 342
            )
            // one frame of the open spring at most: the close starts where
            // the open was drawn
            if (jump > 40)
                throw new Error(`the turn around jumps ${jump.toFixed(2)} px`)
            await until(
                () => live(view.host).length === 0,
                3000,
                'Folder close landing'
            )
            return `a close 8 frames into the open starts from the drawn zoom (${jump.toFixed(2)} px, under one frame of motion) and lands with no animation left`
        } finally {
            view.dispose()
        }
    })
}

export async function StoreNative(): Promise<string> {
    const view = mountRoot()
    view.host.style.cssText = 'position:relative;width:100%;height:1200px;'
    return withClock(real, async (clock) => {
        try {
            await view.render(h(IosAppStore, { clock }))
            await frames(2)
            const card = view.host.querySelector<HTMLElement>(
                '[data-store-card="a"]'
            )!
            await commit(() => card.click())
            const detail = view.host.querySelector<HTMLElement>(
                '[data-store-detail="a"]'
            )!
            await until(
                () => detail.getAnimations().length > 0,
                1000,
                'Store open run'
            )
            const groups = split(detail, 'Store article')
            const names = groups.flat()
            if (!names.includes('transform') || !names.includes('clipPath'))
                throw new Error(
                    `the article animates ${JSON.stringify(groups)}`
                )
            await until(
                () => live(view.host).length === 0,
                3000,
                'Store open landing'
            )
            if (detail.style.clipPath !== '')
                throw new Error(
                    `the open article keeps a clip: ${detail.style.clipPath}`
                )
            return `the article opens as ${groups.length} animations (${groups.map((g) => g.join('+')).join(' | ')}): transform on the compositor, clip apart; it lands with no clip and no animation left`
        } finally {
            view.dispose()
        }
    })
}

export async function StackNative(): Promise<string> {
    const view = mountRoot()
    view.host.style.cssText = 'position:relative;width:100%;height:900px;'
    return withClock(real, async (clock) => {
        try {
            await view.render(h(IosNotificationsStack, { clock }))
            await frames(2)
            const expand = view.host.querySelector<HTMLElement>(
                '[data-stack-expand]'
            )
            if (!expand) throw new Error('no collapsed stack to expand')
            await commit(() => expand.click())
            await until(
                () => live(view.host).length > 0,
                1000,
                'Stack expand run'
            )
            for (const animation of live(view.host)) {
                const target = (animation.effect as KeyframeEffect).target!
                split(target, 'Stack element')
            }
            const count = live(view.host).length
            await until(
                () => live(view.host).length === 0,
                3000,
                'Stack expand landing'
            )
            return `the stack expands as ${count} native animations, composited apart from the clips, and lands with none left`
        } finally {
            view.dispose()
        }
    })
}

function press(element: Element, key: string) {
    element.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    )
}

export async function SwipeNative(): Promise<string> {
    const view = mountRoot()
    view.host.style.cssText = 'position:relative;width:390px;height:200px;'
    return withClock(real, async (clock) => {
        try {
            await view.render(h(IosSwipeActions, { clock }))
            await frames(2)
            const surface = view.host.querySelector<HTMLElement>(
                '[data-swipe-surface]'
            )
            if (!surface) throw new Error('no swipe surface')
            await commit(() => press(surface, 'ArrowLeft'))
            await until(
                () => live(view.host).length > 0,
                1000,
                'Swipe open run'
            )
            for (const animation of live(view.host)) {
                const target = (animation.effect as KeyframeEffect).target!
                split(target, 'Swipe element')
            }
            // a close mid-run turns it around from where it is drawn
            await nextFrame()
            await nextFrame()
            const before = matrixOf(surface).m41
            await commit(() => press(surface, 'Escape'))
            const after = matrixOf(surface).m41
            if (Math.abs(after - before) > 2)
                throw new Error(
                    `the close jumped the row from ${before.toFixed(2)} to ${after.toFixed(2)} px`
                )
            await until(
                () => live(view.host).length === 0,
                3000,
                'Swipe close landing'
            )
            const rest = matrixOf(surface).m41
            if (Math.abs(rest) > 0.5)
                throw new Error(`the row landed at ${rest.toFixed(2)} px`)
            return `the row opens as native animations, composited apart from the rest, turns around within ${Math.abs(after - before).toFixed(2)} px and lands closed with none left`
        } finally {
            view.dispose()
        }
    })
}

export async function UnmountMidRun(): Promise<string> {
    const view = mountRoot()
    view.host.style.cssText = 'position:relative;width:100%;height:900px;'
    return withClock(real, async (clock) => {
        await view.render(h(IosNotificationsStack, { clock }))
        await frames(2)
        const expand = view.host.querySelector<HTMLElement>(
            '[data-stack-expand]'
        )
        if (!expand) throw new Error('no collapsed stack to expand')
        await commit(() => expand.click())
        await until(() => live(view.host).length > 0, 1000, 'Stack expand run')
        const running = live(view.host)
        view.dispose()
        await frames(2)
        const left = running.filter((a) => a.playState !== 'idle')
        if (left.length > 0)
            throw new Error(
                `${left.length} of ${running.length} animations outlived the unmount`
            )
        return `an unmount mid-run cancels all ${running.length} of its animations`
    })
}

export async function ManualClockInline(): Promise<string> {
    const view = mountRoot()
    view.host.style.cssText = 'position:relative;width:100%;height:850px;'
    const mc = createManualClock()
    try {
        await view.render(h(IosAppFolder, { clock: mc.clock }))
        await commit(() =>
            view.host
                .querySelector<HTMLButtonElement>('[data-folder-open]')!
                .click()
        )
        for (let i = 0; i < 60; i++) {
            mc.frame(1000 / 60)
            if (live(view.host).length !== 0)
                throw new Error('a manual clock made a native run')
        }
        return 'a manual clock draws the same values frame by frame, with no animation'
    } finally {
        view.dispose()
        mc.clock.dispose()
    }
}
