// @vitest-environment jsdom

import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { UncapturedChangeCheck } from '../../dev/uncaptured'
import { clearLayoutFaults, injectLayoutFault } from '../../fault'
import * as runtime from '../../runtime'
import { createLayoutGroup } from '../../scope'
import { FrameList } from '../../scope/execution/frame_list'
import { FrameStepper } from '../../scope/execution/frame_stepper'
import { Settling } from '../../scope/execution/settling'
import { Transaction } from '../../scope/execution/transaction'
import { Diagnostics } from '../../scope/ledger/diagnostics'
import { LeadHistory } from '../../scope/ledger/leads'
import { ReadStats } from '../../scope/ledger/read_stats'
import { RunLedger } from '../../scope/ledger/runs'
import { OwnedWrites } from '../../scope/ledger/writes'
import { ScopeEnding } from '../../scope/lifecycle/ending'
import { RootWatch } from '../../scope/read/root_watch'
import type { LayoutGroup, LayoutGroupOptions } from '../../types'
import { createRectModel } from '../rect_model'

const { layoutRuntime } = runtime
const groups: LayoutGroup[] = []

function fixture(options: LayoutGroupOptions = {}) {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const group = createLayoutGroup({
        ...options,
        clock: createManualClock().clock,
    })
    groups.push(group)
    return group
}

afterEach(() => {
    for (const group of groups.splice(0)) group.dispose()
    layoutRuntime.setMode('animate')
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

// Public results cannot distinguish these redundant empty-ledger operations.
// Record the real owner calls, without replacing the owner behavior.
it('a closed finish does not enter the shared ending boundary', () => {
    const group = fixture()
    group.dispose()
    const end = vi.spyOn(ScopeEnding.prototype, 'end')
    group.finish()
    expect(end).not.toHaveBeenCalled()
})

it('runtime snap reads the live holding set and prunes then releases the actual frame', () => {
    fixture()
    const mark = vi.spyOn(ReadStats.prototype, 'mark')
    const runId = vi.spyOn(Diagnostics.prototype, 'runId', 'get')
    const holding = vi.spyOn(FrameList.prototype, 'holding', 'get')
    const prune = vi.spyOn(FrameList.prototype, 'prune')
    const release = vi.spyOn(FrameList.prototype, 'releaseAll')
    layoutRuntime.setMode('snap')
    expect(mark).toHaveBeenCalledTimes(1)
    expect(runId).toHaveBeenCalledTimes(1)
    expect(holding).toHaveBeenCalledTimes(1)
    expect(prune).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
    expect(prune.mock.invocationCallOrder[0]).toBeGreaterThan(
        holding.mock.invocationCallOrder[0]!
    )
    expect(release.mock.invocationCallOrder[0]).toBeGreaterThan(
        prune.mock.invocationCallOrder[0]!
    )
})

it('RAF finish steps and publishes through the live ledger before balancing its defer', () => {
    const group = fixture()
    const step = vi.spyOn(FrameStepper.prototype, 'step')
    const flush = vi.spyOn(RunLedger.prototype, 'flushDeferred')
    const undefer = vi.spyOn(RunLedger.prototype, 'undefer')
    group.finish()
    expect(step).toHaveBeenCalledExactlyOnceWith(null)
    expect(flush).toHaveBeenCalledTimes(1)
    expect(undefer).toHaveBeenCalledTimes(1)
    expect(flush.mock.invocationCallOrder[0]).toBeLessThan(
        undefer.mock.invocationCallOrder[0]!
    )
})

it('WAAPI finish omits the RAF step on the real group', () => {
    const group = fixture({ engine: 'waapi', motion: { duration: 0.4 } })
    const step = vi.spyOn(FrameStepper.prototype, 'step')
    group.finish()
    expect(step).not.toHaveBeenCalled()
})

function moving(options: LayoutGroupOptions = {}) {
    const group = fixture(options)
    const model = createRectModel()
    const el = document.createElement('div')
    document.body.append(el)
    el.style.transformOrigin = '50% 50%'
    model.place(el, { x: 0, y: 0, w: 100, h: 40 })
    group.add(el)
    group.capture()
    model.place(el, { x: 120, y: 0, w: 100, h: 40 })
    void group.flush()
    expect(group.stats.tracks).toBe(1)
    return { group, el }
}

it('a finish write fault obtains its run id from the actual ledger at abort', () => {
    const { group } = moving()
    const active = vi.spyOn(RunLedger.prototype, 'activeRunId')
    const abort = vi.spyOn(Transaction.prototype, 'abort')
    injectLayoutFault('write')
    try {
        group.finish()
        expect(active).toHaveBeenCalledTimes(1)
        expect(active.mock.results[0]?.value).toEqual(expect.any(Number))
        expect(abort).toHaveBeenCalledTimes(1)
    } finally {
        clearLayoutFaults()
    }
})

it('disposing releases the actual tracked shadow roots of each registration', () => {
    const group = fixture()
    const host = document.createElement('div')
    document.body.append(host)
    const root = host.attachShadow({ mode: 'closed' })
    const el = document.createElement('div')
    root.append(el)
    const track = vi.spyOn(RootWatch.prototype, 'trackRoot')
    const reset = vi.spyOn(RootWatch.prototype, 'reset')
    const disarm = vi.spyOn(RootWatch.prototype, 'disarm')
    group.add(el)
    const p = track.mock.calls[0]![0]
    expect(p.roots).toEqual([root])
    group.dispose()
    expect(p.roots).toEqual([])
    expect(reset).toHaveBeenCalledTimes(1)
    expect(disarm).toHaveBeenCalledTimes(1)
})

it('disposal reaches the actual development and ledger teardown owners', () => {
    const group = fixture()
    const dev = vi.spyOn(UncapturedChangeCheck.prototype, 'dispose')
    const frame = vi.spyOn(FrameList.prototype, 'clear')
    const history = vi.spyOn(LeadHistory.prototype, 'clear')
    const writes = vi.spyOn(OwnedWrites.prototype, 'clearRestingStyles')
    const runs = vi.spyOn(RunLedger.prototype, 'endTouching')
    const snapshot = vi.spyOn(ReadStats.prototype, 'snapshot')
    void group.stats
    const counts = (snapshot.mock.contexts[0] as ReadStats).counts
    let tracks = counts.tracks
    const setTracks = vi.fn((value: number) => {
        tracks = value
    })
    Object.defineProperty(counts, 'tracks', {
        configurable: true,
        enumerable: true,
        get: () => tracks,
        set: setTracks,
    })
    group.dispose()
    expect(dev).toHaveBeenCalledTimes(1)
    expect(frame).toHaveBeenCalledTimes(1)
    expect(history).toHaveBeenCalledTimes(1)
    expect(writes).toHaveBeenCalledTimes(1)
    expect(runs).toHaveBeenCalledTimes(1)
    // Both ending and disposal write zero, even on an empty frame.
    expect(setTracks.mock.calls).toEqual([[0], [0]])
})

it('disposal unregisters the actual runtime adapter exactly once', () => {
    const original = runtime.registerRuntimeScope
    const register = vi
        .spyOn(runtime, 'registerRuntimeScope')
        .mockImplementation((scope) => vi.fn(original(scope)))
    const group = fixture()
    const unregister = register.mock.results[0]!.value
    group.dispose()
    group.dispose()
    expect(unregister).toHaveBeenCalledTimes(1)
})

it('a closed runtime adapter does not enter ending even from an earlier dispatch snapshot', () => {
    let later: LayoutGroup | undefined
    moving({ onSnap: () => later?.dispose() })
    const register = vi.spyOn(runtime, 'registerRuntimeScope')
    later = fixture()
    const adapter = register.mock.calls[0]![0]
    const snap = vi.spyOn(ScopeEnding.prototype, 'snapToDisabled')
    layoutRuntime.setMode('snap')
    expect(later.disposed).toBe(true)
    expect(snap).toHaveBeenCalledTimes(1)
    adapter.snap()
    expect(snap).toHaveBeenCalledTimes(1)
})

it('snap explicitly invalidates the live frame participant before settling it', () => {
    const { el } = moving()
    const invalidate = vi.spyOn(Settling.prototype, 'invalidateHold')
    layoutRuntime.setMode('snap')
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ element: el })
    )
})
