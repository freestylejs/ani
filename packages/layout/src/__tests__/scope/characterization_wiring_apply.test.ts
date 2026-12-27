// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import * as feature from '../../feature'
import type { Box } from '../../geometry'
import { linkPresence } from '../../presence_link'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
import { DriveStarter } from '../../scope/drive/drive_starter'
import { FrameList } from '../../scope/execution/frame_list'
import { Settling } from '../../scope/execution/settling'
import { FlushOutcome } from '../../scope/flush/outcome'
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

it('A7 rechecks runtime mode after the real outcome, before touching held offsets', async () => {
    const f = fixture()
    const a = f.element(box(0))
    const b = f.element(box(0, 120))
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    const hold = f.group.take(a)
    const second = f.group.take(b)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(a).x).toBeCloseTo(60, 6)
    f.group.capture()
    const offsets = f.group.stats.layoutOffsets
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    const evaluate = FlushOutcome.prototype.evaluate
    const settle = Settling.prototype.settle
    const holdAtSettle: (string | null)[] = []
    const order: string[] = []
    vi.spyOn(Settling.prototype, 'settle').mockImplementation(function (
        this: Settling,
        p,
        cancelled
    ) {
        if (p.element === a || p.element === b) {
            order.push(p.element === a ? 'settle:a' : 'settle:b')
            holdAtSettle.push(p.hold?.state ?? null)
        }
        settle.call(this, p, cancelled)
    })
    const diagnose = Diagnostics.prototype.diagnose
    vi.spyOn(Diagnostics.prototype, 'diagnose').mockImplementation(function (
        this: Diagnostics,
        ...args
    ) {
        if (args[0] === 'runtime-disabled') {
            order.push(args[2]?.element === a ? 'diagnose:a' : 'diagnose:b')
        }
        diagnose.apply(this, args)
    })
    // The public setter synchronously invalidates all live holds. To isolate
    // the defensive A7 recheck, supply only its late mode read after forwarding
    // the real outcome; do not substitute a planner, hold, or settling owner.
    vi.spyOn(FlushOutcome.prototype, 'evaluate').mockImplementationOnce(
        function (this: FlushOutcome, entry, read) {
            const decision = evaluate.call(this, entry, read)
            vi.spyOn(layoutRuntime, 'mode', 'get').mockReturnValueOnce('snap')
            return decision
        }
    )
    try {
        const report = f.group.flush()
        expect(hold.state).toBe('invalidated')
        expect(second.state).toBe('invalidated')
        expect(holdAtSettle).toEqual([null, null])
        expect(order).toEqual([
            'diagnose:a',
            'settle:a',
            'diagnose:b',
            'settle:b',
        ])
        expect(f.group.stats.layoutOffsets).toBe(offsets)
        expect(f.model.rect(a).x).toBeCloseTo(0, 6)
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({
                code: 'runtime-disabled',
                action: 'snap',
                element: a,
                reason: 'disabled',
            })
        )
        await expect(report).resolves.toEqual({
            status: 'no-change',
            snapped: [],
        })
    } finally {
        stop()
    }
})

it('live jump ends an existing landing and snaps a held sibling resize at the flush', async () => {
    const f = fixture({ reducedMotion: 'jump' })
    const a = f.element(box(0))
    const b = f.element(box(0, 120))
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    const landing = f.group.take(a)
    const held = f.group.take(b)
    landing.move({ x: 60, y: 0 })
    held.move({ x: 20, y: 0 })
    f.mc.frame(16)
    const done = landing.release({ x: 0, y: 0 })
    f.mc.setReducedMotion(true)
    f.group.capture()
    f.model.place(b, box(0, 120, 150, 40))
    const report = f.group.flush()
    expect(held.state).toBe('held')
    expect(f.model.rect(a).x).toBeCloseTo(0, 6)
    expect(f.model.rect(b).w).toBeCloseTo(150, 6)
    await expect(done).resolves.toBe('ended')
    await expect(report).resolves.toEqual({ status: 'no-change', snapped: [] })
})

it('a new held-size continuation starts at the late flush, not the prior frame', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 20, y: 0 })
    f.mc.frame(16)
    f.mc.advance(12)
    f.group.capture()
    f.model.place(a, box(0, 0, 200, 40))
    void f.group.flush()
    expect(f.model.rect(a).w).toBeCloseTo(100, 6)
    f.mc.frame(4)
    expect(f.model.rect(a).w).toBeCloseTo(101, 6)
    expect(hold.state).toBe('held')
})

it('a fresh captured rider retargets its own layout relative to the held displacement', async () => {
    const f = fixture()
    const a = f.element(box(0, 0, 400, 200))
    const child = f.element(box(20, 20), a)
    f.group.add(a)
    f.group.add(child)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(child).x).toBeCloseTo(80, 6)
    f.group.capture()
    f.model.place(child, box(120, 20))
    void f.group.flush()
    // The child must not jump 100px with its new A; its own residual is
    // planned from the captured position minus the parent's displacement.
    expect(f.model.rect(child).x).toBeCloseTo(80, 6)
    f.mc.frame(16)
    expect(f.model.rect(child).x).toBeGreaterThan(80)
    expect(f.model.rect(child).x).toBeLessThan(180)
    f.mc.frames(30, 16)
    expect(f.model.rect(child).x).toBeCloseTo(180, 6)
    expect(hold.state).toBe('held')
})

it('a newly registered rider owns anchoring and starts in the live, not sampled, reduced mode', async () => {
    const f = fixture({ reducedMotion: { maxDuration: 0.1 } })
    const a = f.element(box(0, 0, 400, 200))
    f.group.add(a)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    f.group.capture()
    const child = f.element(box(20, 20), a)
    child.style.setProperty('overflow-anchor', 'auto')
    f.group.add(child)
    vi.spyOn(feature, 'knownTransformAnchoring').mockReturnValue(true)
    const evaluate = FlushOutcome.prototype.evaluate
    vi.spyOn(FlushOutcome.prototype, 'evaluate').mockImplementationOnce(
        function (this: FlushOutcome, entry, read) {
            const decision = evaluate.call(this, entry, read)
            f.mc.setReducedMotion(true)
            return decision
        }
    )
    // Drive.mode for a static rider is not public. Observe the actual
    // published frame, forwarding the real replace, rather than spying
    // on the ensure call or substituting a drive.
    const replace = FrameList.prototype.replace
    const modes: string[] = []
    vi.spyOn(FrameList.prototype, 'replace').mockImplementation(function (
        this: FrameList,
        next
    ) {
        const d = next.find((node) => node.p.element === child)?.p.drive
        if (d) modes.push(d.mode)
        replace.call(this, next)
    })
    void f.group.flush()
    expect(modes).toEqual(['clamp'])
    expect(child.style.getPropertyValue('overflow-anchor')).toBe('none')
    expect(f.model.rect(child).x).toBeCloseTo(80, 6)
    expect(hold.state).toBe('held')
})

it('a capture-less jump residual publishes the current time origin while remaining a rider', async () => {
    const f = fixture({ reducedMotion: 'jump' })
    const a = f.element(box(0, 0, 400, 200))
    const child = f.element(box(20, 20), a)
    f.group.add(a)
    f.group.add(child)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    f.mc.setReducedMotion(true)
    f.mc.advance(7)
    f.model.place(child, box(120, 20))
    const replace = FrameList.prototype.replace
    const observed: { origin: number | null; mode: string; kind: string }[] = []
    vi.spyOn(FrameList.prototype, 'replace').mockImplementation(function (
        this: FrameList,
        next
    ) {
        const d = next.find((node) => node.p.element === child)?.p.drive
        if (d) observed.push({ origin: d.origin, mode: d.mode, kind: d.kind })
        replace.call(this, next)
    })
    void f.group.flush()
    expect(observed).toEqual([
        { origin: f.mc.clock.now(), mode: 'jump', kind: 'static' },
    ])
    expect(f.model.rect(child).x).toBeCloseTo(180, 6)
    expect(hold.state).toBe('held')
})

it('a departed rider settles before a newly registered descendant becomes a rider', async () => {
    const f = fixture()
    const a = f.element(box(0, 0, 400, 200))
    const former = f.element(box(20, 20), a)
    f.group.add(a)
    f.group.add(former)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 60, y: 0 })
    f.mc.frame(16)
    f.group.capture()
    document.body.append(former)
    f.model.place(former, box(80, 20))
    const child = f.element(box(40, 60), a)
    f.group.add(child)
    const order: string[] = []
    const settle = Settling.prototype.settle
    const ensure = DriveStarter.prototype.ensure
    // A12 can also settle an old drive; pin A9's earlier effect, not
    // just the same eventual style restore.
    vi.spyOn(Settling.prototype, 'settle').mockImplementation(function (
        this: Settling,
        p,
        cancelled
    ) {
        if (p.element === former) {
            expect(p.ride).toBeNull()
            order.push('settle:former')
        }
        settle.call(this, p, cancelled)
    })
    vi.spyOn(DriveStarter.prototype, 'ensure').mockImplementation(function (
        this: DriveStarter,
        ...args
    ) {
        if (args[0].element === child) order.push('ensure:new')
        return ensure.apply(this, args)
    })
    void f.group.flush()
    expect(order).toEqual(['settle:former', 'ensure:new'])
    hold.move({ x: 80, y: 0 })
    f.mc.frames(30, 16)
    expect(f.model.rect(former).x).toBeCloseTo(80, 6)
    expect(f.model.rect(child).x).toBeCloseTo(120, 6)
})

it('A12 gives both sides the captured radius blend on an active handoff', async () => {
    const f = fixture()
    const card = f.element(box(0))
    for (const corner of [
        'borderTopLeftRadius',
        'borderTopRightRadius',
        'borderBottomLeftRadius',
        'borderBottomRightRadius',
    ] as const) {
        card.style[corner] = '16px'
    }
    f.group.add(card, { layoutId: 'shared', radius: true })
    let exiting = false
    const unlink = linkPresence(card, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold() {
            // This fixture does not retain presence holds.
        },
    })
    try {
        await f.baseline()
        exiting = true
        f.group.capture()
        const detail = f.element(box(160))
        for (const corner of [
            'borderTopLeftRadius',
            'borderTopRightRadius',
            'borderBottomLeftRadius',
            'borderBottomRightRadius',
        ] as const) {
            detail.style[corner] = '4px'
        }
        f.group.add(detail, { layoutId: 'shared', radius: true })
        const report = f.group.flush()
        expect(detail.style.borderTopLeftRadius).toBe('16px 16px')
        expect(card.style.borderTopLeftRadius).toBe('16px 16px')
        f.mc.frames(20, 10)
        expect(detail.style.borderTopLeftRadius).toBe('10px 10px')
        expect(card.style.borderTopLeftRadius).toBe('10px 10px')
        f.mc.frames(20, 16)
        await expect(report).resolves.toMatchObject({ status: 'ended' })
    } finally {
        unlink()
    }
})

it('A12 reverses both fade layers from their currently displayed opacities', async () => {
    const f = fixture()
    const card = f.element(box(0))
    let cardExiting = false
    let detailExiting = false
    const unlink = linkPresence(card, {
        get exiting() {
            return cardExiting
        },
        opacity: false,
        hold() {
            // This fixture does not retain presence holds.
        },
    })
    f.group.add(card, { layoutId: 'shared', radius: false })
    await f.baseline()
    cardExiting = true
    f.group.capture()
    const detail = f.element(box(160))
    const unlinkDetail = linkPresence(detail, {
        get exiting() {
            return detailExiting
        },
        opacity: false,
        hold() {
            // This fixture does not retain presence holds.
        },
    })
    try {
        f.group.add(detail, { layoutId: 'shared', radius: false })
        const first = f.group.flush()
        f.mc.frames(28, 10)
        const opacity = Number(card.style.opacity)
        expect(opacity).toBeGreaterThan(0)
        expect(opacity).toBeLessThan(1)
        expect(detail.style.opacity).toBe('1')
        cardExiting = false
        detailExiting = true
        f.group.capture()
        const reverse = f.group.flush()
        expect(Number(card.style.opacity)).toBeCloseTo(opacity, 6)
        expect(detail.style.opacity).toBe('1')
        expect(card.hasAttribute('inert')).toBe(false)
        expect(detail.hasAttribute('inert')).toBe(true)
        f.mc.frames(30, 16)
        await expect(first).resolves.toMatchObject({ status: 'interrupted' })
        await expect(reverse).resolves.toMatchObject({ status: 'ended' })
    } finally {
        unlink()
        unlinkDetail()
    }
})

it('A12 skips the continuing follower action after focus settlement', async () => {
    const f = fixture()
    const card = f.element(box(0))
    const button = document.createElement('button')
    card.append(button)
    f.group.add(card, { layoutId: 'shared', radius: false })
    let exiting = false
    const unlink = linkPresence(card, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold() {
            // This fixture does not retain presence holds.
        },
    })
    try {
        await f.baseline()
        exiting = true
        f.group.capture()
        const detail = f.element(box(160))
        f.group.add(detail, { layoutId: 'shared', radius: false })
        const first = f.group.flush()
        f.mc.frames(2)
        card.removeAttribute('inert')
        button.focus()
        f.group.capture()
        const settle = Settling.prototype.settle
        const touch = RunLedger.prototype.touch
        let settled = false
        const lateTouches: HTMLElement[] = []
        vi.spyOn(Settling.prototype, 'settle').mockImplementation(function (
            this: Settling,
            p,
            ...args
        ) {
            settle.call(this, p, ...args)
            if (p.element === card) settled = true
        })
        vi.spyOn(RunLedger.prototype, 'touch').mockImplementation(function (
            this: RunLedger,
            p
        ) {
            if (settled && p.element === card) lateTouches.push(p.element)
            touch.call(this, p)
        })
        void f.group.flush()
        expect(settled).toBe(true)
        expect(lateTouches).toEqual([])
        expect(card.hasAttribute('inert')).toBe(false)
        expect(card.style.opacity).toBe('')
        expect(document.activeElement).toBe(button)
        f.mc.frames(30, 16)
        await expect(first).resolves.toMatchObject({ status: 'ended' })
    } finally {
        unlink()
    }
})

it('A12 owns and restores RAF overflow anchoring on a newly started track', async () => {
    const f = fixture()
    const a = f.element(box(0))
    a.style.setProperty('overflow-anchor', 'auto')
    f.group.add(a)
    vi.spyOn(feature, 'knownTransformAnchoring').mockReturnValue(true)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))
    const report = f.group.flush()
    expect(a.style.getPropertyValue('overflow-anchor')).toBe('none')
    expect(f.model.rect(a).x).toBeCloseTo(0, 6)
    f.mc.frames(30, 16)
    await expect(report).resolves.toMatchObject({ status: 'ended' })
    expect(a.style.getPropertyValue('overflow-anchor')).toBe('auto')
})

it('A12 starts a from-rest track at the current flush time on an advanced manual clock', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.mc.advance(200)
    f.group.capture()
    f.model.place(a, box(100))
    const report = f.group.flush()
    expect(f.model.rect(a).x).toBeCloseTo(0, 6)
    f.mc.frames(4, 10)
    expect(f.model.rect(a).x).toBeCloseTo(10, 6)
    f.mc.frames(24, 16)
    await expect(report).resolves.toMatchObject({ status: 'ended' })
})

it('A12 touches a new track after adding both run membership sets', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))
    // Earlier reads also touch this node, so pin the later membership
    // publication by forwarding the real ledger operation.
    const touch = RunLedger.prototype.touch
    const membership: [boolean, boolean][] = []
    vi.spyOn(RunLedger.prototype, 'touch').mockImplementation(function (
        this: RunLedger,
        p
    ) {
        const run = p.drive?.run
        if (p.element === a && run)
            membership.push([run.nodes.has(p), run.all.has(p)])
        touch.call(this, p)
    })
    const report = f.group.flush()
    expect(membership).toEqual([[true, true]])
    f.mc.frames(30, 16)
    await expect(report).resolves.toMatchObject({ status: 'ended' })
})

it('A12 interrupts the prior run immediately when its track is retargeted', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(100))
    const prior = vi.fn()
    void f.group.flush().then(prior)
    f.mc.frames(10, 10)
    expect(f.model.rect(a).x).toBeCloseTo(25, 6)
    f.group.capture()
    f.model.place(a, box(200))
    const next = f.group.flush()
    await Promise.resolve()
    expect(prior).toHaveBeenCalledExactlyOnceWith({
        status: 'interrupted',
        snapped: [],
    })
    expect(f.model.rect(a).x).toBeCloseTo(25, 6)
    f.mc.frames(30, 16)
    await expect(next).resolves.toMatchObject({ status: 'ended' })
})

it('A11 invalidates a held node before it becomes the exiting crossfade follower', async () => {
    const f = fixture()
    const card = f.element(box(0))
    f.group.add(card, { layoutId: 'shared', radius: false })
    let exiting = false
    const unlink = linkPresence(card, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold() {
            // This fixture does not retain presence holds.
        },
    })
    try {
        await f.baseline()
        const hold = f.group.take(card)
        hold.move({ x: 60, y: 0 })
        f.mc.frame(16)
        expect(f.model.rect(card).x).toBeCloseTo(60, 6)
        exiting = true
        f.group.capture()
        const detail = f.element(box(160))
        f.group.add(detail, { layoutId: 'shared', radius: false })
        const replace = FrameList.prototype.replace
        const holding: boolean[] = []
        vi.spyOn(FrameList.prototype, 'replace').mockImplementation(function (
            this: FrameList,
            next
        ) {
            holding.push([...this.holding].some((p) => p.element === card))
            replace.call(this, next)
        })
        const report = f.group.flush()
        expect(hold.state).toBe('invalidated')
        expect(holding).toEqual([false])
        expect(card.hasAttribute('inert')).toBe(true)
        expect(f.model.rect(detail).x).toBeCloseTo(60, 6)
        f.mc.frames(30, 16)
        await expect(report).resolves.toMatchObject({ status: 'ended' })
    } finally {
        unlink()
    }
})

it('A12 completes a child run when the unchanged dependency makes it static under a new parent track', async () => {
    const f = fixture()
    const panel = f.element(box(0, 0, 500, 200))
    const child = f.element(box(20, 20), panel)
    f.group.add(panel)
    f.group.add(child, { layoutDependency: 1 })
    await f.baseline()
    f.group.capture()
    f.group.set(child, { layoutDependency: 2 })
    f.model.place(child, box(100, 20))
    const prior = vi.fn()
    void f.group.flush().then(prior)
    f.mc.frames(10, 10)
    expect(f.model.rect(child).x).toBeCloseTo(40, 6)
    f.group.capture()
    f.model.place(panel, box(200, 0, 500, 200))
    f.model.place(child, box(300, 20))
    const next = f.group.flush()
    await Promise.resolve()
    expect(prior).toHaveBeenCalledExactlyOnceWith({
        status: 'ended',
        snapped: [],
    })
    expect(f.model.rect(child).x).toBeCloseTo(300, 6)
    f.mc.frames(30, 16)
    await expect(next).resolves.toMatchObject({ status: 'ended' })
})

it('A12 restores a former follower’s authored opacity when it starts an independent track', async () => {
    const f = fixture()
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
            // This fixture does not retain presence holds.
        },
    })
    try {
        await f.baseline()
        exiting = true
        f.group.capture()
        const detail = f.element(box(160))
        f.group.add(detail, { layoutId: 'shared', radius: false })
        void f.group.flush()
        f.mc.frame(280)
        expect(card.style.opacity).not.toBe('0.7')
        exiting = false
        f.group.capture()
        f.group.set(card, { radius: false })
        f.model.place(card, box(300))
        const next = f.group.flush()
        expect(card.style.opacity).toBe('0.7')
        expect(card.hasAttribute('inert')).toBe(false)
        f.mc.frames(30, 16)
        await expect(next).resolves.toMatchObject({ status: 'ended' })
    } finally {
        unlink()
    }
})

it('A12 reasserts continuing follower inert after a late authored removal', async () => {
    const f = fixture()
    const card = f.element(box(0))
    f.group.add(card, { layoutId: 'shared', radius: false })
    let exiting = false
    const unlink = linkPresence(card, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold() {
            // This fixture does not retain presence holds.
        },
    })
    try {
        await f.baseline()
        exiting = true
        f.group.capture()
        const detail = f.element(box(160))
        f.group.add(detail, { layoutId: 'shared', radius: false })
        const first = f.group.flush()
        f.mc.frame(16)
        expect(card.hasAttribute('inert')).toBe(true)
        f.group.capture()
        const evaluate = FlushOutcome.prototype.evaluate
        vi.spyOn(FlushOutcome.prototype, 'evaluate').mockImplementationOnce(
            function (this: FlushOutcome, entry, read) {
                const result = evaluate.call(this, entry, read)
                // Reads have already asserted inert; remove it only after them.
                card.removeAttribute('inert')
                return result
            }
        )
        void f.group.flush()
        expect(card.hasAttribute('inert')).toBe(true)
        f.mc.frames(30, 16)
        await expect(first).resolves.toMatchObject({ status: 'ended' })
    } finally {
        unlink()
    }
})

it('A12 keeps the playing native animation on a rebased track', async () => {
    vi.stubGlobal('CSS', { supports: () => true })
    vi.stubGlobal('requestAnimationFrame', () => 0)
    try {
        const f = fixture({ engine: 'waapi' })
        const el = f.element(box(0))
        let finish!: (animation: Animation) => void
        const state = {
            currentTime: 0,
            playState: 'paused',
            pause: vi.fn(),
            play: vi.fn(),
            cancel: vi.fn(),
            finished: new Promise<Animation>((resolve) => {
                finish = resolve
            }),
        }
        const animation = state as unknown as Animation
        const animate = vi.fn(() => animation)
        Object.defineProperty(el, 'animate', {
            configurable: true,
            value: animate,
        })
        f.group.add(el, { layout: 'position' })
        await f.baseline()
        f.group.capture()
        f.model.place(el, box(120))
        const first = f.group.flush()
        expect(animate).toHaveBeenCalledTimes(1)
        state.currentTime = 100
        // Without a fresh capture §4.4 keeps the existing track.
        const second = f.group.flush()
        const kept = vi.fn()
        void second.then(kept)
        await Promise.resolve()
        expect(kept).toHaveBeenCalledExactlyOnceWith({
            status: 'no-change',
            snapped: [],
        })
        expect(animate).toHaveBeenCalledTimes(1)
        expect(state.cancel).not.toHaveBeenCalled()
        expect(state.currentTime).toBe(100)
        finish(animation)
        await expect(first).resolves.toMatchObject({ status: 'ended' })
    } finally {
        vi.unstubAllGlobals()
    }
})
