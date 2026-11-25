// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { flatTree } from '../../dom'
import type { Box } from '../../geometry'
import type { IdHistory } from '../../plan'
import type { FlushEntry } from '../../scope/flush/pass'
import { readScrollActive } from '../../scope/flush/read/scroll'
import type {
    Capture,
    EngineState,
    Participant,
    ParticipantTree,
    Retained,
} from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'

const box = (x = 0, y = 0, w = 40, h = 20): Box => ({ x, y, w, h })

function participant(order: number): Participant {
    return {
        element: document.createElement('div'),
        order,
        options: {},
        changed: false,
        keyChanged: false,
        dependency: null,
        lastBox: null,
        drive: null,
        hold: null,
        ride: null,
        geometry: null,
        parent: null,
        removed: false,
        motion: null,
        roots: [],
        treePass: 0,
        treeDepth: 0,
        treeParent: null,
        treeFlat: null,
        frameIndex: -1,
        frameNode: null,
        planNode: null,
    }
}

function fixture(parents: number[], registeredThrough = parents.length) {
    const list = parents.map((_, i) => participant(i + 1))
    const topology: ParticipantTree = {
        list,
        parents,
        index: new Map(list.map((p, i) => [p, i])),
        flat: list.map(() => null),
        tree: flatTree(new Map()),
    }
    const engine: EngineState = {
        poses: new Map(),
        poseRates: new Map(),
        rates: new Map(),
        moving: new Set(),
    }
    const scrolling = new Map<Participant, readonly EventTarget[]>()
    const capturedFlat = new Map<Participant, HTMLElement | null>()
    const capture: Capture = {
        live: true,
        aged: false,
        capped: false,
        disarm: () => {
            // Not used by this read operation.
        },
        rects: new Map(list.map((p) => [p, box()])),
        registeredThrough,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        engine,
        support: null,
        scrolling,
        flat: capturedFlat,
        tree: topology,
    }
    const scratch = new ReadScratch().flush
    scratch.rects.push(...list.map(() => box(8)))
    scratch.unmeasured.push(...list.map(() => false))
    const entry: {
        fresh: Capture | null
        topology: ParticipantTree
        scratch: FlushEntry['scratch']
    } = { fresh: capture, topology, scratch }
    const retained = new Map<string, Retained>()
    const ids = new Map<string, IdHistory>()
    const exiting = new Set<Participant>()
    const stats = { parents: 0, styles: 0 }
    const history = {
        retainedValues: () => retained.values(),
        retained: (id: string) => retained.get(id),
    }
    const read = () =>
        readScrollActive(
            entry,
            { document },
            history,
            stats,
            () => ids,
            (p) => exiting.has(p)
        )
    return {
        list,
        entry,
        capture,
        scrolling,
        capturedFlat,
        retained,
        ids,
        exiting,
        stats,
        history,
        read,
    }
}

type Fixture = ReturnType<typeof fixture>

function retain(
    f: Fixture,
    i: number,
    containers: readonly EventTarget[],
    id = 'shared'
) {
    f.list[i]!.options = { layoutId: id }
    const retained: Retained = {
        box: box(),
        velocity: null,
        radius: null,
        scrolling: containers,
        until: 1000,
    }
    f.retained.set(id, retained)
    f.ids.set(id, {
        lead: null,
        retained: retained.box,
        retainedVelocity: null,
    })
}

function handoff(f: Fixture, containers: readonly EventTarget[]) {
    const [old, next] = f.list
    old!.options = { layoutId: 'shared' }
    next!.options = { layoutId: 'shared' }
    f.exiting.add(old!)
    f.ids.set('shared', { lead: 0, retained: null, retainedVelocity: null })
    f.scrolling.set(old!, containers)
}

function place(f: Fixture, i: number, parent: HTMLElement) {
    parent.append(f.list[i]!.element)
    f.entry.topology.flat[i] = parent
}

function offsetParent(element: HTMLElement, parent: HTMLElement | null) {
    Object.defineProperty(element, 'offsetParent', { get: () => parent })
}

describe('scope/flush/readScrollActive: late registration', () => {
    it('cascades through unmeasured late parents, but stops at an unmeasured registered parent', () => {
        const f = fixture([-1, 0, 1, -1, 3, 4, -1], 1)
        f.entry.scratch.unmeasured.fill(true)
        expect(f.read()).toEqual({
            lateRegisteredNow: [false, false, false, true, true, true, true],
            scrollActive: [false, false, false, false, false, false, false],
        })
        f.entry.scratch.unmeasured[0] = false
        expect(f.read().lateRegisteredNow).toEqual([
            false,
            true,
            true,
            true,
            true,
            true,
            true,
        ])
    })

    it('excludes keys, capture-added nodes and the exact registration boundary', () => {
        const f = fixture([-1, -1, 1, -1, 3, -1], 1)
        f.entry.scratch.unmeasured.fill(true)
        f.list[1]!.keyChanged = true
        f.capture.added.add(f.list[3]!)
        expect(f.read().lateRegisteredNow).toEqual([
            false,
            false,
            false,
            false,
            false,
            true,
        ])
        f.entry.scratch.unmeasured[1] = false
        f.entry.scratch.unmeasured[3] = false
        expect(f.read().lateRegisteredNow).toEqual([
            false,
            false,
            true,
            false,
            true,
            true,
        ])
    })

    it('does not mark late registrations or scroll activity without a fresh capture', () => {
        const f = fixture([-1, 0], 0)
        f.capture.aged = true
        f.entry.fresh = null
        f.scrolling.set(f.list[0]!, [document])
        retain(f, 1, [document])
        expect(f.read()).toEqual({
            lateRegisteredNow: [false, false],
            scrollActive: [false, false],
        })
        expect(f.stats).toEqual({ parents: 0, styles: 0 })
    })

    it('resets both borrowed arrays in place, truncating old slots on each pass', () => {
        const f = fixture([-1, -1], 0)
        const { lateRegisteredNow, scrollActive } = f.entry.scratch
        lateRegisteredNow.push(false, false, true)
        scrollActive.push(true, true, true)
        retain(f, 0, [document.createElement('div')])
        const first = f.read()
        expect(first.lateRegisteredNow).toBe(lateRegisteredNow)
        expect(first.scrollActive).toBe(scrollActive)
        expect(first).toEqual({
            lateRegisteredNow: [true, true],
            scrollActive: [true, false],
        })
        f.entry.fresh = null
        const second = f.read()
        expect(second.lateRegisteredNow).toBe(lateRegisteredNow)
        expect(second.scrollActive).toBe(scrollActive)
        expect(second).toEqual({
            lateRegisteredNow: [false, false],
            scrollActive: [false, false],
        })
    })
})

describe('scope/flush/readScrollActive: scrolling handoffs', () => {
    it('marks a retained lead handoff outside any departed container, not inside all of them', () => {
        const f = fixture([-1])
        const outer = document.createElement('div')
        const inner = document.createElement('div')
        const wrapper = document.createElement('div')
        outer.append(inner)
        inner.append(wrapper)
        retain(f, 0, [outer, inner])
        place(f, 0, wrapper)
        expect(f.read().scrollActive).toEqual([false])
        place(f, 0, outer)
        expect(f.read().scrollActive).toEqual([true])
        expect(f.stats).toEqual({ parents: 0, styles: 0 })
    })

    it('uses flat-tree ancestry through an assigned slot', () => {
        const f = fixture([-1])
        const host = document.createElement('div')
        const shadow = host.attachShadow({ mode: 'open' })
        const container = document.createElement('div')
        const slot = document.createElement('slot')
        container.append(slot)
        shadow.append(container)
        host.append(f.list[0]!.element)
        f.entry.topology.flat[0] = slot
        retain(f, 0, [container])
        expect(f.read().scrollActive).toEqual([false])
        place(f, 0, document.createElement('div'))
        expect(f.read().scrollActive).toEqual([true])
    })

    it('hands off from the exiting previous lead, not a live duplicate', () => {
        const f = fixture([-1, -1, -1])
        const container = document.createElement('div')
        handoff(f, [container])
        place(f, 0, container)
        f.list[2]!.options = { layoutId: 'shared' }
        expect(f.read().scrollActive).toEqual([false, false, true])
        f.exiting.clear()
        expect(f.read().scrollActive).toEqual([false, false, false])
        f.exiting.add(f.list[0]!)
        f.exiting.add(f.list[2]!)
        expect(f.read().scrollActive).toEqual([false, true, false])
    })

    it('requires a measured departing lead and a measured or late receiving lead', () => {
        const f = fixture([-1, -1], 1)
        const container = document.createElement('div')
        handoff(f, [container])
        place(f, 0, container)
        f.entry.scratch.unmeasured[1] = true
        expect(f.read().scrollActive).toEqual([false, true])
        f.entry.scratch.unmeasured[0] = true
        expect(f.read().scrollActive).toEqual([false, false])
        f.entry.scratch.unmeasured[0] = false
        f.capture.added.add(f.list[1]!)
        expect(f.read().scrollActive).toEqual([false, false])
        f.entry.scratch.unmeasured[1] = false
        expect(f.read().scrollActive).toEqual([false, true])
        f.list[1]!.keyChanged = true
        expect(f.read().scrollActive).toEqual([false, false])
    })

    it('uses the late-registration cascade for nested retained handoffs', () => {
        const f = fixture([-1, 0, 1], 0)
        const container = document.createElement('div')
        f.entry.scratch.unmeasured.fill(true)
        retain(f, 0, [container], 'parent')
        retain(f, 1, [container], 'child')
        retain(f, 2, [container], 'grandchild')
        expect(f.read().scrollActive).toEqual([true, true, true])
        f.capture.added.add(f.list[0]!)
        expect(f.read().scrollActive).toEqual([false, false, false])
        f.entry.scratch.unmeasured[0] = false
        expect(f.read().scrollActive).toEqual([true, true, true])
    })

    it('does not invent a handoff for missing history or unchanged lead', () => {
        const f = fixture([-1, -1])
        const container = document.createElement('div')
        f.list[0]!.options = { layoutId: 'a' }
        f.list[1]!.options = { layoutId: 'b' }
        f.ids.set('a', { lead: 0, retained: null, retainedVelocity: null })
        f.retained.set('unused', {
            box: box(),
            velocity: null,
            radius: null,
            scrolling: [container],
            until: 1000,
        })
        expect(f.read().scrollActive).toEqual([false, false])
    })
})

describe('scope/flush/readScrollActive: reparent and document scroller', () => {
    it('marks a measured participant that left an element scroller even with the same flat parent', () => {
        const f = fixture([-1])
        const container = document.createElement('div')
        const wrapper = document.createElement('div')
        container.append(wrapper)
        place(f, 0, wrapper)
        f.capturedFlat.set(f.list[0]!, wrapper)
        f.scrolling.set(f.list[0]!, [container])
        expect(f.read().scrollActive).toEqual([false])
        wrapper.remove()
        expect(f.read().scrollActive).toEqual([true])
        f.entry.scratch.unmeasured[0] = true
        expect(f.read().scrollActive).toEqual([false])
        f.entry.scratch.unmeasured[0] = false
        f.list[0]!.keyChanged = true
        expect(f.read().scrollActive).toEqual([false])
    })

    it('checks the document scroller for a reparent only when the flat parent changed', () => {
        const f = fixture([-1])
        const p = f.list[0]!
        const parent = document.createElement('div')
        p.element.style.position = 'fixed'
        offsetParent(p.element, null)
        place(f, 0, parent)
        f.capturedFlat.set(p, parent)
        f.scrolling.set(p, [document])
        expect(f.read().scrollActive).toEqual([false])
        expect(f.stats).toEqual({ parents: 0, styles: 0 })
        place(f, 0, document.createElement('div'))
        expect(f.read().scrollActive).toEqual([true])
        expect(f.stats).toEqual({ parents: 1, styles: 1 })
    })

    it('checks document handoffs without requiring a flat-parent change', () => {
        const f = fixture([-1])
        const p = f.list[0]!
        const parent = document.createElement('div')
        place(f, 0, parent)
        f.capturedFlat.set(p, parent)
        retain(f, 0, [document])
        p.element.style.position = 'fixed'
        offsetParent(p.element, null)
        expect(f.read().scrollActive).toEqual([true])
        expect(f.stats).toEqual({ parents: 1, styles: 1 })
    })

    it.each([
        { fixed: true, expected: true, styles: 1 },
        { fixed: false, expected: false, styles: 2 },
    ])('walks offset parents and counts reads: $fixed', ({
        fixed,
        expected,
        styles,
    }) => {
        const f = fixture([-1])
        const parent = document.createElement('div')
        parent.style.position = fixed ? 'fixed' : 'relative'
        place(f, 0, parent)
        offsetParent(f.list[0]!.element, parent)
        offsetParent(parent, null)
        retain(f, 0, [document])
        expect(f.read().scrollActive).toEqual([expected])
        expect(f.stats).toEqual({ parents: 2, styles })
    })

    it('also finds a fixed node when the offset-parent walk ends at a nonfixed ancestor', () => {
        const f = fixture([-1])
        const parent = document.createElement('div')
        parent.style.position = 'static'
        place(f, 0, parent)
        f.list[0]!.element.style.position = 'fixed'
        offsetParent(f.list[0]!.element, parent)
        offsetParent(parent, null)
        retain(f, 0, [document])
        expect(f.read().scrollActive).toEqual([true])
        expect(f.stats).toEqual({ parents: 2, styles: 2 })
    })

    it('memoizes a false fixed verdict across handoff, duplicate targets and reparent', () => {
        const f = fixture([-1])
        const p = f.list[0]!
        p.element.style.position = 'relative'
        offsetParent(p.element, null)
        place(f, 0, document.body)
        try {
            retain(f, 0, [document, document])
            f.scrolling.set(p, [document])
            f.capturedFlat.set(p, document.createElement('div'))
            expect(f.read().scrollActive).toEqual([false])
            expect(f.stats).toEqual({ parents: 1, styles: 1 })
            // The memo belongs to this read only.
            p.element.style.position = 'fixed'
            expect(f.read().scrollActive).toEqual([true])
            expect(f.stats).toEqual({ parents: 2, styles: 2 })
        } finally {
            p.element.remove()
        }
    })

    it('does not read fixedness if an earlier element scroller already establishes outside', () => {
        const f = fixture([-1])
        retain(f, 0, [document.createElement('div'), document])
        Object.defineProperty(f.list[0]!.element, 'offsetParent', {
            get: () => {
                throw new Error('unexpected offsetParent read')
            },
        })
        expect(f.read().scrollActive).toEqual([true])
        expect(f.stats).toEqual({ parents: 0, styles: 0 })
    })

    it('takes the no-scroll fast path without computing leads or fixedness', () => {
        const f = fixture([-1], 0)
        retain(f, 0, [])
        const unexpected = () => {
            throw new Error('unexpected lead read')
        }
        const result = readScrollActive(
            f.entry,
            { document },
            f.history,
            f.stats,
            unexpected,
            unexpected
        )
        expect(result).toEqual({
            lateRegisteredNow: [true],
            scrollActive: [false],
        })
        expect(f.stats).toEqual({ parents: 0, styles: 0 })
    })
})
