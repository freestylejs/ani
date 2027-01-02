// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { UncapturedChangeCheck } from '../../dev/uncaptured'
import { WARNINGS } from '../../dev/warnings'
import { injectLayoutFault } from '../../fault'
import type { Box } from '../../geometry'
import { linkPresence } from '../../presence_link'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
import { FrameList } from '../../scope/execution/frame_list'
import { OwnedWrites } from '../../scope/ledger/writes'
import { ReadScratch } from '../../scope/read/scratch'
import type { LayoutGroup, LayoutGroupOptions } from '../../types'
import { createRectModel } from '../rect_model'

const groups: LayoutGroup[] = []
const box = (x: number, y = 0, w = 100, h = 40): Box => ({ x, y, w, h })

function fixture(options: LayoutGroupOptions = {}) {
    const model = createRectModel()
    const mc = createManualClock()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const group = createLayoutGroup({
        motion: { duration: 0.4, timing: timing.linear() },
        ...options,
        clock: mc.clock,
    })
    groups.push(group)
    function element(at: Box, parent = document.body) {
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
    return { model, mc, group, warn, element, baseline }
}

afterEach(() => {
    for (const group of groups.splice(0)) group.dispose()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

it('W3: release during a captured reorder leaves the layout support read to the flush', async () => {
    const f = fixture()
    const el = f.element(box(0, 100))
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    hold.move({ x: 0, y: 20 })
    f.mc.frame(16)
    expect(f.model.rect(el).y).toBeCloseTo(120, 6)

    f.group.capture()
    f.model.place(el, box(0, 160))
    const before = f.group.stats
    f.model.reset()
    const done = hold.cancel()

    // The changed layout offsets are read, but the open capture means
    // DriveRelease must not adopt A or perform the support measurement.
    expect(f.model.reads).toEqual({ rects: 1, offsets: 0, styles: 0 })
    expect(f.group.stats).toMatchObject({
        rects: before.rects + 1,
        offsets: before.offsets,
        styles: before.styles,
        layoutOffsets: before.layoutOffsets + 2,
    })
    const report = f.group.flush()
    f.mc.frames(60)
    await expect(done).resolves.toBe('interrupted')
    await expect(report).resolves.toEqual({ status: 'no-change', snapped: [] })
    expect(f.model.rect(el).y).toBeCloseTo(160, 6)
})

it('W4: taking a parent warns when a running child residual cannot fit reduced motion', async () => {
    const f = fixture({
        motion: { type: 'spring', duration: 0.55, bounce: 0 },
        reducedMotion: { maxDuration: 0.001 },
    })
    const parent = f.element(box(0, 0, 500, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()

    f.group.capture()
    f.model.place(child, box(300, 20))
    void f.group.flush()
    f.mc.frames(3)
    expect(f.model.rect(child).x).toBeLessThan(300)

    // Switch the preference without drawing a frame: the existing spring
    // still runs, but the residual planned by take must use the tiny clamp.
    f.mc.setReducedMotion(true)
    f.warn.mockClear()
    const hold = f.group.take(parent)
    expect(hold.state).toBe('held')
    expect(f.warn).toHaveBeenCalledWith(
        expect.stringContaining(
            `[ANI_DEV_LAYOUT_REDUCED_NO_FIT] ${WARNINGS.ANI_DEV_LAYOUT_REDUCED_NO_FIT()}`
        )
    )
    f.mc.frame(16)
    expect(f.model.rect(child).x).toBeCloseTo(300, 6)
})

it('W5: turning radius correction off restores the authored corner during a retarget', async () => {
    const f = fixture()
    const el = f.element(box(0, 0, 100, 100))
    const corner = 'border-top-left-radius'
    el.style.setProperty(corner, '12px', 'important')
    f.group.add(el, { radius: true })
    await f.baseline()

    f.group.capture()
    f.model.place(el, box(0, 0, 200, 200))
    void f.group.flush()
    f.mc.frame(16)
    expect(el.style.getPropertyValue(corner)).not.toBe('12px')

    // Force a new track while the existing drive owns corrected corners.
    // DriveStarter must queue their restores before deleting their ownership.
    f.group.capture()
    f.group.set(el, { radius: false })
    f.model.place(el, box(0, 0, 300, 300))
    const report = f.group.flush()
    expect(el.style.getPropertyValue(corner)).toBe('12px')
    expect(el.style.getPropertyPriority(corner)).toBe('important')
    expect(f.model.rect(el).w).toBeLessThan(300)
    f.mc.frames(60)
    await expect(report).resolves.toMatchObject({ status: 'ended' })
    expect(el.style.getPropertyValue(corner)).toBe('12px')
    expect(el.style.getPropertyPriority(corner)).toBe('important')
})

it('W6: a held parent and its riding descendant exceed a one-mover cap', async () => {
    const f = fixture({ maxNodes: 1 })
    const parent = f.element(box(0, 0, 300, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    const hold = f.group.take(parent)
    hold.move({ x: 30, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(child).x).toBeCloseTo(50, 6)

    // There is no ordinary layout mover: the cap is crossed only because
    // the hold-mover scan counts both the owner and its registered rider.
    f.group.capture()
    const report = f.group.flush()
    expect(hold.state).toBe('invalidated')
    await expect(report).resolves.toEqual({
        status: 'capped',
        snapped: [
            { element: parent, reason: 'capped' },
            { element: child, reason: 'capped' },
        ],
    })
    expect(f.group.stats.holds).toBe(0)
    expect(f.model.rect(child).x).toBeCloseTo(20, 6)
})

it('W12: retaking a landing restores its authored translate before drawing the new hold', async () => {
    const f = fixture()
    const el = f.element(box(100))
    el.style.setProperty('translate', '2px 3px', 'important')
    f.group.add(el)
    await f.baseline()
    const old = f.group.take(el)
    old.move({ x: 80, y: 0 })
    f.mc.frame(16)
    const done = old.release()
    f.mc.frames(3)
    const caught = f.model.rect(el)
    expect(caught.x).toBeGreaterThan(102)
    expect(el.style.translate).not.toBe('2px 3px')

    // Observe real CSS writes, not the settling collaborator: the old
    // drive must relinquish its declaration before the fresh hold owns it.
    const set = vi.spyOn(el.style, 'setProperty')
    const next = f.group.take(el)
    expect(set).toHaveBeenCalledWith('translate', '2px 3px', 'important')
    expect(next.state).toBe('held')
    expect(old.state).toBe('invalidated')
    await expect(done).resolves.toBe('interrupted')
    expect(f.model.rect(el).x).toBeCloseTo(caught.x, 6)
    const landing = next.cancel()
    f.mc.frames(60)
    await expect(landing).resolves.toBe('ended')
    expect(el.style.translate).toBe('2px 3px')
    expect(el.style.getPropertyPriority('translate')).toBe('important')
})

it('the scope releases the actual flush scratch containing former parent links', async () => {
    const f = fixture()
    const parent = f.element(box(0, 0, 300, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    // A stale flush saves the preceding participant-parent links.
    await f.group.flush()
    const release = ReadScratch.prototype.release
    const snapshots: boolean[] = []
    vi.spyOn(ReadScratch.prototype, 'release').mockImplementation(function (
        this: ReadScratch
    ) {
        snapshots.push(this.flush.lastParent.some((p) => p?.element === parent))
        release.call(this)
        expect(this.flush.lastParent).toEqual([])
    })
    f.group.dispose()
    expect(snapshots).toContain(true)
})

it('empty-tree flush settles detached drives, restores authored style and stops the clock', async () => {
    const f = fixture()
    const el = f.element(box(0))
    el.style.setProperty('translate', '2px 3px', 'important')
    f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(80))
    const run = f.group.flush()
    f.mc.frame(16)
    expect(f.group.stats.tracks).toBe(1)
    expect(el.style.translate).not.toBe('2px 3px')
    const unsubscribe = vi.spyOn(f.mc.clock, 'unsubscribe')
    el.remove()
    await expect(f.group.flush()).resolves.toEqual({
        status: 'no-change',
        snapped: [],
    })
    expect(el.style.translate).toBe('2px 3px')
    expect(el.style.getPropertyPriority('translate')).toBe('important')
    expect(f.group.stats.tracks).toBe(0)
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    await expect(run).resolves.toMatchObject({ status: 'disposed' })
})

it('uncaptured over-cap flush consumes the dev start boundary and publishes the connected count', async () => {
    const f = fixture({ maxParticipants: 1 })
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    const b = f.element(box(100))
    f.group.add(b)
    const start = vi.spyOn(UncapturedChangeCheck.prototype, 'flushStart')
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        await expect(f.group.flush()).resolves.toMatchObject({
            status: 'capped',
        })
        expect(start).toHaveBeenCalledTimes(1)
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({
                code: 'participant-cap',
                metrics: expect.objectContaining({ participants: 2 }),
            })
        )
    } finally {
        stop()
    }
})

it('an aborted cap flush reports every capped resting participant as affected', async () => {
    const f = fixture({ maxParticipants: 1 })
    const a = f.element(box(0))
    const b = f.element(box(100))
    f.group.add(a)
    f.group.add(b)
    vi.spyOn(OwnedWrites.prototype, 'commit').mockImplementationOnce(() => {
        throw new Error('cap commit')
    })
    await expect(f.group.flush()).resolves.toEqual({
        status: 'failed',
        snapped: [
            { element: a, reason: 'failed' },
            { element: b, reason: 'failed' },
        ],
    })
})

it('fresh flush carries a moving child rate through its changed parent layer', async () => {
    const f = fixture()
    f.model.precision({ transform: 'matrix' })
    const parent = f.element(box(0, 0, 500, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    f.group.capture()
    f.model.place(child, box(220, 20))
    void f.group.flush()
    f.mc.frames(3)
    f.group.capture()
    parent.style.transform = 'matrix(2, 0, 0, 1, 0, 0)'
    const carry = FrameList.prototype.carryRates
    const rates: number[][] = []
    vi.spyOn(FrameList.prototype, 'carryRates').mockImplementation(function (
        this: FrameList,
        index,
        geometry,
        velocity
    ) {
        const p = [...index.keys()].find((p) => p.element === child)!
        const before = velocity.get(p)!.x
        carry.call(this, index, geometry, velocity)
        rates.push([before, velocity.get(p)!.x])
    })
    void f.group.flush()
    expect(rates).toHaveLength(1)
    expect(rates[0]![0]).toBeGreaterThan(0)
    expect(rates[0]![1]).toBeCloseTo(2 * rates[0]![0]!, 6)
})

it('a live follower whose inert attribute was removed regains it on flush', async () => {
    const f = fixture()
    const card = f.element(box(0))
    let exiting = false
    const unlink = linkPresence(card, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold: vi.fn(),
    })
    try {
        f.group.add(card, { layoutId: 'shared', radius: false })
        await f.baseline()
        exiting = true
        f.group.capture()
        const detail = f.element(box(200))
        f.group.add(detail, { layoutId: 'shared', radius: false })
        void f.group.flush()
        f.mc.frame(16)
        expect(card.getAttribute('inert')).toBe('')
        card.removeAttribute('inert')
        f.group.capture()
        f.model.reset()
        const assertInert = OwnedWrites.prototype.assertInert
        const readsAtAssertion: number[] = []
        vi.spyOn(OwnedWrites.prototype, 'assertInert').mockImplementation(
            function (this: OwnedWrites, element, drive) {
                if (element === card) readsAtAssertion.push(f.model.reads.rects)
                assertInert.call(this, element, drive)
            }
        )
        void f.group.flush()
        expect(readsAtAssertion[0]).toBe(0)
        expect(card.getAttribute('inert')).toBe('')
    } finally {
        unlink()
    }
})

it('a measurement fault reports the newly touched resting mover as affected', async () => {
    const f = fixture()
    const a = f.element(box(0))
    const b = f.element(box(200))
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(80))
    injectLayoutFault('measure')
    await expect(f.group.flush()).resolves.toEqual({
        status: 'failed',
        snapped: [{ element: a, reason: 'failed' }],
    })
})

it('a first flush without capture performs the development ancestor check', async () => {
    const f = fixture()
    const parent = f.element(box(0, 0, 300, 200))
    parent.style.transform = 'matrix(2, 0, 0, 1, 0, 0)'
    const child = f.element(box(20, 20), parent)
    f.group.add(child)
    await f.group.flush()
    expect(f.warn).toHaveBeenCalledWith(
        expect.stringContaining('[ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM]')
    )
})

it('flush publishes the mover count from diagnostics for a single mover', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))
    void f.group.flush()
    expect(f.group.stats.lastMovers).toBe(1)
    f.mc.frames(60)
})

it('an exiting-only id is not recorded as a retained lead', async () => {
    const f = fixture({ retain: 1 })
    const old = f.element(box(0))
    const unlink = linkPresence(old, {
        exiting: true,
        opacity: false,
        hold: vi.fn(),
    })
    try {
        const removeOld = f.group.add(old, { layoutId: 'exiting-only' })
        await f.baseline()
        f.group.capture()
        const late = f.element(box(200))
        f.group.add(late, { layoutId: 'exiting-only' })
        removeOld()
        old.remove()
        void f.group.flush()
        // An exiting-only participant never led, so its capture cannot
        // become the source of a retained handoff to the new participant.
        expect(f.model.rect(late).x).toBe(200)
        expect(f.group.stats.tracks).toBe(0)
        f.mc.frames(60)
    } finally {
        unlink()
    }
})

it('a key-reset participant can lead a subsequent retained handoff', async () => {
    const f = fixture({ retain: 1 })
    const old = f.element(box(0))
    const removeOld = f.group.add(old, {
        layoutId: 'reset-lead',
        layoutKey: 'first',
        radius: false,
    })
    f.group.set(old, {
        layoutId: 'reset-lead',
        layoutKey: 'second',
        radius: false,
    })
    // The reset suppresses the id in the plan; P2 still records its lead.
    await f.baseline()
    f.group.capture()
    const late = f.element(box(200))
    f.group.add(late, { layoutId: 'reset-lead', radius: false })
    removeOld()
    old.remove()
    const report = f.group.flush()
    expect(f.model.rect(late).x).toBeCloseTo(0, 6)
    expect(f.group.stats.tracks).toBe(1)
    f.mc.frames(60)
    await expect(report).resolves.toMatchObject({ status: 'ended' })
})

it('a capture-less flush with a held frame probes a previously unprobed document', async () => {
    const f = fixture()
    const doc = document.implementation.createHTMLDocument('held frame')
    Object.defineProperty(doc.documentElement, 'clientWidth', { value: 1000 })
    Object.defineProperty(doc.documentElement, 'clientHeight', { value: 800 })
    const el = f.element(box(0), doc.body)
    f.group.add(el)
    // With no capture and no running frame the baseline does not probe.
    await f.group.flush()
    expect(f.group.stats.probes).toBe(0)
    const hold = f.group.take(el)
    hold.move({ x: 30, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(el).x).toBeCloseTo(30, 6)
    expect(f.group.stats.probes).toBe(0)
    // The first probe is now due solely to the live frame, not a capture.
    void f.group.flush()
    expect(f.group.stats.probes).toBe(1)
    void f.group.flush()
    expect(f.group.stats.probes).toBe(1)
})

// T-8.0: member-level survivors, through the real group and public observables.
it('taking a parent interrupts the prior independent descendant run immediately', async () => {
    const f = fixture()
    const parent = f.element(box(0, 0, 500, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    f.group.capture()
    f.model.place(child, box(300, 20))
    const settled = vi.fn()
    void f.group.flush().then(settled)
    f.mc.frames(3)
    const presented = f.model.rect(child).x
    expect(presented).toBeGreaterThan(20)
    expect(presented).toBeLessThan(300)
    expect(settled).not.toHaveBeenCalled()

    const hold = f.group.take(parent)
    await Promise.resolve()
    expect(hold.state).toBe('held')
    expect(settled).toHaveBeenCalledExactlyOnceWith({
        status: 'interrupted',
        snapped: [],
    })
    f.mc.frames(40)
    expect(f.model.rect(child).x).toBeCloseTo(300, 6)
})

it('a zero-duration landing stops its clock even with a latched follower', async () => {
    const f = fixture()
    const old = f.element(box(0))
    const card = f.element(box(0, 100))
    let exiting = false
    const unlink = linkPresence(old, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold: vi.fn(),
    })
    try {
        f.group.add(old, { layoutId: 'shared', radius: false })
        f.group.add(card, { motion: { duration: 0 } })
        await f.baseline()
        f.group.capture()
        exiting = true
        const lead = f.element(box(200))
        f.group.add(lead, { layoutId: 'shared', radius: false })
        const run = f.group.flush()
        f.mc.frames(40)
        await expect(run).resolves.toMatchObject({ status: 'ended' })
        expect(old.style.opacity).toBe('0')
        expect(old.hasAttribute('inert')).toBe(true)
        expect(f.mc.clock.size).toBe(0)

        const hold = f.group.take(card)
        hold.move({ x: 80, y: 0 })
        f.mc.frame(16)
        expect(f.model.rect(card).x).toBeCloseTo(80, 6)
        const done = hold.release()
        expect(f.model.rect(card).x).toBeCloseTo(0, 6)
        expect(old.style.opacity).toBe('0')
        expect(f.mc.clock.size).toBe(0)
        await expect(done).resolves.toBe('ended')
    } finally {
        unlink()
    }
})

it('an unsupported held-frame read publishes the invalidation diagnostic', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    hold.move({ x: 40, y: 20 })
    f.mc.frame(16)
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        el.style.rotate = '20deg'
        f.model.place(el, box(0, 0, 80, 80))
        f.mc.frame(16)
        expect(hold.state).toBe('invalidated')
        expect(listener).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                code: 'unsupported-geometry',
                action: 'snap',
                element: el,
                reason: 'unsupported',
            })
        )
        expect(el.style.translate).toBe('')
        expect(f.group.stats.holds).toBe(0)
    } finally {
        stop()
    }
})

it('an already settled hold releases the subscription without another frame', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    expect(f.mc.clock.size).toBe(1)
    const done = hold.release()
    expect(f.mc.clock.size).toBe(0)
    expect(f.group.stats.holds).toBe(0)
    expect(f.model.rect(el).x).toBe(0)
    await expect(done).resolves.toBe('ended')
})

/** jsdom's missing browser animation endpoint, not a scope collaborator. */
function nativeEndpoint(el: HTMLElement) {
    const cancel = vi.fn()
    const currentTime = vi.fn(() => 160)
    const animate = vi.fn(() => ({
        get currentTime() {
            return currentTime()
        },
        set currentTime(time: number) {
            currentTime.mockReturnValue(time)
        },
        playState: 'paused',
        pause: vi.fn(),
        play: vi.fn(),
        cancel,
        finished: new Promise<Animation>(() => undefined),
    }))
    Object.defineProperty(el, 'animate', {
        configurable: true,
        value: animate,
    })
    return { animate, cancel, currentTime }
}

it('aborting a flush cancels an already running native animation', async () => {
    vi.stubGlobal('CSS', { supports: () => true })
    vi.stubGlobal('requestAnimationFrame', () => 0)
    try {
        const f = fixture({ engine: 'waapi' })
        const a = f.element(box(0))
        const b = f.element(box(0, 100))
        const endpoint = nativeEndpoint(a)
        nativeEndpoint(b)
        f.group.add(a, { layout: 'position' })
        f.group.add(b, { layout: 'position' })
        await f.baseline()
        f.group.capture()
        f.model.place(a, box(100))
        const first = f.group.flush()
        expect(endpoint.animate).toHaveBeenCalledTimes(1)
        expect(endpoint.cancel).not.toHaveBeenCalled()

        f.group.capture()
        f.model.place(b, box(80, 100))
        injectLayoutFault('measure')
        const failed = await f.group.flush()
        expect(failed.status).toBe('failed')
        expect(endpoint.cancel).toHaveBeenCalledTimes(1)
        expect(f.group.stats.tracks).toBe(0)
        await expect(first).resolves.toMatchObject({ status: 'failed' })
    } finally {
        vi.unstubAllGlobals()
    }
})

it('successive degraded flushes have distinct run ids in one diagnostic scope', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const listener = vi.fn<Parameters<typeof layoutRuntime.onDiagnostic>[0]>()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        f.model.place(el, box(100))
        await expect(f.group.flush()).resolves.toMatchObject({
            status: 'stale',
        })
        f.model.place(el, box(200))
        await expect(f.group.flush()).resolves.toMatchObject({
            status: 'stale',
        })
        const events = listener.mock.calls
            .map(([event]) => event)
            .filter((event) => event.code === 'capture-less-flush')
        expect(events).toHaveLength(2)
        expect(events[0]!.scope).toBe(events[1]!.scope)
        expect(events[0]!.run).toBeGreaterThan(0)
        expect(events[1]!.run).toBeGreaterThan(events[0]!.run!)
    } finally {
        stop()
    }
})

it('an onSnap fault is isolated and the other snap still reaches its callback', async () => {
    const { clearLayoutFaults } = await import('../../fault')
    const onSnap = vi.fn()
    const f = fixture({ onSnap })
    const a = f.element(box(0))
    const b = f.element(box(200))
    a.style.rotate = '10deg'
    b.style.rotate = '10deg'
    f.group.add(a)
    f.group.add(b)
    f.group.capture()
    f.model.place(a, box(80))
    f.model.place(b, box(280))
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    const error = new Error('onSnap fault')
    const thrown: unknown[] = []
    const queue = vi
        .spyOn(globalThis, 'queueMicrotask')
        .mockImplementation((work) => {
            try {
                work()
            } catch (failure) {
                thrown.push(failure)
            }
        })
    try {
        injectLayoutFault('onSnap', error)
        const report = f.group.flush()
        queue.mockRestore()
        expect(onSnap).toHaveBeenCalledExactlyOnceWith(b, 'unsupported')
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({
                code: 'callback-error',
                element: a,
                error,
            })
        )
        expect(thrown).toEqual([error])
        await expect(report).resolves.toEqual({
            status: 'no-change',
            snapped: [
                { element: a, reason: 'unsupported' },
                { element: b, reason: 'unsupported' },
            ],
        })
    } finally {
        queue.mockRestore()
        clearLayoutFaults()
        stop()
    }
})

it('disposing from the first snap suppresses the remaining callbacks', async () => {
    const onSnap = vi.fn(() => f.group.dispose())
    const f = fixture({ onSnap })
    const a = f.element(box(0))
    const b = f.element(box(200))
    a.style.rotate = '10deg'
    b.style.rotate = '10deg'
    f.group.add(a)
    f.group.add(b)
    f.group.capture()
    f.model.place(a, box(80))
    f.model.place(b, box(280))
    const report = await f.group.flush()
    expect(report).toEqual({
        status: 'no-change',
        snapped: [
            { element: a, reason: 'unsupported' },
            { element: b, reason: 'unsupported' },
        ],
    })
    expect(onSnap).toHaveBeenCalledExactlyOnceWith(a, 'unsupported')
    await expect(f.group.flush()).resolves.toEqual({
        status: 'disposed',
        snapped: [],
    })
})

it('capture samples native animation time before measuring the presented rect', async () => {
    vi.stubGlobal('CSS', { supports: () => true })
    vi.stubGlobal('requestAnimationFrame', () => 0)
    try {
        const f = fixture({ engine: 'waapi' })
        const el = f.element(box(0))
        const endpoint = nativeEndpoint(el)
        f.group.add(el, { layout: 'position' })
        await f.baseline()
        f.group.capture()
        f.model.place(el, box(100))
        void f.group.flush()
        expect(endpoint.animate).toHaveBeenCalledTimes(1)

        endpoint.currentTime.mockClear()
        const rect = vi.spyOn(el, 'getBoundingClientRect')
        f.group.capture()
        expect(endpoint.currentTime).toHaveBeenCalledTimes(1)
        expect(rect).toHaveBeenCalledTimes(1)
        expect(endpoint.currentTime.mock.invocationCallOrder[0]!).toBeLessThan(
            rect.mock.invocationCallOrder[0]!
        )
    } finally {
        vi.unstubAllGlobals()
    }
})
