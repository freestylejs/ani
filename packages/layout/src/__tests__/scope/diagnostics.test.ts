import { describe, expect, it } from 'vitest'
import { Diagnostics } from '../../scope/ledger/diagnostics'
import type { LayoutDiagnostic, LayoutGroupOptions } from '../../types'

function fixture(
    options: {
        readonly listening?: boolean
        readonly onSnap?: LayoutGroupOptions['onSnap']
    } = {}
) {
    const emitted: LayoutDiagnostic[] = []
    const callbackErrors: { error: unknown; element?: HTMLElement }[] = []
    const faults: string[] = []
    let built = 0
    let reads = 0
    let closed = false
    const diagnostics = new Diagnostics(
        7,
        {
            hasListeners: () => options.listening ?? true,
            noteBuilt: () => {
                built += 1
            },
            emit: (event) => emitted.push(event),
            reportCallbackError: (error, base) =>
                callbackErrors.push({
                    error,
                    ...(base.element !== undefined && {
                        element: base.element,
                    }),
                }),
        },
        {
            sinceMark: () => {
                reads += 1
                return { rectReads: 2, styleReads: 3 }
            },
        },
        { at: (point) => faults.push(point) },
        {
            isClosed: () => closed,
            get onSnap() {
                return options.onSnap
            },
            maxNodes: 300,
            waapi: false,
        }
    )
    return {
        diagnostics,
        emitted,
        callbackErrors,
        faults,
        built: () => built,
        reads: () => reads,
        closeScope: () => {
            closed = true
        },
    }
}

describe('Diagnostics', () => {
    it('does no metrics payload work when there are no listeners', () => {
        const f = fixture({ listening: false })

        f.diagnostics.diagnose('capture-less-flush', 'snap')

        expect(f.built()).toBe(0)
        expect(f.reads()).toBe(0)
        expect(f.emitted).toEqual([])
    })

    it('buffers transaction diagnostics and delivers them in order after closing', () => {
        const f = fixture()
        f.diagnostics.setParticipants(4)
        f.diagnostics.open(42)
        f.diagnostics.countMovers(3)

        f.diagnostics.diagnose('capture-less-flush', 'snap')
        f.diagnostics.diagnose('mover-cap', 'snap', { springSettleMs: 9 })

        expect(f.emitted).toEqual([])
        expect(f.built()).toBe(2)
        expect(f.diagnostics.buffering).toBe(true)
        f.diagnostics.deliver()
        expect(f.diagnostics.buffering).toBe(false)
        expect(f.emitted.map((event) => event.code)).toEqual([
            'capture-less-flush',
            'mover-cap',
        ])
        expect(f.emitted[0]).toMatchObject({
            scope: 7,
            run: 42,
            engine: 'raf',
            metrics: {
                participants: 4,
                rectReads: 2,
                styleReads: 3,
                springSettleMs: null,
                movers: 3,
                maxNodes: 300,
            },
        })
        expect(f.emitted[1]!.metrics.springSettleMs).toBe(9)
    })

    it('discards a failed transaction buffer before any delivery', () => {
        const f = fixture()
        f.diagnostics.open(42)
        f.diagnostics.diagnose('internal-error', 'abort')

        f.diagnostics.discard()
        expect(f.diagnostics.buffering).toBe(false)
        f.diagnostics.deliver()

        expect(f.diagnostics.buffering).toBe(false)
        expect(f.emitted).toEqual([])
    })

    it('reports movers only while building a transaction diagnostic', () => {
        const f = fixture()
        f.diagnostics.countMovers(3)
        f.diagnostics.diagnose('capture-less-flush', 'snap')

        expect(f.emitted[0]!.metrics.movers).toBe(0)

        f.diagnostics.open(42)
        f.diagnostics.countMovers(3)
        f.diagnostics.diagnose('mover-cap', 'snap')
        f.diagnostics.deliver()

        expect(f.emitted[1]!.metrics.movers).toBe(3)
    })

    it('opens a fresh flush even with leftover movers, snaps, buffer and run id', () => {
        const f = fixture()
        f.diagnostics.open(41)
        f.diagnostics.diagnose('capture-less-flush', 'snap')
        f.diagnostics.close()
        f.diagnostics.countMovers(9)
        f.diagnostics.stageSnaps([
            { element: {} as HTMLElement, reason: 'stale' },
        ])
        f.diagnostics.enterRun(91)

        f.diagnostics.open(42)

        expect(f.diagnostics.runId).toBe(42)
        expect(f.diagnostics.movers).toBe(0)
        expect(f.diagnostics.buffering).toBe(true)
        expect(f.diagnostics.takeStagedSnaps()).toEqual([])
        f.diagnostics.diagnose('mover-cap', 'snap')
        expect(f.emitted).toEqual([])
        f.diagnostics.deliver()
        expect(f.emitted.map((event) => event.code)).toEqual(['mover-cap'])
        expect(f.emitted[0]).toMatchObject({ run: 42, metrics: { movers: 0 } })
    })

    it('closes the flush, clearing flag, movers and run but retaining staged data', () => {
        const f = fixture()
        const snapped = [
            { element: {} as HTMLElement, reason: 'stale' as const },
        ]
        f.diagnostics.open(42)
        f.diagnostics.countMovers(3)
        f.diagnostics.stageSnaps(snapped)
        f.diagnostics.diagnose('mover-cap', 'snap')

        f.diagnostics.close()

        expect(f.diagnostics.buffering).toBe(false)
        expect(f.diagnostics.movers).toBe(0)
        expect(f.diagnostics.runId).toBeNull()
        expect(f.diagnostics.takeStagedSnaps()).toBe(snapped)
        f.diagnostics.diagnose('capture-less-flush', 'snap')
        expect(f.emitted.map((event) => event.run)).toEqual([null])
        f.diagnostics.deliver()
        expect(f.emitted.map((event) => event.run)).toEqual([null, 42])
    })

    it('restores nested run ids', () => {
        const f = fixture()
        const outer = f.diagnostics.enterRun(10)
        const inner = f.diagnostics.enterRun(11)

        expect(f.diagnostics.runId).toBe(11)
        f.diagnostics.diagnose('capture-less-flush', 'snap')
        f.diagnostics.restoreRun(inner)
        f.diagnostics.diagnose('capture-less-flush', 'snap')
        f.diagnostics.restoreRun(outer)

        expect(f.diagnostics.runId).toBeNull()
        expect(f.emitted.map((event) => event.run)).toEqual([11, 10])
    })

    it('stages snaps and returns them once', () => {
        const f = fixture()
        const snapped = [
            { element: {} as HTMLElement, reason: 'stale' as const },
        ]

        f.diagnostics.stageSnaps(snapped)

        expect(f.diagnostics.takeStagedSnaps()).toBe(snapped)
        expect(f.diagnostics.takeStagedSnaps()).toEqual([])
    })

    it('isolates a throwing onSnap callback and continues with later elements', () => {
        const first = {} as HTMLElement
        const second = {} as HTMLElement
        const calls: HTMLElement[] = []
        const thrown = new Error('snap callback')
        const f = fixture({
            onSnap: (element) => {
                calls.push(element)
                if (element === first) throw thrown
            },
        })

        f.diagnostics.notifySnaps([
            { element: first, reason: 'stale' },
            { element: first, reason: 'stale' },
            { element: second, reason: 'stale' },
        ])

        expect(calls).toEqual([first, second])
        expect(f.faults).toEqual(['onSnap', 'onSnap'])
        expect(f.callbackErrors).toEqual([{ error: thrown, element: first }])
    })

    it('stops snap delivery when the scope is closed', () => {
        const calls: HTMLElement[] = []
        const f = fixture({ onSnap: (element) => calls.push(element) })
        f.closeScope()

        f.diagnostics.notifySnaps([
            { element: {} as HTMLElement, reason: 'stale' },
        ])

        expect(calls).toEqual([])
        expect(f.faults).toEqual([])
    })

    it('reads the current onSnap from scope facts for each call', () => {
        const calls: string[] = []
        const options: { onSnap: LayoutGroupOptions['onSnap'] } = {
            onSnap: () => calls.push('initial'),
        }
        const f = fixture(options)
        const first = {} as HTMLElement
        const second = {} as HTMLElement
        options.onSnap = () => {
            calls.push('changed')
            options.onSnap = () => calls.push('later')
        }

        f.diagnostics.notifySnaps([
            { element: first, reason: 'stale' },
            { element: second, reason: 'stale' },
        ])
        options.onSnap = undefined
        f.diagnostics.notifySnaps([{ element: first, reason: 'stale' }])

        expect(calls).toEqual(['changed', 'later'])
    })
})
