// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { UncapturedChangeCheck } from '../../dev/uncaptured'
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
            '[ANI_DEV_LAYOUT_REDUCED_NO_FIT] reduced motion found no residual path that fits maxDuration; the descendant residual jumps to its layout.'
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
