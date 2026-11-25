// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import type { Box } from '../../geometry'
import { linkPresence } from '../../presence_link'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
import type {
    LayoutDiagnostic,
    LayoutGroup,
    LayoutGroupOptions,
} from '../../types'
import { createRectModel } from '../rect_model'

const groups: LayoutGroup[] = []
const stops: (() => void)[] = []
const box = (x: number, y = 0, w = 100, h = 40): Box => ({ x, y, w, h })

function fixture(options: LayoutGroupOptions = {}) {
    const model = createRectModel()
    const mc = createManualClock()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const group = createLayoutGroup({
        motion: { duration: 0.4, timing: timing.linear() },
        ...options,
        clock: mc.clock,
    })
    groups.push(group)
    function element(
        at: Box,
        parent: HTMLElement | ShadowRoot = document.body
    ) {
        const el = document.createElement('div')
        el.style.transformOrigin = '50% 50%'
        parent.append(el)
        model.place(el, at)
        Object.defineProperty(el, 'offsetLeft', {
            configurable: true,
            get: () => model.layout(el).x,
        })
        Object.defineProperty(el, 'offsetTop', {
            configurable: true,
            get: () => model.layout(el).y,
        })
        return el
    }
    async function baseline() {
        group.capture()
        await group.flush()
    }
    return { model, mc, group, element, baseline }
}

afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    for (const group of groups.splice(0)) group.dispose()
    layoutRuntime.setMode('animate')
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

it('a stale remover leaves the replacement registration, claim and shared root listeners alive', async () => {
    const f = fixture()
    const host = document.createElement('div')
    document.body.append(host)
    const root = host.attachShadow({ mode: 'closed' })
    const el = f.element(box(0), root)
    const options = { layoutId: 'card', radius: false }
    const remove = f.group.add(el, options)
    await f.baseline()

    remove()
    const removeAgain = f.group.add(el, options)
    await Promise.resolve()
    const documentRemoved = vi.spyOn(document, 'removeEventListener')
    const rootRemoved = vi.spyOn(root, 'removeEventListener')
    remove()
    await Promise.resolve()
    expect(
        documentRemoved.mock.calls.filter(([type]) => type === 'scroll')
    ).toHaveLength(0)
    expect(
        rootRemoved.mock.calls.filter(([type]) => type === 'scroll')
    ).toHaveLength(0)

    const other = createLayoutGroup({ clock: f.mc.clock })
    groups.push(other)
    expect(() => other.add(el)).toThrow(
        /ANI_INVALID_OPTIONS|already registered/
    )
    f.group.capture()
    f.model.place(el, box(200))
    const run = f.group.flush()
    expect(f.group.stats.tracks).toBe(1)
    expect(f.model.rect(el).x).toBeCloseTo(0, 6)
    f.mc.frames(60)
    await expect(run).resolves.toEqual({ status: 'ended', snapped: [] })

    removeAgain()
    await Promise.resolve()
    expect(
        documentRemoved.mock.calls.filter(([type]) => type === 'scroll')
    ).toHaveLength(1)
    expect(
        rootRemoved.mock.calls.filter(([type]) => type === 'scroll')
    ).toHaveLength(1)
})

it('the kill switch emits neither snaps nor disabled diagnostics for resting participants', async () => {
    const onSnap = vi.fn()
    const f = fixture({ onSnap })
    const a = f.element(box(0))
    f.group.add(a, { layoutId: 'resting' })
    await f.baseline()
    const removed = vi.spyOn(document, 'removeEventListener')
    const added = vi.spyOn(document, 'addEventListener')
    const diagnostic = vi.fn()
    stops.push(layoutRuntime.onDiagnostic(diagnostic))
    layoutRuntime.setMode('snap')
    expect(onSnap).not.toHaveBeenCalled()
    expect(diagnostic).not.toHaveBeenCalled()
    expect(f.group.stats.tracks).toBe(0)
    expect(f.mc.clock.size).toBe(0)
    expect(
        removed.mock.calls.filter(([type]) => type === 'scroll')
    ).toHaveLength(1)
    layoutRuntime.setMode('animate')
    expect(added.mock.calls.filter(([type]) => type === 'scroll')).toHaveLength(
        1
    )
})

it('a nested finish from onSnap leaves the next standalone finish able to publish', async () => {
    const onSnap = vi.fn((): void => {
        f.group.finish()
    })
    const f = fixture({ onSnap })
    const bad = f.element(box(0))
    bad.style.rotate = '10deg'
    const removeBad = f.group.add(bad)
    const good = f.element(box(100))
    f.group.add(good)
    f.group.capture()
    f.model.place(bad, box(50))
    await f.group.flush()
    expect(onSnap).toHaveBeenCalledTimes(1)
    removeBad()
    f.group.capture()
    f.model.place(good, box(200))
    const run = f.group.flush()
    const done = vi.fn()
    void run.then(done)
    expect(f.group.stats.tracks).toBe(1)
    f.group.finish()
    await Promise.resolve()
    expect(done).toHaveBeenCalledExactlyOnceWith({
        status: 'ended',
        snapped: [],
    })
})

it('runtime snaps preserve each run id and restore the surrounding diagnostic run', async () => {
    const other = document.implementation.createHTMLDocument('other')
    let adopted = false
    const f = fixture({
        onSnap() {
            if (adopted) return
            adopted = true
            other.body.append(during)
            f.group.capture()
        },
    })
    const a = f.element(box(0))
    const b = f.element(box(0, 100))
    const during = f.element(box(0, 200))
    const after = f.element(box(0, 300))
    for (const el of [a, b, during, after]) f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))
    const first = f.group.flush()
    f.mc.frame(16)
    f.group.capture()
    f.model.place(b, box(200, 100))
    const second = f.group.flush()
    expect(f.group.stats.tracks).toBe(2)
    const events: LayoutDiagnostic[] = []
    stops.push(layoutRuntime.onDiagnostic((event) => events.push(event)))
    layoutRuntime.setMode('snap')
    const snaps = events.filter((event) => event.code === 'runtime-disabled')
    expect(snaps.map((event) => event.element)).toEqual([a, b])
    expect(snaps[0]!.run).not.toBeNull()
    expect(snaps[1]!.run).not.toBeNull()
    expect(snaps[0]!.run).not.toBe(snaps[1]!.run)
    expect(events.find((event) => event.element === during)).toMatchObject({
        code: 'document-mismatch',
        run: snaps[0]!.run,
    })
    other.body.append(after)
    f.group.capture()
    expect(events.find((event) => event.element === after)).toMatchObject({
        code: 'document-mismatch',
        run: null,
    })
    await expect(first).resolves.toMatchObject({ status: 'disabled' })
    await expect(second).resolves.toMatchObject({ status: 'disabled' })
})

it('the kill switch completes an active crossfade without reviving its exiting follower', async () => {
    const f = fixture()
    const old = f.element(box(0))
    const options = { layoutId: 'card', radius: false }
    const remove = f.group.add(old, options)
    let exiting = false
    stops.push(
        linkPresence(old, {
            get exiting() {
                return exiting
            },
            opacity: false,
            hold() {
                // Presence remains mounted until this test removes it.
            },
        })
    )
    await f.baseline()
    exiting = true
    f.group.capture()
    const lead = f.element(box(300))
    f.group.add(lead, options)
    const run = f.group.flush()
    f.mc.frame(16)
    expect(old.style.opacity).not.toBe('')
    expect(old.hasAttribute('inert')).toBe(true)
    layoutRuntime.setMode('snap')
    await expect(run).resolves.toMatchObject({ status: 'disabled' })
    expect(lead.style.opacity).toBe('')
    expect(old.style.opacity).toBe('0')
    expect(old.hasAttribute('inert')).toBe(true)
    expect(f.mc.clock.size).toBe(0)
    remove()
    expect(old.style.opacity).toBe('')
    expect(old.hasAttribute('inert')).toBe(false)
})

it('ordinary removal delays stopping the clock until a same-task replacement can start', async () => {
    const f = fixture()
    const el = f.element(box(0))
    const remove = f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(100))
    const first = f.group.flush()
    const firstDone = vi.fn()
    void first.then(firstDone)
    f.mc.frame(16)
    expect(f.mc.clock.size).toBe(1)
    remove()
    expect(f.mc.clock.size).toBe(1)
    f.group.add(el)
    f.group.capture()
    f.model.place(el, box(200))
    const second = f.group.flush()
    expect(f.group.stats.tracks).toBe(1)
    await Promise.resolve()
    expect(f.mc.clock.size).toBe(1)
    expect(firstDone).toHaveBeenCalledExactlyOnceWith({
        status: 'disposed',
        snapped: [],
    })
    f.mc.frames(60)
    await expect(second).resolves.toEqual({ status: 'ended', snapped: [] })
    expect(f.mc.clock.size).toBe(0)
})

it.each([
    'key',
    'adoption',
] as const)('%s stops the last drive synchronously', async (cause) => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el, { layoutKey: 'before' })
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(100))
    const run = f.group.flush()
    const done = vi.fn()
    void run.then(done)
    f.mc.frame(16)
    expect(f.mc.clock.size).toBe(1)
    if (cause === 'key') {
        f.group.set(el, { layoutKey: 'after' })
    } else {
        document.implementation.createHTMLDocument('other').body.append(el)
        f.group.capture()
    }
    expect(f.mc.clock.size).toBe(0)
    expect(f.group.stats.tracks).toBe(0)
    await Promise.resolve()
    expect(done).toHaveBeenCalledExactlyOnceWith({
        status: 'disposed',
        snapped: [],
    })
})

it('resetting a moving ancestor does not shift the live descendant hold target', async () => {
    const f = fixture()
    const parent = f.element(box(0, 0, 400, 100))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent, { layoutKey: 'before' })
    f.group.add(child)
    await f.baseline()
    f.group.capture()
    f.model.place(parent, box(200, 0, 400, 100))
    f.model.place(child, box(220, 20))
    const run = f.group.flush()
    f.mc.frame(16)
    expect(f.model.rect(parent).x).toBeLessThan(200)
    const hold = f.group.take(child)
    hold.move({ x: 0, y: 20 })
    f.mc.frame(16)
    const held = f.model.rect(child)
    f.group.set(parent, { layoutKey: 'after' })
    expect(parent.style.translate).toBe('')
    expect(f.model.rect(child).x).not.toBeCloseTo(held.x, 6)
    expect(f.mc.clock.size).toBe(1)
    f.mc.frame(16)
    expect(hold.state).toBe('held')
    expect(f.model.rect(child).x).toBeCloseTo(held.x, 6)
    expect(f.model.rect(child).y).toBeCloseTo(held.y, 6)
    const landing = hold.cancel()
    f.mc.frames(60)
    await expect(landing).resolves.toBe('ended')
    await expect(run).resolves.toEqual({ status: 'ended', snapped: [] })
    expect(f.model.rect(child)).toEqual(box(220, 20))
})

it('a key reset forgets the captured lead before an ensuing removal can retain it', async () => {
    const f = fixture({ retain: 1 })
    const old = f.element(box(0))
    const options = { layoutId: 'card', radius: false }
    const remove = f.group.add(old, { ...options, layoutKey: 'before' })
    await f.baseline()
    f.group.capture()
    f.model.place(old, box(100))
    const running = f.group.flush()
    f.mc.frame(16)
    f.group.capture()
    f.group.set(old, { ...options, layoutKey: 'after' })
    remove()
    old.remove()
    const next = f.element(box(300))
    f.group.add(next, options)
    const report = f.group.flush()
    expect(f.model.rect(next)).toEqual(box(300))
    expect(f.group.stats.tracks).toBe(0)
    f.mc.frames(60)
    await expect(running).resolves.toMatchObject({ status: 'disposed' })
    await expect(report).resolves.toEqual({
        status: 'stale',
        snapped: [{ element: next, reason: 'stale' }],
    })
})

it('set transfers shared listener ownership in both directions', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    const added = vi.spyOn(document, 'addEventListener')
    const removed = vi.spyOn(document, 'removeEventListener')
    f.group.set(el, { layoutId: 'shared' })
    expect(added.mock.calls.filter(([type]) => type === 'scroll')).toHaveLength(
        1
    )
    f.group.set(el, {})
    await Promise.resolve()
    expect(
        removed.mock.calls.filter(([type]) => type === 'scroll')
    ).toHaveLength(1)
})

it('add and set validate before terminal or missing-registration noops', () => {
    const f = fixture()
    const el = f.element(box(0))
    const invalid = { layout: 'invalid' as never }
    expect(() => f.group.set(el, invalid)).toThrow(/ANI_INVALID_OPTIONS/)
    f.group.dispose()
    expect(() => f.group.add(el, invalid)).toThrow(/ANI_INVALID_OPTIONS/)
})

it('invalid add does not bind the group to the rejected document', async () => {
    const f = fixture()
    const other = document.implementation.createHTMLDocument('other')
    const rejected = other.createElement('div')
    other.body.append(rejected)
    expect(() => f.group.add(rejected, { layout: 'invalid' as never })).toThrow(
        /ANI_INVALID_OPTIONS/
    )
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(100))
    const run = f.group.flush()
    expect(f.group.stats.tracks).toBe(1)
    f.mc.frames(60)
    await expect(run).resolves.toEqual({ status: 'ended', snapped: [] })
})

it.each([
    'reset',
    'remove',
] as const)('taking a moving descendant immediately after ancestor %s baselines from its own rect', async (cause) => {
    const f = fixture()
    const parent = f.element(box(0, 0, 500, 200))
    const child = f.element(box(20, 20), parent)
    const remove = f.group.add(parent, { layoutKey: 'before' })
    f.group.add(child)
    await f.baseline()
    f.group.capture()
    f.model.place(parent, box(200, 0, 500, 200))
    f.model.place(child, box(320, 20))
    const run = f.group.flush()
    f.mc.frame(16)
    f.group.set(parent, { layoutKey: 'after' })
    if (cause === 'remove') remove()
    const before = f.model.rect(child)
    const hold = f.group.take(child)
    hold.move({ x: 0, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(child).x).toBeCloseTo(before.x, 6)
    expect(f.model.rect(child).y).toBeCloseTo(before.y, 6)
    const landing = hold.cancel()
    f.mc.frames(60)
    await landing
    await run
})

it('changing motion on a registered participant retargets its live track', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(200))
    const first = f.group.flush()
    f.mc.frame(16)
    f.group.capture()
    f.group.set(el, { motion: { duration: 0.1, timing: timing.linear() } })
    const second = f.group.flush()
    f.mc.frames(12)
    expect(f.model.rect(el)).toEqual(box(200))
    expect(f.group.stats.tracks).toBe(0)
    await first
    await second
})

it('retained handoff preserves the captured lead radius', async () => {
    const f = fixture({ retain: 1 })
    const old = f.element(box(0))
    const next = f.element(box(300))
    const corner = 'border-top-left-radius'
    old.style.setProperty(corner, '20px')
    next.style.setProperty(corner, '0px')
    const options = { layoutId: 'radius', radius: true }
    const remove = f.group.add(old, options)
    await f.baseline()
    f.group.capture()
    remove()
    old.remove()
    f.group.add(next, options)
    const run = f.group.flush()
    expect(f.model.rect(next).x).toBeCloseTo(0, 6)
    expect(Number.parseFloat(next.style.getPropertyValue(corner))).toBeCloseTo(
        20,
        6
    )
    f.mc.frames(60)
    await expect(run).resolves.toEqual({ status: 'ended', snapped: [] })
    expect(next.style.getPropertyValue(corner)).toBe('0px')
})

it('dev ancestor checks stop at a registered transformed ancestor', async () => {
    const f = fixture()
    const parent = f.element(box(0, 0, 400, 100))
    parent.style.scale = '2'
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    expect(console.warn).not.toHaveBeenCalledWith(
        expect.stringContaining('ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM')
    )
})

it('dev checks warn about a foreign important write on a live layout track', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(200))
    const run = f.group.flush()
    f.mc.frame(16)
    el.style.setProperty('translate', '50px 0px', 'important')
    f.group.capture()
    expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('ANI_DEV_LAYOUT_OWNED_WRITE')
    )
    f.group.finish()
    await run
})

it('adoption forgets a shared lead and its still-live retained history', async () => {
    const f = fixture({ retain: 5 })
    const options = { layoutId: 'shared', radius: false }
    const old = f.element(box(0))
    const remove = f.group.add(old, options)
    await f.baseline()
    f.group.capture()
    remove()
    old.remove()
    const adopted = f.element(box(100))
    f.group.add(adopted, options)
    const first = f.group.flush()
    expect(f.model.rect(adopted).x).toBeCloseTo(0, 6)
    f.mc.frames(60)
    await expect(first).resolves.toEqual({ status: 'ended', snapped: [] })
    const other = document.implementation.createHTMLDocument('other')
    other.body.append(adopted)
    f.group.capture()
    const late = f.element(box(300))
    f.group.add(late, options)
    const second = f.group.flush()
    expect(f.model.rect(late)).toEqual(box(300))
    expect(f.group.stats.tracks).toBe(0)
    await expect(second).resolves.toEqual({
        status: 'stale',
        snapped: [{ element: late, reason: 'stale' }],
    })
})

it('an adoption pass does not visit a registration appended by its diagnostic callback', async () => {
    const f = fixture()
    const first = f.element(box(0))
    const second = f.element(box(100))
    f.group.add(first)
    await f.baseline()
    const other = document.implementation.createHTMLDocument('other')
    const evicted: HTMLElement[] = []
    stops.push(
        layoutRuntime.onDiagnostic((event) => {
            if (event.code !== 'document-mismatch' || !event.element) return
            evicted.push(event.element)
            if (event.element === first) {
                f.group.add(second)
                other.body.append(second)
            }
        })
    )
    other.body.append(first)
    f.group.capture()
    expect(evicted).toEqual([first])
    f.group.capture()
    expect(evicted).toEqual([first, second])
})

it('a retained moving lead hands its drawn velocity to the new lead', async () => {
    const f = fixture({ retain: 1 })
    const options = { layoutId: 'velocity', radius: false }
    const old = f.element(box(0))
    const remove = f.group.add(old, options)
    await f.baseline()
    f.group.capture()
    f.model.place(old, box(200))
    const first = f.group.flush()
    f.mc.frame(16)
    f.mc.frame(16)
    const drawn = f.model.rect(old)
    expect(drawn.x).toBeGreaterThan(0)
    f.group.capture()
    remove()
    old.remove()
    const next = f.element(box(-200))
    f.group.add(next, options)
    const second = f.group.flush()
    expect(f.group.stats.tracks).toBe(1)
    expect(f.model.rect(next).x).toBeCloseTo(drawn.x, 6)
    const hold = f.group.take(next)
    expect(hold.velocity.x).toBeCloseTo(500, 6)
    expect(hold.velocity.y).toBeCloseTo(0, 6)
    f.group.dispose()
    await first
    await second
})

it('a closed scope does not retry observer teardown after a disconnect fault', async () => {
    const observers = new Set<MutationObserver>()
    const observe = MutationObserver.prototype.observe
    const disconnect = MutationObserver.prototype.disconnect
    vi.spyOn(MutationObserver.prototype, 'observe').mockImplementation(
        function (this: MutationObserver, target, options) {
            observers.add(this)
            observe.call(this, target, options)
        }
    )
    const f = fixture()
    try {
        const el = f.element(box(0))
        f.group.add(el)
        await f.baseline()
        expect(observers.size).toBeGreaterThanOrEqual(2)
        const stopped = vi.spyOn(MutationObserver.prototype, 'disconnect')
        stopped.mockImplementationOnce(function (this: MutationObserver) {
            disconnect.call(this)
            throw new Error('structure disconnect')
        })
        expect(() => f.group.dispose()).not.toThrow()
        expect(f.group.disposed).toBe(true)
        expect(stopped).toHaveBeenCalledTimes(1)
        f.group.dispose()
        expect(stopped).toHaveBeenCalledTimes(1)
    } finally {
        for (const observer of observers) disconnect.call(observer)
    }
})

it('dispose cancels the pending open-capture frame marker', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const request = vi.spyOn(window, 'requestAnimationFrame')
    const cancel = vi.spyOn(window, 'cancelAnimationFrame')
    f.group.capture()
    expect(request).toHaveBeenCalledTimes(1)
    const marker = request.mock.results[0]!.value
    f.group.dispose()
    expect(cancel).toHaveBeenCalledExactlyOnceWith(marker)

    const other = createLayoutGroup({ clock: f.mc.clock })
    groups.push(other)
    other.add(el)
    other.capture()
    await other.flush()
    expect(other.stats.tracks).toBe(0)
})

it('dispose releases element claims without invoking the old removers', () => {
    const f = fixture()
    const first = f.element(box(0))
    const second = f.element(box(100))
    f.group.add(first)
    f.group.add(second)
    f.group.dispose()
    const other = createLayoutGroup({ clock: f.mc.clock })
    groups.push(other)
    expect(() => other.add(first)).not.toThrow()
    expect(() => other.add(second)).not.toThrow()
})

// The DEV observer captures native DOM getters at import time, before the
// rect model's instance getters are installed. Model that platform read for
// these two cases, delegating every other element to the original accessor.
const devLayoutOffsets = vi.hoisted(() => {
    const offsets = new WeakMap<HTMLElement, () => number>()
    const descriptor = Object.getOwnPropertyDescriptor(
        HTMLElement.prototype,
        'offsetLeft'
    )!
    const native = descriptor.get!
    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
        ...descriptor,
        get(this: HTMLElement) {
            return offsets.get(this)?.() ?? native.call(this)
        },
    })
    return { offsets, descriptor }
})
Object.defineProperty(
    HTMLElement.prototype,
    'offsetLeft',
    devLayoutOffsets.descriptor
)

it('the uncaptured-change observer excludes held elements but warns for resting siblings', async () => {
    const f = fixture()
    const warn = vi.spyOn(console, 'warn')
    const held = f.element(box(0))
    const sibling = f.element(box(300))
    devLayoutOffsets.offsets.set(held, () => f.model.layout(held).x)
    devLayoutOffsets.offsets.set(sibling, () => f.model.layout(sibling).x)
    f.group.add(held)
    f.group.add(sibling)
    await f.baseline()
    const hold = f.group.take(held)
    expect(hold.state).toBe('held')
    f.model.place(held, box(80))
    held.className = 'held-layout-change'
    await Promise.resolve()
    expect(warn).not.toHaveBeenCalledWith(
        expect.stringContaining('ANI_DEV_LAYOUT_UNCAPTURED')
    )
    f.model.place(sibling, box(400))
    sibling.className = 'resting-layout-change'
    await Promise.resolve()
    expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('ANI_DEV_LAYOUT_UNCAPTURED')
    )
})

it('the uncaptured-change observer skips mutations covered by an open capture', async () => {
    const f = fixture()
    const warn = vi.spyOn(console, 'warn')
    const el = f.element(box(0))
    devLayoutOffsets.offsets.set(el, () => f.model.layout(el).x)
    f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(100))
    el.className = 'covered-layout-change'
    await Promise.resolve()
    expect(warn).not.toHaveBeenCalledWith(
        expect.stringContaining('ANI_DEV_LAYOUT_UNCAPTURED')
    )
    const run = f.group.flush()
    expect(f.group.stats.tracks).toBe(1)
    f.mc.frames(60)
    await expect(run).resolves.toEqual({ status: 'ended', snapped: [] })
    f.model.place(el, box(200))
    el.className = 'uncovered-layout-change'
    await Promise.resolve()
    expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('ANI_DEV_LAYOUT_UNCAPTURED')
    )
})
