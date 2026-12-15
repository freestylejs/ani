// @vitest-environment jsdom

import { isAniError, timing } from '@freestylejs/ani-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import type { Box } from '../geometry'
import { createLayoutGroup } from '../scope'

/**
 * `promote` (§6): layout owns `will-change` only while it moves a node, only
 * where the element has no inline `will-change` of its own, and gives the
 * declaration back byte for byte on every way a drive ends.
 */

const motion = {
    type: 'timing' as const,
    duration: 0.2,
    timing: timing.linear(),
}
const HINT = 'translate, scale'

function place(element: HTMLElement, box: Box): void {
    element.getBoundingClientRect = () =>
        ({
            x: box.x,
            y: box.y,
            left: box.x,
            top: box.y,
            right: box.x + box.w,
            bottom: box.y + box.h,
            width: box.w,
            height: box.h,
            toJSON: () => ({}),
        }) as DOMRect
    Object.defineProperty(element, 'offsetWidth', {
        configurable: true,
        value: Math.round(box.w),
    })
    Object.defineProperty(element, 'offsetHeight', {
        configurable: true,
        value: Math.round(box.h),
    })
}

beforeEach(() => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((elt: Element) => {
        const raw = real(elt)
        const html = elt as HTMLElement
        return new Proxy(raw, {
            get(target, prop, receiver) {
                if (prop === 'translate') return html.style.translate || 'none'
                if (prop === 'scale') return html.style.scale || 'none'
                if (prop === 'rotate') return html.style.rotate || 'none'
                if (prop === 'transform') return html.style.transform || 'none'
                if (prop === 'transformOrigin') return '0px 0px'
                if (prop === 'transitionDuration') return '0s'
                if (prop === 'transitionDelay') return '0s'
                if (prop === 'transitionProperty') return 'none'
                const value = Reflect.get(target, prop, receiver)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** One participant at x = 0 with a baseline flush done; `move` starts a run. */
async function setup(
    style = '',
    options: { promote?: boolean } = { promote: true }
) {
    const clock = createManualClock()
    const group = createLayoutGroup({ clock: clock.clock, motion })
    const element = document.createElement('div')
    element.style.cssText = style
    document.body.append(element)
    place(element, { x: 0, y: 0, w: 100, h: 40 })
    group.add(element, options)
    await group.flush()
    const move = (x: number) => {
        group.capture()
        place(element, { x, y: 0, w: 100, h: 40 })
        return group.flush()
    }
    return { clock, group, element, move }
}

function hint(element: HTMLElement): [string, string] {
    return [
        element.style.getPropertyValue('will-change'),
        element.style.getPropertyPriority('will-change'),
    ]
}

describe('§6 promote: will-change while layout moves the node', () => {
    it('is off by default: no will-change is ever written', async () => {
        const { clock, group, element, move } = await setup('', {})
        const run = move(50)
        clock.frames(3)
        expect(element.style.translate).not.toBe('')
        expect(hint(element)).toEqual(['', ''])
        clock.frames(30)
        await run
        group.dispose()
    })

    it("lands with the first pose write, holds through the run and restores the author's declarations byte for byte at settle", async () => {
        const authored = 'color: red; margin-left: 2px;'
        const { clock, group, element, move } = await setup(authored)
        // a resting node is not promoted
        expect(hint(element)).toEqual(['', ''])
        const run = move(50)
        // one commit: the t = 0 pose and the hint
        expect(element.style.translate).toBe('-50px 0px')
        expect(hint(element)).toEqual([HINT, 'important'])
        clock.frames(5)
        expect(hint(element)).toEqual([HINT, 'important'])
        clock.frames(30)
        expect(await run).toEqual({ status: 'ended', snapped: [] })
        expect(element.style.cssText).toBe(authored)
        group.dispose()
    })

    it('never replaces an inline will-change the element already has', async () => {
        const authored = 'will-change: opacity; color: red;'
        const { clock, group, element, move } = await setup(authored)
        const run = move(50)
        clock.frames(5)
        expect(element.style.translate).not.toBe('')
        expect(hint(element)).toEqual(['opacity', ''])
        clock.frames(30)
        await run
        expect(element.style.cssText).toBe(authored)
        group.dispose()
    })

    it('an interruption keeps the one hint; the retargeted run restores once', async () => {
        const authored = 'color: red;'
        const { clock, group, element, move } = await setup(authored)
        const writes: string[] = []
        const setProperty = element.style.setProperty.bind(element.style)
        element.style.setProperty = (property, value, priority) => {
            if (property === 'will-change') writes.push(String(value))
            setProperty(property, value, priority)
        }
        const first = move(50)
        clock.frames(3)
        const second = move(120)
        clock.frames(3)
        expect(hint(element)).toEqual([HINT, 'important'])
        clock.frames(40)
        expect((await first).status).toBe('interrupted')
        expect((await second).status).toBe('ended')
        // written once, then removed once by the restore
        expect(writes).toEqual([HINT])
        expect(element.style.cssText).toBe(authored)
        group.dispose()
    })

    it('a held node is promoted from its first frame and given back when its landing settles', async () => {
        const authored = 'color: red;'
        const { clock, group, element } = await setup(authored)
        const handle = group.take(element)
        clock.frames(1)
        expect(hint(element)).toEqual([HINT, 'important'])
        handle.move({ x: 30, y: 0 })
        clock.frames(2)
        expect(hint(element)).toEqual([HINT, 'important'])
        const done = handle.release()
        clock.frames(40)
        expect(await done).toBe('ended')
        expect(element.style.cssText).toBe(authored)
        group.dispose()
    })

    it('turning promote off mid-run gives the hint back at the next frame; the run goes on', async () => {
        const authored = 'color: red;'
        const { clock, group, element, move } = await setup(authored)
        const run = move(50)
        clock.frames(2)
        expect(hint(element)).toEqual([HINT, 'important'])
        group.set(element, { promote: false })
        clock.frames(1)
        expect(hint(element)).toEqual(['', ''])
        clock.frames(2)
        expect(element.style.translate).not.toBe('')
        expect(hint(element)).toEqual(['', ''])
        clock.frames(40)
        await run
        expect(element.style.cssText).toBe(authored)
        group.dispose()
    })

    it('turning promote on mid-run applies from the flush that retargets the node', async () => {
        const authored = 'color: red;'
        const { clock, group, element, move } = await setup(authored, {})
        const first = move(50)
        clock.frames(2)
        group.set(element, { promote: true })
        clock.frames(1)
        expect(hint(element)).toEqual(['', ''])
        const second = move(120)
        expect(hint(element)).toEqual([HINT, 'important'])
        clock.frames(40)
        await first
        await second
        expect(element.style.cssText).toBe(authored)
        group.dispose()
    })

    it('dispose mid-run restores the declarations byte for byte', async () => {
        const authored = 'color: red;'
        const { clock, group, element, move } = await setup(authored)
        void move(50)
        clock.frames(2)
        expect(hint(element)).toEqual([HINT, 'important'])
        group.dispose()
        expect(element.style.cssText).toBe(authored)
    })

    it('removal and finish() mid-run restore the declarations byte for byte', async () => {
        const authored = 'color: red;'
        for (const end of ['remove', 'finish'] as const) {
            const clock = createManualClock()
            const group = createLayoutGroup({ clock: clock.clock, motion })
            const element = document.createElement('div')
            element.style.cssText = authored
            document.body.append(element)
            place(element, { x: 0, y: 0, w: 100, h: 40 })
            const remove = group.add(element, { promote: true })
            await group.flush()
            group.capture()
            place(element, { x: 50, y: 0, w: 100, h: 40 })
            void group.flush()
            clock.frames(2)
            expect(hint(element)).toEqual([HINT, 'important'])
            if (end === 'remove') remove()
            else group.finish()
            clock.frames(2)
            expect(element.style.cssText, end).toBe(authored)
            group.dispose()
            element.remove()
        }
    })

    it("another writer's will-change mid-run is theirs: layout stops writing it and never restores over it", async () => {
        const { clock, group, element, move } = await setup('')
        const run = move(50)
        clock.frames(2)
        // a plain inline write replaces layout's important declaration
        element.style.setProperty('will-change', 'transform')
        group.capture()
        await group.flush()
        clock.frames(2)
        expect(hint(element)).toEqual(['transform', ''])
        // that writer gives its own value back before the settle
        element.style.removeProperty('will-change')
        clock.frames(40)
        await run
        expect(hint(element)).toEqual(['', ''])
        expect(element.style.cssText).not.toContain('will-change')
        group.dispose()
    })

    it('two promoted nodes each own and restore their own declaration', async () => {
        const clock = createManualClock()
        const group = createLayoutGroup({ clock: clock.clock, motion })
        const a = document.createElement('div')
        const b = document.createElement('div')
        a.style.cssText = 'color: red;'
        b.style.cssText = 'will-change: opacity;'
        document.body.append(a, b)
        place(a, { x: 0, y: 0, w: 100, h: 40 })
        place(b, { x: 0, y: 50, w: 100, h: 40 })
        group.add(a, { promote: true })
        group.add(b, { promote: true })
        await group.flush()
        group.capture()
        place(a, { x: 50, y: 0, w: 100, h: 40 })
        place(b, { x: 50, y: 50, w: 100, h: 40 })
        const run = group.flush()
        clock.frames(2)
        expect(hint(a)).toEqual([HINT, 'important'])
        expect(hint(b)).toEqual(['opacity', ''])
        clock.frames(40)
        await run
        expect(a.style.cssText).toBe('color: red;')
        expect(b.style.cssText).toBe('will-change: opacity;')
        group.dispose()
    })

    it('rejects a non-boolean promote with ANI_INVALID_OPTIONS', () => {
        const group = createLayoutGroup({})
        const element = document.createElement('div')
        document.body.append(element)
        try {
            group.add(element, { promote: 'yes' as never })
            expect.unreachable()
        } catch (error) {
            expect(isAniError(error)).toBe(true)
            expect(error).toBeInstanceOf(TypeError)
            expect((error as { code?: string }).code).toBe(
                'ANI_INVALID_OPTIONS'
            )
        }
        group.dispose()
    })
})
