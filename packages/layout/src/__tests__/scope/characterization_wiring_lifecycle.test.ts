// @vitest-environment jsdom

import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { GeometryChecks } from '../../dev/geometry'
import { UncapturedChangeCheck } from '../../dev/uncaptured'
import { clearLayoutFaults, injectLayoutFault } from '../../fault'
import { createLayoutGroup } from '../../scope'
import { FrameList } from '../../scope/execution/frame_list'
import { Settling } from '../../scope/execution/settling'
import { Diagnostics } from '../../scope/ledger/diagnostics'
import { LeadHistory } from '../../scope/ledger/leads'
import { RunLedger } from '../../scope/ledger/runs'
import { OwnedWrites } from '../../scope/ledger/writes'
import { ReadScratch } from '../../scope/read/scratch'
import { TreeReader } from '../../scope/read/tree'
import type { LayoutGroup } from '../../types'
import { createRectModel } from '../rect_model'

const groups: LayoutGroup[] = []

function fixture() {
    const model = createRectModel()
    const mc = createManualClock()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const group = createLayoutGroup({ clock: mc.clock })
    groups.push(group)
    function element(x: number) {
        const el = document.createElement('div')
        el.style.transformOrigin = '50% 50%'
        document.body.append(el)
        model.place(el, { x, y: 0, w: 100, h: 40 })
        return el
    }
    async function baseline() {
        group.capture()
        await group.flush()
    }
    return { group, element, baseline, model, mc }
}

afterEach(() => {
    for (const group of groups.splice(0)) group.dispose()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

it('a nonempty scope notes a departure now and forgets it only after its capture is consumed', async () => {
    const f = fixture()
    const a = f.element(0)
    const b = f.element(200)
    const remove = f.group.add(a)
    f.group.add(b)
    await f.baseline()
    f.group.capture()

    // Observe the actual owners, without replacing their behavior. This pins
    // the root wires; the two-slot content and heap retention are separate.
    const note = vi.spyOn(ReadScratch.prototype, 'noteDeparted')
    const drop = vi.spyOn(FrameList.prototype, 'dropStaleLayers')
    const forget = vi.spyOn(ReadScratch.prototype, 'forgetDeparted')
    const release = vi.spyOn(ReadScratch.prototype, 'release')
    const holds = vi.spyOn(ReadScratch.prototype, 'holdsDeparted', 'get')

    remove()
    a.remove()
    expect(note).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ element: a, removed: true })
    )
    expect(drop).toHaveBeenCalledTimes(1)
    expect(drop.mock.invocationCallOrder[0]).toBeGreaterThan(
        note.mock.invocationCallOrder[0]!
    )
    expect(forget).not.toHaveBeenCalled()
    expect(release).not.toHaveBeenCalled()

    await expect(f.group.flush()).resolves.toEqual({
        status: 'no-change',
        snapped: [],
    })
    expect(holds).toHaveBeenCalledTimes(1)
    expect(holds.mock.results[0]?.value).toBe(true)
    expect(drop).toHaveBeenCalledTimes(2)
    expect(forget).toHaveBeenCalledTimes(1)
    expect(forget.mock.invocationCallOrder[0]).toBeGreaterThan(
        drop.mock.invocationCallOrder[1]!
    )
    expect(release).not.toHaveBeenCalled()
})

it('last-participant adoption during flush releases the actual owners only after diagnostics closes', async () => {
    const f = fixture()
    const a = f.element(0)
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    const other = document.implementation.createHTMLDocument('adopted')
    other.body.append(a)

    // The real B0 eviction runs with diagnostics buffering. A public report
    // cannot distinguish premature cache release; record the real methods
    // to pin the wires, not to claim H31/H35-H37 heap collection.
    const drop = vi.spyOn(FrameList.prototype, 'dropStaleLayers')
    const close = vi.spyOn(Diagnostics.prototype, 'close')
    const release = vi.spyOn(ReadScratch.prototype, 'release')
    const keyRestored = vi.spyOn(FrameList.prototype, 'clearKeyRestored')
    const invalidate = vi.spyOn(TreeReader.prototype, 'invalidate')
    const epochs = vi.spyOn(FrameList.prototype, 'clearEpochs')

    await expect(f.group.flush()).resolves.toEqual({
        status: 'no-change',
        snapped: [],
    })
    const ordered = [drop, close, release, keyRestored, invalidate, epochs]
    for (const spy of ordered) expect(spy).toHaveBeenCalledTimes(1)
    const order = ordered.map((spy) => spy.mock.invocationCallOrder[0]!)
    expect(order).toEqual([...order].sort((x, y) => x - y))
})

it('a removed registration releases the claim for a different live group', () => {
    const f = fixture()
    const a = f.element(0)
    const remove = f.group.add(a)
    const other = createLayoutGroup()
    groups.push(other)
    expect(() => other.add(a)).toThrow(/ANI_INVALID_OPTIONS|already registered/)
    remove()
    expect(() => other.add(a)).not.toThrow()
})

it('removing the only participant in a closed root disarms that root while sharing remains', async () => {
    const f = fixture()
    const host = document.createElement('div')
    document.body.append(host)
    const root = host.attachShadow({ mode: 'closed' })
    const a = f.element(0)
    root.append(a)
    const b = f.element(200)
    const addListener = vi.spyOn(root, 'addEventListener')
    const removeListener = vi.spyOn(root, 'removeEventListener')
    const remove = f.group.add(a, { layoutId: 'a' })
    f.group.add(b, { layoutId: 'b' })
    await Promise.resolve()
    expect(addListener.mock.calls.some(([type]) => type === 'scroll')).toBe(
        true
    )
    remove()
    await Promise.resolve()
    expect(removeListener.mock.calls.some(([type]) => type === 'scroll')).toBe(
        true
    )
})

it('departure removes the participant from both actual development checks', () => {
    const f = fixture()
    const a = f.element(0)
    const remove = f.group.add(a)
    const geometry = vi.spyOn(GeometryChecks.prototype, 'removed')
    const uncaptured = vi.spyOn(UncapturedChangeCheck.prototype, 'removed')
    remove()
    expect(geometry).toHaveBeenCalledExactlyOnceWith(a)
    expect(uncaptured).toHaveBeenCalledExactlyOnceWith(a)
    expect(geometry.mock.invocationCallOrder[0]).toBeLessThan(
        uncaptured.mock.invocationCallOrder[0]!
    )
})

it('ordinary lead removal drops the actual lead entry immediately', async () => {
    const f = fixture()
    const a = f.element(0)
    const remove = f.group.add(a, { layoutId: 'lead' })
    await f.baseline()
    const drop = vi.spyOn(LeadHistory.prototype, 'dropLead')
    remove()
    expect(drop).toHaveBeenCalledExactlyOnceWith('lead')
})

it('key reset calls the actual hold invalidation even for a resting registration', async () => {
    const f = fixture()
    const a = f.element(0)
    f.group.add(a, { layoutKey: 'before' })
    await f.baseline()
    const invalidate = vi.spyOn(Settling.prototype, 'invalidateHold')
    f.group.set(a, { layoutKey: 'after' })
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            element: a,
            keyChanged: true,
            changed: false,
        })
    )
})

it('removal settles the actual moving participant synchronously', async () => {
    const f = fixture()
    const a = f.element(0)
    const remove = f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, { x: 120, y: 0, w: 100, h: 40 })
    void f.group.flush()
    expect(f.group.stats.tracks).toBe(1)
    const deferring = vi.spyOn(RunLedger.prototype, 'deferring', 'get')
    const undefer = vi.spyOn(RunLedger.prototype, 'undefer')
    const discard = vi.spyOn(OwnedWrites.prototype, 'discardFor')
    const settle = vi.spyOn(Settling.prototype, 'settle')
    const release = vi.spyOn(FrameList.prototype, 'release')
    const rebuild = vi.spyOn(FrameList.prototype, 'rebuild')
    remove()
    expect(deferring).toHaveBeenCalledTimes(1)
    expect(deferring.mock.results[0]?.value).toBe(false)
    expect(discard).toHaveBeenCalledExactlyOnceWith(a)
    expect(settle.mock.invocationCallOrder[0]).toBeGreaterThan(
        discard.mock.invocationCallOrder[0]!
    )
    expect(settle).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ element: a, removed: true }),
        true
    )
    expect(release).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ element: a, removed: true })
    )
    // Hold invalidation releases the strong frame index before drive settlement.
    expect(release.mock.invocationCallOrder[0]).toBeLessThan(
        settle.mock.invocationCallOrder[0]!
    )
    expect(rebuild).toHaveBeenCalledTimes(1)
    expect(rebuild.mock.invocationCallOrder[0]).toBeGreaterThan(
        release.mock.invocationCallOrder[0]!
    )
    expect(undefer).toHaveBeenCalledTimes(1)
    expect(undefer.mock.results[0]?.value).toBe(true)
    expect(undefer.mock.invocationCallOrder[0]).toBeGreaterThan(
        rebuild.mock.invocationCallOrder[0]!
    )
})

it('a departure write fault reads the actual active run id at the abort boundary', async () => {
    const f = fixture()
    const a = f.element(0)
    const remove = f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, { x: 120, y: 0, w: 100, h: 40 })
    void f.group.flush()
    expect(f.group.stats.tracks).toBe(1)
    const active = vi.spyOn(RunLedger.prototype, 'activeRunId')
    injectLayoutFault('write')
    try {
        remove()
        expect(active).toHaveBeenCalledTimes(1)
        expect(active.mock.results[0]?.value).toEqual(expect.any(Number))
    } finally {
        clearLayoutFaults()
    }
})

it('captureAdded immediately evicts an adopted registration through its mismatch wire', async () => {
    const f = fixture()
    const a = f.element(0)
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    const otherDocument = document.implementation.createHTMLDocument('adopted')
    otherDocument.body.append(a)
    const diagnose = vi.spyOn(Diagnostics.prototype, 'diagnose')
    f.group.captureAdded(a)
    expect(diagnose).toHaveBeenCalledExactlyOnceWith(
        'document-mismatch',
        'finish',
        { element: a }
    )
    const other = createLayoutGroup({ clock: f.mc.clock })
    groups.push(other)
    expect(() => other.add(a)).not.toThrow()
})

it('a disposed group does not claim a new element through add', () => {
    const f = fixture()
    const a = f.element(0)
    f.group.dispose()
    const remove = f.group.add(a)
    const other = createLayoutGroup({ clock: f.mc.clock })
    groups.push(other)
    expect(() => other.add(a)).not.toThrow()
    expect(f.group.add(a)).toBe(remove)
    remove()
})

it('registration validates inherited spring motion before add or missing set', () => {
    const f = fixture()
    const a = f.element(0)
    const spring = createLayoutGroup({
        clock: f.mc.clock,
        motion: { type: 'spring' },
    })
    groups.push(spring)
    const options = { motion: { duration: 0 } }
    expect(() => spring.add(a, options)).toThrow(
        /a spring motion needs a duration > 0/
    )
    expect(() => spring.set(a, options)).toThrow(
        /a spring motion needs a duration > 0/
    )
    // Failed validation did not claim the element.
    expect(() => f.group.add(a)).not.toThrow()
})
