import { describe, expect, it } from 'vitest'
import { createValueStylePlan, type Resolver } from '~/style/create_sheet'
import type { StyleWriter } from '~/style/writer'
import { GroupBindings } from '../group_bindings'
import { type Run, transformTexts } from '../group_prepare'

type StyleResolver = Resolver<Record<string, number>>

interface FakeWriter extends StyleWriter {
    readonly name: string
    readonly sheets: Array<Record<string, unknown>>
    readonly values: number[][]
    releases: number
    onValues?: () => void
}

function fakeWriter(name: string, order?: string[]): FakeWriter {
    const writer: FakeWriter = {
        name,
        sheets: [],
        values: [],
        releases: 0,
        release() {
            writer.releases++
        },
        forget() {
            // the fake keeps no cache
        },
        write(sheet) {
            order?.push(name)
            writer.sheets.push({ ...sheet })
        },
        writeOne(key, value) {
            writer.write({ [key]: value })
        },
        writeValues(_plan, values) {
            order?.push(name)
            writer.values.push(Array.from(values))
            writer.onValues?.()
        },
    }
    return writer
}

function makeRun({
    keys = ['x'],
    values = [[1]],
    runtimeOf = [0],
    changed,
    dirty,
    rev,
}: {
    keys?: readonly string[] | null
    values?: number[][]
    runtimeOf?: number[]
    changed?: number[]
    dirty?: number[]
    rev?: number[]
} = {}): Run {
    const runtimes = values.map(
        (runtimeValues) =>
            ({ values: runtimeValues }) as Run['runtimes'][number]
    )
    const buckets = Array.from(
        { length: runtimes.length },
        () => [] as number[]
    )
    for (let i = 0; i < runtimeOf.length; i++) {
        buckets[runtimeOf[i]!]!.push(i)
    }
    const members: number[] = []
    const memberStart = [0]
    for (const bucket of buckets) {
        members.push(...bucket)
        memberStart.push(members.length)
    }
    const runtimeCount = runtimes.length
    const valuePlan = keys === null ? null : createValueStylePlan(keys)
    return {
        count: runtimeOf.length,
        keys,
        laneCount: values[0]?.length ?? 0,
        planDuration: 1,
        duration: 1,
        runtimes,
        offsets: new Float64Array(runtimeOf.length),
        runtimeOf: Int32Array.from(runtimeOf),
        members: Int32Array.from(members),
        memberStart: Int32Array.from(memberStart),
        done: new Uint8Array(runtimeCount),
        lastDt: new Float64Array(runtimeCount),
        rev: Int32Array.from(rev ?? new Array(runtimeCount).fill(0)),
        snapshots: new Array(runtimeOf.length).fill(null),
        caches: new Map(),
        valuePlan,
        transforms: transformTexts(valuePlan, runtimeCount),
        scratch: {},
        changed: changed ?? Array.from({ length: runtimeCount }, (_, i) => i),
        dirty: Uint8Array.from(dirty ?? new Array(runtimeCount).fill(1)),
        doneCount: 0,
    }
}

const resolver: StyleResolver = {
    x: (value) => ({ key: 'left', value: `${value}px` }),
}

describe('GroupBindings', () => {
    it('tracks array-bound count and the dense-table boundary', () => {
        const binder = new GroupBindings()
        const dense = fakeWriter('dense')
        const sparse = fakeWriter('sparse')

        binder.attachAt(100_000, dense, undefined, null)
        expect(binder.atWriters[100_000]).toBe(dense)
        expect(binder.boundCount()).toBe(0)

        binder.attachAt(100_001, sparse, undefined, null)
        expect(binder.atWriters[100_001]).toBeUndefined()
        expect(binder.boundCount()).toBe(0)

        binder.attachAll(
            [fakeWriter('array-0'), fakeWriter('array-1')],
            undefined,
            null
        )
        expect(binder.boundCount()).toBe(2)
    })

    it('stays sparse after a duplicate index is unbound and later reused', () => {
        const binder = new GroupBindings()
        const order: string[] = []
        const first = fakeWriter('first', order)
        const second = fakeWriter('second', order)
        const third = fakeWriter('third', order)

        const unbindFirst = binder.attachAt(0, first, undefined, null)
        binder.attachAt(0, second, undefined, null)
        unbindFirst()
        unbindFirst()
        binder.attachAt(0, third, undefined, null)

        binder.writeChanged(makeRun())

        expect(order).toEqual(['second', 'third'])
        expect(binder.atBindings).toHaveLength(2)
        expect(binder.atWriters[0]).toBe(third)
    })

    it('returns to the dense numeric-index order after the last resolver unbinds', () => {
        const binder = new GroupBindings()
        const order: string[] = []
        const resolved = fakeWriter('resolved', order)
        const one = fakeWriter('one', order)
        const zero = fakeWriter('zero', order)

        const unbindResolved = binder.attachAt(2, resolved, resolver, null)
        binder.attachAt(1, one, undefined, null)
        binder.attachAt(0, zero, undefined, null)
        unbindResolved()

        binder.writeChanged(
            makeRun({
                runtimeOf: [0, 0, 0],
            })
        )

        expect(order).toEqual(['zero', 'one'])
    })

    it('writes an active attachAt before returning and tolerates a drop during the dense write', () => {
        const binder = new GroupBindings()
        const run = makeRun({ runtimeOf: [0, 0] })
        const first = fakeWriter('first')
        const second = fakeWriter('second')

        const unbindFirst = binder.attachAt(0, first, undefined, run)
        binder.attachAt(1, second, undefined, null)
        expect(first.values).toEqual([[1]])

        first.values.length = 0
        first.onValues = unbindFirst
        binder.writeChanged(run)

        expect(first.values).toEqual([[1]])
        expect(second.values).toEqual([[1]])
        expect(binder.atBindings).toHaveLength(1)
        expect(binder.atWriters[0]).toBeUndefined()
        unbindFirst()
        expect(binder.atBindings).toHaveLength(1)
    })

    it('defers attachAt at the active run count without writing', () => {
        const binder = new GroupBindings()
        const writer = fakeWriter('at')
        const run = makeRun({ runtimeOf: [0, 0] })

        expect(() => binder.attachAt(2, writer, undefined, run)).not.toThrow()
        expect(writer.values).toEqual([])
        expect(writer.sheets).toEqual([])
    })

    it('uses changed runtimes for broad binds and dirty runtimes for bindAt', () => {
        const binder = new GroupBindings()
        const broad0 = fakeWriter('broad-0')
        const broad1 = fakeWriter('broad-1')
        const at1 = fakeWriter('at-1')
        const run = makeRun({
            values: [[10], [20]],
            runtimeOf: [0, 1],
            changed: [0],
            dirty: [1, 0],
        })

        binder.attachAll([broad0, broad1], undefined, null)
        binder.attachAt(1, at1, undefined, null)
        binder.writeChanged(run)

        expect(broad0.values).toEqual([[10]])
        expect(broad1.values).toEqual([])
        expect(at1.values).toEqual([])
    })

    it('fans out broad bindings with and without a resolver', () => {
        const binder = new GroupBindings()
        const direct0 = fakeWriter('direct-0')
        const direct1 = fakeWriter('direct-1')
        const resolved0 = fakeWriter('resolved-0')
        const resolved1 = fakeWriter('resolved-1')
        const run = makeRun({
            values: [[10], [20]],
            runtimeOf: [0, 1],
        })

        binder.attachAll([direct0, direct1], undefined, null)
        binder.attachAll([resolved0, resolved1], resolver, null)
        binder.writeChanged(run)

        expect(direct0.values).toEqual([[10]])
        expect(direct1.values).toEqual([[20]])
        expect(resolved0.sheets).toEqual([{ left: '10px' }])
        expect(resolved1.sheets).toEqual([{ left: '20px' }])
    })

    it('reuses a resolver sheet until that runtime rev changes', () => {
        const binder = new GroupBindings()
        const writer = fakeWriter('resolved')
        const run = makeRun({ values: [[10]], rev: [1] })
        binder.attachAt(0, writer, resolver, null)

        binder.writeChanged(run)
        ;(run.runtimes[0] as unknown as { values: number[] }).values[0] = 20
        binder.writeChanged(run)
        run.rev[0] = 2
        binder.writeChanged(run)

        expect(writer.sheets).toEqual([
            { left: '10px' },
            { left: '10px' },
            { left: '20px' },
        ])
    })

    it('disposes every binding and empties all three collections in place', () => {
        const binder = new GroupBindings()
        const bindings = binder.bindings
        const atBindings = binder.atBindings
        const atWriters = binder.atWriters
        const broad0 = fakeWriter('broad-0')
        const broad1 = fakeWriter('broad-1')
        const at = fakeWriter('at')

        binder.attachAll([broad0, broad1], undefined, null)
        binder.attachAt(0, at, undefined, null)
        binder.dispose()

        expect(binder.bindings).toBe(bindings)
        expect(binder.atBindings).toBe(atBindings)
        expect(binder.atWriters).toBe(atWriters)
        expect(bindings.size).toBe(0)
        expect(atBindings).toHaveLength(0)
        expect(atWriters).toHaveLength(0)
        expect(broad0.releases).toBe(1)
        expect(broad1.releases).toBe(1)
        expect(at.releases).toBe(1)
    })

    it('reports one positional-value error and removes the binding', () => {
        const reported: unknown[] = []
        const binder = new GroupBindings((error) => {
            reported.push(error)
        })
        const writer = fakeWriter('at')
        const run = makeRun({ keys: null })

        binder.attachAt(0, writer, undefined, run)
        expect(reported).toHaveLength(1)
        expect(reported[0]).toBeInstanceOf(TypeError)
        expect(binder.atBindings).toHaveLength(0)
        expect(binder.atWriters[0]).toBeUndefined()
        expect(writer.releases).toBe(1)

        binder.writeChanged(run)
        expect(reported).toHaveLength(1)
    })
})
