// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { clearLayoutFaults, injectLayoutFault } from '../../fault'
import type { Box } from '../../geometry'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
import type { LayoutDiagnostic, LayoutGroup } from '../../types'
import { createRectModel } from '../rect_model'

// Pre-move pins for T-6.3. The direct DriveTake tests will replace the
// collaborators with recording ports; these characterize its public boundary
// while takeDrive still lives in the root.
const at = { x: 100, y: 50, w: 80, h: 40 }
const groups: LayoutGroup[] = []
const stops: (() => void)[] = []

function fixture() {
    const model = createRectModel()
    const mc = createManualClock()
    const group = createLayoutGroup({
        clock: mc.clock,
        motion: { duration: 0.4, timing: timing.linear() },
    })
    groups.push(group)
    function element(box: Box = at, parent: HTMLElement = document.body) {
        const e = document.createElement('div')
        e.style.transformOrigin = '20px 30px'
        parent.append(e)
        model.place(e, box)
        Object.defineProperty(e, 'offsetLeft', {
            configurable: true,
            get() {
                model.log.push('left')
                return model.layout(e).x
            },
        })
        Object.defineProperty(e, 'offsetTop', {
            configurable: true,
            get() {
                model.log.push('top')
                return model.layout(e).y
            },
        })
        return e
    }
    return { model, mc, group, element }
}

afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    clearLayoutFaults()
    for (const group of groups.splice(0)) group.dispose()
    layoutRuntime.setMode('animate')
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

function expectRefused(action: () => unknown, message: string): void {
    let error: unknown
    try {
        action()
    } catch (caught) {
        error = caught
    }
    expect(error).toBeInstanceOf(TypeError)
    expect(error).toMatchObject({
        code: 'ANI_INVALID_OPTIONS',
        message: expect.stringContaining(message),
    })
}

describe('take before the DriveTake move (§5.10)', () => {
    it('reads rect, layout size and computed style before layout offsets; a fresh take does not write', () => {
        const f = fixture()
        const el = f.element()
        el.style.translate = '2px 3px'
        f.group.add(el)
        const authored = el.style.cssText
        const set = vi.spyOn(el.style, 'setProperty')
        const remove = vi.spyOn(el.style, 'removeProperty')
        const before = f.group.stats
        f.model.reset()

        const handle = f.group.take(el)

        expect(f.model.log).toEqual(['rect', 'offset', 'style', 'left', 'top'])
        expect(f.group.stats).toMatchObject({
            rects: before.rects + 1,
            offsets: before.offsets + 1,
            styles: before.styles + 1,
            layoutOffsets: before.layoutOffsets + 2,
            holds: 1,
        })
        expect(handle.state).toBe('held')
        expect(handle.velocity).toEqual({ x: 0, y: 0 })
        expect(set).not.toHaveBeenCalled()
        expect(remove).not.toHaveBeenCalled()
        expect(el.style.cssText).toBe(authored)
    })

    it.each([
        true,
        false,
    ])('reads an undriven participant ancestor only after the element read batch (supported=%s)', (supported) => {
        const f = fixture()
        const parent = f.element({ x: 10, y: 20, w: 300, h: 200 })
        parent.style.scale = '2 3'
        if (!supported) parent.style.rotate = '15deg'
        const child = f.element(at, parent)
        f.group.add(parent)
        f.group.add(child)
        const before = f.group.stats
        const authored = child.style.cssText
        f.model.reset()

        if (supported) {
            expect(f.group.take(child).state).toBe('held')
        } else {
            expectRefused(
                () => f.group.take(child),
                'a participant ancestor cannot be measured'
            )
        }

        expect(f.model.log).toEqual([
            'rect',
            'offset',
            'style',
            'style',
            ...(supported ? ['left', 'top'] : []),
        ])
        expect(f.group.stats).toMatchObject({
            rects: before.rects + 1,
            offsets: before.offsets + 1,
            styles: before.styles + 2,
            layoutOffsets: before.layoutOffsets + (supported ? 2 : 0),
            holds: supported ? 1 : 0,
        })
        expect(child.style.cssText).toBe(authored)
    })

    it.each([
        ['rotate', 'the element cannot be driven'],
        ['zero', 'the element is zero-sized'],
        ['zoom', 'the element geometry is not supported'],
    ] as const)('rejects a %s retake without disturbing the old landing', async (invalid, message) => {
        const f = fixture()
        const wrapper = document.createElement('div')
        document.body.append(wrapper)
        const el = f.element(at, wrapper)
        f.group.add(el)
        const old = f.group.take(el)
        old.move({ x: 45, y: -12 })
        f.mc.frame(16)
        const completion = old.release({ x: 30, y: -3 })
        expect(old.state).toBe('released')
        let resolved = false
        void completion.then(() => {
            resolved = true
        })

        if (invalid === 'rotate') el.style.rotate = '15deg'
        else if (invalid === 'zero') f.model.place(el, { ...at, w: 0 })
        else wrapper.style.zoom = '2'
        const before = f.group.stats
        const written = el.style.cssText
        const set = vi.spyOn(el.style, 'setProperty')
        const remove = vi.spyOn(el.style, 'removeProperty')
        f.model.reset()

        expectRefused(() => f.group.take(el), message)

        expect(f.model.log).toEqual(['rect', 'offset', 'style'])
        expect(f.group.stats).toMatchObject({
            rects: before.rects + 1,
            offsets: before.offsets + 1,
            styles: before.styles + 1,
            layoutOffsets: before.layoutOffsets,
            holds: 1,
        })
        expect(old.state).toBe('released')
        expect(old.cancel()).toBe(completion)
        await Promise.resolve()
        expect(resolved).toBe(false)
        expect(set).not.toHaveBeenCalled()
        expect(remove).not.toHaveBeenCalled()
        expect(el.style.cssText).toBe(written)

        // The same landing can be caught once the presented geometry is valid.
        el.style.rotate = ''
        wrapper.style.zoom = ''
        f.model.place(el, at)
        const next = f.group.take(el)
        expect(next.state).toBe('held')
        expect(old.state).toBe('invalidated')
        await expect(completion).resolves.toBe('interrupted')
        expect(old.release()).toBe(completion)
    })

    it('a fault committing the caught landing restore returns a terminal handle without publishing a new hold', async () => {
        const f = fixture()
        const el = f.element()
        el.style.setProperty('translate', '2px 3px', 'important')
        el.style.setProperty('scale', '1 1')
        el.style.setProperty('opacity', '0.7')
        const authored = el.style.cssText
        f.group.add(el)
        const old = f.group.take(el)
        old.move({ x: 45, y: -12 })
        f.mc.frame(16)
        const completion = old.release({ x: 30, y: -3 })
        expect(old.state).toBe('released')
        const diagnostics: LayoutDiagnostic[] = []
        stops.push(
            layoutRuntime.onDiagnostic((event) => diagnostics.push(event))
        )
        const failure = new Error('retake restore')
        injectLayoutFault('write', failure)
        f.model.reset()

        const next = f.group.take(el)

        expect(f.model.log).toEqual(['rect', 'offset', 'style'])
        expect(next.state).toBe('invalidated')
        expect(old.state).toBe('invalidated')
        await expect(completion).resolves.toBe('interrupted')
        const terminal = next.release()
        expect(next.cancel()).toBe(terminal)
        await expect(terminal).resolves.toBe('invalidated')
        expect(f.group.stats.holds).toBe(0)
        expect(f.mc.clock.size).toBe(0)
        expect(el.style.cssText).toBe(authored)
        expect(
            diagnostics.find((event) => event.code === 'internal-error')
        ).toMatchObject({
            action: 'abort',
            error: failure,
        })
    })
})
