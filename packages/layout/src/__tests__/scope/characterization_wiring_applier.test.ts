// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import type { Box } from '../../geometry'
import { linkPresence } from '../../presence_link'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
import { FrameList } from '../../scope/execution/frame_list'
import { Diagnostics } from '../../scope/ledger/diagnostics'
import { RunLedger } from '../../scope/ledger/runs'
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

it('T86 apply.runs.resolveRun: a late public take prevents any node joining the started run', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))

    // Forward the real A1 registration, then take the same participant before
    // the live A12 hold guard. The planned action remains a track.
    const track = RunLedger.prototype.track
    const holds: ReturnType<LayoutGroup['take']>[] = []
    vi.spyOn(RunLedger.prototype, 'track').mockImplementationOnce(function (
        this: RunLedger,
        run
    ) {
        track.call(this, run)
        holds.push(f.group.take(a))
    })
    const resolved = vi.fn()
    const report = f.group.flush()
    void report.then(resolved)
    expect(holds[0]?.state).toBe('held')
    await Promise.resolve()
    expect(resolved).toHaveBeenCalledExactlyOnceWith({
        status: 'ended',
        snapped: [],
    })
})

it('T86 body.diagnostics.subject / T86 body.warn.call: participant-cap warnings are once per real scope', async () => {
    const first = fixture({ maxParticipants: 1 })
    const second = fixture({ maxParticipants: 1 })
    for (const f of [first, second]) {
        f.group.add(f.element(box(0)))
        f.group.add(f.element(box(150)))
    }
    first.warn.mockClear()
    for (const f of [first, second, first]) {
        expect((await f.group.flush()).status).toBe('capped')
    }
    const warnings = first.warn.mock.calls.filter((args) =>
        args.some((arg) =>
            String(arg).includes('ANI_DEV_LAYOUT_PARTICIPANT_CAP')
        )
    )
    expect(warnings).toHaveLength(2)
})

it('T86 body.runs.unresolved / T86 body.runs.interrupt / T86 body.participants.values / T86 body.settling.settle / T86 body.frame.prune: participant cap interrupts and settles an active track', async () => {
    const f = fixture({ maxParticipants: 1 })
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))
    const prior = vi.fn()
    void f.group.flush().then(prior)
    f.mc.frame(16)
    expect(f.model.rect(a).x).toBeLessThan(100)
    const b = f.element(box(250))
    f.group.add(b)
    const prune = vi.spyOn(FrameList.prototype, 'prune')
    expect(await f.group.flush()).toEqual({
        status: 'capped',
        snapped: [
            { element: a, reason: 'capped' },
            { element: b, reason: 'capped' },
        ],
    })
    expect(prior).toHaveBeenCalledExactlyOnceWith({
        status: 'interrupted',
        snapped: [],
    })
    expect(f.model.rect(a).x).toBeCloseTo(100, 6)
    expect(prune).toHaveBeenCalledTimes(1)
    expect(f.mc.clock.size).toBe(0)
})

it('T86 body.runs.resolveRun: disabled cap resolves active runs with their own nodes', async () => {
    const f = fixture({ maxParticipants: 1 })
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))
    const prior = vi.fn()
    void f.group.flush().then(prior)
    const b = f.element(box(250))
    f.group.add(b)
    // The public mode setter would finish the run before the cap. Forward B3
    // and inject only the cap's late getter, preserving the real run ledger.
    const setParticipants = Diagnostics.prototype.setParticipants
    vi.spyOn(Diagnostics.prototype, 'setParticipants').mockImplementationOnce(
        function (this: Diagnostics, count) {
            setParticipants.call(this, count)
            vi.spyOn(layoutRuntime, 'mode', 'get').mockReturnValueOnce('snap')
        }
    )
    expect(await f.group.flush()).toEqual({
        status: 'disabled',
        snapped: [
            { element: a, reason: 'disabled' },
            { element: b, reason: 'disabled' },
        ],
    })
    expect(prior).toHaveBeenCalledExactlyOnceWith({
        status: 'disabled',
        snapped: [{ element: a, reason: 'disabled' }],
    })
})

it('T86 body.fades.holdFinishedFollower: participant cap preserves the exiting follower invisible and inert', async () => {
    const f = fixture({ maxParticipants: 2 })
    const card = f.element(box(0))
    card.style.opacity = '0.7'
    f.group.add(card, { layoutId: 'shared', radius: false })
    let exiting = false
    const unlink = linkPresence(card, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold() {
            // The exiting follower remains mounted through the cap.
        },
    })
    try {
        await f.baseline()
        exiting = true
        f.group.capture()
        const detail = f.element(box(160))
        f.group.add(detail, { layoutId: 'shared', radius: false })
        void f.group.flush()
        f.mc.frame(16)
        expect(card.hasAttribute('inert')).toBe(true)
        f.group.add(f.element(box(400)))
        expect((await f.group.flush()).status).toBe('capped')
        expect(card.style.opacity).toBe('0')
        expect(card.hasAttribute('inert')).toBe(true)
        expect(detail.style.opacity).toBe('')
    } finally {
        unlink()
    }
})
