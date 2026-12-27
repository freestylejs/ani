// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import * as dom from '../../dom'
import * as feature from '../../feature'
import type { Box } from '../../geometry'
import { HeldSize } from '../../held_size'
import * as planner from '../../plan'
import { layoutRuntime } from '../../runtime'
import { createLayoutGroup } from '../../scope'
import { FrameStepper } from '../../scope/execution/frame_stepper'
import { HeldReads } from '../../scope/execution/held_reads'
import { NativeAnimations } from '../../scope/execution/native_animations'
import { Settling } from '../../scope/execution/settling'
import { Diagnostics } from '../../scope/ledger/diagnostics'
import { OwnedWrites } from '../../scope/ledger/writes'
import { CaptureController } from '../../scope/read/capture'
import * as support from '../../scope/read/support'
import { TreeReader } from '../../scope/read/tree'
import type { LayoutGroup, LayoutGroupOptions } from '../../types'
import { createRectModel } from '../rect_model'

const groups: LayoutGroup[] = []
const stops: (() => void)[] = []
const box = (x: number, y = 0, w = 40, h = 40): Box => ({ x, y, w, h })

// Observe the existing collaborators and the real DOM model, not a substitute
// planner or a new public/private test seam. Only the measured flush is logged.
function fixture(options: LayoutGroupOptions = {}) {
    const trace: string[] = []
    let recording = false
    const log = (event: string) => {
        if (recording) trace.push(event)
    }
    function observe<This, Args extends unknown[], Result>(
        original: (this: This, ...args: Args) => Result,
        event: (...args: Args) => string
    ) {
        return function (this: This, ...args: Args): Result {
            log(event(...args))
            return original.apply(this, args)
        }
    }
    const model = createRectModel()
    const mc = createManualClock()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    // OwnedWrites captures these DOM functions at construction.
    const put = observe(
        dom.put,
        (element, property, value) =>
            `put:${element.id}:${property}:${value === '' ? 'remove' : 'set'}`
    )
    vi.spyOn(dom, 'put').mockImplementation(put)
    const adoptAuthored = observe(
        dom.adoptAuthored,
        (element) => `adopt:${element.id}`
    )
    vi.spyOn(dom, 'adoptAuthored').mockImplementation(adoptAuthored)
    const group = createLayoutGroup({
        clock: mc.clock,
        motion: { duration: 0.4, timing: timing.linear() },
        ...options,
        onSnap: (element, reason) => log(`snap:${element.id}:${reason}`),
    })
    groups.push(group)
    stops.push(
        layoutRuntime.onDiagnostic((event) => {
            log(
                `deliver:${event.code}:${event.element?.id ?? '-'}:${event.metrics.rectReads}/${event.metrics.styleReads}`
            )
        })
    )

    // The rect model already spies on computed style; forward its actual
    // implementation (not the spy wrapper, which would recurse).
    const computedStyle = vi.mocked(window.getComputedStyle)
    const readStyle = computedStyle.getMockImplementation()!
    const styleOwner = new WeakMap<CSSStyleDeclaration, string>()
    computedStyle.mockImplementation((element, pseudo) => {
        log(`style:${element.id}`)
        const style = readStyle(element, pseudo)
        styleOwner.set(style, element.id)
        return style
    })
    const consume = observe(
        CaptureController.prototype.consume,
        () => 'consume'
    )
    vi.spyOn(CaptureController.prototype, 'consume').mockImplementation(consume)
    let afterTree: (() => void) | undefined
    const pass = TreeReader.prototype.pass
    vi.spyOn(TreeReader.prototype, 'pass').mockImplementation(function (
        this: TreeReader,
        ...args
    ) {
        log('tree')
        const result = pass.apply(this, args)
        if (recording) afterTree?.()
        return result
    })
    const probeTransformAnchoring = observe(
        feature.probeTransformAnchoring,
        () => 'probe:anchor'
    )
    vi.spyOn(feature, 'probeTransformAnchoring').mockImplementation(
        probeTransformAnchoring
    )
    const reference = observe(
        feature.snapsReferenceBox,
        () => 'reference-check'
    )
    vi.spyOn(feature, 'snapsReferenceBox').mockImplementation(reference)
    const styleReader = observe(support.styleReader, () => 'style-reader')
    vi.spyOn(support, 'styleReader').mockImplementation(styleReader)
    const measure = observe(dom.measure, (element) => `measure:${element.id}`)
    vi.spyOn(dom, 'measure').mockImplementation(measure)
    const borderSize = observe(
        dom.borderSize,
        (style) => `border:${styleOwner.get(style)}`
    )
    vi.spyOn(dom, 'borderSize').mockImplementation(borderSize)
    const supportOf = support.supportOf
    vi.spyOn(support, 'supportOf').mockImplementation((...args) => {
        const result = supportOf(...args)
        log(
            `support:${result.map((reason) => (reason === null ? 'ok' : 'bad')).join(',')}`
        )
        return result
    })
    const plan = planner.plan
    vi.spyOn(planner, 'plan').mockImplementation((input) => {
        const result = plan(input)
        log(
            `plan:${input.nodes.map((node) => (node === null ? '-' : node.unsupported ? 'bad' : 'ok')).join(',')}:${result.actions.map((a) => a.kind).join(',')}`
        )
        return result
    })
    const readLayoutOffset = observe(
        HeldReads.prototype.readLayoutOffset,
        (element) => `hold-offset:${element.id}`
    )
    vi.spyOn(HeldReads.prototype, 'readLayoutOffset').mockImplementation(
        readLayoutOffset
    )
    const settleAt = observe(
        HeldSize.prototype.settleAt,
        (w, h) => `size:settle:${w},${h}`
    )
    vi.spyOn(HeldSize.prototype, 'settleAt').mockImplementation(settleAt)
    const continueAlong = observe(
        HeldSize.prototype.continueAlong,
        (_track, _origin, w, h) => `size:continue:${w},${h}`
    )
    vi.spyOn(HeldSize.prototype, 'continueAlong').mockImplementation(
        continueAlong
    )
    const retarget = observe(
        HeldSize.prototype.retarget,
        (w, h) => `size:target:${w},${h}`
    )
    vi.spyOn(HeldSize.prototype, 'retarget').mockImplementation(retarget)
    const invalidateHold = observe(
        Settling.prototype.invalidateHold,
        (p) => `invalidate:${p.element.id}`
    )
    vi.spyOn(Settling.prototype, 'invalidateHold').mockImplementation(
        invalidateHold
    )
    const stop = observe(
        NativeAnimations.prototype.stop,
        (p) => `native:stop:${p.element.id}`
    )
    vi.spyOn(NativeAnimations.prototype, 'stop').mockImplementation(stop)
    const queueRestore = observe(
        OwnedWrites.prototype.queueRestore,
        (element) => `queue:restore:${element.id}`
    )
    vi.spyOn(OwnedWrites.prototype, 'queueRestore').mockImplementation(
        queueRestore
    )
    const writeValue = observe(
        OwnedWrites.prototype.writeValue,
        (element, _drive, property) => `queue:${element.id}:${property}`
    )
    vi.spyOn(OwnedWrites.prototype, 'writeValue').mockImplementation(writeValue)
    const commit = observe(OwnedWrites.prototype.commit, () => 'commit')
    vi.spyOn(OwnedWrites.prototype, 'commit').mockImplementation(commit)
    const step = observe(FrameStepper.prototype.step, (dt) => `step:${dt}`)
    vi.spyOn(FrameStepper.prototype, 'step').mockImplementation(step)
    const diagnose = observe(
        Diagnostics.prototype.diagnose,
        (code, _action, detail) =>
            `diagnose:${code}:${detail?.element?.id ?? '-'}`
    )
    vi.spyOn(Diagnostics.prototype, 'diagnose').mockImplementation(diagnose)
    const stageSnaps = observe(
        Diagnostics.prototype.stageSnaps,
        (snaps) =>
            `stage:${snaps.map((s) => `${s.element.id}:${s.reason}`).join(',')}`
    )
    vi.spyOn(Diagnostics.prototype, 'stageSnaps').mockImplementation(stageSnaps)

    function element(id: string, at: Box, parent = document.body) {
        const e = parent.ownerDocument.createElement('div')
        e.id = id
        e.style.transformOrigin = '50% 50%'
        parent.append(e)
        place(e, at)
        return e
    }
    function place(e: HTMLElement, at: Box) {
        model.place(e, at)
        const rect = e.getBoundingClientRect
        e.getBoundingClientRect = observe(rect, () => `rect:${e.id}`).bind(e)
        for (const name of ['offsetWidth', 'offsetHeight'] as const) {
            const get = Object.getOwnPropertyDescriptor(e, name)!.get!
            Object.defineProperty(e, name, {
                configurable: true,
                get() {
                    log(`${name}:${e.id}`)
                    return get.call(e)
                },
            })
        }
        for (const [name, axis] of [
            ['offsetLeft', 'x'],
            ['offsetTop', 'y'],
        ] as const) {
            Object.defineProperty(e, name, {
                configurable: true,
                get() {
                    log(`${name}:${e.id}`)
                    return model.layout(e)[axis]
                },
            })
        }
    }
    // Observe the actual temporary DOM insertion/read/removal, without
    // replacing either feature probe's implementation or its result.
    function watchProbes(doc: Document) {
        const root = doc.documentElement
        const append = root.append.bind(root)
        vi.spyOn(root, 'append').mockImplementation((...nodes) => {
            const probe = nodes[0] as HTMLElement
            if (nodes.length === 1 && probe.style.overflow === 'scroll') {
                log('probe:write:anchor-append')
                const scrollTop = Object.getOwnPropertyDescriptor(
                    doc.defaultView!.Element.prototype,
                    'scrollTop'
                )!
                vi.spyOn(probe, 'scrollTop', 'set').mockImplementation((v) => {
                    log('probe:write:scrollTop')
                    scrollTop.set!.call(probe, v)
                })
                vi.spyOn(probe, 'scrollTop', 'get').mockImplementation(() => {
                    log('probe:read:scrollTop')
                    return scrollTop.get!.call(probe)
                })
                const remove = probe.remove.bind(probe)
                vi.spyOn(probe, 'remove').mockImplementation(() => {
                    log('probe:write:anchor-remove')
                    remove()
                })
            }
            append(...nodes)
        })
        const appendBody = doc.body.append.bind(doc.body)
        vi.spyOn(doc.body, 'append').mockImplementation((...nodes) => {
            if (nodes.length === 2) {
                log('probe:write:reference-append')
                for (const node of nodes as HTMLElement[]) {
                    const rect = node.getBoundingClientRect.bind(node)
                    const remove = node.remove.bind(node)
                    vi.spyOn(node, 'getBoundingClientRect').mockImplementation(
                        () => {
                            log('probe:read:reference-rect')
                            return rect()
                        }
                    )
                    vi.spyOn(node, 'remove').mockImplementation(() => {
                        log('probe:write:reference-remove')
                        remove()
                    })
                }
            }
            appendBody(...nodes)
        })
    }
    function baseline() {
        group.capture()
        return group.flush()
    }
    function record() {
        trace.length = 0
        model.reset()
        recording = true
        const before = group.stats
        const report = group.flush()
        recording = false
        const stats = group.stats
        expect(stats.captures - before.captures).toBe(0)
        const counts = [
            stats.rects - before.rects,
            stats.offsets - before.offsets,
            stats.styles - before.styles,
            stats.layoutOffsets - before.layoutOffsets,
            stats.probes - before.probes,
            stats.parents - before.parents,
        ]
        expect(stats.reads - before.reads).toBe(
            counts[0]! + counts[1]! + counts[2]! + counts[3]!
        )
        expect(model.reads).toEqual({
            rects: counts[0],
            offsets: counts[1],
            styles: counts[2],
        })
        return { report, trace: [...trace], counts }
    }
    function atTreeEnd(callback: () => void) {
        afterTree = callback
    }
    return {
        group,
        mc,
        model,
        element,
        place,
        baseline,
        record,
        atTreeEnd,
        watchProbes,
        log,
    }
}

afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    for (const group of groups.splice(0)) group.dispose()
    layoutRuntime.setMode('animate')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
})

// Counts: rects, offset size pairs, styles, layout offsets, probes, parents.
function expectTrace(
    result: ReturnType<ReturnType<typeof fixture>['record']>,
    counts: readonly number[],
    ordered: string
) {
    expect(result.counts).toEqual(counts)
    expect(result.trace).toEqual(ordered.trim().split(/\s+/))
}

it('fresh capture: read pairs in tree order, measure, plan, queue and commit', async () => {
    const f = fixture()
    // A distinct document makes the two real feature probes cold, independent
    // of test ordering or the main document's previously cached answers.
    const iframe = document.createElement('iframe')
    document.body.append(iframe)
    const body = iframe.contentDocument!.body
    const a = f.element('a', box(0), body)
    const b = f.element('b', box(200), body)
    f.group.add(a)
    f.group.add(b)
    f.group.capture()
    f.place(a, box(80))
    f.place(b, box(260))
    f.watchProbes(iframe.contentDocument!)
    const result = f.record()
    // R4: snapsReferenceBox appends its two markers, reads both rects and
    // removes both; the anchoring probe inserts, sets and reads scrollTop,
    // then removes its box. Both precede participant rects and offset pairs.
    // P1: the initial plan requests measurement; A14 steps/queues before the
    // actual writes at commit, followed by staging of the completed outcome.
    expectTrace(
        result,
        [2, 2, 2, 0, 1, 0],
        `
        consume tree reference-check
        probe:write:reference-append probe:read:reference-rect probe:read:reference-rect
        probe:write:reference-remove probe:write:reference-remove
        probe:anchor probe:write:anchor-append probe:write:scrollTop probe:read:scrollTop probe:write:anchor-remove
        rect:a rect:b offsetWidth:a offsetHeight:a offsetWidth:b offsetHeight:b
        style-reader plan:ok,ok:track,track style:a measure:a style:b measure:b
        step:null queue:a:translate queue:a:scale queue:b:translate queue:b:scale
        commit put:a:translate:set put:a:scale:set put:b:translate:set put:b:scale:set stage:
    `
    )
    f.mc.frames(40)
    expect(await result.report).toEqual({ status: 'ended', snapped: [] })
})

it('WAAPI commits the batch before creating and pausing the native animation', async () => {
    // jsdom has no compositor: provide only the browser animation endpoint,
    // retaining the real layout group, plan, writes, and native realization.
    vi.stubGlobal('CSS', { supports: () => true })
    vi.stubGlobal('requestAnimationFrame', () => 0)
    const f = fixture({ engine: 'waapi' })
    const a = f.element('a', box(0))
    const animate = vi.fn(() => {
        f.log('native:animate:a')
        return {
            currentTime: 0,
            playState: 'paused',
            pause: () => f.log('native:pause:a'),
            play: () => f.log('native:play:a'),
            cancel: () => f.log('native:cancel:a'),
            finished: new Promise<Animation>(() => undefined),
        }
    })
    Object.defineProperty(a, 'animate', {
        configurable: true,
        value: animate,
    })
    f.group.add(a, { layout: 'position' })
    await f.baseline()
    f.group.capture()
    f.place(a, box(80))
    const result = f.record()
    // A14's WAAPI branch must commit before playTracks calls Element.animate;
    // the pause is part of actual play(), and adoption precedes A15 staging.
    expectTrace(
        result,
        [1, 1, 1, 0, 0, 0],
        `
        consume tree reference-check rect:a offsetWidth:a offsetHeight:a
        style-reader plan:ok:track style:a measure:a
        commit native:stop:a native:animate:a native:pause:a stage:
    `
    )
    expect(animate).toHaveBeenCalledTimes(1)
    f.group.dispose()
    expect(await result.report).toEqual({ status: 'disposed', snapped: [] })
})

it('replans with the support verdict discovered by measuring a wanted ancestor', async () => {
    const f = fixture()
    const p = f.element('p', box(0, 0, 200, 200))
    const c = f.element('c', box(10, 10), p)
    const s = f.element('s', box(100, 100), p)
    f.group.add(p)
    f.group.add(c)
    f.group.add(s)
    await f.baseline()
    f.group.capture()
    // A quarter turn of a square has the same bounding size but its
    // computed transform is unsupported. The child's changed size prevents
    // reusing capture's read-free support, yet the first size check still
    // assumes q=1. Measuring the wanted parent now changes the verdict for
    // both descendants, including the unmeasured stationary sibling.
    p.style.rotate = '90deg'
    f.place(c, box(60, 10, 50, 40))
    const result = f.record()
    // P1 recomputes support after adding measurements, then builds a NEW
    // plan with the new verdict, even for s (which was never measured).
    // O7 diagnoses before commit; transaction delivers before onSnap.
    expectTrace(
        result,
        [3, 3, 2, 0, 0, 0],
        `
        consume tree reference-check rect:p rect:c rect:s
        offsetWidth:p offsetHeight:p offsetWidth:c offsetHeight:c offsetWidth:s offsetHeight:s
        style-reader support:ok,ok,ok plan:ok,ok,ok:none,track,none
        style:p measure:p style:c measure:c support:bad,bad,bad plan:bad,bad,bad:none,none,none
        diagnose:unsupported-geometry:c commit stage:c:unsupported
        deliver:unsupported-geometry:c:3/2 snap:c:unsupported
    `
    )
    expect(await result.report).toEqual({
        status: 'no-change',
        snapped: [{ element: c, reason: 'unsupported' }],
    })
})

it('stale driven child under a degenerate parent reads exact border size in O5', async () => {
    const f = fixture()
    const p = f.element('p', box(0, 0, 1, 200))
    const c = f.element('c', box(10, 10), p)
    f.group.add(p)
    f.group.add(c)
    await f.baseline()
    f.group.capture()
    f.place(c, box(60, 10))
    void f.group.flush()
    f.mc.frames(2)
    f.place(c, box(65, 10))
    const result = f.record()
    // R4/P1: support needs the first exact border size; O5's ownBound
    // consults it again AFTER plan construction, before O7 diagnoses.
    // It reuses p's style; no extra style or layout offset read occurs.
    expectTrace(
        result,
        [2, 2, 2, 0, 0, 0],
        `
        consume adopt:c tree reference-check rect:p rect:c
        offsetWidth:p offsetHeight:p offsetWidth:c offsetHeight:c
        style-reader style:p measure:p style:c measure:c border:p support:ok,ok
        plan:ok,ok:none,keep border:p diagnose:capture-less-flush:c
        step:null queue:c:translate queue:c:scale commit stage:c:stale
        deliver:capture-less-flush:c:2/2 snap:c:stale
    `
    )
    expect(await result.report).toEqual({
        status: 'stale',
        snapped: [{ element: c, reason: 'stale' }],
    })
})

it('held resize before and after capture adopts the first size and retargets the second', async () => {
    const f = fixture()
    const a = f.element('a', box(0))
    f.group.add(a)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 20, y: 0 })
    f.mc.frames(2)
    f.place(a, box(0, 0, 60, 50))
    f.group.capture()
    f.place(a, box(0, 0, 80, 70))
    // A late registration gives O7 a real stale diagnostic before A7.
    const b = f.element('b', box(200))
    f.group.add(b)
    const result = f.record()
    // O7 diagnoses before A7: one offset pair, adopt the captured size,
    // continue to the post-capture size, retarget, then A14 step/commit.
    // The nested target calls are real HeldSize behavior, not extra reads.
    expectTrace(
        result,
        [2, 2, 1, 2, 0, 0],
        `
        consume adopt:a tree reference-check rect:a rect:b
        offsetWidth:a offsetHeight:a offsetWidth:b offsetHeight:b
        style-reader style:a measure:a support:ok,ok plan:ok,ok:none,none
        diagnose:capture-less-flush:b hold-offset:a offsetLeft:a offsetTop:a
        size:settle:60,50 size:target:60,50 size:continue:80,70 size:target:80,70 size:target:80,70
        step:null queue:a:translate queue:a:scale commit put:a:translate:set put:a:scale:set
        stage:b:stale deliver:capture-less-flush:b:2/1 snap:b:stale
    `
    )
    expect(hold.state).toBe('held')
    expect(f.model.rect(a).w).toBe(60)
    expect(await result.report).toEqual({
        status: 'stale',
        snapped: [{ element: b, reason: 'stale' }],
    })
})

it('a real runtime snap at the O7 boundary invalidates a hold before A7', async () => {
    const f = fixture()
    const a = f.element('a', box(0))
    f.group.add(a)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 20, y: 0 })
    f.mc.frames(2)
    f.group.capture()
    const b = f.element('b', box(200))
    f.group.add(b)
    // User diagnostics are buffered until after the flush. Inject only the
    // timing here, forwarding diagnose and using the REAL public runtime
    // switch. It synchronously settles the existing live scope; no fake hold
    // or runtime mode is left behind to force the defensive A7 branch.
    const diagnostic = vi.mocked(Diagnostics.prototype.diagnose)
    const forward = diagnostic.getMockImplementation()!
    diagnostic.mockImplementation(function (this: Diagnostics, ...args) {
        forward.apply(this, args)
        if (args[0] === 'capture-less-flush' && args[2]?.element === b) {
            layoutRuntime.setMode('snap')
        }
    })
    const result = f.record()
    // snapToDisabled marks the reads anew, restores immediately, and calls
    // onSnap. A7 sees no live hold; the outer flush then commits and delivers
    // both buffered diagnostics with their own read counts.
    expectTrace(
        result,
        [2, 2, 1, 0, 0, 0],
        `
        consume adopt:a tree reference-check rect:a rect:b
        offsetWidth:a offsetHeight:a offsetWidth:b offsetHeight:b
        style-reader style:a measure:a support:ok,ok plan:ok,ok:none,none
        diagnose:capture-less-flush:b invalidate:a native:stop:a queue:restore:a adopt:a
        commit put:a:translate:remove put:a:scale:remove diagnose:runtime-disabled:a snap:a:disabled
        commit stage:b:stale deliver:capture-less-flush:b:2/1 deliver:runtime-disabled:a:0/0 snap:b:stale
    `
    )
    expect(hold.state).toBe('invalidated')
    expect(layoutRuntime.mode).toBe('snap')
    expect(await result.report).toEqual({
        status: 'stale',
        snapped: [{ element: b, reason: 'stale' }],
    })
})

it('evicts a driven adopted participant and restores it before normal reads', async () => {
    const f = fixture()
    const a = f.element('a', box(0))
    const b = f.element('b', box(200))
    a.style.translate = '3px 0px'
    const authored = a.style.cssText
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    f.group.capture()
    f.place(a, box(80))
    const run = f.group.flush()
    f.mc.frames(2)
    const other = document.implementation.createHTMLDocument()
    other.body.append(other.adoptNode(a))
    const result = f.record()
    // B0 is intentionally exceptional: eviction restores and commits a
    // BEFORE capture consumption and any normal reads. Its diagnostic is
    // staged at zero reads, delivered only after the normal commit.
    expectTrace(
        result,
        [1, 1, 0, 0, 0, 0],
        `
        invalidate:a native:stop:a queue:restore:a adopt:a commit put:a:translate:set put:a:scale:remove
        diagnose:document-mismatch:a consume tree reference-check rect:b offsetWidth:b offsetHeight:b
        style-reader support:ok plan:ok:none diagnose:capture-less-flush:- commit stage:
        deliver:document-mismatch:a:0/0 deliver:capture-less-flush:-:1/0
    `
    )
    expect(await result.report).toEqual({ status: 'no-change', snapped: [] })
    expect(await run).toEqual({ status: 'disposed', snapped: [] })
    expect(a.style.cssText).toBe(authored)
})

it('participant cap takes the B3 no-read path', async () => {
    const f = fixture({ maxParticipants: 1 })
    const a = f.element('a', box(0))
    const b = f.element('b', box(200))
    f.group.add(a)
    f.group.add(b)
    f.group.capture()
    const result = f.record()
    // B3 routes to cappedFlush before R4 or P1. Its commit precedes its
    // diagnosis/staging, unlike the maxNodes outcome in the next test.
    expectTrace(
        result,
        [0, 0, 0, 0, 0, 0],
        `
        consume tree commit diagnose:participant-cap:- stage:a:capped,b:capped
        deliver:participant-cap:-:0/0 snap:a:capped snap:b:capped
    `
    )
    expect(await result.report).toEqual({
        status: 'capped',
        snapped: [
            { element: a, reason: 'capped' },
            { element: b, reason: 'capped' },
        ],
    })
})

it('maxNodes cap takes P3/O2 and invalidates the held node before A7', async () => {
    const f = fixture({ maxNodes: 1 })
    const a = f.element('a', box(0))
    const b = f.element('b', box(200))
    f.group.add(a)
    f.group.add(b)
    await f.baseline()
    const hold = f.group.take(a)
    hold.move({ x: 20, y: 0 })
    f.mc.frames(2)
    f.group.capture()
    f.place(b, box(260))
    const result = f.record()
    // P3 counts one action and one held mover. O2 invalidates the hold,
    // so A7 must NOT read its offsets. O7 diagnoses before the normal
    // batch commit, and action snaps precede the appended hold snap.
    expectTrace(
        result,
        [2, 2, 2, 0, 0, 0],
        `
        consume adopt:a tree reference-check rect:a rect:b
        offsetWidth:a offsetHeight:a offsetWidth:b offsetHeight:b
        style-reader style:a measure:a plan:ok,ok:none,track style:b measure:b
        invalidate:a native:stop:a queue:restore:a adopt:a diagnose:mover-cap:-
        commit put:a:translate:remove put:a:scale:remove stage:b:capped,a:capped
        deliver:mover-cap:-:2/2 snap:b:capped snap:a:capped
    `
    )
    expect(hold.state).toBe('invalidated')
    expect(await result.report).toEqual({
        status: 'capped',
        snapped: [
            { element: b, reason: 'capped' },
            { element: a, reason: 'capped' },
        ],
    })
})

function shortcut(group: LayoutGroup): boolean {
    return (group as unknown as Record<symbol, () => boolean>)[
        Symbol.for('ani-layout.keep-shortcut')
    ]!()
}

it('empty and doc-null exits retain the prior measured-jump flag', async () => {
    const f = fixture()
    const a = f.element('a', box(0))
    const remove = f.group.add(a)
    await f.baseline()
    f.group.capture()
    f.place(a, box(80))
    void f.group.flush()
    f.mc.frames(2)
    f.group.capture()
    f.place(a, box(160))
    void f.group.flush()
    expect(shortcut(f.group)).toBe(true)
    // HTMLElement.ownerDocument is non-null in an actual DOM. Exercise the
    // defensive R4 return by making this one platform read null after B3.
    f.atTreeEnd(() => {
        Object.defineProperty(a, 'ownerDocument', {
            configurable: true,
            value: null,
        })
    })
    let noDoc: ReturnType<typeof f.record>
    try {
        noDoc = f.record()
    } finally {
        Reflect.deleteProperty(a, 'ownerDocument')
        f.atTreeEnd(() => undefined)
    }
    // R4 exits after the tree but before reference/probe or rect reads.
    expectTrace(noDoc, [0, 0, 0, 0, 0, 0], 'consume adopt:a tree')
    expect(await noDoc.report).toEqual({ status: 'no-change', snapped: [] })
    expect(shortcut(f.group)).toBe(true)
    remove()
    const empty = f.record()
    // B3 empty path commits without reaching the measured-jump assignment.
    expectTrace(empty, [0, 0, 0, 0, 0, 0], 'consume tree commit')
    expect(await empty.report).toEqual({ status: 'no-change', snapped: [] })
    expect(shortcut(f.group)).toBe(true)
})

it.each([
    false,
    true,
])('participant cap retains the prior measured-jump flag (%s)', async (used) => {
    const f = fixture({ maxParticipants: 1 })
    const a = f.element('a', box(0))
    f.group.add(a)
    await f.baseline()
    if (used) {
        f.group.capture()
        f.place(a, box(80))
        void f.group.flush()
        f.mc.frames(2)
        f.group.capture()
        f.place(a, box(160))
        void f.group.flush()
    }
    expect(shortcut(f.group)).toBe(used)
    const b = f.element('b', box(200))
    f.group.add(b)
    f.group.capture()
    const capped = f.record()
    expect(await capped.report).toEqual({
        status: 'capped',
        snapped: [
            { element: a, reason: 'capped' },
            { element: b, reason: 'capped' },
        ],
    })
    expect(shortcut(f.group)).toBe(used)
})
