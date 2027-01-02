// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as feature from '../../feature'
import type { Box } from '../../geometry'
import { resolveMotion } from '../../motion'
import { ResidualPlanner } from '../../scope/drive/residual'
import { sampleDisplacements } from '../../scope/flush/apply/holds'
import { updateRiders } from '../../scope/flush/apply/riders'
import type { Drive, Participant, Run } from '../../scope/model'
import type { BoxVelocity } from '../../solve'
import {
    box,
    capture,
    drive,
    engine,
    geometry,
    heldParticipant,
    participant,
} from './flush_sample_fixtures'

type Reduced = 'none' | 'clamp' | 'jump'
const zero: BoxVelocity = { x: 0, y: 0, w: 0, h: 0 }
const velocity: BoxVelocity = { x: 7, y: -3, w: 10, h: 8 }
const h = { x: 30, y: 20 }
const dh = { x: 12, y: 1 }

function rider(parent: Participant, order = 1) {
    const p = participant(order)
    p.geometry = geometry()
    p.parent = parent
    return p
}

function fixture(list: Participant[]) {
    const log: string[] = []
    const state = { reduced: 'none' as Reduced, threshold: 0.5, waapi: false }
    const entry = {
        fresh: capture() as ReturnType<typeof capture> | null,
        topology: { list, index: new Map(list.map((p, i) => [p, i])) },
        scratch: { geometry: list.map((p) => p.geometry) },
    }
    const read = {
        anyHold: true,
        anyRide: false,
        reduced: 'none' as Reduced,
        engine: engine(),
        velocity: new Map<Participant, BoxVelocity>(),
        nodes: list.map(() => ({
            presented: null as Box | null,
            optionsChanged: false,
        })),
    }
    const config = {
        get reducedMode() {
            log.push('reduced:' + state.reduced)
            return state.reduced
        },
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
                return 42
            }),
        },
    }
    const settling = {
        settle: vi.fn((p: Participant) => {
            log.push('settle:' + p.order)
            expect(p.ride).toBeNull()
            p.drive = null
        }),
    }
    const driveStarter = {
        ensure: vi.fn<Parameters<typeof updateRiders>[3]['starter']['ensure']>(
            (p, kind, g, _properties, mode) => {
                log.push('ensure:' + p.order)
                expect(p.ride).toBeNull()
                const d: Drive = {
                    ...drive(),
                    kind,
                    track: null,
                    target: g.a,
                    mode,
                }
                p.drive = d
                return d
            }
        ),
    }
    const residualPlanner = {
        plan: vi.fn<
            Parameters<typeof updateRiders>[3]['residualPlanner']['plan']
        >((p) => {
            log.push('plan:' + p.order)
            expect(p.ride?.rides.has(p)).toBe(true)
        }),
    }
    const sample = () => sampleDisplacements(entry, read)
    const update = (
        map = sample(),
        planner: Parameters<
            typeof updateRiders
        >[3]['residualPlanner'] = residualPlanner
    ) =>
        updateRiders(entry, read, map, {
            config,
            settling,
            starter: driveStarter,
            residualPlanner: planner,
        })
    return {
        entry,
        read,
        log,
        state,
        config,
        settling,
        driveStarter,
        residualPlanner,
        sample,
        update,
    }
}

afterEach(() => vi.restoreAllMocks())

describe('A8 displacement sampling', () => {
    it('samples presented origin from capture, but writes the displayed finger displacement', () => {
        const { p, hold } = heldParticipant(0)
        p.geometry = geometry(box(100, 50))
        const f = fixture([p])
        f.entry.fresh!.rects.set(p, box(120, 60, 120, 60))
        f.read.velocity.set(p, velocity)
        const map = f.sample()
        expect([...map.keys()]).toEqual([hold])
        expect(map.get(hold)).toEqual({
            presented: h,
            dh: { x: 0, y: 0 },
            shifted: true,
        })
        expect([hold.lastHX, hold.lastHY]).toEqual([150, 330])
    })

    it.each([
        'released',
        'cancelled',
    ] as const)('samples %s origin rate with fractional size contribution', (state) => {
        const { p, hold } = heldParticipant(0)
        hold.state = state
        p.geometry = geometry(box(100, 50))
        const f = fixture([p])
        f.entry.fresh!.rects.set(p, box(120, 60, 120, 60))
        f.read.velocity.set(p, velocity)
        expect(f.sample().get(hold)).toEqual({
            presented: h,
            dh,
            shifted: true,
        })
        expect([hold.lastHX, hold.lastHY]).toEqual([30, 20])
    })

    it.each([
        true,
        false,
    ])('uses last displacement without a rect (fresh=%s), and zero rate without velocity', (fresh) => {
        const { p, hold } = heldParticipant(0)
        hold.state = 'released'
        const f = fixture([p])
        if (!fresh) f.entry.fresh = null
        expect(f.sample().get(hold)).toEqual({
            presented: { x: 17, y: -9 },
            dh: { x: 0, y: 0 },
            shifted: false,
        })
        expect([hold.lastHX, hold.lastHY]).toEqual([17, -9])
    })

    it('ignores invalidated, absent, and unmeasured holds, and the false flag', () => {
        const a = heldParticipant(0)
        const b = heldParticipant(1)
        b.hold.state = 'invalidated'
        const c = heldParticipant(2)
        c.p.geometry = null
        const d = participant(3)
        const f = fixture([a.p, b.p, c.p, d])
        f.read.anyHold = false
        expect(f.sample().size).toBe(0)
        expect(a.hold.lastHX).toBe(17)
        f.read.anyHold = true
        expect([...f.sample().keys()]).toEqual([a.hold])
        expect(b.hold.lastHX).toBe(17)
        expect(c.hold.lastHX).toBe(17)
    })
})

describe('A9 rider updates', () => {
    it.each([
        [true, false, true],
        [true, true, false],
        [false, false, false],
        [undefined, false, false],
    ] as const)('creates a static rider using live mode and known anchoring %s, waapi %s', (known, waapi, anchor) => {
        const { p, hold } = heldParticipant(0)
        const child = rider(p)
        const f = fixture([p, child])
        f.state.reduced = 'clamp'
        f.state.waapi = waapi
        const probe = vi
            .spyOn(feature, 'knownTransformAnchoring')
            .mockImplementation((doc) => {
                f.log.push('anchor')
                expect(doc).toBe(child.element.ownerDocument)
                return known
            })
        f.update()
        expect(probe).toHaveBeenCalledOnce()
        expect(f.driveStarter.ensure).toHaveBeenCalledWith(
            child,
            'static',
            child.geometry,
            [],
            'clamp',
            anchor
        )
        expect(f.log).toEqual([
            'reduced:clamp',
            'anchor',
            ...(known === true ? ['waapi'] : []),
            'ensure:1',
        ])
        expect(child.ride).toBe(hold)
        expect([...hold.rides]).toEqual([child])
        expect(f.residualPlanner.plan).not.toHaveBeenCalled()
    })

    it('uses the nearest live ancestor at call time; ignores an invalidated nearer hold', () => {
        const outer = heldParticipant(0)
        const inner = heldParticipant(1)
        inner.p.parent = outer.p
        const child = rider(inner.p, 2)
        const f = fixture([outer.p, inner.p, child])
        const map = f.sample()
        f.update(map)
        expect(child.ride).toBe(inner.hold)
        expect(inner.hold.rides.has(child)).toBe(true)
        expect(outer.hold.rides.has(child)).toBe(false)
        inner.hold.state = 'invalidated'
        outer.hold.rides.clear()
        inner.hold.rides.clear()
        const previous = child.drive
        f.update(map)
        expect(child.ride).toBe(outer.hold)
        expect(child.drive).toBe(previous)
        expect([...outer.hold.rides]).toEqual([child])
        expect(f.driveStarter.ensure).toHaveBeenCalledOnce()
    })

    it('unlinks and settles former riders only with a drive; own hold precludes riding', () => {
        const { p, hold } = heldParticipant(0)
        const a = rider(p, 1)
        const b = rider(p, 2)
        const c = heldParticipant(3)
        c.p.parent = p
        a.parent = null
        b.parent = null
        a.drive = drive()
        for (const q of [a, b, c.p]) q.ride = hold
        const f = fixture([p, a, b, c.p])
        f.update()
        expect(f.log).toEqual(['settle:1', 'settle:3'])
        expect([a.ride, b.ride, c.p.ride]).toEqual([null, null, null])
        expect([a.drive, b.drive, c.p.drive]).toEqual([null, null, null])
    })

    it('skips unmeasured, follow and held drives', () => {
        const { p, hold } = heldParticipant(0)
        const missing = rider(p, 1)
        missing.geometry = null
        const follow = rider(p, 2)
        follow.drive = { ...drive(), kind: 'follow' }
        const held = rider(p, 3)
        held.drive = { ...drive(), kind: 'held' }
        const f = fixture([p, missing, follow, held])
        f.update()
        expect(f.log).toEqual([])
        expect(hold.rides.size).toBe(0)
        expect([missing.ride, follow.ride, held.ride]).toEqual([
            null,
            null,
            null,
        ])
    })

    it.each([
        [false, false],
        [false, true],
        [true, false],
        [true, true],
    ])('updates only if either pass flag is set (%s, %s)', (anyHold, anyRide) => {
        const { p, hold } = heldParticipant(0)
        const child = rider(p)
        child.ride = hold
        child.parent = null
        child.drive = drive()
        const f = fixture([p, child])
        Object.assign(f.read, { anyHold, anyRide })
        f.update()
        expect(f.settling.settle).toHaveBeenCalledTimes(
            anyHold || anyRide ? 1 : 0
        )
        expect(child.ride).toBe(anyHold || anyRide ? null : hold)
    })

    it.each([
        'none',
        'clamp',
        'jump',
    ] as const)('without B/v settles only captured jump, not live mode (%s)', (reduced) => {
        const { p, hold } = heldParticipant(0)
        const child = rider(p)
        const old = drive()
        child.drive = old
        const f = fixture([p, child])
        f.entry.fresh = null
        f.read.reduced = reduced
        f.state.reduced = reduced === 'jump' ? 'none' : 'jump'
        f.update()
        expect(child.ride).toBe(hold)
        expect(child.drive).toBe(old)
        if (reduced === 'jump') {
            expect(old).toMatchObject({
                track: null,
                timeline: null,
                kind: 'static',
                target: child.geometry!.a,
                elapsed: 0,
                origin: 42,
                mode: 'jump',
            })
            expect(f.log).toEqual(['now'])
        } else {
            expect(old).toMatchObject({
                kind: 'track',
                elapsed: 0.2,
                origin: null,
                mode: 'none',
            })
            expect(f.log).toEqual([])
        }
    })

    it.each([
        'capture',
        'hold',
        'geometry',
        'absent',
    ] as const)('passes actual engine rate, sampled h/dh, and parent drawn size via %s', (source) => {
        const { p, hold } = heldParticipant(0)
        hold.state = 'released'
        p.geometry = geometry(box(100, 50))
        const mid = source === 'capture' || source === 'hold' ? p : rider(p, 1)
        if (source === 'geometry') mid.geometry = geometry(box(0, 0, 65, 75))
        if (source === 'absent') mid.geometry = null
        const child = rider(mid, 2)
        child.drive = { ...drive(), kind: 'static', track: null }
        const f = fixture(mid === p ? [p, child] : [p, mid, child])
        const drawn = box(180, 90)
        const parentDrawn = box(120, 60, 120, 60)
        f.entry.fresh!.rects.set(p, parentDrawn)
        f.entry.fresh!.rects.set(child, drawn)
        f.read.engine.rates.set(child, velocity)
        f.read.velocity.set(child, zero)
        f.read.velocity.set(p, velocity)
        if (mid !== p) f.read.velocity.set(mid, zero)
        const map = f.sample()
        if (source === 'hold') f.entry.fresh!.rects.delete(p)
        f.update(map)
        const expectedParent =
            source === 'capture'
                ? parentDrawn
                : source === 'hold'
                  ? { w: 100, h: 40 }
                  : source === 'geometry'
                    ? mid.geometry!.a
                    : null
        expect(f.residualPlanner.plan).toHaveBeenCalledWith(
            child,
            drawn,
            velocity,
            h,
            dh,
            'none',
            mid,
            mid === p ? velocity : zero,
            expectedParent
        )
        expect(child.ride).toBe(hold)
    })

    it('uses analytic velocity and zero h/dh if the live hold was not sampled', () => {
        const { p } = heldParticipant(0)
        const child = rider(p)
        const f = fixture([p, child])
        child.drive = { ...drive(), kind: 'static', track: null }
        const drawn = box(100, 20)
        f.entry.fresh!.rects.set(child, drawn)
        f.read.velocity.set(child, velocity)
        f.update(new Map())
        expect(f.residualPlanner.plan).toHaveBeenCalledWith(
            child,
            drawn,
            velocity,
            { x: 0, y: 0 },
            { x: 0, y: 0 },
            'none',
            p,
            null,
            { w: 100, h: 40 }
        )
    })

    it.each([
        [false, 'none', false, null, 0, false],
        [false, 'none', false, null, 0.5, true],
        [false, 'none', true, null, 0, true],
        [false, 'jump', false, null, 0, true],
        [true, 'none', false, null, 1, false],
        [true, 'clamp', false, 0.49, 1, false],
        [true, 'none', false, 0.5, 0, true],
        [true, 'none', true, null, 0, true],
        [true, 'jump', false, null, 0, true],
    ] as const)('residual flags: running=%s reduced=%s optionsChanged=%s Lk=%s distance=%s', (running, reduced, changed, lk, distance, plans) => {
        const { p } = heldParticipant(0)
        const child = rider(p)
        child.drive = running
            ? drive()
            : { ...drive(), kind: 'static', track: null }
        const f = fixture([p, child])
        f.read.reduced = reduced
        f.read.nodes[1] = {
            presented: lk === null ? null : box(lk),
            optionsChanged: changed,
        }
        f.entry.fresh!.rects.set(child, box(distance))
        f.read.velocity.set(child, zero)
        f.update(new Map())
        expect(f.residualPlanner.plan).toHaveBeenCalledTimes(plans ? 1 : 0)
    })

    it('translates a kept residual in both axes, keeping elapsed, origin, and law', () => {
        const { p, hold } = heldParticipant(0)
        const child = rider(p)
        child.geometry = geometry(box(8, -3))
        const old = drive()
        old.origin = 19
        child.drive = old
        const original = old.track!
        const f = fixture([p, child])
        f.entry.fresh!.rects.set(child, box(100, 100))
        f.read.velocity.set(child, velocity)
        f.update()
        expect(child.ride).toBe(hold)
        expect(child.drive).toBe(old)
        expect(old.track).toEqual({
            ...original,
            a: [8, -3, 100, 40],
            b: [28, -3, 100, 40],
        })
        expect(old.track!.law).toBe(original.law)
        expect(old).toMatchObject({
            target: child.geometry!.a,
            elapsed: 0.2,
            origin: 19,
        })
        expect(f.residualPlanner.plan).not.toHaveBeenCalled()
    })

    it('interrupts the old parent-shared run through the real residual planner, after removing the child', () => {
        const { p, hold } = heldParticipant(0)
        const child = rider(p)
        const d = drive()
        child.drive = d
        const run: Run = {
            id: 8,
            nodes: new Set([p, child]),
            all: new Set([p, child]),
            snapped: [],
            resolve: vi.fn(),
            done: false,
            resolved: false,
            pending: null,
        }
        p.drive!.run = run
        d.run = run
        const f = fixture([p, child])
        f.read.nodes[1]!.optionsChanged = true
        f.entry.fresh!.rects.set(child, box(30))
        f.read.velocity.set(child, velocity)
        const interrupt = vi.fn((r: Run) => {
            f.log.push('interrupt')
            expect(r).toBe(run)
            expect(d.run).toBeNull()
            expect([...r.nodes]).toEqual([p])
            expect(child.ride).toBe(hold)
        })
        const motion = resolveMotion([
            { type: 'timing', duration: 2, timing: timing.linear() },
        ])
        const planner = new ResidualPlanner(
            { clock: f.config.clock, motionOf: () => motion },
            { diagnose: vi.fn() },
            { interrupt },
            vi.fn()
        )
        f.update(new Map(), planner)
        expect(interrupt).toHaveBeenCalledOnce()
        expect(d.kind).toBe('track')
        expect(d.elapsed).toBe(0)
        expect(p.drive!.run).toBe(run)
    })
})
