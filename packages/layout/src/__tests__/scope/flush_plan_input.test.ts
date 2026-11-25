// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flatTree } from '../../dom'
import type { Box } from '../../geometry'
import { IDENTITY_MAP } from '../../geometry'
import type { Motion } from '../../motion'
import { linkPresence } from '../../presence_link'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../scope/constants'
import { PlanInput } from '../../scope/flush/read/plan_input'
import type {
    Drive,
    DriveHold,
    Geometry,
    Participant,
    Retained,
} from '../../scope/model'
import { INSTANT_LAW, type Track } from '../../solve'

afterEach(() => vi.unstubAllGlobals())

const box = (x = 0, y = 0, w = 100, h = 80): Box => ({ x, y, w, h })
const motion: Motion = {
    kind: 'spring',
    duration: 0.4,
    delay: 0.1,
    bounce: 0.2,
    maxDuration: null,
}
const track: Track = {
    b: [20, 10, 40, 20],
    a: [28, 10, 40, 20],
    seed: [0, 0, 0, 0],
    delay: 0.1,
    fx: 0.5,
    fy: 0.5,
    law: { ...INSTANT_LAW, duration: 1 },
    anchor: null,
    moving: true,
}
function drive(): Drive {
    return {
        kind: 'track',
        track,
        target: box(8),
        timeline: null,
        elapsed: 0.2,
        origin: null,
        fade: null,
        frozen: null,
        radiusBlend: null,
        lead: null,
        saved: new Map(),
        authored: IDENTITY_POSE,
        radius: null,
        mode: 'none',
        run: null,
        release: null,
        written: new Map(),
        inert: null,
    }
}
function geometry(a = box(), unsupported: string | null = null): Geometry {
    return {
        a,
        box: box(1, 2),
        ox: 25,
        oy: 60,
        fx: 0.25,
        fy: 0.75,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        authored: IDENTITY_POSE,
        matrix: IDENTITY_MATRIX,
        radius: null,
        radiusSource: null,
        unsupported,
    }
}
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
const hold = (state: DriveHold['state'] = 'held'): DriveHold =>
    ({ state }) as DriveHold

function fixture(n = 1) {
    const list = Array.from({ length: n }, (_, i) => participant(i + 11))
    const view: ConstructorParameters<typeof PlanInput>[1] &
        ConstructorParameters<typeof PlanInput>[0]['topology'] &
        ConstructorParameters<typeof PlanInput>[0]['scratch'] & {
            parents: number[]
            geometry: (Geometry | null)[]
            rects: Box[]
            beforeRects: (Box | null)[]
            hasChild: boolean[]
            subtreeDriven: boolean[]
            unmeasured: boolean[]
            lateRegisteredNow: boolean[]
            scrollActive: boolean[]
            velocity: Map<Participant, Box>
            focusChain: Set<Element>
        } = {
        list,
        parents: list.map(() => -1),
        index: new Map(list.map((p, i) => [p, i])),
        tree: flatTree(new Map()),
        geometry: list.map(() => null),
        rects: list.map(() => box()),
        beforeRects: list.map(() => box()),
        hasChild: list.map(() => false),
        subtreeDriven: list.map(() => false),
        unmeasured: list.map(() => false),
        lateRegisteredNow: list.map(() => false),
        scrollActive: list.map(() => false),
        why: list.map(() => 'old reason'),
        planned: list.map(() => null),
        reexpress: list.map(() => null),
        velocity: new Map(),
        reduced: 'none',
        focusChain: new Set(),
        skipsKeeps: false,
        anyHold: false,
    }
    const roots = { sharedCount: 0 }
    const config = {
        waapi: false,
        threshold: 0.5,
        motionOf: vi.fn(
            (_p: Participant, _reduced: 'none' | 'jump' | 'clamp') => motion
        ),
    }
    const leads = new Map<string, Participant>()
    const kept = new Map<string, Retained>()
    const history = {
        lead: vi.fn((id: string) => leads.get(id)),
        retained: vi.fn((id: string) => kept.get(id)),
    }
    const ports = { roots, config, history }
    const input = new PlanInput({ topology: view, scratch: view }, view, ports)
    const verdict: (string | null)[] = list.map(() => null)
    return {
        list,
        p: list[0]!,
        view,
        roots,
        config,
        leads,
        kept,
        history,
        ports,
        input,
        verdict,
    }
}
type Fixture = ReturnType<typeof fixture>

describe('PlanInput', () => {
    it('omits the unchanged top-level node, clearing its reason without allocating a plan node', () => {
        const f = fixture()
        expect(f.input.nodes(f.verdict)).toEqual([null])
        expect(f.view.why).toEqual([null])
        expect(f.p.planNode).toBeNull()
        expect(f.config.motionOf).not.toHaveBeenCalled()
        f.view.geometry[0] = geometry()
        expect(f.input.nodes(f.verdict)).toEqual([null])
    })

    const omissions: [string, (f: Fixture) => void][] = [
        [
            'shared ids',
            (f) => {
                f.roots.sharedCount = 1
            },
        ],
        [
            'drive',
            (f) => {
                f.p.drive = drive()
            },
        ],
        [
            'parent',
            (f) => {
                f.view.parents[0] = 0
            },
        ],
        [
            'child',
            (f) => {
                f.view.hasChild[0] = true
            },
        ],
        [
            'subtree drive',
            (f) => {
                f.view.subtreeDriven[0] = true
            },
        ],
        [
            'key change',
            (f) => {
                f.p.keyChanged = true
            },
        ],
        [
            'unmeasured',
            (f) => {
                f.view.unmeasured[0] = true
            },
        ],
        [
            'hold',
            (f) => {
                f.p.hold = hold()
            },
        ],
        [
            'scroll active',
            (f) => {
                f.view.scrollActive[0] = true
            },
        ],
        [
            'flush verdict',
            (f) => {
                f.verdict[0] = 'ancestor cause'
            },
        ],
        [
            'own geometry cause',
            (f) => {
                f.view.geometry[0] = geometry(box(), 'own cause')
            },
        ],
        [
            'missing B',
            (f) => {
                f.view.beforeRects[0] = null
            },
        ],
        [
            'x threshold',
            (f) => {
                f.view.beforeRects[0] = box(0.5)
            },
        ],
        [
            'y threshold',
            (f) => {
                f.view.beforeRects[0] = box(0, -0.5)
            },
        ],
        [
            'width threshold',
            (f) => {
                f.view.beforeRects[0] = box(0, 0, 100.5)
            },
        ],
        [
            'height threshold',
            (f) => {
                f.view.beforeRects[0] = box(0, 0, 100, 79.5)
            },
        ],
    ]
    it.each(omissions)('%s alone prevents omission', (_name, change) => {
        const f = fixture()
        change(f)
        const node = f.input.nodes(f.verdict)[0]
        expect(node).not.toBeNull()
        expect(node).toBe(f.p.planNode)
    })

    it('uses the live threshold at each call, with strict comparison on all four channels', () => {
        const f = fixture()
        f.view.beforeRects[0] = box(0.4, -0.4, 100.4, 79.6)
        expect(f.input.nodes(f.verdict)).toEqual([null])
        f.config.threshold = 0.3
        expect(f.input.nodes(f.verdict)[0]).not.toBeNull()
        f.config.threshold = 0.6
        expect(f.input.nodes(f.verdict)).toEqual([null])
    })

    it('reads the live threshold separately for each channel, in short-circuit order', () => {
        const f = fixture()
        f.view.beforeRects[0] = box(0.2, 0.2, 100.2, 80.2)
        const threshold = vi
            .fn()
            .mockReturnValueOnce(0.3)
            .mockReturnValueOnce(0.1)
        const input = new PlanInput(
            { topology: f.view, scratch: f.view },
            f.view,
            {
                ...f.ports,
                config: {
                    ...f.config,
                    get threshold() {
                        return threshold()
                    },
                },
            }
        )
        expect(input.nodes(f.verdict)[0]).not.toBeNull()
        expect(threshold).toHaveBeenCalledTimes(2)
    })

    it('uses current geometry and verdicts, keeping the same participant plan node', () => {
        const f = fixture()
        f.roots.sharedCount = 1
        const first = f.input.nodes(f.verdict)
        expect(first[0]).toEqual({
            parent: -1,
            order: 11,
            a: box(),
            fx: 0.5,
            fy: 0.5,
            before: box(),
            velocity: null,
            moving: false,
            track: null,
            trackTarget: null,
            planned: null,
            parentPlanned: null,
            presented: null,
            parentPresented: null,
            path: null,
            mode: true,
            anchor: null,
            motion,
            layoutId: null,
            crossfade: true,
            exiting: false,
            presenceOpacity: false,
            focusInside: false,
            unsupported: false,
            skip: false,
            optionsChanged: false,
            following: -1,
            measured: true,
            lateRegistered: false,
            scrollActive: false,
        })
        expect(f.view.why).toEqual([null])
        const next = geometry(box(2, 3, 80, 60))
        f.view.geometry[0] = next
        const second = f.input.nodes(['new verdict'])
        expect(second).not.toBe(first)
        expect(second[0]).toBe(first[0])
        expect(second[0]).toMatchObject({
            a: next.a,
            fx: 0.25,
            fy: 0.75,
            unsupported: true,
        })
        expect(f.view.why).toEqual(['new verdict'])
        expect(f.input.nodes([null])[0]?.unsupported).toBe(false)
        expect(f.view.why).toEqual([null])
    })

    it('classifies unsupported causes in own, flush, WAAPI nesting, easing, zero-size, scale order', () => {
        const f = fixture()
        f.config.waapi = true
        f.view.parents[0] = 0
        f.view.geometry[0] = geometry(box(0, 0, 0), 'own')
        f.view.beforeRects[0] = box(0, 0, 0)
        const supports = vi.fn(() => false)
        vi.stubGlobal('CSS', { supports })
        const reason = () => {
            expect(f.input.nodes(f.verdict)[0]?.unsupported).toBe(true)
            return f.view.why[0]
        }
        f.verdict[0] = 'flush'
        expect(reason()).toBe('own')
        f.view.geometry[0] = geometry(box(0, 0, 0))
        expect(reason()).toBe('flush')
        f.verdict[0] = null
        expect(reason()).toBe("a nested participant (the 'waapi' engine)")
        f.view.parents[0] = -1
        f.view.hasChild[0] = true
        expect(reason()).toBe("a nested participant (the 'waapi' engine)")
        expect(supports).not.toHaveBeenCalled()
        f.view.hasChild[0] = false
        f.roots.sharedCount = 1
        expect(reason()).toBe('no CSS linear() easing')
        expect(supports).toHaveBeenCalledWith(
            'animation-timing-function',
            'linear(0, 1)'
        )
        supports.mockReturnValue(true)
        expect(reason()).toBe('zero size')
        f.view.geometry[0] = geometry(box(0, 0, 100, 0))
        expect(reason()).toBe('zero size')
        f.view.geometry[0] = geometry()
        expect(reason()).toBe('a size change beyond 50×')
        f.view.beforeRects[0] = box(0, 0, 100, 0)
        expect(reason()).toBe('a size change beyond 50×')
        f.view.beforeRects[0] = box()
        supports.mockReturnValue(false)
        f.config.waapi = false
        expect(f.input.nodes(f.verdict)[0]?.unsupported).toBe(false)
        expect(f.view.why).toEqual([null])
    })

    it.each([
        ['width down', box(0, 0, 1.99, 80), box(0, 0, 2, 80)],
        ['width up', box(0, 0, 5001, 80), box(0, 0, 5000, 80)],
        ['height down', box(0, 0, 100, 1.59), box(0, 0, 100, 1.6)],
        ['height up', box(0, 0, 100, 4001), box(0, 0, 100, 4000)],
    ] as const)('50× scale boundary: %s', (_name, rejected, accepted) => {
        const f = fixture()
        f.view.beforeRects[0] = rejected
        expect(f.input.nodes(f.verdict)[0]?.unsupported).toBe(true)
        expect(f.view.why).toEqual(['a size change beyond 50×'])
        f.view.beforeRects[0] = accepted
        expect(f.input.nodes(f.verdict)[0]?.unsupported).toBe(false)
        expect(f.view.why).toEqual([null])
    })

    it('assembles every field with the flush values and live ports', () => {
        const f = fixture(2)
        const p = f.list[1]!
        const a = box(10, 12, 90, 70)
        const before = box(1, 2, 80, 60)
        const own = box(3),
            parent = box(4),
            presented = box(5),
            parentPresented = box(6)
        const rate = box(7, 8, 9, 10)
        const anchor = { x: 0.1, y: 0.7 }
        p.options = {
            layout: 'position',
            layoutId: 'shared',
            layoutAnchor: anchor,
            layoutCrossfade: false,
            layoutDependency: 1,
        }
        p.dependency = { value: 2 }
        const d = drive()
        p.drive = d
        d.mode = 'clamp'
        f.view.parents[1] = 0
        f.view.geometry[1] = geometry(a)
        f.view.beforeRects[1] = before
        f.view.planned[1] = { own, parent, presented, parentPresented }
        f.view.reexpress[1] = { dx: 4, dy: 5, exact: true, path: 'translate' }
        f.view.velocity.set(p, rate)
        f.view.focusChain.add(p.element)
        f.view.lateRegisteredNow[1] = true
        f.view.scrollActive[1] = true
        f.view.unmeasured[1] = true
        f.roots.sharedCount = 1
        const unlink = linkPresence(p.element, {
            exiting: true,
            opacity: true,
            hold: () => undefined,
        })
        try {
            const node = f.input.nodes(f.verdict)[1]!
            expect(node).toEqual({
                parent: 0,
                order: 12,
                a,
                fx: 0.25,
                fy: 0.75,
                before,
                velocity: rate,
                moving: true,
                track,
                trackTarget: d.target,
                planned: own,
                parentPlanned: parent,
                presented,
                parentPresented,
                path: 'translate',
                mode: 'position',
                anchor,
                motion,
                layoutId: 'shared',
                crossfade: false,
                exiting: true,
                presenceOpacity: true,
                focusInside: true,
                unsupported: false,
                skip: false,
                optionsChanged: true,
                following: -1,
                measured: false,
                lateRegistered: true,
                scrollActive: true,
            })
            expect(f.config.motionOf).toHaveBeenCalledWith(p, 'none')
            expect(node.a).toBe(a)
            expect(node.velocity).toBe(rate)
            expect(node.track).toBe(track)
            d.mode = 'none'
            p.dependency = { value: 1 }
            f.view.reexpress[1] = null
            f.view.unmeasured[1] = false
            f.view.lateRegisteredNow[1] = false
            f.view.scrollActive[1] = false
            expect(f.input.nodes(f.verdict)[1]).toBe(node)
            expect(node).toMatchObject({
                skip: true,
                optionsChanged: false,
                path: 'retarget',
                measured: true,
                lateRegistered: false,
                scrollActive: false,
            })
            p.keyChanged = true
            p.dependency = null
            p.changed = true
            expect(f.input.nodes(f.verdict)[1]).toMatchObject({
                layoutId: null,
                skip: true,
                optionsChanged: true,
            })
            p.keyChanged = false
            p.changed = false
            p.options = {}
            d.kind = 'follow'
            d.lead = f.p
            f.roots.sharedCount = 0
            const nextMotion: Motion = { ...motion, bounce: 0.5 } as Motion
            f.config.motionOf.mockReturnValue(nextMotion)
            expect(f.input.nodes(f.verdict)[1]).toEqual({
                parent: 0,
                order: 12,
                a,
                fx: 0.25,
                fy: 0.75,
                before,
                velocity: null,
                moving: false,
                track: null,
                trackTarget: null,
                planned: null,
                parentPlanned: null,
                presented: null,
                parentPresented: null,
                path: null,
                mode: true,
                anchor: null,
                motion: nextMotion,
                layoutId: null,
                crossfade: true,
                exiting: false,
                presenceOpacity: false,
                focusInside: true,
                unsupported: false,
                skip: false,
                optionsChanged: false,
                following: 0,
                measured: true,
                lateRegistered: false,
                scrollActive: false,
            })
            d.lead = participant(99)
            expect(f.input.nodes(f.verdict)[1]?.following).toBe(-1)
            d.lead = null
            expect(f.input.nodes(f.verdict)[1]?.following).toBe(-1)
        } finally {
            unlink()
        }
    })

    it('distinguishes moving, delay, own hold, ancestor hold, ended track and WAAPI velocity', () => {
        const f = fixture(3)
        const p = f.list[2]!
        p.parent = f.list[1]!
        p.parent.parent = f.p
        f.view.parents[2] = 1
        f.view.velocity.set(p, box(2, 3, 4, 5))
        const input = new PlanInput(
            { topology: f.view, scratch: f.view },
            { ...f.view, anyHold: true, skipsKeeps: true },
            f.ports
        )
        const read = () => input.nodes(f.verdict)[2]!
        p.drive = drive()
        f.view.reexpress[2] = { dx: 0, dy: 0, exact: true, path: 'unchanged' }
        expect(read()).toMatchObject({
            moving: true,
            velocity: box(2, 3, 4, 5),
            path: 'retarget',
            skip: false,
        })
        p.drive.elapsed = 0.05
        expect(read()).toMatchObject({ moving: true, velocity: null })
        p.drive.elapsed = 2
        expect(read()).toMatchObject({
            moving: false,
            velocity: null,
            path: null,
        })
        p.drive = null
        p.hold = hold()
        expect(read()).toMatchObject({ skip: true, velocity: null })
        p.hold = null
        f.p.hold = hold()
        expect(read()).toMatchObject({
            skip: true,
            moving: false,
            velocity: box(2, 3, 4, 5),
        })
        f.config.waapi = true
        expect(read().velocity).toBeNull()
        f.config.waapi = false
        f.p.hold = hold('invalidated')
        expect(read()).toMatchObject({ skip: false, velocity: null })
        f.p.hold = hold()
        const noHold = new PlanInput(
            { topology: f.view, scratch: f.view },
            f.view,
            f.ports
        )
        expect(noHold.nodes(f.verdict)[2]).toMatchObject({
            skip: false,
            velocity: null,
        })
        f.p.hold = null
        expect(read()).toMatchObject({ skip: false, velocity: null })
    })

    it('uses Object.is for dependencies and requires a previous dependency', () => {
        const f = fixture()
        f.roots.sharedCount = 1
        f.p.options = { layoutDependency: NaN }
        expect(f.input.nodes(f.verdict)[0]?.skip).toBe(false)
        f.p.dependency = { value: NaN }
        expect(f.input.nodes(f.verdict)[0]?.skip).toBe(true)
        f.p.options = { layoutDependency: -0 }
        f.p.dependency = { value: 0 }
        expect(f.input.nodes(f.verdict)[0]?.skip).toBe(false)
        f.p.options = {}
        f.p.dependency = { value: undefined }
        expect(f.input.nodes(f.verdict)[0]?.skip).toBe(false)
    })

    it('refills one id map, visits each id once, and falls back to retained when the lead leaves', () => {
        const f = fixture(3)
        f.roots.sharedCount = 3
        f.p.options = { layoutId: 'x' }
        f.list[1]!.options = { layoutId: 'x' }
        f.list[2]!.options = { layoutId: 'y' }
        f.leads.set('x', f.list[1]!)
        const retained: Retained = {
            box: box(30),
            velocity: box(1, 2, 3, 4),
            radius: null,
            scrolling: [],
            until: 30,
        }
        f.kept.set('x', retained)
        const map = f.input.ids()
        expect([...map]).toEqual([
            ['x', { lead: 1, retained: null, retainedVelocity: null }],
            ['y', { lead: null, retained: null, retainedVelocity: null }],
        ])
        expect(f.history.lead.mock.calls).toEqual([['x'], ['y']])
        expect(f.history.retained.mock.calls).toEqual([['y']])
        f.list[1]!.removed = true
        f.list[2]!.options = {}
        expect(f.input.ids()).toBe(map)
        expect([...map]).toEqual([
            [
                'x',
                {
                    lead: null,
                    retained: retained.box,
                    retainedVelocity: retained.velocity,
                },
            ],
        ])
        f.leads.set('x', participant(99))
        expect(f.input.ids().get('x')).toEqual({
            lead: null,
            retained: retained.box,
            retainedVelocity: retained.velocity,
        })
        f.roots.sharedCount = 0
        expect(f.input.ids()).toBe(map)
        expect(map.size).toBe(0)
    })

    it('walks each presence ancestor once, sharing positive and negative answers with nodes()', () => {
        const f = fixture(3)
        f.roots.sharedCount = 3
        const ancestor = document.createElement('div')
        ancestor.append(f.p.element, f.list[1]!.element)
        const phase = vi.fn(() => true)
        const absent = vi.fn(() => false)
        const unlink = linkPresence(ancestor, {
            get exiting() {
                return phase()
            },
            opacity: false,
            hold: () => undefined,
        })
        const unlinkAbsent = linkPresence(f.list[2]!.element, {
            get exiting() {
                return absent()
            },
            opacity: false,
            hold: () => undefined,
        })
        try {
            expect(f.input.exiting(f.p)).toBe(true)
            expect(f.input.exiting(f.list[2]!)).toBe(false)
            expect(
                f.input.nodes(f.verdict).map((node) => node?.exiting)
            ).toEqual([true, true, false])
            expect(f.input.exiting(f.list[1]!)).toBe(true)
            expect(f.input.exiting(f.list[2]!)).toBe(false)
            expect(phase).toHaveBeenCalledTimes(1)
            expect(absent).toHaveBeenCalledTimes(1)
        } finally {
            unlink()
            unlinkAbsent()
        }
    })
})
