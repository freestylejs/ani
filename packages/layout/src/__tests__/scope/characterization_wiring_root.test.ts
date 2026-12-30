// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import type { Box } from '../../geometry'
import { linkPresence } from '../../presence_link'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
import { DriveStarter } from '../../scope/drive/drive_starter'
import { DriveHandles } from '../../scope/drive/handle'
import { Fades } from '../../scope/execution/fades'
import { FrameList } from '../../scope/execution/frame_list'
import { FrameStepper } from '../../scope/execution/frame_stepper'
import { HeldReads } from '../../scope/execution/held_reads'
import { Settling } from '../../scope/execution/settling'
import { FlushBody } from '../../scope/flush/body'
import { Diagnostics } from '../../scope/ledger/diagnostics'
import { Participants } from '../../scope/ledger/participants'
import { RunLedger } from '../../scope/ledger/runs'
import { OwnedWrites } from '../../scope/ledger/writes'
import { ReadScratch } from '../../scope/read/scratch'
import type {
    LayoutDriveHandle,
    LayoutGroup,
    LayoutGroupOptions,
} from '../../types'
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
    vi.restoreAllMocks()
    for (const group of groups.splice(0)) group.dispose()
    layoutRuntime.setMode('animate')
    document.body.innerHTML = ''
})

it('the group threshold suppresses a fresh move above the default threshold', async () => {
    const f = fixture({ threshold: 8 })
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(4))
    void f.group.flush()
    expect(f.group.stats.tracks).toBe(0)
    expect(f.model.rect(el).x).toBe(4)
})

it('the group retain option expires a departed lead before the default window', async () => {
    const f = fixture({ retain: 0.1 })
    const old = f.element(box(0))
    const remove = f.group.add(old, { layoutId: 'hero', radius: false })
    await f.baseline()
    f.group.capture()
    remove()
    old.remove()
    f.mc.advance(500)
    f.group.capture()
    const late = f.element(box(200))
    f.group.add(late, { layoutId: 'hero', radius: false })
    void f.group.flush()
    expect(f.group.stats.tracks).toBe(0)
    expect(f.model.rect(late).x).toBe(200)
})

it('a new held drive records the actual clock origin in its starter', () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    f.mc.advance(250)
    const closed = vi.spyOn(Participants.prototype, 'closed', 'get')
    const origins: (number | null)[] = []
    const ensure = DriveStarter.prototype.ensure
    vi.spyOn(DriveStarter.prototype, 'ensure').mockImplementation(function (
        this: DriveStarter,
        ...args
    ) {
        const drive = ensure.apply(this, args)
        origins.push(drive.origin)
        return drive
    })
    expect(() => {
        expect(f.group.take(el).state).toBe('held')
    }).not.toThrow()
    expect(origins).toEqual([f.mc.clock.now()])
    expect(closed).toHaveBeenCalled()
})

it('a focus-driven crossfade drop releases inert through its actual write owner', async () => {
    const f = fixture()
    const card = f.element(box(0))
    const button = document.createElement('button')
    card.append(button)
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
        f.mc.frames(2)
        expect(card.getAttribute('inert')).toBe('')
        expect(() => f.group.take(card)).toThrow(/ANI_INVALID_OPTIONS/)
        expect(f.warn.mock.calls.flat().join(' ')).toContain(
            'ANI_DEV_DRIVE_FOLLOWER_TAKE'
        )
        const release = vi.spyOn(OwnedWrites.prototype, 'releaseInert')
        const drop = Fades.prototype.dropCrossfade
        const released: HTMLElement[] = []
        vi.spyOn(Fades.prototype, 'dropCrossfade').mockImplementation(function (
            this: Fades,
            p
        ) {
            const before = release.mock.calls.length
            drop.call(this, p)
            released.push(...release.mock.calls.slice(before).map(([el]) => el))
        })
        card.removeAttribute('inert')
        button.focus()
        f.group.capture()
        void f.group.flush()
        expect(released).toContain(detail)
        expect(card.hasAttribute('inert')).toBe(false)
    } finally {
        unlink()
    }
})

it('a jump landing under a running parent asks the actual frame whether it still animates', async () => {
    const f = fixture({ reducedMotion: 'jump' })
    const parent = f.element(box(0, 0, 400, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    f.group.capture()
    f.model.place(parent, box(200, 0, 400, 200))
    f.model.place(child, box(220, 20))
    void f.group.flush()
    f.mc.frame(16)
    let caught: LayoutDriveHandle | undefined
    expect(() => {
        caught = f.group.take(child)
    }).not.toThrow()
    const hold = caught!
    const ancestor = vi.spyOn(FrameList.prototype, 'ancestorAnimates')
    const origins: (number | null | undefined)[] = []
    const finish = FrameStepper.prototype.finishHold
    vi.spyOn(FrameStepper.prototype, 'finishHold').mockImplementation(function (
        this: FrameStepper,
        live,
        result
    ) {
        finish.call(this, live, result)
        origins.push(live.owner.drive?.origin)
    })
    f.mc.setReducedMotion(true)
    void hold.release()
    expect(ancestor).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ element: child })
    )
    expect(ancestor.mock.results[0]?.value).toBe(true)
    expect(origins).toEqual([f.mc.clock.now()])
})

it('an unsupported held read invalidates through the actual settling port before settlement', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    hold.move({ x: 40, y: 20 })
    f.mc.frame(16)
    const invalid = vi.spyOn(Settling.prototype, 'invalidateHold')
    const settle = vi.spyOn(Settling.prototype, 'settle')
    el.style.rotate = '20deg'
    f.model.place(el, box(0, 0, 80, 80))
    f.mc.frame(16)
    expect(hold.state).toBe('invalidated')
    expect(invalid).toHaveBeenCalledWith(
        expect.objectContaining({ element: el })
    )
    expect(settle).toHaveBeenCalledWith(
        expect.objectContaining({ element: el })
    )
    expect(invalid.mock.invocationCallOrder[0]).toBeLessThan(
        settle.mock.invocationCallOrder[0]!
    )
})

it('a painted unmoved hold commits its authored restore in the release task', async () => {
    const f = fixture()
    const el = f.element(box(0))
    el.style.translate = '7px 3px'
    const authored = el.style.cssText
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    f.mc.frame(16)
    expect(el.style.getPropertyPriority('translate')).toBe('important')
    const commit = vi.spyOn(OwnedWrites.prototype, 'commit')
    void hold.release()
    expect(commit).toHaveBeenCalledTimes(1)
    expect(el.style.cssText).toBe(authored)
    expect(f.mc.clock.size).toBe(0)
})

it('a nested held resize uses the actual frame solver and records its support reads', async () => {
    const solver = vi.spyOn(FrameList.prototype, 'solveNodes')
    const engine = vi.spyOn(FrameList.prototype, 'engineState')
    const closed = vi.spyOn(Participants.prototype, 'closed', 'get')
    const owner = vi.spyOn(Participants.prototype, 'document', 'get')
    const observations: number[][] = []
    const adoptedSolves: number[] = []
    const adopt = HeldReads.prototype.adoptPresented
    vi.spyOn(HeldReads.prototype, 'adoptPresented').mockImplementation(
        function (this: HeldReads, ...args) {
            const before = solver.mock.calls.length
            const result = adopt.apply(this, args)
            adoptedSolves.push(solver.mock.calls.length - before)
            return result
        }
    )
    const read = HeldReads.prototype.readHolds
    vi.spyOn(HeldReads.prototype, 'readHolds').mockImplementation(function (
        this: HeldReads
    ) {
        const spies = [solver, engine, closed, owner]
        const before = spies.map((spy) => spy.mock.calls.length)
        read.call(this)
        observations.push(
            spies.map((spy, i) => spy.mock.calls.length - before[i]!)
        )
    })
    const f = fixture()
    const parent = f.element(box(0, 0, 400, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    const hold = f.group.take(child)
    f.mc.frame(16)
    observations.length = 0
    adoptedSolves.length = 0
    const before = f.group.stats
    f.model.place(child, box(30, 20, 140, 50))
    f.mc.frame(16)
    const after = f.group.stats
    expect(hold.state).toBe('held')
    expect(observations).toHaveLength(1)
    expect(observations[0]!.every((calls) => calls > 0)).toBe(true)
    expect(adoptedSolves).toEqual([1])
    expect(after.rects - before.rects).toBeGreaterThan(0)
    expect(after.offsets - before.offsets).toBeGreaterThan(0)
    expect(after.styles - before.styles).toBeGreaterThan(0)
    expect(after.layoutOffsets - before.layoutOffsets).toBeGreaterThan(0)
})

it('capture after disposal does not open another epoch or read anything', () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    f.group.dispose()
    const before = f.group.stats
    f.group.capture()
    expect(f.group.stats).toEqual(before)
})

it('captures alternate scratch buffers and count actual reads, dropping support on a transformed box', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    const next = vi.spyOn(ReadScratch.prototype, 'nextCapture')
    const drop = vi.spyOn(ReadScratch.prototype, 'dropSupport')
    const before = f.group.stats
    f.group.capture()
    const first = f.group.stats
    expect(first.captures - before.captures).toBe(1)
    expect(first.rects - before.rects).toBe(1)
    expect(first.offsets - before.offsets).toBe(1)
    await f.group.flush()
    drop.mockClear()
    el.style.scale = '2'
    const prior = f.group.stats
    f.group.capture()
    const after = f.group.stats
    expect(next).toHaveBeenCalledTimes(2)
    expect(next.mock.results[0]?.value).not.toBe(next.mock.results[1]?.value)
    expect(drop).toHaveBeenCalled()
    expect(after.captures - prior.captures).toBe(1)
    expect(after.rects - prior.rects).toBe(1)
    expect(after.offsets - prior.offsets).toBe(1)
    expect(after.styles - prior.styles).toBeGreaterThan(0)
})

it('an in-frame capture uses the scope diagnostic subject', () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    const subject = vi.spyOn(Diagnostics.prototype, 'subject', 'get')
    f.mc.clock.read(() => f.group.capture())
    f.mc.frame(16)
    expect(subject).toHaveBeenCalledTimes(1)
    expect(f.warn.mock.calls.flat().join(' ')).toContain(
        'ANI_DEV_LAYOUT_IN_FRAME_CAPTURE'
    )
})

it('transaction pre-touches every running participant before entering the flush body', async () => {
    const touch = vi.spyOn(RunLedger.prototype, 'touch')
    const closed = vi.spyOn(Participants.prototype, 'closed', 'get')
    const body = FlushBody.prototype.run
    let touchedBeforeBody: HTMLElement[] = []
    let closedReadInBody = 0
    vi.spyOn(FlushBody.prototype, 'run').mockImplementation(function (
        this: FlushBody,
        id
    ) {
        touchedBeforeBody = touch.mock.calls.map(([p]) => p.element)
        const before = closed.mock.calls.length
        const result = body.call(this, id)
        closedReadInBody = closed.mock.calls.length - before
        return result
    })
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    f.group.capture()
    f.model.place(el, box(200))
    void f.group.flush()
    f.mc.frame(16)
    f.group.capture()
    f.model.place(el, box(250))
    touch.mockClear()
    void f.group.flush()
    expect(touchedBeforeBody).toEqual([el])
    expect(closedReadInBody).toBe(1)
})

it('a document-scroller handoff counts the viewport-fixed parent walk', async () => {
    const f = fixture()
    const old = f.element(box(0))
    const remove = f.group.add(old, { layoutId: 'hero', radius: false })
    await f.baseline()
    document.dispatchEvent(new Event('scroll'))
    f.group.capture()
    remove()
    old.remove()
    const lead = f.element(box(200))
    lead.style.position = 'fixed'
    f.group.add(lead, { layoutId: 'hero', radius: false })
    const before = f.group.stats.parents
    void f.group.flush()
    expect(f.group.stats.parents - before).toBeGreaterThan(0)
    expect(f.group.stats.tracks).toBe(0)
    expect(f.model.rect(lead).x).toBe(200)
})

it('release samples the actual held camera shift after a painted frame', async () => {
    const f = fixture()
    const el = f.element(box(0))
    Object.defineProperty(el, 'offsetLeft', { configurable: true, value: 0 })
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    const shift = vi.spyOn(HeldReads.prototype, 'heldCameraShift')
    f.model.place(el, box(30))
    void hold.release()
    expect(shift).toHaveBeenCalledTimes(1)
    expect(shift.mock.results[0]?.value).toEqual({ x: 30, y: 0 })
})

it('release of newly unsupported geometry reports and warns before landing', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    f.mc.frame(16)
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        el.style.rotate = '20deg'
        f.model.place(el, box(0, 0, 80, 80))
        const done = hold.release()
        expect(f.warn.mock.calls.flat().join(' ')).toContain(
            'ANI_DEV_DRIVE_HOLD_UNSUPPORTED'
        )
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({
                code: 'unsupported-geometry',
                action: 'snap',
                element: el,
                reason: 'unsupported',
            })
        )
        await expect(done).resolves.toBe('invalidated')
    } finally {
        stop()
    }
})

it('a zero-duration release in a clock read waits for the update and commit phases', async () => {
    const f = fixture({ motion: { duration: 0, timing: timing.linear() } })
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    const step = vi.spyOn(FrameStepper.prototype, 'step')
    let stepsInRead = -1
    let drawnInRead = -1
    f.mc.clock.read(() => {
        const before = step.mock.calls.length
        void hold.release()
        stepsInRead = step.mock.calls.length - before
        drawnInRead = f.model.rect(el).x
    })
    f.mc.frame(16)
    expect(stepsInRead).toBe(0)
    expect(drawnInRead).toBe(60)
})

it('a retake prunes the interrupted landing before installing the replacement hold', async () => {
    const f = fixture()
    const el = f.element(box(0))
    f.group.add(el)
    await f.baseline()
    const hold = f.group.take(el)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    const done = hold.release({ x: 300, y: 0 })
    f.mc.frame(16)
    const prune = vi.spyOn(FrameList.prototype, 'prune')
    const invalid = vi.spyOn(Settling.prototype, 'invalidateHold')
    const settle = vi.spyOn(Settling.prototype, 'settle')
    const commit = vi.spyOn(OwnedWrites.prototype, 'commit')
    const step = vi.spyOn(FrameStepper.prototype, 'step')
    const before = f.model.rect(el).x
    const again = f.group.take(el)
    expect(again.state).toBe('held')
    expect(prune).toHaveBeenCalled()
    expect(invalid).toHaveBeenCalledWith(
        expect.objectContaining({ element: el })
    )
    expect(invalid.mock.invocationCallOrder[0]).toBeLessThan(
        settle.mock.invocationCallOrder[0]!
    )
    expect(commit).toHaveBeenCalledTimes(2)
    expect(step).toHaveBeenCalledExactlyOnceWith(null)
    expect(f.model.rect(el).x).toBeCloseTo(before, 6)
    await expect(done).resolves.toBe('interrupted')
})

it('a fresh take records its actual offset, read counts, reduced policy and size time', async () => {
    const f = fixture({ reducedMotion: 'jump' })
    const el = f.element(box(120, 25))
    f.group.add(el)
    await f.baseline()
    f.mc.setReducedMotion(true)
    f.mc.advance(250)
    const live = vi.spyOn(DriveHandles.prototype, 'live')
    const before = f.group.stats
    const handle = f.group.take(el)
    expect(handle.state).toBe('held')
    expect(live).toHaveBeenCalledTimes(1)
    const hold = live.mock.calls[0]![0]
    expect([hold.layoutLeft, hold.layoutTop]).toEqual([120, 25])
    expect(hold.size.origin).toBe(f.mc.clock.now())
    expect(hold.releaseMode).toBe('jump')
    const after = f.group.stats
    expect(after.rects - before.rects).toBe(1)
    expect(after.offsets - before.offsets).toBe(1)
    expect(after.styles - before.styles).toBe(1)
})
