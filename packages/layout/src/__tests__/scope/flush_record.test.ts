// @vitest-environment jsdom

import { devKey } from '@freestylejs/ani-core/adapter'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Box } from '../../geometry'
import { IDENTITY_MAP } from '../../geometry'
import type { Action, Plan } from '../../plan'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../scope/constants'
import { enforceMoverCap, recordPlan } from '../../scope/flush/record'
import * as diagnostics from '../../scope/ledger/diagnostics'
import type { DriveHold, Geometry, Participant } from '../../scope/model'
import { INSTANT_LAW } from '../../solve'

afterEach(() => vi.restoreAllMocks())

const box = (x: number): Box => ({ x, y: x + 2, w: 40, h: 30 })
const geometry = (x: number): Geometry => ({
    a: box(x),
    box: box(x + 100),
    ox: 20,
    oy: 15,
    fx: 0.5,
    fy: 0.5,
    inner: IDENTITY_MAP,
    rest: IDENTITY_MAP,
    matrix: IDENTITY_MATRIX,
    authored: IDENTITY_POSE,
    radius: null,
    radiusSource: null,
    unsupported: null,
})

function participant(doc: Document, order: number): Participant {
    return {
        element: doc.createElement('div'),
        order,
        options: {},
        changed: true,
        keyChanged: true,
        dependency: { value: 'old' },
        lastBox: box(-100),
        drive: null,
        hold: null,
        ride: null,
        geometry: geometry(-200),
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

const NONE: Action = { kind: 'none' }
const STATIC: Action = { kind: 'static' }
const KEEP: Action = { kind: 'keep' }
const FOLLOW: Action = { kind: 'follow', lead: 0, start: false }
const TRACK: Action = {
    kind: 'track',
    track: {
        a: [1, 2, 3, 4],
        b: [5, 6, 7, 8],
        seed: [0, 0, 0, 0],
        delay: 0,
        fx: 0.5,
        fy: 0.5,
        law: INSTANT_LAW,
        anchor: null,
        moving: false,
    },
    fadeLead: false,
    handoffFrom: undefined,
}

function plan(actions: readonly Action[], overrides: Partial<Plan> = {}): Plan {
    return {
        status: 'run',
        actions,
        snapped: [],
        degraded: [],
        leads: new Map(),
        handoffs: new Map(),
        warnings: [],
        movers: 0,
        ...overrides,
    }
}

function fixture(orders: number[]) {
    const doc = document.implementation.createHTMLDocument()
    const list = orders.map((order) => participant(doc, order))
    doc.body.append(...list.map((p) => p.element))
    const topology = {
        list,
        parents: list.map(() => -1),
        index: new Map(list.map((p, i) => [p, i])),
    }
    const view = {
        topology,
        scratch: {
            geometry: list.map(() => null as Geometry | null),
            rects: list.map((_, i) => box(100 + i)),
        },
    }
    const live = [...list]
    const log: string[] = []
    const history = new Map<string, Participant>()
    let movers = -1
    const state = { sharedCount: 1, maxNodes: 100 }
    const stats = { lastMovers: -9 }
    const subject = {}
    const ports = {
        roots: {
            get sharedCount() {
                log.push('sharedCount')
                return state.sharedCount
            },
        },
        history: {
            setLead: vi.fn((id: string, p: Participant) => {
                log.push(`set:${id}:${p.order}`)
                history.set(id, p)
            }),
            lead: vi.fn((id: string) => {
                log.push(`lead:${id}`)
                return history.get(id)
            }),
        },
        participants: {
            values: vi.fn(() => live.values()),
        },
        config: {
            get maxNodes() {
                log.push('maxNodes')
                return state.maxNodes
            },
        },
        diagnostics: {
            subject,
            countMovers: vi.fn((n: number) => {
                log.push(`count:${n}`)
                movers = n
            }),
            get movers() {
                log.push('movers')
                return movers
            },
        },
        stats,
    }
    const exiting = vi.fn((_p: Participant) => false)
    const warning = vi
        .spyOn(diagnostics, 'warn')
        .mockImplementation(() => undefined)
    return {
        doc,
        list,
        topology,
        view,
        ports,
        state,
        history,
        live,
        log,
        exiting,
        warning,
        subject,
    }
}

const hold = (state: DriveHold['state'] = 'held'): DriveHold =>
    ({ state }) as DriveHold

describe('recordPlan', () => {
    it('records all fields before plan leads, preserving unmeasured geometry and dependency presence', () => {
        const f = fixture([1, 2, 3])
        const [a, b, c] = f.list
        const measured = geometry(7)
        const old = b!.geometry
        a!.parent = c!
        b!.parent = c!
        c!.parent = b!
        a!.options = { layoutDependency: undefined }
        const dependency = { marker: 3 }
        b!.options = { layoutDependency: dependency }
        c!.options = {}
        f.view.topology.parents = [-1, 0, 1]
        f.view.scratch.geometry[0] = measured
        f.state.sharedCount = 0
        f.ports.history.setLead.mockImplementation((id, p) => {
            expect(id).toBe('planned')
            expect(p).toBe(b)
            expect(f.list.map((q) => [q.changed, q.keyChanged])).toEqual([
                [false, false],
                [false, false],
                [false, false],
            ])
            expect(a!.parent).toBeNull()
            expect(b!.parent).toBe(a)
            expect(c!.parent).toBe(b)
        })
        recordPlan(
            f.view,
            plan([NONE, NONE, NONE], { leads: new Map([['planned', 1]]) }),
            { exiting: f.exiting },
            f.ports
        )
        expect(a!.geometry).toBe(measured)
        expect(a!.lastBox).toBe(measured.a)
        expect(b!.geometry).toBe(old)
        expect(b!.lastBox).toBe(f.view.scratch.rects[1])
        expect(a!.dependency).toEqual({ value: undefined })
        expect(b!.dependency?.value).toBe(dependency)
        expect(c!.dependency).toBeNull()
        expect(f.ports.history.setLead).toHaveBeenCalledTimes(1)
        expect(f.ports.history.lead).not.toHaveBeenCalled()
        expect(f.exiting).not.toHaveBeenCalled()
    })

    it('skips participants without an id, plan-named leads and exiting participants', () => {
        const f = fixture([1, 2, 3, 4])
        f.list[1]!.options = { layoutId: 'planned' }
        f.list[2]!.options = { layoutId: 'exiting' }
        f.list[3]!.options = { layoutId: 'other' }
        f.exiting.mockImplementation((p) => p === f.list[2])
        recordPlan(
            f.view,
            plan([], { leads: new Map([['planned', 1]]) }),
            { exiting: f.exiting },
            f.ports
        )
        expect(f.exiting.mock.calls).toEqual([[f.list[2]], [f.list[3]]])
        expect(f.ports.history.lead.mock.calls).toEqual([['other']])
        expect(f.log).toEqual([
            'set:planned:2',
            'sharedCount',
            'lead:other',
            'set:other:4',
        ])
    })

    it.each([
        ['missing', undefined, false, true],
        ['removed', 100, true, true],
        ['lower', 1, false, true],
        ['equal', 5, false, true],
        ['higher', 6, false, false],
    ] as const)('takes over only an eligible %s lead', (_name, order, removed, takes) => {
        const f = fixture([5])
        const p = f.list[0]!
        p.options = { layoutId: 'key' }
        const previous =
            order === undefined ? undefined : participant(f.doc, order)
        if (previous) {
            previous.removed = removed
            f.history.set('key', previous)
        }
        recordPlan(f.view, plan([]), { exiting: f.exiting }, f.ports)
        expect(f.history.get('key')).toBe(takes ? p : previous)
        expect(f.ports.history.setLead).toHaveBeenCalledTimes(takes ? 1 : 0)
    })

    it('re-reads sharedCount after named leads and the current lead after each write', () => {
        const f = fixture([1, 9, 4, 9])
        f.list[0]!.options = { layoutId: 'planned' }
        for (const p of f.list.slice(1)) p.options = { layoutId: 'key' }
        f.state.sharedCount = 0
        f.ports.history.setLead.mockImplementation((id, p) => {
            f.log.push(`set:${id}:${p.order}`)
            f.history.set(id, p)
            if (id === 'planned') f.state.sharedCount = 1
        })
        recordPlan(
            f.view,
            plan([], { leads: new Map([['planned', 0]]) }),
            { exiting: f.exiting },
            f.ports
        )
        expect(f.log).toEqual([
            'set:planned:1',
            'sharedCount',
            'lead:key',
            'set:key:9',
            'lead:key',
            'lead:key',
            'set:key:9',
        ])
        expect(f.history.get('key')).toBe(f.list[3])
    })

    it('emits every plan warning in order with exact subject, code and text', () => {
        const f = fixture([1, 2])
        f.list[0]!.motion = {
            mode: 'none',
            value: {
                kind: 'spring',
                duration: 0.7,
                delay: 0,
                bounce: 0.9,
                maxDuration: null,
            },
        }
        recordPlan(
            f.view,
            plan([], {
                warnings: [
                    { kind: 'duplicate-id', id: 'hero' },
                    { kind: 'spring-timeout', index: 0, settleMs: 11000 },
                    { kind: 'presence-opacity', index: 1 },
                    { kind: 'spring-timeout', index: 1, settleMs: null },
                ],
            }),
            { exiting: f.exiting },
            f.ports
        )
        expect(f.warning.mock.calls).toEqual([
            [
                'ANI_DEV_LAYOUT_DUPLICATE_ID',
                devKey(f.subject, 'hero'),
                'two live participants share layoutId "hero"; the newest leads and the other animates on its own.',
            ],
            [
                'ANI_DEV_LAYOUT_SPRING_TIMEOUT',
                f.list[0]!.element,
                "a spring would take longer than 10 s to settle (duration 0.7 s, bounce 0.9), so the node snaps 'unsupported'. Lower the bounce or the duration.",
            ],
            [
                'ANI_DEV_LAYOUT_PRESENCE_OPACITY',
                f.list[1]!.element,
                'presence animates opacity on a layoutId participant, so it hands off without a crossfade. Animate opacity on a child instead.',
            ],
            [
                'ANI_DEV_LAYOUT_SPRING_TIMEOUT',
                f.list[1]!.element,
                "a spring would take longer than 10 s to settle, so the node snaps 'unsupported'. Lower the bounce or the duration.",
            ],
        ])
        expect(f.warning.mock.calls[0]![1]).toBe(devKey(f.subject, 'hero'))
        expect(f.warning.mock.calls[1]![1]).toBe(f.list[0]!.element)
        expect(f.warning.mock.calls[2]![1]).toBe(f.list[1]!.element)
    })
})

describe('enforceMoverCap', () => {
    it('returns the same plan without holds and copies the live count after publishing', () => {
        const f = fixture([1, 2])
        f.list[0]!.hold = hold()
        const result = plan([KEEP, STATIC], { movers: 3 })
        expect(enforceMoverCap(f.topology, false, result, f.ports)).toBe(result)
        expect(f.ports.participants.values).not.toHaveBeenCalled()
        expect(f.ports.diagnostics.countMovers).toHaveBeenCalledExactlyOnceWith(
            3
        )
        expect(f.log.slice(0, 2)).toEqual(['count:3', 'movers'])
        expect(f.ports.stats.lastMovers).toBe(3)
    })

    it('counts live descendants rather than cached topology and leaves the exact cap intact', () => {
        const f = fixture([1, 2, 3, 4, 5, 6])
        const [owner, rider, unrelated, removed, detached, terminal] = f.list
        owner!.hold = hold()
        owner!.element.append(rider!.element, removed!.element)
        rider!.ride = owner!.hold
        removed!.removed = true
        detached!.element.remove()
        terminal!.hold = hold('invalidated')
        // A live descendant outside the sampled list has no plan index.
        const outside = participant(f.doc, 7)
        owner!.element.append(outside.element)
        f.live.push(outside)
        // The topology does not reflect the live containment.
        f.topology.parents[2] = 0
        const result = plan([NONE, NONE, TRACK, STATIC, NONE, NONE], {
            movers: 1,
        })
        f.state.maxNodes = 3
        expect(enforceMoverCap(f.topology, true, result, f.ports)).toBe(result)
        expect(f.ports.participants.values).toHaveBeenCalledTimes(1)
        expect(f.ports.diagnostics.countMovers).toHaveBeenCalledExactlyOnceWith(
            3
        )
        expect(f.ports.stats.lastMovers).toBe(3)
        expect(unrelated!.ride).toBeNull()
    })

    it('caps over the limit, retaining earlier snaps and listing each mover index only once', () => {
        const f = fixture([1, 2, 3, 4, 5, 6])
        f.list[0]!.hold = hold('released')
        f.list[0]!.element.append(f.list[1]!.element)
        f.list[1]!.hold = hold('cancelled')
        f.state.maxNodes = 4
        const prior = { index: 2, reason: 'unsupported' as const }
        const result = plan([TRACK, NONE, KEEP, FOLLOW, STATIC, NONE], {
            snapped: [prior],
            degraded: [{ index: 5, reason: 'handoff-scroll-active' }],
            movers: 3,
        })
        const actual = enforceMoverCap(f.topology, true, result, f.ports)
        expect(actual).not.toBe(result)
        expect(actual).toEqual({
            ...result,
            status: 'capped',
            actions: f.list.map(() => NONE),
            snapped: [
                prior,
                { index: 0, reason: 'capped' },
                { index: 3, reason: 'capped' },
                { index: 1, reason: 'capped' },
            ],
            degraded: [],
        })
        expect(actual.snapped[0]).toBe(prior)
        expect(result.status).toBe('run')
        expect(result.actions[0]).toBe(TRACK)
        expect(actual.leads).toBe(result.leads)
        expect(actual.handoffs).toBe(result.handoffs)
        expect(actual.warnings).toBe(result.warnings)
        // Base sums planner movers and the hold set; the snap list dedups
        // the overlapping synthetic track/hold at index 0.
        expect(f.ports.diagnostics.countMovers).toHaveBeenCalledExactlyOnceWith(
            5
        )
        expect(f.ports.stats.lastMovers).toBe(5)
        expect(f.warning).not.toHaveBeenCalled()
    })

    it('leaves an already capped result untouched while still counting holds', () => {
        const f = fixture([1])
        f.list[0]!.hold = hold()
        f.state.maxNodes = 1
        const result = plan([NONE], {
            status: 'capped',
            movers: 8,
            snapped: [{ index: 0, reason: 'capped' }],
        })
        expect(enforceMoverCap(f.topology, true, result, f.ports)).toBe(result)
        expect(f.ports.diagnostics.countMovers).toHaveBeenCalledExactlyOnceWith(
            9
        )
        expect(f.ports.stats.lastMovers).toBe(9)
        expect(f.warning).not.toHaveBeenCalled()
        expect(f.log).not.toContain('maxNodes')
    })

    it.each([
        [4, 5, true],
        [3, 5, false],
        [0, 0, false],
    ] as const)('headroom at %i of %i', (movers, maxNodes, warns) => {
        const f = fixture([1])
        f.state.maxNodes = maxNodes
        const result = plan([NONE], { movers })
        expect(enforceMoverCap(f.topology, false, result, f.ports)).toBe(result)
        expect(f.warning).toHaveBeenCalledTimes(warns ? 1 : 0)
        if (warns) {
            expect(f.warning).toHaveBeenCalledWith(
                'ANI_DEV_LAYOUT_MOVER_HEADROOM',
                f.subject,
                `a flush moved ${movers} visible participants, at least 80 % of maxNodes (${maxNodes}); past ${maxNodes} the whole change jumps instead of animating. Narrow the scope (one LayoutGroup per region) or raise maxNodes after measuring on your slowest device.`
            )
        }
        expect(f.ports.stats.lastMovers).toBe(movers)
    })

    it('reads maxNodes and the diagnostic tally live on both sides of the cap decision', () => {
        const f = fixture([1])
        f.list[0]!.hold = hold()
        f.state.maxNodes = 6
        const count = f.ports.diagnostics.countMovers.getMockImplementation()!
        f.ports.diagnostics.countMovers.mockImplementation((n) => {
            count(n + 2)
            f.state.maxNodes = 5
        })
        const result = plan([NONE], { movers: 1 })
        expect(enforceMoverCap(f.topology, true, result, f.ports)).toBe(result)
        expect(f.ports.diagnostics.countMovers).toHaveBeenCalledExactlyOnceWith(
            2
        )
        expect(f.ports.stats.lastMovers).toBe(4)
        expect(f.log).toEqual([
            'maxNodes',
            'count:4',
            'movers',
            'movers',
            'movers',
            'maxNodes',
            'movers',
            'maxNodes',
            'maxNodes',
        ])
        expect(f.warning).toHaveBeenCalledWith(
            'ANI_DEV_LAYOUT_MOVER_HEADROOM',
            f.subject,
            'a flush moved 4 visible participants, at least 80 % of maxNodes (5); past 5 the whole change jumps instead of animating. Narrow the scope (one LayoutGroup per region) or raise maxNodes after measuring on your slowest device.'
        )
    })
})
