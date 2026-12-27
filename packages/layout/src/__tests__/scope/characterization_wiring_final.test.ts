// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { clearLayoutFaults, injectLayoutFault } from '../../fault'
import * as runtime from '../../runtime'
import { createLayoutGroup } from '../../scope'
import { FrameList } from '../../scope/execution/frame_list'
import { FrameStepper } from '../../scope/execution/frame_stepper'
import { HeldReads } from '../../scope/execution/held_reads'
import { Settling } from '../../scope/execution/settling'
import { Transaction } from '../../scope/execution/transaction'
import { Diagnostics } from '../../scope/ledger/diagnostics'
import { Participants } from '../../scope/ledger/participants'
import { RunLedger } from '../../scope/ledger/runs'
import { OwnedWrites } from '../../scope/ledger/writes'
import { CaptureController } from '../../scope/read/capture'
import { RootWatch } from '../../scope/read/root_watch'
import { ReadScratch } from '../../scope/read/scratch'
import { TreeReader } from '../../scope/read/tree'
import type { LayoutGroup } from '../../types'
import { createRectModel } from '../rect_model'

const groups: LayoutGroup[] = []

function fixture() {
    const model = createRectModel()
    const mc = createManualClock()
    const group = createLayoutGroup({
        clock: mc.clock,
        motion: { duration: 0.4, timing: timing.linear() },
    })
    groups.push(group)
    function element(x = 0) {
        const el = document.createElement('div')
        el.style.transformOrigin = '50% 50%'
        document.body.append(el)
        model.place(el, { x, y: 0, w: 100, h: 40 })
        Object.defineProperty(el, 'offsetLeft', {
            configurable: true,
            get: () => model.layout(el).x,
        })
        Object.defineProperty(el, 'offsetTop', {
            configurable: true,
            get: () => model.layout(el).y,
        })
        group.add(el)
        return el
    }
    function moving() {
        const el = element()
        group.capture()
        model.place(el, { x: 120, y: 0, w: 100, h: 40 })
        const done = group.flush()
        expect(group.stats.tracks).toBe(1)
        return { el, done }
    }
    return { model, mc, group, element, moving }
}

afterEach(() => {
    clearLayoutFaults()
    vi.restoreAllMocks()
    for (const group of groups.splice(0)) group.dispose()
    runtime.layoutRuntime.setMode('animate')
    document.body.innerHTML = ''
})

it('the empty flush balances the real transaction and delivers its staged report', () => {
    const { group } = fixture()
    const open = vi.spyOn(Diagnostics.prototype, 'open')
    const snaps = vi.spyOn(Diagnostics.prototype, 'takeStagedSnaps')
    const deliver = vi.spyOn(Diagnostics.prototype, 'deliver')
    const notify = vi.spyOn(Diagnostics.prototype, 'notifySnaps')
    const close = vi.spyOn(Diagnostics.prototype, 'close')
    const defer = vi.spyOn(RunLedger.prototype, 'defer')
    const begin = vi.spyOn(RunLedger.prototype, 'beginTouching')
    const publish = vi.spyOn(RunLedger.prototype, 'flushDeferred')
    const undefer = vi.spyOn(RunLedger.prototype, 'undefer')
    const end = vi.spyOn(RunLedger.prototype, 'endTouching')
    const focus = vi.spyOn(OwnedWrites.prototype, 'avertFocus')
    void group.flush()
    expect(open).toHaveBeenCalledTimes(1)
    expect(defer).toHaveBeenCalledTimes(1)
    expect(begin).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledTimes(2)
    expect(snaps).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledExactlyOnceWith([])
    expect(undefer).toHaveBeenCalledTimes(1)
    expect(end).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalledExactlyOnceWith(null)
})

it('a disposed flush never opens the real transaction', () => {
    const { group } = fixture()
    group.dispose()
    const open = vi.spyOn(Diagnostics.prototype, 'open')
    void group.flush()
    expect(open).not.toHaveBeenCalled()
})

it('a real RAF frame reads, steps and commits through the live transaction', () => {
    const readHolds = vi.spyOn(HeldReads.prototype, 'readHolds')
    const f = fixture()
    const { el } = f.moving()
    const read = vi.spyOn(Transaction.prototype, 'frameRead')
    const update = vi.spyOn(Transaction.prototype, 'frameUpdate')
    const commit = vi.spyOn(Transaction.prototype, 'frameCommit')
    const step = vi.spyOn(FrameStepper.prototype, 'step')
    const clear = vi.spyOn(FrameList.prototype, 'clearKeyRestored')
    const tick = vi.spyOn(FrameList.prototype, 'advanceTick')
    const solve = vi.spyOn(FrameList.prototype, 'solveNodes')
    const nodes = vi.spyOn(FrameList.prototype, 'nodes', 'get')
    const holding = vi.spyOn(FrameList.prototype, 'holding', 'get')
    const pose = vi.spyOn(OwnedWrites.prototype, 'writeValue')
    const writes = vi.spyOn(OwnedWrites.prototype, 'commit')
    const active = vi.spyOn(RunLedger.prototype, 'activeRunId')
    const enter = vi.spyOn(Diagnostics.prototype, 'enterRun')
    const restore = vi.spyOn(Diagnostics.prototype, 'restoreRun')
    readHolds.mockClear()
    f.mc.frame(16)
    expect(read).toHaveBeenCalledTimes(1)
    expect(readHolds).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(1)
    expect(commit).toHaveBeenCalledTimes(1)
    expect(step).toHaveBeenCalledTimes(1)
    expect(clear).toHaveBeenCalledTimes(1)
    expect(tick).toHaveBeenCalledTimes(1)
    expect(solve).toHaveBeenCalledTimes(1)
    expect(nodes).toHaveBeenCalled()
    expect(holding).toHaveBeenCalled()
    expect(pose).toHaveBeenCalledWith(
        el,
        expect.any(Object),
        'translate',
        expect.any(String)
    )
    expect(writes).toHaveBeenCalledTimes(1)
    expect(active).toHaveBeenCalledTimes(2)
    expect(enter).toHaveBeenCalledTimes(3)
    expect(restore).toHaveBeenCalledTimes(3)
    f.mc.frames(40)
    expect(f.model.rect(el).x).toBeCloseTo(120, 6)
    expect(f.group.stats.tracks).toBe(0)
})

it('a failed moving flush restores through the actual abort owners and publishes the failed run', async () => {
    const f = fixture()
    const { el, done } = f.moving()
    const discardCapture = vi.spyOn(CaptureController.prototype, 'discard')
    const pending = vi.spyOn(OwnedWrites.prototype, 'discardPending')
    const resting = vi.spyOn(OwnedWrites.prototype, 'rememberResting')
    const queue = vi.spyOn(OwnedWrites.prototype, 'queueRestore')
    const inert = vi.spyOn(OwnedWrites.prototype, 'releaseInert')
    const restage = vi.spyOn(OwnedWrites.prototype, 'restageResting')
    const drain = vi.spyOn(OwnedWrites.prototype, 'drainBestEffort')
    const clearResting = vi.spyOn(OwnedWrites.prototype, 'clearResting')
    const clear = vi.spyOn(FrameList.prototype, 'clear')
    const invalid = vi.spyOn(Settling.prototype, 'invalidateHold')
    const disarm = vi.spyOn(RootWatch.prototype, 'disarm')
    const unresolved = vi.spyOn(RunLedger.prototype, 'unresolved')
    const resolve = vi.spyOn(RunLedger.prototype, 'resolveNow')
    const count = vi.spyOn(Diagnostics.prototype, 'setParticipants')
    const diagnose = vi.spyOn(Diagnostics.prototype, 'diagnose')
    const discard = vi.spyOn(Diagnostics.prototype, 'discard')
    const touched = vi.spyOn(RunLedger.prototype, 'touchedList')
    const abort = Transaction.prototype.abort
    vi.spyOn(Transaction.prototype, 'abort').mockImplementation(function (
        this: Transaction,
        ...args
    ) {
        for (const spy of [
            discardCapture,
            pending,
            resting,
            queue,
            inert,
            restage,
            drain,
            clearResting,
            clear,
            invalid,
            disarm,
            unresolved,
            resolve,
            count,
            diagnose,
        ]) {
            spy.mockClear()
        }
        return abort.apply(this, args)
    })
    f.group.capture()
    f.model.place(el, { x: 240, y: 0, w: 100, h: 40 })
    injectLayoutFault('write')
    let status: string | undefined
    let first: string | undefined
    void done.then((r) => {
        first = r.status
    })
    void f.group.flush().then((r) => {
        status = r.status
    })
    clearLayoutFaults()
    await Promise.resolve()
    expect(discard).toHaveBeenCalledTimes(1)
    expect(touched).toHaveBeenCalledTimes(1)
    expect(discardCapture).toHaveBeenCalledTimes(1)
    expect(pending).toHaveBeenCalledTimes(1)
    expect(resting).toHaveBeenCalled()
    expect(queue).toHaveBeenCalled()
    expect(inert).toHaveBeenCalled()
    expect(restage).toHaveBeenCalledTimes(1)
    expect(drain).toHaveBeenCalledTimes(1)
    expect(clearResting).toHaveBeenCalledTimes(1)
    expect(clear).toHaveBeenCalledTimes(1)
    expect(invalid).toHaveBeenCalled()
    expect(disarm).toHaveBeenCalledTimes(1)
    expect(unresolved).toHaveBeenCalledTimes(1)
    expect(resolve).toHaveBeenCalled()
    expect(count).toHaveBeenCalledExactlyOnceWith(1)
    expect(diagnose).toHaveBeenCalledWith(
        'internal-error',
        'abort',
        expect.objectContaining({ error: expect.anything() })
    )
    expect(status).toBe('failed')
    expect(first).toBe('failed')
    expect(f.group.stats.tracks).toBe(0)
    expect(el.style.translate).toBe('')
})

it('capture uses the actual tree, scratch, scrolling and registration sequence', () => {
    const f = fixture()
    f.element()
    const last = vi.spyOn(TreeReader.prototype, 'last', 'get')
    const pass = vi.spyOn(TreeReader.prototype, 'pass')
    const next = vi.spyOn(ReadScratch.prototype, 'nextCapture')
    const retain = vi.spyOn(ReadScratch.prototype, 'retainSupport')
    const support = vi.spyOn(ReadScratch.prototype, 'support', 'get')
    const scroll = vi.spyOn(RootWatch.prototype, 'scrollingAround')
    const count = vi.spyOn(Diagnostics.prototype, 'setParticipants')
    const sequence = vi.spyOn(Participants.prototype, 'sequence', 'get')
    const before = f.group.stats
    f.group.capture()
    expect(last).toHaveBeenCalledTimes(1)
    expect(pass).toHaveBeenCalledTimes(1)
    expect(next).toHaveBeenCalledTimes(1)
    expect(retain).toHaveBeenCalledTimes(1)
    expect(support).toHaveBeenCalled()
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(count).toHaveBeenCalledExactlyOnceWith(1)
    expect(sequence).toHaveBeenCalledTimes(1)
    expect(f.group.stats.captures).toBe(before.captures + 1)
    expect(f.group.stats.rects).toBe(before.rects + 1)
    expect(f.group.stats.offsets).toBe(before.offsets + 1)
    const el = f.element(200)
    const get = vi.spyOn(Participants.prototype, 'get')
    const connected = vi.spyOn(Participants.prototype, 'connected')
    const doc = vi.spyOn(Participants.prototype, 'document', 'get')
    const rects = f.group.stats.rects
    f.group.captureAdded(el)
    expect(get).toHaveBeenCalledExactlyOnceWith(el)
    expect(connected).toHaveBeenCalledTimes(1)
    expect(doc).toHaveBeenCalled()
    expect(f.group.stats.rects).toBe(rects + 1)
})

it('runtime resume synchronizes the real root watch only while its scope is open', () => {
    const register = vi.spyOn(runtime, 'registerRuntimeScope')
    const f = fixture()
    f.element()
    const adapter = register.mock.calls[0]![0]
    runtime.layoutRuntime.setMode('snap')
    const sync = vi.spyOn(RootWatch.prototype, 'sync')
    runtime.layoutRuntime.setMode('animate')
    expect(sync).toHaveBeenCalledTimes(1)
    f.group.dispose()
    sync.mockClear()
    adapter.resume!()
    expect(sync).not.toHaveBeenCalled()
})

it('an unmoved hold releases and prunes the actual frame synchronously', () => {
    const f = fixture()
    const el = f.element()
    const hold = f.group.take(el)
    expect(hold.state).toBe('held')
    const release = vi.spyOn(FrameList.prototype, 'release')
    const prune = vi.spyOn(FrameList.prototype, 'prune')
    const end = vi.spyOn(FrameStepper.prototype, 'finishHold')
    void hold.release()
    expect(end).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
    expect(prune).toHaveBeenCalledTimes(1)
    expect(hold.state).toBe('released')
    expect(f.group.stats.tracks).toBe(0)
})

it('a zero-duration displaced hold lands through the transaction boundary', () => {
    const f = fixture()
    const el = f.element()
    f.group.set(el, { motion: { duration: 0 } })
    const hold = f.group.take(el)
    hold.move({ x: 50, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(el).x).toBeCloseTo(50, 6)
    const boundary = vi.spyOn(Transaction.prototype, 'frameBoundary')
    void hold.release()
    expect(boundary).toHaveBeenCalledTimes(1)
    expect(f.model.rect(el).x).toBeCloseTo(0, 6)
    expect(f.group.stats.tracks).toBe(0)
})

it('settling adopts the latest authored transform without another flush', () => {
    const f = fixture()
    const { el } = f.moving()
    f.mc.frame(16)
    el.style.setProperty('translate', '9px 3px')
    f.group.finish()
    expect(el.style.translate).toBe('9px 3px')
    expect(el.style.getPropertyPriority('translate')).toBe('')
    expect(f.group.stats.tracks).toBe(0)
})

it('the populated read phase sets and the transaction clears the focus guard', () => {
    const f = fixture()
    f.element()
    f.group.capture()
    const focus = vi.spyOn(OwnedWrites.prototype, 'avertFocus')
    void f.group.flush()
    expect(focus.mock.calls).toEqual([[null], [null]])
})

it('real stale snaps count diagnostics and route callback faults to the runtime', () => {
    const f = fixture()
    f.element()
    f.group.capture()
    const late = f.element(200)
    const events: string[] = []
    const stop = runtime.layoutRuntime.onDiagnostic((e) => events.push(e.code))
    const before = runtime.diagnosticPayloadsBuilt()
    const queued: (() => void)[] = []
    const queue = vi
        .spyOn(globalThis, 'queueMicrotask')
        .mockImplementation((task) => {
            queued.push(task)
        })
    try {
        injectLayoutFault('onSnap')
        void f.group.flush()
        expect(events).toContain('capture-less-flush')
        expect(runtime.diagnosticPayloadsBuilt()).toBeGreaterThan(before)
        expect(events).toContain('callback-error')
        expect(late.style.translate).toBe('')
    } finally {
        queue.mockRestore()
        clearLayoutFaults()
        stop()
    }
})
