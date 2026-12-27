// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import type { Box } from '../../geometry'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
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

it('a delayed descendant residual starts from its actual take time', async () => {
    const f = fixture()
    const parent = f.element(box(0, 0, 500, 200))
    const child = f.element(box(20, 20), parent)
    f.group.add(parent)
    f.group.add(child, { motion: { delay: 0.01 } })
    await f.baseline()
    f.group.capture()
    f.model.place(child, box(300, 20))
    void f.group.flush()
    f.mc.frame(4)
    expect(f.model.rect(child).x).toBeCloseTo(20, 6)

    // A frame has advanced the old track, but it is still in its delay
    // with zero presented velocity. Take late in the next interval.
    f.mc.advance(12)
    const hold = f.group.take(parent)
    expect(hold.state).toBe('held')
    f.mc.frame(4)
    expect(f.model.rect(child).x).toBeCloseTo(20, 6)
    f.mc.frame(12)
    expect(f.model.rect(child).x).toBeGreaterThan(20)
    expect(f.model.rect(child).x).toBeLessThan(300)
})

it('a reduced residual refusal during take emits its typed snap diagnostic', async () => {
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
    f.mc.setReducedMotion(true)
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        const hold = f.group.take(parent)
        expect(hold.state).toBe('held')
        expect(listener).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                code: 'reduced-no-fit',
                action: 'snap',
                element: child,
                reason: 'reduced',
            })
        )
        f.mc.frame(16)
        expect(f.model.rect(child).x).toBeCloseTo(300, 6)
    } finally {
        stop()
    }
})

it('an unchanged light-DOM tree reuses its tracked roots', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    const rootRead = vi.spyOn(a, 'getRootNode')
    f.group.capture()
    await f.group.flush()
    expect(rootRead).not.toHaveBeenCalled()
})

it('moving a light-DOM ancestor out of a slot retires its old scroll root', async () => {
    const f = fixture()
    const host = f.element(box(0))
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.append(document.createElement('slot'))
    const wrapper = f.element(box(0), host)
    const child = f.element(box(20), wrapper)
    const add = vi.spyOn(shadow, 'addEventListener')
    const remove = vi.spyOn(shadow, 'removeEventListener')
    f.group.add(child, { layoutId: 'shared' })
    await f.baseline()
    expect(add.mock.calls.some(([type]) => type === 'scroll')).toBe(true)
    document.body.append(wrapper)
    f.group.capture()
    await f.group.flush()
    await Promise.resolve()
    expect(remove.mock.calls.some(([type]) => type === 'scroll')).toBe(true)
})

it('a diagnostic after capture counts reads from the latest capture only', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    layoutRuntime.setMode('snap')
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        f.group.capture()
        await Promise.resolve()
        const before = f.group.stats
        f.group.capture()
        expect(f.group.stats.rects - before.rects).toBe(1)
        const hold = f.group.take(a)
        expect(hold.state).toBe('invalidated')
        expect(listener).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                code: 'runtime-disabled',
                action: 'snap',
                element: a,
                metrics: expect.objectContaining({
                    rectReads: 1,
                    styleReads: f.group.stats.styles - before.styles,
                }),
            })
        )
    } finally {
        stop()
        layoutRuntime.setMode('animate')
    }
})

it('a synchronous landing preserves write-transaction deferral for a later run', async () => {
    const f = fixture()
    const a = f.element(box(0))
    const b = f.element(box(0, 100))
    b.style.setProperty('translate', '2px 3px', 'important')
    const authored = b.style.cssText
    f.group.add(a, { motion: { duration: 0 } })
    f.group.add(b)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 50, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(a).x).toBeCloseTo(50, 6)
    await expect(hold.release()).resolves.toBe('ended')
    expect(f.model.rect(a).x).toBeCloseTo(0, 6)

    const settled = vi.fn()
    void f.group.update(() => f.model.place(b, box(100, 100))).then(settled)
    f.mc.frames(24)
    expect(f.group.stats.tracks).toBe(1)
    expect(settled).not.toHaveBeenCalled()
    const error = new Error('final restore')
    vi.spyOn(b.style, 'setProperty').mockImplementationOnce(() => {
        throw error
    })
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        f.mc.frame(32)
        await Promise.resolve()
        expect(settled).toHaveBeenCalledExactlyOnceWith({
            status: 'failed',
            snapped: [{ element: b, reason: 'failed' }],
        })
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({ code: 'internal-error', error })
        )
        expect(b.style.cssText).toBe(authored)
        expect(f.mc.clock.size).toBe(0)
    } finally {
        stop()
    }
})

it('a synchronous landing publishes the caught layout run without another frame', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    const settled = vi.fn()
    void f.group.update(() => f.model.place(a, box(200))).then(settled)
    f.mc.frames(3)
    const hold = f.group.take(a)
    expect(hold.state).toBe('held')
    f.mc.frame(16)
    expect(f.model.rect(a).x).toBeLessThan(200)
    await Promise.resolve()
    expect(settled).not.toHaveBeenCalled()

    // Changing the landing motion does not flush or detach the caught run.
    f.group.set(a, { motion: { duration: 0 } })
    const done = hold.release()
    expect(f.model.rect(a).x).toBeCloseTo(200, 6)
    expect(f.mc.clock.size).toBe(0)
    await Promise.resolve()
    expect(settled).toHaveBeenCalledExactlyOnceWith({
        status: 'ended',
        snapped: [],
    })
    await expect(done).resolves.toBe('ended')
})

it('a flush uses the participant motion override instead of the group duration', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a, { motion: { duration: 0 } })
    await f.baseline()
    const report = f.group.update(() => f.model.place(a, box(100)))
    expect(f.model.rect(a).x).toBeCloseTo(100, 6)
    expect(f.group.stats.tracks).toBe(0)
    expect(f.mc.clock.size).toBe(0)
    await expect(report).resolves.toEqual({ status: 'ended', snapped: [] })
})

it('a retained lead from an active scroller degrades a later handoff outside it', async () => {
    const f = fixture({ retain: 1 })
    const scroller = f.element(box(0, 0, 300, 300))
    const old = f.element(box(20), scroller)
    const other = f.element(box(0, 400))
    const remove = f.group.add(old, { layoutId: 'hero', radius: false })
    f.group.add(other, { layoutId: 'other', radius: false })
    await f.baseline()
    scroller.dispatchEvent(new Event('scroll'))
    f.group.capture()
    remove()
    old.remove()
    await Promise.resolve()
    f.mc.advance(100)

    // A second capture cannot see the departed source's scroll container.
    // The scroll-active rule must consult the retained lead instead.
    f.group.capture()
    const next = f.element(box(400))
    f.group.add(next, { layoutId: 'hero', radius: false })
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        const report = f.group.flush()
        expect(f.model.rect(next).x).toBeCloseTo(400, 6)
        expect(f.group.stats.tracks).toBe(0)
        expect(listener).toHaveBeenCalledWith(
            expect.objectContaining({
                code: 'handoff-scroll-active',
                action: 'enter',
                element: next,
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

it('taking a reattached participant starts from its new rect after an empty flush', async () => {
    const f = fixture()
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    const run = f.group.update(() => f.model.place(a, box(80)))
    f.mc.frame(16)
    expect(f.group.stats.tracks).toBe(1)
    a.remove()
    await expect(f.group.flush()).resolves.toEqual({
        status: 'no-change',
        snapped: [],
    })
    await expect(run).resolves.toMatchObject({ status: 'disposed' })
    expect(f.mc.clock.size).toBe(0)

    document.body.append(a)
    f.model.place(a, box(200))
    expect(f.model.rect(a).x).toBeCloseTo(200, 6)
    const hold = f.group.take(a)
    expect(hold.state).toBe('held')
    hold.move({ x: 50, y: 0 })
    f.mc.frame(16)
    expect(f.model.rect(a).x).toBeCloseTo(250, 6)
})

it('a refused spring emits only its spring-timeout diagnostic, not unsupported-geometry', async () => {
    const f = fixture({
        motion: { type: 'spring', duration: 0.55, bounce: 0.95 },
    })
    const a = f.element(box(0))
    f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.model.place(a, box(120))
    const listener = vi.fn()
    const stop = layoutRuntime.onDiagnostic(listener)
    try {
        const report = await f.group.flush()
        expect(report.snapped).toEqual([{ element: a, reason: 'unsupported' }])
        expect(listener).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                code: 'spring-timeout',
                action: 'snap',
                element: a,
                reason: 'unsupported',
            })
        )
    } finally {
        stop()
    }
})

it('a runtime snap at the mover-count boundary revisits the pending run in outcome', async () => {
    const { Diagnostics } = await import('../../scope/ledger/diagnostics')
    const { RunLedger } = await import('../../scope/ledger/runs')
    const f = fixture()
    const a = f.element(box(0))
    const b = f.element(box(0, 100))
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    const prior = f.group.update(() => f.model.place(a, box(80)))
    f.mc.frame(16)
    f.group.capture()
    f.model.place(b, box(100, 100))
    const unresolved = vi.spyOn(RunLedger.prototype, 'unresolved')
    const resolve = vi.spyOn(RunLedger.prototype, 'resolveRun')
    const count = Diagnostics.prototype.countMovers
    let pendingRun: import('../../scope/model').Run | undefined
    let pendingStatus: string | undefined
    // The public switch runs while the real flush still defers publication.
    // Observe, rather than replace, the subsequent O2 ledger calls.
    vi.spyOn(Diagnostics.prototype, 'countMovers').mockImplementationOnce(
        function (this: InstanceType<typeof Diagnostics>, n) {
            count.call(this, n)
            layoutRuntime.setMode('snap')
            pendingRun = resolve.mock.calls.find(
                ([, status]) => status === 'disabled'
            )?.[0]
            pendingStatus = pendingRun?.pending?.status
            unresolved.mockClear()
            resolve.mockClear()
        }
    )
    try {
        const report = f.group.flush()
        expect(pendingRun).toBeDefined()
        expect(pendingStatus).toBe('disabled')
        expect(unresolved).toHaveBeenCalledTimes(1)
        expect(resolve).toHaveBeenCalledExactlyOnceWith(
            pendingRun,
            'disabled',
            []
        )
        await expect(prior).resolves.toEqual({
            status: 'disabled',
            snapped: [{ element: a, reason: 'disabled' }],
        })
        await expect(report).resolves.toMatchObject({
            status: 'disabled',
            snapped: expect.arrayContaining([
                { element: b, reason: 'disabled' },
            ]),
        })
    } finally {
        layoutRuntime.setMode('animate')
    }
})

it('a capped flush clears the hold before settling its owner and warns with the configured limit', async () => {
    const { Settling } = await import('../../scope/execution/settling')
    const f = fixture({ maxNodes: 1 })
    const a = f.element(box(0))
    const b = f.element(box(200))
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    const hold = f.group.take(a)
    expect(hold.state).toBe('held')
    f.group.capture()
    f.model.place(b, box(260))
    const settle = Settling.prototype.settle
    const beforeSettle: (string | null)[] = []
    vi.spyOn(Settling.prototype, 'settle').mockImplementation(function (
        this: InstanceType<typeof Settling>,
        participant,
        cancelled
    ) {
        if (participant.element === a)
            beforeSettle.push(participant.hold?.state ?? null)
        settle.call(this, participant, cancelled)
    })
    const report = await f.group.flush()
    expect(beforeSettle).toEqual([null])
    expect(hold.state).toBe('invalidated')
    expect(report).toEqual({
        status: 'capped',
        snapped: [
            { element: b, reason: 'capped' },
            { element: a, reason: 'capped' },
        ],
    })
    expect(
        f.warn.mock.calls
            .map(([message]) => String(message))
            .filter((message) => message.includes('ANI_DEV_LAYOUT_MOVER_CAP'))
    ).toEqual([
        expect.stringContaining(
            'more than 1 visible participants moved at once'
        ),
    ])
})

it('an unsupported held node appended during apply reaches onSnap and the running report', async () => {
    const planner = await import('../../plan')
    const onSnap = vi.fn()
    const f = fixture({ onSnap })
    const a = f.element(box(0))
    const b = f.element(box(200))
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    const hold = f.group.take(a)
    expect(hold.state).toBe('held')
    f.group.capture()
    a.style.rotate = '10deg'
    f.model.place(b, box(260))
    const plan = vi.spyOn(planner, 'plan')
    const report = f.group.flush()
    expect(plan.mock.results.at(-1)?.value.snapped).toEqual([])
    expect(hold.state).toBe('invalidated')
    expect(onSnap).toHaveBeenCalledExactlyOnceWith(a, 'unsupported')
    expect(f.group.stats.tracks).toBe(1)
    f.mc.frames(30, 16)
    await expect(report).resolves.toEqual({
        status: 'ended',
        snapped: [{ element: a, reason: 'unsupported' }],
    })
})

it('a live handoff and its retarget begin with the captured painted radius', async () => {
    const { linkPresence } = await import('../../presence_link')
    const f = fixture()
    const old = f.element(box(0))
    old.style.borderTopLeftRadius = '7px'
    let exiting = false
    const unlink = linkPresence(old, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold: () => undefined,
    })
    try {
        f.group.add(old, { layoutId: 'surface' })
        await f.baseline()
        exiting = true
        f.group.capture()
        const next = f.element(box(200))
        next.style.borderTopLeftRadius = '19px'
        f.group.add(next, { layoutId: 'surface' })
        void f.group.flush()
        expect(f.model.rect(next).x).toBeCloseTo(0, 6)
        expect(next.style.borderTopLeftRadius).toBe('7px 7px')
        expect(old.style.borderTopLeftRadius).toBe('7px 7px')
        f.mc.frames(5, 20)
        expect(f.model.rect(next).x).toBeCloseTo(50, 6)
        expect(next.style.borderTopLeftRadius).toBe('10px 10px')
        expect(old.style.borderTopLeftRadius).toBe('10px 10px')

        f.group.capture()
        f.model.place(next, box(300))
        const retarget = f.group.flush()
        expect(f.model.rect(next).x).toBeCloseTo(50, 6)
        expect(next.style.borderTopLeftRadius).toBe('10px 10px')
        expect(old.style.borderTopLeftRadius).toBe('10px 10px')
        f.mc.frames(30, 20)
        await expect(retarget).resolves.toMatchObject({ status: 'ended' })
        expect(next.style.borderTopLeftRadius).toBe('19px')
    } finally {
        unlink()
    }
})

it('a late handoff starts at the removed lead radius retained across captures', async () => {
    const f = fixture({ retain: 1 })
    const old = f.element(box(0))
    old.style.borderTopLeftRadius = '7px'
    const other = f.element(box(0, 100))
    const remove = f.group.add(old, { layoutId: 'surface' })
    f.group.add(other)
    await f.baseline()
    f.group.capture()
    remove()
    old.remove()
    await Promise.resolve()
    f.mc.advance(100)

    f.group.capture()
    const next = f.element(box(200))
    next.style.borderTopLeftRadius = '19px'
    f.group.add(next, { layoutId: 'surface' })
    const report = f.group.flush()
    expect(f.model.rect(next).x).toBeCloseTo(0, 6)
    expect(next.style.borderTopLeftRadius).toBe('7px 7px')
    f.mc.frames(6, 1000 / 60)
    expect(f.model.rect(next).x).toBeCloseTo(50, 6)
    expect(next.style.borderTopLeftRadius).toBe('10px 10px')
    f.mc.frames(30, 20)
    await expect(report).resolves.toMatchObject({ status: 'ended' })
    expect(next.style.borderTopLeftRadius).toBe('19px')
})

it('reversing a live crossfade preserves both pre-action layer opacities', async () => {
    const { linkPresence } = await import('../../presence_link')
    const f = fixture()
    const old = f.element(box(0))
    let oldExiting = false
    let nextExiting = false
    const unlinkOld = linkPresence(old, {
        get exiting() {
            return oldExiting
        },
        opacity: false,
        hold: () => undefined,
    })
    try {
        f.group.add(old, { layoutId: 'surface', radius: false })
        await f.baseline()
        oldExiting = true
        f.group.capture()
        const next = f.element(box(200))
        const unlinkNext = linkPresence(next, {
            get exiting() {
                return nextExiting
            },
            opacity: false,
            hold: () => undefined,
        })
        try {
            f.group.add(next, { layoutId: 'surface', radius: false })
            void f.group.flush()
            f.mc.frames(5, 20)
            const oldOpacity = Number(old.style.opacity)
            const nextOpacity = Number(next.style.opacity)
            expect(oldOpacity).toBe(1)
            expect(nextOpacity).toBeCloseTo(Math.sqrt(0.75), 6)
            expect(f.model.rect(next).x).toBeCloseTo(50, 6)

            oldExiting = false
            nextExiting = true
            f.group.capture()
            const reverse = f.group.flush()
            expect(old.hasAttribute('inert')).toBe(false)
            expect(next.hasAttribute('inert')).toBe(true)
            expect(Number(old.style.opacity)).toBe(oldOpacity)
            expect(Number(next.style.opacity)).toBe(nextOpacity)
            f.mc.frames(30, 20)
            await expect(reverse).resolves.toMatchObject({ status: 'ended' })
            expect(next.style.opacity).toBe('0')
            expect(old.style.opacity).toBe('')
        } finally {
            unlinkNext()
        }
    } finally {
        unlinkOld()
    }
})

it('a continuing follower retains its frozen own matrix as the presence layer changes', async () => {
    const { linkPresence } = await import('../../presence_link')
    const { FrameList } = await import('../../scope/execution/frame_list')
    const f = fixture()
    f.model.precision({ transform: 'matrix' })
    const old = f.element(box(0))
    let exiting = false
    const unlink = linkPresence(old, {
        get exiting() {
            return exiting
        },
        opacity: false,
        hold: () => undefined,
    })
    try {
        f.group.add(old, { layoutId: 'epoch', radius: false })
        await f.baseline()
        exiting = true
        f.group.capture()
        const lead = f.element(box(200))
        f.group.add(lead, { layoutId: 'epoch', radius: false })
        void f.group.flush()
        f.mc.frames(6, 1000 / 60)
        expect(f.model.rect(lead).x).toBeCloseTo(50, 6)
        expect(f.model.rect(old).x).toBeCloseTo(50, 6)
        old.style.transform = 'matrix(1, 0, 0, 1, 23, 0)'
        f.group.capture()
        const replace = FrameList.prototype.replace
        const epochs: number[][] = []
        vi.spyOn(FrameList.prototype, 'replace').mockImplementation(function (
            this: InstanceType<typeof FrameList>,
            next
        ) {
            const follower = next.find((n) => n.p.element === old)
            if (follower) {
                epochs.push([
                    follower.geometry.matrix.e,
                    follower.p.geometry!.matrix.e,
                ])
            }
            replace.call(this, next)
        })
        void f.group.flush()
        // The presence layer is live, but the continuing follower keeps the
        // matrix of its original handoff. The two epochs must not collapse.
        expect(epochs).toEqual([[0, 23]])
        expect(old.hasAttribute('inert')).toBe(true)
        expect(f.model.rect(old).x).toBeCloseTo(73, 6)
        expect(f.model.rect(lead).x).toBeCloseTo(50, 6)
        f.mc.frames(30, 20)
        expect(lead.style.opacity).toBe('')
    } finally {
        unlink()
    }
})

it('a visual keep under a replanned parent publishes the current geometry, not a frozen-epoch copy', async () => {
    const { FrameList } = await import('../../scope/execution/frame_list')
    const f = fixture()
    const parent = f.element(box(0, 200, 200, 100))
    const child = f.element(box(20, 220, 40, 40), parent)
    f.group.add(parent)
    f.group.add(child)
    await f.baseline()
    f.group.capture()
    f.model.place(parent, box(0, 320, 200, 100))
    f.model.place(child, box(20, 340, 40, 40))
    void f.group.flush()
    f.mc.frames(6, 1000 / 60)
    const childBefore = f.model.rect(child)
    expect(childBefore.y).toBeCloseTo(250, 6)
    const replace = FrameList.prototype.replace
    const sameGeometry: boolean[] = []
    vi.spyOn(FrameList.prototype, 'replace').mockImplementation(function (
        this: InstanceType<typeof FrameList>,
        next
    ) {
        const node = next.find((n) => n.p.element === child)
        if (node) sameGeometry.push(node.geometry === node.p.geometry)
        replace.call(this, next)
    })
    f.group.capture()
    // A 2:1 height retarget makes the inverse scale exactly representable
    // at the engine's six-decimal CSS serialization.
    f.model.place(parent, box(0, 320, 200, 200))
    void f.group.flush()
    // H18-B must refresh the geometry rather than allocate a kept-epoch copy.
    // Identical matrices in this case make that distinction invisible in DOM.
    expect(sameGeometry).toEqual([true])
    expect(f.model.rect(child).y).toBeCloseTo(childBefore.y, 6)
    expect(f.model.rect(child).h).toBeCloseTo(40, 6)
    f.mc.frames(30, 20)
    expect(f.model.rect(child)).toEqual(box(20, 340, 40, 40))
})

it('WAAPI starts from the solved box, publishes native count, and finishes and prunes the adopted animation', async () => {
    const { FrameList } = await import('../../scope/execution/frame_list')
    vi.stubGlobal('CSS', { supports: () => true })
    vi.stubGlobal('requestAnimationFrame', () => 0)
    try {
        const f = fixture({ engine: 'waapi' })
        const el = f.element(box(0))
        let finish!: (animation: Animation) => void
        const finished = new Promise<Animation>((resolve) => {
            finish = resolve
        })
        const animation = {
            currentTime: 0,
            playState: 'paused',
            pause: vi.fn(),
            play: vi.fn(),
            cancel: vi.fn(),
            finished,
        } as unknown as Animation
        const animate = vi.fn(() => animation)
        Object.defineProperty(el, 'animate', {
            configurable: true,
            value: animate,
        })
        f.group.add(el, { layout: 'position' })
        await f.baseline()
        f.group.capture()
        f.model.place(el, box(120, 37))
        let completed: import('../../types').LayoutReport | undefined
        void f.group.flush().then((report) => {
            completed = report
        })
        expect(animate).toHaveBeenCalledTimes(1)
        expect(animate).toHaveBeenCalledWith(
            [
                expect.objectContaining({ translate: '-120px -37px' }),
                expect.objectContaining({ translate: '0px 0px' }),
            ],
            expect.objectContaining({ duration: 400, delay: 0 })
        )
        expect(f.group.stats.tracks).toBe(1)
        expect(completed).toBeUndefined()
        expect(animation.cancel).not.toHaveBeenCalled()

        finish(animation)
        // Native completion is a promise reaction, not a clock tick.
        await Promise.resolve()
        await Promise.resolve()
        expect(completed).toEqual({ status: 'ended', snapped: [] })
        expect(animation.cancel).toHaveBeenCalledTimes(1)
        expect(f.group.stats.tracks).toBe(0)
        expect(f.mc.clock.size).toBe(0)

        // The next capture must not solve the now-empty old frame. This
        // observes the real solver entry, not a substituted prune port.
        const solve = vi.spyOn(FrameList.prototype, 'solveNodes')
        f.group.capture()
        expect(solve).not.toHaveBeenCalled()
        await expect(f.group.flush()).resolves.toMatchObject({
            status: 'no-change',
        })
        expect(animate).toHaveBeenCalledTimes(1)
    } finally {
        vi.unstubAllGlobals()
    }
})
