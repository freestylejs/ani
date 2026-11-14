// @vitest-environment jsdom

// §7.2 runtime, kill switch and diagnostics; §9.2 callback isolation.
import { isAniError, timing } from '@freestylejs/ani-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { injectLayoutFault } from '../fault'
import {
    diagnosticPayloadsBuilt,
    hasDiagnosticListeners,
    type LayoutDiagnosticListener,
    layoutRuntime,
    registerRuntimeScope,
    reportCallbackError,
} from '../runtime'
import { createLayoutGroup } from '../scope'
import type { LayoutDiagnostic, LayoutReport } from '../types'
import { createRectModel, type RectModel } from './rect_model'

const motion = { duration: 0.2, timing: timing.linear() }

let model: RectModel
const stops: (() => void)[] = []

beforeEach(() => {
    model = createRectModel()
    layoutRuntime.setMode('animate')
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    layoutRuntime.setMode('animate')
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

function box(x: number, y = 0, w = 40, h = 40) {
    return { x, y, w, h }
}

function element(x: number, y = 0): HTMLElement {
    const e = document.createElement('div')
    document.body.append(e)
    model.place(e, box(x, y))
    return e
}

function collect(): {
    readonly events: LayoutDiagnostic[]
    readonly stop: () => void
} {
    const events: LayoutDiagnostic[] = []
    const stop = layoutRuntime.onDiagnostic((event) => events.push(event))
    stops.push(stop)
    return { events, stop }
}

/** Runs the queued microtasks now and records what they throw. */
function captureAsyncThrows<T>(work: () => T): { value: T; thrown: unknown[] } {
    const thrown: unknown[] = []
    const original = globalThis.queueMicrotask
    globalThis.queueMicrotask = (task: () => void) => {
        try {
            task()
        } catch (error) {
            thrown.push(error)
        }
    }
    try {
        return { value: work(), thrown }
    } finally {
        globalThis.queueMicrotask = original
    }
}

async function startRun(
    group: ReturnType<typeof createLayoutGroup>,
    mc: ReturnType<typeof createManualClock>,
    a: HTMLElement
): Promise<{ value: LayoutReport | null }> {
    group.capture()
    model.place(a, box(120))
    const run = group.flush()
    const holder: { value: LayoutReport | null } = {
        value: null,
    }
    void run.then((r) => {
        holder.value = r
    })
    mc.frames(2)
    expect(group.stats.tracks).toBe(1)
    return holder
}

describe('§7.2 layoutRuntime', () => {
    it('starts in animate mode; setMode validates and toggles synchronously', () => {
        expect(layoutRuntime.mode).toBe('animate')
        layoutRuntime.setMode('snap')
        expect(layoutRuntime.mode).toBe('snap')
        layoutRuntime.setMode('animate')
        expect(layoutRuntime.mode).toBe('animate')
        expect(() => layoutRuntime.setMode('pause' as never)).toThrowError(
            /ANI_INVALID_OPTIONS|setMode/
        )
        try {
            layoutRuntime.setMode('pause' as never)
        } catch (error) {
            expect(isAniError(error)).toBe(true)
        }
        expect(layoutRuntime.mode).toBe('animate')
    })

    it('mid-run: live tracks finish at identity, styles restore byte-identically, the report resolves disabled and the clock empties', async () => {
        const snapped: string[] = []
        const mc = createManualClock()
        const group = createLayoutGroup({
            clock: mc.clock,
            motion,
            onSnap: (_element, reason) => snapped.push(reason),
        })
        const a = element(0)
        const b = element(100)
        group.add(a)
        group.add(b)
        const authored = a.style.cssText
        group.capture()
        await group.flush()
        const run = await startRun(group, mc, a)
        const { events, stop } = collect()
        expect(a.style.translate).not.toBe('')
        layoutRuntime.setMode('snap')
        // every effect is synchronous
        expect(a.style.cssText).toBe(authored)
        expect(group.stats.tracks).toBe(0)
        expect(mc.clock.size).toBe(0)
        expect(snapped).toEqual(['disabled'])
        await Promise.resolve()
        expect(run.value).toEqual({
            status: 'disabled',
            snapped: [{ element: a, reason: 'disabled' }],
        })
        const disabled = events.filter((e) => e.code === 'runtime-disabled')
        expect(disabled).toHaveLength(1)
        expect(disabled[0]).toMatchObject({
            version: 1,
            action: 'snap',
            reason: 'disabled',
            engine: 'raf',
        })
        expect(typeof disabled[0]!.scope).toBe('number')
        expect(typeof disabled[0]!.run).toBe('number')
        stop()
        group.dispose()
    })

    it("later movers under 'snap' report runtime-disabled and 'disabled'; setMode('animate') plans again from the next flush", async () => {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = element(0)
        group.add(a)
        const authored = a.style.cssText
        group.capture()
        await group.flush()
        const { events, stop } = collect()
        layoutRuntime.setMode('snap')
        group.capture()
        model.place(a, box(140))
        const off = await group.flush()
        expect(off.status).toBe('disabled')
        expect(off.snapped).toEqual([{ element: a, reason: 'disabled' }])
        expect(a.style.cssText).toBe(authored)
        expect(group.stats.tracks).toBe(0)
        expect(mc.clock.size).toBe(0)
        expect(events.map((e) => e.code)).toContain('runtime-disabled')

        layoutRuntime.setMode('animate')
        group.capture()
        model.place(a, box(220))
        const on = group.flush()
        expect(group.stats.tracks).toBe(1)
        expect(mc.clock.size).toBe(1)
        group.finish()
        await expect(on).resolves.toMatchObject({ status: 'ended' })
        stop()
        group.dispose()
    })

    it('onDiagnostic unsubscribes; no payload is built without a listener', async () => {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = element(0)
        group.add(a)
        group.capture()
        await group.flush()
        expect(hasDiagnosticListeners()).toBe(false)
        const { events, stop } = collect()
        expect(hasDiagnosticListeners()).toBe(true)
        group.capture()
        model.place(a, box(80))
        const run = group.flush()
        group.finish()
        await run
        expect(events).toHaveLength(0)
        stop()
        expect(hasDiagnosticListeners()).toBe(false)
        model.place(a, box(160))
        await group.flush()
        group.dispose()
    })

    it('a throwing listener is reported callback-error to the others only, never recursively, and rethrown asynchronously in dev', async () => {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = element(0)
        a.style.rotate = '10deg'
        group.add(a)
        group.capture()
        model.place(a, box(90))
        const error = new Error('listener boom')
        const first: LayoutDiagnostic[] = []
        const second: LayoutDiagnostic[] = []
        const stopFirst = layoutRuntime.onDiagnostic((event) => {
            first.push(event)
            if (event.code === 'unsupported-geometry') throw error
        })
        const stopSecond: LayoutDiagnosticListener = (event) =>
            second.push(event)
        const stopSecondHandle = layoutRuntime.onDiagnostic(stopSecond)
        stops.push(stopFirst, stopSecondHandle)
        const { value: run, thrown } = captureAsyncThrows(() => group.flush())
        const report = await run
        expect(report.snapped).toEqual([{ element: a, reason: 'unsupported' }])
        expect(first.map((e) => e.code)).toEqual(['unsupported-geometry'])
        expect(second.map((e) => e.code)).toEqual([
            'unsupported-geometry',
            'callback-error',
        ])
        expect(second[1]).toMatchObject({
            action: 'none',
            element: a,
            error,
        })
        expect(thrown).toEqual([error])
        stopFirst()
        stopSecondHandle()
        group.dispose()
    })

    it('OPS-14: kill-switch and document-mismatch diagnostics carry the current connected count', async () => {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = element(0)
        const b = element(80)
        group.add(a)
        group.add(b)
        group.capture()
        await group.flush()
        group.capture()
        model.place(a, box(120))
        const run = group.flush()
        mc.frame(16)
        b.remove()
        const { events, stop } = collect()
        layoutRuntime.setMode('snap')
        await run
        const disabled = events.filter((e) => e.code === 'runtime-disabled')
        expect(disabled).toHaveLength(1)
        expect(disabled[0]!.metrics.participants).toBe(1)
        layoutRuntime.setMode('animate')
        stop()
        group.dispose()

        const mc2 = createManualClock()
        const group2 = createLayoutGroup({ clock: mc2.clock, motion })
        const c = element(0)
        const d = element(80)
        group2.add(c)
        group2.add(d)
        group2.capture()
        await group2.flush()
        const { events: events2, stop: stop2 } = collect()
        const other = document.implementation.createHTMLDocument('other')
        other.body.append(d)
        group2.capture()
        const mismatch = events2.filter((e) => e.code === 'document-mismatch')
        expect(mismatch).toHaveLength(1)
        expect(mismatch[0]!.metrics.participants).toBe(1)
        stop2()
        group2.dispose()
    })

    it('OPS-18: onSnap may re-enter flush(), dispose() and setMode() without corrupting the engine', async () => {
        // flush()
        {
            let calls = 0
            const mc = createManualClock()
            const group = createLayoutGroup({
                clock: mc.clock,
                motion,
                onSnap: () => {
                    calls += 1
                    if (calls === 1) void group.flush()
                },
            })
            const a = element(0)
            a.style.rotate = '10deg'
            group.add(a)
            group.capture()
            model.place(a, box(80))
            const { events, stop } = collect()
            await expect(group.flush()).resolves.toMatchObject({
                status: 'no-change',
            })
            // the outer degradation is still delivered although onSnap
            // re-entered flush()
            expect(
                events.some((event) => event.code === 'unsupported-geometry')
            ).toBe(true)
            expect(calls).toBe(1)
            expect(group.stats.tracks).toBe(0)
            stop()
            group.dispose()
        }
        // dispose()
        {
            let calls = 0
            const mc = createManualClock()
            const group = createLayoutGroup({
                clock: mc.clock,
                motion,
                onSnap: () => {
                    calls += 1
                    if (calls === 1) group.dispose()
                },
            })
            const a = element(0)
            a.style.rotate = '10deg'
            group.add(a)
            group.capture()
            model.place(a, box(80))
            await expect(group.flush()).resolves.toMatchObject({
                status: 'no-change',
            })
            expect(calls).toBe(1)
            expect(mc.clock.size).toBe(0)
            await expect(group.flush()).resolves.toEqual({
                status: 'disposed',
                snapped: [],
            })
        }
        // setMode()
        {
            let calls = 0
            const mc = createManualClock()
            const group = createLayoutGroup({
                clock: mc.clock,
                motion,
                onSnap: () => {
                    calls += 1
                    if (calls === 1) layoutRuntime.setMode('snap')
                },
            })
            const a = element(0)
            a.style.rotate = '10deg'
            group.add(a)
            group.capture()
            model.place(a, box(80))
            await group.flush()
            expect(calls).toBe(1)
            expect(layoutRuntime.mode).toBe('snap')
            expect(mc.clock.size).toBe(0)
            layoutRuntime.setMode('animate')
            group.dispose()
        }
    })

    it('OPS-16: no diagnostic payload is built while no listener exists', async () => {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = element(0)
        a.style.rotate = '10deg'
        group.add(a)
        group.capture()
        model.place(a, box(80))
        const before = diagnosticPayloadsBuilt()
        await group.flush()
        expect(diagnosticPayloadsBuilt()).toBe(before)
        const { stop } = collect()
        model.place(a, box(120))
        await group.flush()
        expect(diagnosticPayloadsBuilt()).toBeGreaterThan(before)
        stop()
        group.dispose()
    })

    it('OPS-20: subscribing the same listener twice is reference-counted and delivers one event', async () => {
        let count = 0
        const listener = (): void => {
            count += 1
        }
        const once = layoutRuntime.onDiagnostic(listener)
        const twice = layoutRuntime.onDiagnostic(listener)
        stops.push(once, twice)
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = element(0)
        a.style.rotate = '10deg'
        group.add(a)
        group.capture()
        model.place(a, box(80))
        await group.flush()
        expect(count).toBe(1)
        once()
        model.place(a, box(120))
        await group.flush()
        expect(count).toBe(2)
        twice()
        model.place(a, box(160))
        await group.flush()
        expect(count).toBe(2)
        group.dispose()
    })

    it('OPS-18: onSnap may re-enter during an abort without corrupting cleanup', async () => {
        for (const action of ['flush', 'dispose', 'setMode'] as const) {
            const mc = createManualClock()
            let calls = 0
            const group = createLayoutGroup({
                clock: mc.clock,
                motion,
                onSnap: () => {
                    calls += 1
                    if (calls !== 1) return
                    if (action === 'flush') void group.flush()
                    else if (action === 'dispose') group.dispose()
                    else layoutRuntime.setMode('snap')
                },
            })
            const a = element(0)
            const authored = a.style.cssText
            group.add(a)
            group.capture()
            model.place(a, box(120))
            const run = group.flush()
            mc.frame(16)
            injectLayoutFault('write')
            mc.frame(16)
            await expect(run).resolves.toMatchObject({ status: 'failed' })
            expect(a.style.cssText).toBe(authored)
            expect(mc.clock.size).toBe(0)
            expect(calls).toBe(1)
            if (action === 'dispose') {
                await expect(group.flush()).resolves.toEqual({
                    status: 'disposed',
                    snapped: [],
                })
            } else {
                expect(group.stats.tracks).toBe(0)
                group.dispose()
            }
            layoutRuntime.setMode('animate')
        }
    })

    it('a listener that throws on callback-error is only rethrown asynchronously, never recursively', async () => {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = element(0)
        a.style.rotate = '10deg'
        group.add(a)
        group.capture()
        model.place(a, box(90))
        const first = new Error('first boom')
        const nested = new Error('callback-error boom')
        const seen: string[] = []
        const stopFirst = layoutRuntime.onDiagnostic((event) => {
            if (event.code === 'unsupported-geometry') throw first
        })
        const stopSecond = layoutRuntime.onDiagnostic((event) => {
            seen.push(event.code)
            if (event.code === 'callback-error') throw nested
        })
        stops.push(stopFirst, stopSecond)
        const { value: run, thrown } = captureAsyncThrows(() => group.flush())
        await run
        expect(seen).toEqual(['unsupported-geometry', 'callback-error'])
        expect(thrown).toEqual([nested, first])
    })

    it('a throwing onSnap still calls the other snaps and never changes the run', async () => {
        const mc = createManualClock()
        let calls = 0
        const error = new Error('snap boom')
        const group = createLayoutGroup({
            clock: mc.clock,
            motion,
            onSnap: () => {
                calls += 1
                if (calls === 1) throw error
            },
        })
        const a = element(0)
        const b = element(80)
        a.style.rotate = '10deg'
        b.style.rotate = '10deg'
        group.add(a)
        group.add(b)
        group.capture()
        model.place(a, box(60))
        model.place(b, box(140))
        const { events, stop } = collect()
        const { value: run, thrown } = captureAsyncThrows(() => group.flush())
        const report = await run
        expect(report.status).toBe('no-change')
        expect(report.snapped.map((s) => s.reason)).toEqual([
            'unsupported',
            'unsupported',
        ])
        expect(calls).toBe(2)
        expect(a.style.translate).toBe('')
        expect(b.style.translate).toBe('')
        expect(events.map((e) => e.code)).toEqual([
            'unsupported-geometry',
            'unsupported-geometry',
            'callback-error',
        ])
        expect(events.find((e) => e.code === 'callback-error')).toMatchObject({
            element: a,
            error,
        })
        expect(thrown).toEqual([error])
        stop()
        group.dispose()
    })
})

describe('§7.2 fault isolation: one failure never stops the others', () => {
    const base = {
        scope: 1,
        run: null,
        engine: 'raf' as const,
        metrics: {
            participants: 0,
            rectReads: 0,
            styleReads: 0,
            springSettleMs: null,
            movers: 0,
            maxNodes: 300,
        },
    }

    it('a scope whose snap() or resume() throws does not stop setMode reaching the other scopes; the error is rethrown asynchronously (§7.2 kill switch)', () => {
        const calls: string[] = []
        const boom = new Error('snap boom')
        const failing = {
            snap() {
                calls.push('failing.snap')
                throw boom
            },
            resume() {
                calls.push('failing.resume')
                throw boom
            },
        }
        const healthy = {
            snap: () => void calls.push('healthy.snap'),
            resume: () => void calls.push('healthy.resume'),
        }
        const offs = [
            registerRuntimeScope(failing),
            registerRuntimeScope(healthy),
        ]
        try {
            const snapped = captureAsyncThrows(() => {
                layoutRuntime.setMode('snap')
            })
            expect(layoutRuntime.mode).toBe('snap')
            expect(calls).toEqual(['failing.snap', 'healthy.snap'])
            expect(snapped.thrown).toEqual([boom])
            const resumed = captureAsyncThrows(() => {
                layoutRuntime.setMode('animate')
            })
            expect(layoutRuntime.mode).toBe('animate')
            expect(calls.slice(2)).toEqual(['failing.resume', 'healthy.resume'])
            expect(resumed.thrown).toEqual([boom])
        } finally {
            for (const off of offs) off()
        }
    })

    it('onSnap errors reach every listener, a listener that throws on callback-error does not stop the next, and the original error is rethrown asynchronously (§9.2)', () => {
        const original = new Error('onSnap boom')
        const nested = new Error('listener boom')
        const seen: LayoutDiagnostic[] = []
        stops.push(
            layoutRuntime.onDiagnostic((event) => {
                if (event.code === 'callback-error') throw nested
            })
        )
        stops.push(layoutRuntime.onDiagnostic((event) => seen.push(event)))
        const { thrown } = captureAsyncThrows(() =>
            reportCallbackError(original, base)
        )
        expect(seen.map((e) => [e.code, e.error])).toEqual([
            ['callback-error', original],
        ])
        expect(thrown).toEqual([nested, original])
    })

    it('with no listener an onSnap error is only rethrown asynchronously (§9.2)', () => {
        const original = new Error('lonely boom')
        const { thrown } = captureAsyncThrows(() =>
            reportCallbackError(original, base)
        )
        expect(thrown).toEqual([original])
    })

    it('onDiagnostic validates its argument: a non-function throws ANI_INVALID_OPTIONS (§7.2, errors.mdx)', () => {
        let code: unknown
        try {
            layoutRuntime.onDiagnostic(5 as never)
        } catch (error) {
            code = isAniError(error) ? error.code : 'not an AniError'
        }
        expect(code).toBe('ANI_INVALID_OPTIONS')
    })
})

describe("§9.4 reduced motion policy 'ignore' on a group (README Reduced motion)", () => {
    async function runWith(policy: 'ignore' | 'jump') {
        const mc = createManualClock({ reducedMotion: true })
        const group = createLayoutGroup({
            clock: mc.clock,
            motion,
            reducedMotion: policy,
        })
        const a = element(0)
        group.add(a)
        group.capture()
        model.place(a, box(120))
        const run = group.flush()
        mc.frames(2)
        const tracks = group.stats.tracks
        mc.frames(40)
        const report = await run
        group.dispose()
        return { tracks, report }
    }

    it("'ignore' plays in full although the clock reports reduced motion; the default 'jump' starts nothing", async () => {
        const played = await runWith('ignore')
        expect(played.tracks).toBe(1)
        expect(played.report.status).toBe('ended')
        const jumped = await runWith('jump')
        expect(jumped.tracks).toBe(0)
        expect(jumped.report.status).toBe('reduced')
    })
})
