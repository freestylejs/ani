// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { flatTree, OPACITY_PROPERTIES, RADIUS_PROPERTIES } from '../../dom'
import type { Action, PlanNode } from '../../plan'
import { linkPresence } from '../../presence_link'
import { ActionApplier } from '../../scope/flush/apply/applier'
import type { FlushReadState } from '../../scope/flush/pass'
import type {
    Drive,
    FrameNode,
    Geometry,
    Participant,
    Run,
    Timeline,
} from '../../scope/model'
import { INSTANT_LAW, type RadiusBlend, type Track } from '../../solve'
import {
    box,
    capture,
    drive,
    frameNode,
    geometry,
    heldParticipant,
    participant,
    track,
} from './flush_sample_fixtures'

type Ports = ConstructorParameters<typeof ActionApplier>[5]
const NONE: Action = { kind: 'none' }
const KEEP: Action = { kind: 'keep' }
const STATIC: Action = { kind: 'static' }
const TRACK = (t = track, fadeLead = false): Action => ({
    kind: 'track',
    track: t,
    fadeLead,
    handoffFrom: undefined,
})
const FOLLOW = (lead: number, start = true): Action => ({
    kind: 'follow',
    lead,
    start,
})
const radius = [2, 4, 6, 8, 10, 12, 14, 16]
const blend = { from: radius.map((n) => n + 10), to: radius }
const fade = (
    role: 'lead' | 'follower',
    elapsed = 0.2
): NonNullable<Drive['fade']> => ({
    role,
    from: 0.4,
    elapsed,
    origin: 17,
    law: track.law,
})

function timeline(): Timeline {
    return {
        ghost: {
            nodes: [],
            timelines: [],
            elapsed: [],
            origins: [],
            solved: null,
        },
        at: 0,
        ox: 50,
        oy: 20,
        deps: [],
        done: false,
    }
}

function run(id = 91): Run {
    return {
        id,
        nodes: new Set(),
        all: new Set(),
        snapped: [],
        resolve: vi.fn(),
        done: false,
        resolved: false,
        pending: null,
    }
}

function fixture(
    actions: Action[],
    list = actions.map((_, i) => participant(i))
) {
    const log: string[] = []
    const state = { waapi: false, threshold: 0.5, replace: false, time: 100 }
    const entry = {
        fresh: capture() as ReturnType<typeof capture> | null,
        topology: {
            list,
            parents: list.map((p) => (p.parent ? list.indexOf(p.parent) : -1)),
            index: new Map(list.map((p, i) => [p, i])),
            tree: flatTree(new Map()),
        },
        scratch: {
            geometry: list.map((_, i) =>
                geometry(box(i * 10))
            ) as (Geometry | null)[],
            unmeasured: list.map(() => false),
        },
    }
    const read = {
        reduced: 'none' as FlushReadState['reduced'],
        anchorFallback: true,
        reexpress: list.map(() => null) as FlushReadState['reexpress'],
        frozen: new Map<Participant, FrameNode>(),
        nodes: entry.scratch.geometry.map((g) => ({
            a: g!.a,
            exiting: false,
        })) as (Pick<PlanNode, 'a' | 'exiting'> | null)[],
    }
    const samples = {
        radiusBlendFrom: new Map<number, Pick<RadiusBlend, 'from' | 'to'>>(),
        fadeFrom: new Map<number, { lead: number; follower: number }>(),
        timelines: new Map<number, Timeline>(),
        replanned: list.map(() => false),
        focusSettled: new Set<Participant>(),
    }
    const started = run()
    const touches: { p: Participant; member: boolean; all: boolean }[] = []
    const frame = {
        release: vi.fn((p: Participant) => {
            log.push('frame-release:' + p.order)
            expect(p.hold).not.toBeNull()
        }),
    }
    const ports = {
        config: {
            get threshold() {
                log.push('threshold')
                return state.threshold
            },
            get waapi() {
                log.push('waapi')
                return state.waapi
            },
            clock: {
                now: vi.fn(() => {
                    log.push('now')
                    return ++state.time
                }),
            },
        },
        runs: {
            touch: vi.fn((p: Participant) => {
                log.push('touch:' + p.order)
                touches.push({
                    p,
                    member: started.nodes.has(p),
                    all: started.all.has(p),
                })
            }),
            interrupt: vi.fn((old: Run) => {
                log.push('interrupt:' + old.id)
                expect([...old.nodes].every((p) => p.drive?.run === old)).toBe(
                    true
                )
                old.nodes.clear()
            }),
        },
        settling: {
            invalidateHold: vi.fn((p: Participant) => {
                log.push('invalidate:' + p.order)
                p.hold!.state = 'invalidated'
                frame.release(p)
                p.hold = null
            }),
            settle: vi.fn((p: Participant) => {
                log.push('settle:' + p.order)
                p.drive = null
            }),
            finishRunNode: vi.fn((p: Participant) => {
                log.push('finish:' + p.order)
                expect(p.drive?.run).not.toBeNull()
                p.drive?.run?.nodes.delete(p)
            }),
        },
        frame,
        fades: {
            endFade: vi.fn((p: Participant) => {
                log.push('end-fade:' + p.order)
                const d = p.drive!
                if (d.fade?.role === 'lead') d.fade = null
                else if (d.fade) d.fade.finished = true
            }),
            restoreOpacity: vi.fn((_element: HTMLElement, _d: Drive) => {
                log.push('restore-opacity')
            }),
        },
        writes: {
            writeValue: vi.fn(
                (
                    _element: HTMLElement,
                    d: Drive,
                    property: string,
                    value: string
                ) => {
                    log.push('write:' + property)
                    d.written.set(property, value)
                }
            ),
            releaseInert: vi.fn((_element: HTMLElement, d: Drive) => {
                log.push('release-inert')
                d.inert = null
            }),
            ownInert: vi.fn((p: Participant, _d: Drive) => {
                log.push('own-inert:' + p.order)
            }),
            assertInert: vi.fn((_element: HTMLElement, _d: Drive) => {
                log.push('assert-inert')
            }),
        },
        native: {
            get: vi.fn<Ports['native']['get']>(() => {
                log.push('native-get')
                return undefined
            }),
            adopt: vi.fn(
                (_p: Participant, _animation: Animation, _track: Track) => {
                    log.push('native-adopt')
                }
            ),
        },
        starter: {
            ensure: vi.fn<Ports['starter']['ensure']>(
                (p, kind, _g, _properties, mode) => {
                    log.push('ensure:' + p.order + ':' + kind)
                    const d = state.replace ? drive() : (p.drive ?? drive())
                    d.kind = kind
                    d.mode = mode
                    p.drive = d
                    return d
                }
            ),
        },
    } satisfies Ports
    const create = (current: Run | null = started) =>
        new ActionApplier(entry, read, { actions }, samples, current, ports)
    const apply = (current: Run | null = started) => {
        const applier = create(current)
        applier.releaseFollowers()
        applier.apply()
        return applier
    }
    return {
        list,
        entry,
        read,
        samples,
        state,
        started,
        touches,
        ports,
        log,
        create,
        apply,
    }
}

describe('ActionApplier preliminary release and guards (A11/A12)', () => {
    it.each([
        'held',
        'released',
        'cancelled',
    ] as const)('invalidates a %s follower before any normal action, then releases its frame hold', (state) => {
        const { p, hold } = heldParticipant(1)
        hold.state = state
        const f = fixture([TRACK(), FOLLOW(0)], [participant(0), p])
        const applier = f.create()
        applier.releaseFollowers()
        expect(f.log).toEqual(['invalidate:1', 'frame-release:1'])
        expect(hold.state).toBe('invalidated')
        applier.apply()
        expect(f.log.slice(0, 3)).toEqual([
            'invalidate:1',
            'frame-release:1',
            'touch:0',
        ])
        expect(p.drive?.kind).toBe('follow')
    })

    it('skips non-starts, non-followers and followers without a live hold', () => {
        const live = heldParticipant(0)
        const continuing = heldParticipant(1)
        const terminal = heldParticipant(2)
        terminal.hold.state = 'invalidated'
        const f = fixture(
            [TRACK(), FOLLOW(0, false), FOLLOW(0), FOLLOW(0)],
            [live.p, continuing.p, terminal.p, participant(3)]
        )
        f.create().releaseFollowers()
        expect(f.log).toEqual([])
        expect(live.p.hold).toBe(live.hold)
        expect(continuing.p.hold).toBe(continuing.hold)
    })

    it('skips quiescent and focus-settled nodes; touches holds/riders and only actionable or driven ordinary nodes', () => {
        const held = heldParticipant(2)
        const riding = participant(3)
        riding.ride = held.hold
        riding.drive = drive()
        const list = [
            participant(0),
            participant(1),
            held.p,
            riding,
            participant(4),
            participant(5),
            participant(6),
        ]
        list[4]!.drive = drive()
        list[5]!.drive = drive()
        const f = fixture(
            [NONE, NONE, TRACK(), TRACK(), TRACK(), NONE, STATIC],
            list
        )
        f.read.nodes[0] = null
        f.samples.focusSettled.add(list[4]!)
        f.apply()
        expect(f.touches.map((t) => t.p.order)).toEqual([2, 3, 5, 6])
        expect(f.ports.settling.settle.mock.calls).toEqual([[list[5]]])
        expect(f.ports.starter.ensure.mock.calls.map((c) => c[0])).toEqual([
            list[6],
        ])
        expect(held.p.drive?.kind).toBe('static')
        expect(riding.drive?.track).toBe(track)
        expect(list[4]!.drive?.track).toBe(track)
    })
})

describe('ActionApplier none and jump radius (A10/A12)', () => {
    it('ends a lead fade before settling, without writing follower radii', () => {
        const f = fixture([NONE])
        const p = f.list[0]!
        p.drive = { ...drive(), fade: fade('lead') }
        f.read.reduced = 'jump'
        f.apply()
        expect(f.log).toEqual(['touch:0', 'end-fade:0', 'settle:0'])
        expect(p.drive).toBeNull()
    })

    it.each([
        true,
        false,
    ])('holds an exiting jumping follower and uses blend endpoint (%s) or lead geometry', (useBlend) => {
        const f = fixture([NONE, NONE])
        const [lead, p] = f.list as [Participant, Participant]
        p.options = { radius: true }
        const target = useBlend ? radius : radius.map((n) => n * 2)
        p.drive = {
            ...drive(),
            kind: 'follow',
            lead,
            fade: fade('follower'),
            radiusBlend: useBlend ? blend : null,
        }
        f.read.reduced = 'jump'
        f.read.nodes[1] = { a: box(), exiting: true }
        f.entry.scratch.geometry[0] = geometry(
            box(),
            radius.map((n) => n * 2)
        )
        f.entry.scratch.geometry[1] = geometry(box(0, 0, 100, 40), radius)
        f.entry.fresh!.rects.set(p, box(0, 0, 50, 80))
        f.apply()
        expect(p.drive?.kind).toBe('held')
        expect(p.drive?.fade?.finished).toBe(true)
        expect([...p.drive!.written]).toEqual(
            RADIUS_PROPERTIES.map((prop, i) => [
                prop,
                `${target[i * 2]! * 2}px ${target[i * 2 + 1]! / 2}px`,
            ])
        )
        expect(f.log).toEqual([
            'touch:1',
            'end-fade:1',
            ...RADIUS_PROPERTIES.map((prop) => 'write:' + prop),
        ])
    })

    it.each([
        'target',
        'ownership',
        'geometry-radius',
        'presented',
        'geometry',
    ] as const)('does not write jump radius without %s', (missing) => {
        const f = fixture([NONE])
        const p = f.list[0]!
        p.options = { radius: missing !== 'ownership' }
        p.drive = {
            ...drive(),
            kind: 'follow',
            fade: fade('follower'),
            radiusBlend: missing === 'target' ? null : blend,
        }
        f.read.reduced = 'jump'
        f.read.nodes[0] = { a: box(), exiting: true }
        f.entry.scratch.geometry[0] =
            missing === 'geometry'
                ? null
                : geometry(box(), missing === 'geometry-radius' ? null : radius)
        if (missing !== 'presented') f.entry.fresh!.rects.set(p, box())
        f.apply()
        expect(p.drive.kind).toBe('held')
        expect(f.ports.writes.writeValue).not.toHaveBeenCalled()
    })

    it('uses a multiplier of one on either zero presented axis', () => {
        const f = fixture([NONE])
        const p = f.list[0]!
        p.options = { radius: true }
        p.drive = {
            ...drive(),
            kind: 'follow',
            fade: fade('follower'),
            radiusBlend: blend,
        }
        f.read.reduced = 'jump'
        f.read.nodes[0] = { a: box(), exiting: true }
        f.entry.scratch.geometry[0] = geometry(box(), radius)
        f.entry.fresh!.rects.set(p, box(0, 0, 0, 0))
        f.apply()
        expect([...p.drive.written.values()]).toEqual([
            '2px 4px',
            '6px 8px',
            '10px 12px',
            '14px 16px',
        ])
    })

    it.each([
        true,
        false,
    ])('keeps an already held follower only while exiting (%s)', (exiting) => {
        const f = fixture([NONE])
        const p = f.list[0]!
        p.drive = { ...drive(), kind: 'held' }
        f.read.nodes[0] = { a: box(), exiting }
        f.apply()
        expect(p.drive !== null).toBe(exiting)
        expect(f.log).toEqual(exiting ? ['touch:0'] : ['touch:0', 'settle:0'])
    })
})

describe('ActionApplier keep (A12)', () => {
    it.each([
        'drive',
        'track',
        'target',
        'geometry',
    ] as const)('does not re-express without %s', (missing) => {
        const f = fixture([KEEP])
        const p = f.list[0]!
        p.drive = missing === 'drive' ? null : drive()
        if (missing === 'track') p.drive!.track = null
        if (missing === 'target') p.drive!.target = null
        if (missing === 'geometry') f.entry.scratch.geometry[0] = null
        const old = p.drive
        f.apply()
        expect(p.drive).toBe(old)
        expect(f.log).toEqual(['touch:0'])
    })

    it('continues its pose timeline even with a replanned ancestor if the old target does not land at A', () => {
        const f = fixture([KEEP])
        const p = f.list[0]!
        const old = timeline()
        p.drive = { ...drive(), timeline: old }
        f.entry.scratch.geometry[0] = geometry(box(20))
        f.samples.replanned[0] = true
        const applier = f.apply()
        expect(p.drive.timeline).toBe(old)
        expect(p.drive.target).toBe(f.entry.scratch.geometry[0]!.a)
        expect(applier.visualKeeps.size).toBe(0)
        expect(f.ports.native.get).not.toHaveBeenCalled()
    })

    /** The drive of a node whose track lands on `box()`. */
    const landing = (prior: boolean) => ({
        ...drive(),
        track: {
            ...track,
            a: [50, 20, 100, 40],
            b: [70, 20, 100, 40],
        } as Track,
        timeline: prior ? timeline() : null,
    })

    it.each([
        true,
        false,
    ])('H18-B records visual keep for a prior timeline (%s) or without one', (prior) => {
        const f = fixture([KEEP])
        const p = f.list[0]!
        f.entry.topology.parents[0] = 0
        const d = landing(prior)
        const was = d.track
        p.drive = d
        f.samples.replanned[0] = true
        const applier = f.apply()
        expect([...applier.visualKeeps]).toEqual([0])
        expect(d.timeline).toBeNull()
        expect(d.target).toBe(f.entry.scratch.geometry[0]!.a)
        expect(d.track).toEqual(was)
        expect(f.ports.native.get).toHaveBeenCalledWith(p)
    })

    it.each([
        true,
        false,
    ])('H18-B carries the visual track through a scroll only from a capture (timeline %s)', (prior) => {
        for (const from of ['capture', 'astray', 'uncaptured'] as const) {
            const f = fixture([KEEP])
            const p = f.list[0]!
            f.entry.topology.parents[0] = 0
            const d = landing(prior)
            const was = { track: d.track, timeline: d.timeline }
            p.drive = d
            f.samples.replanned[0] = true
            f.entry.scratch.geometry[0] = geometry(box(0, -30))
            if (from !== 'uncaptured') f.entry.fresh!.rects.set(p, box())
            if (from === 'astray')
                f.read.reexpress[0] = {
                    dx: 0,
                    dy: -30,
                    exact: false,
                    path: 'unchanged',
                    astray: true,
                }
            const applier = f.apply()
            if (from === 'capture') {
                expect([...applier.visualKeeps]).toEqual([0])
                expect(d.timeline).toBeNull()
                expect(d.target).toEqual(box(0, -30))
                expect(d.track).toMatchObject({
                    a: [50, -10, 100, 40],
                    b: [70, -10, 100, 40],
                })
            } else {
                expect([...applier.visualKeeps]).toEqual([])
                expect(d.track).toBe(was.track)
                expect(d.timeline).toBe(was.timeline)
            }
        }
    })

    it('rebases a top-level track and adopts the same playing animation on the new track', () => {
        const f = fixture([KEEP])
        const p = f.list[0]!
        p.drive = drive()
        const old = geometry(box())
        f.read.frozen.set(p, frameNode(p, -1, old))
        const next = geometry(box(10, 20, 200, 80))
        f.entry.scratch.geometry[0] = next
        const animation = {} as Animation
        f.ports.native.get.mockReturnValue({ animation })
        f.apply()
        expect(p.drive.track).not.toBe(track)
        expect(p.drive.track?.a).toEqual([60, 40, 200, 80])
        expect(p.drive.track?.b).toEqual([80, 40, 200, 80])
        expect(p.drive.target).toBe(next.a)
        expect(f.ports.native.adopt).toHaveBeenCalledWith(
            p,
            animation,
            p.drive.track
        )
    })

    it('translates exact kept geometry by delta, without adopting a missing animation', () => {
        const f = fixture([KEEP])
        const p = f.list[0]!
        p.drive = drive()
        f.entry.topology.parents[0] = 0
        f.read.reexpress[0] = { dx: 7, dy: -9, exact: true, path: 'translate' }
        f.apply()
        expect(p.drive.track?.a).toEqual([7, -9, 100, 40])
        expect(p.drive.track?.b).toEqual([27, -9, 100, 40])
        expect(p.drive.target).toEqual(box(7, -9))
        expect(f.ports.native.get).toHaveBeenCalledWith(p)
        expect(f.ports.native.adopt).not.toHaveBeenCalled()
    })

    it.each([
        true,
        false,
    ])('uses a sampled ghost timeline (%s), not translation for an unmeasured keep', (supplied) => {
        const f = fixture([KEEP])
        const p = f.list[0]!
        p.drive = drive()
        f.entry.topology.parents[0] = 0
        f.entry.scratch.unmeasured[0] = true
        f.entry.scratch.geometry[0] = geometry(box(21, 15))
        f.read.reexpress[0] = { dx: 7, dy: -9, exact: true, path: 'translate' }
        const ghost = timeline()
        if (supplied) f.samples.timelines.set(0, ghost)
        f.apply()
        expect(p.drive.track).toBe(track)
        expect(p.drive.timeline).toBe(supplied ? ghost : null)
        expect(p.drive.target).toEqual(supplied ? box(21, 15) : box())
        expect(f.ports.native.get).toHaveBeenCalledTimes(supplied ? 1 : 0)
    })
})

describe('ActionApplier static (A12)', () => {
    it.each([
        ['held', null, true],
        ['held', null, false],
        ['follow', null, true],
        ['follow', null, false],
        ['follow', { ...fade('follower'), finished: true }, true],
        ['follow', { ...fade('follower'), finished: true }, false],
    ] as const)('held/finished %s follower follows exit policy (fade=%j, exiting=%s)', (kind, previousFade, exiting) => {
        const f = fixture([STATIC])
        const p = f.list[0]!
        const d = { ...drive(), kind, fade: previousFade }
        p.drive = d
        f.read.nodes[0] = { a: box(), exiting }
        f.apply()
        expect(p.drive).toBe(exiting ? d : null)
        expect(f.log).toEqual(exiting ? ['touch:0'] : ['touch:0', 'settle:0'])
    })

    it('finishes prior membership before starting static and clears only the track fields', () => {
        const f = fixture([STATIC])
        const p = f.list[0]!
        const previous = run(6)
        previous.nodes.add(p)
        const d = {
            ...drive(),
            run: previous,
            timeline: timeline(),
            radiusBlend: blend,
            origin: 12,
            fade: fade('lead'),
        }
        p.drive = d
        f.apply()
        expect(f.log).toEqual([
            'touch:0',
            'finish:0',
            'waapi',
            'ensure:0:static',
        ])
        expect(previous.nodes.size).toBe(0)
        expect(p.drive).toBe(d)
        expect(d).toMatchObject({
            kind: 'static',
            track: null,
            timeline: null,
            target: null,
            radiusBlend: null,
            run: null,
            origin: 12,
            elapsed: 0.2,
            fade: fade('lead'),
        })
    })
})

describe('ActionApplier track (A12)', () => {
    it.each([
        true,
        false,
    ])('interrupts the old run before ensure and restores a reversing follower (fadeLead=%s)', (fadeLead) => {
        const next = { ...track, delay: 0.3 }
        const f = fixture([TRACK(next, fadeLead)])
        const p = f.list[0]!
        const previous = run(6)
        previous.nodes.add(p)
        const d = {
            ...drive(),
            kind: 'follow' as const,
            run: previous,
            origin: 73,
            fade: fade('follower'),
            timeline: timeline(),
            release: vi.fn(() => {
                f.log.push('release')
                expect(p.drive?.track).toBe(track)
                expect(p.drive?.origin).toBe(73)
                expect(p.drive?.run).toBeNull()
            }),
        }
        p.drive = d
        f.samples.radiusBlendFrom.set(0, blend)
        f.samples.fadeFrom.set(0, { lead: 0.35, follower: 0.65 })
        f.read.reduced = 'clamp'
        f.apply()
        expect(f.log).toEqual([
            'touch:0',
            'interrupt:6',
            'waapi',
            'ensure:0:track',
            ...(fadeLead ? [] : ['restore-opacity']),
            'release-inert',
            'release',
            'touch:0',
        ])
        expect(f.ports.starter.ensure).toHaveBeenCalledWith(
            p,
            'track',
            f.entry.scratch.geometry[0],
            fadeLead ? OPACITY_PROPERTIES : [],
            'clamp',
            true
        )
        expect(previous.nodes.size).toBe(0)
        expect(d).toMatchObject({
            track: next,
            target: f.read.nodes[0]!.a,
            timeline: null,
            origin: 73,
            elapsed: 0,
            mode: 'clamp',
            lead: null,
            radiusBlend: blend,
            run: f.started,
            release: null,
        })
        expect(d.fade).toEqual(
            fadeLead
                ? {
                      role: 'lead',
                      from: 0.35,
                      elapsed: -0.3,
                      origin: 73,
                      law: next.law,
                  }
                : null
        )
        expect([...f.started.nodes]).toEqual([p])
        expect([...f.started.all]).toEqual([p])
        expect(f.touches).toEqual([
            { p, member: false, all: false },
            { p, member: true, all: true },
        ])
        expect(f.ports.config.clock.now).not.toHaveBeenCalled()
    })

    it.each([
        [true, true, 73, 0],
        [true, false, null, 0],
        [false, true, 101, 1],
        [false, false, 101, 1],
    ] as const)('uses the old drive origin if moving (%s) with an old drive (%s), else the base clock policy', (moving, hasOld, origin, clockCalls) => {
        const f = fixture([TRACK({ ...track, moving })])
        const p = f.list[0]!
        if (hasOld) p.drive = { ...drive(), origin: 73 }
        f.state.replace = true
        f.state.waapi = true
        f.apply()
        expect(p.drive?.origin).toBe(origin)
        expect(f.ports.config.clock.now).toHaveBeenCalledTimes(clockCalls)
        expect(f.ports.starter.ensure).toHaveBeenCalledWith(
            p,
            'track',
            f.entry.scratch.geometry[0],
            [],
            'none',
            false
        )
    })

    it.each([
        ['lead', 0.2, false, true],
        ['lead', 1, false, false],
        ['follower', 0.2, false, false],
        ['lead', 0.2, true, false],
    ] as const)('keeps only a running lead fade with no new fade (role=%s, elapsed=%s, new=%s)', (role, elapsed, fadeLead, kept) => {
        const f = fixture([TRACK(track, fadeLead)])
        const p = f.list[0]!
        const previous = fade(role, elapsed)
        p.drive = { ...drive(), fade: previous }
        f.read.anchorFallback = false
        f.apply()
        expect(p.drive.fade === previous).toBe(kept)
        expect(p.drive.fade).toEqual(
            kept
                ? previous
                : fadeLead
                  ? {
                        role: 'lead',
                        from: 0,
                        elapsed: -0,
                        origin: null,
                        law: track.law,
                    }
                  : null
        )
        expect(f.log).not.toContain('waapi')
    })

    it('does not invent run membership when no run was passed', () => {
        const f = fixture([TRACK()])
        f.apply(null)
        expect(f.list[0]!.drive?.run).toBeNull()
        expect(f.started.all.size).toBe(0)
        expect(f.touches).toHaveLength(2)
    })
})

describe('ActionApplier follow (A12)', () => {
    it.each([
        true,
        false,
    ])('continues a follower, updates a sampled blend if supplied (%s) and owns then asserts inert', (supplied) => {
        const f = fixture([NONE, FOLLOW(0, false)])
        const p = f.list[1]!
        const prior = { from: [11], to: [12] }
        p.drive = { ...drive(), kind: 'follow', radiusBlend: prior }
        if (supplied) f.samples.radiusBlendFrom.set(0, blend)
        f.apply()
        expect(p.drive.radiusBlend).toBe(supplied ? blend : prior)
        expect(f.log).toEqual(['touch:1', 'own-inert:1', 'assert-inert'])
    })

    it('touches but does not recreate a missing continuing follower', () => {
        const f = fixture([NONE, FOLLOW(0, false)])
        f.samples.radiusBlendFrom.set(0, blend)
        f.apply()
        expect(f.log).toEqual(['touch:1'])
        expect(f.list[1]!.drive).toBeNull()
    })

    it('jump interrupts the old run, writes the held endpoint, owns inert, then releases and clears presence', () => {
        const f = fixture([NONE, FOLLOW(0)])
        const p = f.list[1]!
        p.options = { radius: true }
        const old = run(6)
        old.nodes.add(p)
        const release = vi.fn(() => f.log.push('release'))
        p.drive = {
            ...drive(),
            run: old,
            release,
            fade: fade('lead'),
            radiusBlend: blend,
            timeline: timeline(),
            lead: f.list[0]!,
        }
        f.read.reduced = 'jump'
        f.entry.scratch.geometry[0] = geometry(box(), radius)
        f.entry.scratch.geometry[1] = geometry(box(), radius)
        f.entry.fresh!.rects.set(p, box())
        f.apply()
        expect(f.log).toEqual([
            'touch:1',
            'interrupt:6',
            'waapi',
            'ensure:1:held',
            'write:opacity',
            ...RADIUS_PROPERTIES.map((prop) => 'write:' + prop),
            'own-inert:1',
            'release',
        ])
        expect(p.drive).toMatchObject({
            kind: 'held',
            track: null,
            timeline: null,
            target: null,
            elapsed: 0,
            origin: null,
            lead: null,
            radiusBlend: null,
            fade: null,
            release: null,
            run: null,
        })
        expect(p.drive.written.get('opacity')).toBe('0')
        expect([...p.drive.written.values()].slice(1)).toEqual([
            '2px 4px',
            '6px 8px',
            '10px 12px',
            '14px 16px',
        ])
        expect(release).toHaveBeenCalledOnce()
        expect(f.ports.config.clock.now).not.toHaveBeenCalled()
    })

    it.each([
        ['no-track', false, false, 101, 102],
        ['moving-old', true, true, 73, 101],
        ['moving-new', true, false, null, 101],
        ['rest-old', false, true, 101, 102],
        ['rest-new', false, false, 101, 102],
    ] as const)('reads the lead before starting the follower (%s)', (scenario, moving, hasOld, origin, driveOrigin) => {
        const leadTrack = { ...track, moving, delay: 0.4 }
        const f = fixture([
            scenario === 'no-track' ? NONE : TRACK(leadTrack),
            FOLLOW(0),
        ])
        const [lead, p] = f.list as [Participant, Participant]
        if (hasOld) lead.drive = { ...drive(), origin: 73 }
        f.samples.focusSettled.add(lead)
        f.samples.radiusBlendFrom.set(0, blend)
        f.samples.fadeFrom.set(0, { lead: 0.2, follower: 0.8 })
        f.apply()
        expect(p.drive).toMatchObject({
            kind: 'follow',
            track: null,
            timeline: null,
            target: null,
            elapsed: 0,
            origin: driveOrigin,
            lead,
            radiusBlend: blend,
            release: null,
        })
        const t = scenario === 'no-track' ? null : leadTrack
        expect(p.drive?.fade).toEqual({
            role: 'follower',
            from: 0.8,
            elapsed: -(t?.delay ?? 0),
            origin,
            law: t?.law ?? INSTANT_LAW,
        })
        const now = origin === 101 ? ['now'] : []
        expect(f.log).toEqual([
            'touch:1',
            ...now,
            'waapi',
            'ensure:1:follow',
            'now',
            'own-inert:1',
        ])
    })

    it('uses the already-started lead track origin, holds exiting presence after setting fade, owns inert last', async () => {
        const next = { ...track, moving: false, delay: 0.4 }
        const f = fixture([TRACK(next, true), FOLLOW(0)])
        const [lead, p] = f.list as [Participant, Participant]
        const held: Promise<void>[] = []
        const unlink = linkPresence(p.element, {
            exiting: true,
            opacity: false,
            hold(until) {
                f.log.push('presence-hold')
                expect(p.drive?.fade).toEqual({
                    role: 'follower',
                    from: 1,
                    elapsed: -0.4,
                    origin: 101,
                    law: next.law,
                })
                expect(p.drive?.release).toBeNull()
                held.push(until)
            },
        })
        try {
            f.apply()
            expect(lead.drive?.origin).toBe(101)
            expect(p.drive?.origin).toBe(102)
            expect(f.ports.config.clock.now).toHaveBeenCalledTimes(2)
            expect(f.log).toEqual([
                'touch:0',
                'waapi',
                'ensure:0:track',
                'now',
                'touch:0',
                'touch:1',
                'waapi',
                'ensure:1:follow',
                'now',
                'presence-hold',
                'own-inert:1',
            ])
            expect(held).toHaveLength(1)
            p.drive?.release?.()
            await held[0]
        } finally {
            unlink()
        }
    })
})

it('A12 preserves the drive captured before guards when touch replaces it', () => {
    const f = fixture([TRACK({ ...track, moving: true })])
    const p = f.list[0]!
    const old = { ...drive(), origin: 73 }
    const replacement = { ...drive(), origin: 29 }
    p.drive = old
    f.state.replace = true
    f.ports.runs.touch.mockImplementationOnce(() => {
        expect(p.drive).toBe(old)
        p.drive = replacement
    })
    f.apply()
    expect(p.drive).not.toBe(old)
    expect(p.drive).not.toBe(replacement)
    expect(p.drive?.origin).toBe(73)
    expect(replacement.origin).toBe(29)
    expect(f.ports.config.clock.now).not.toHaveBeenCalled()
})
