// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Box, IDENTITY_MAP } from '../../geometry'
import { type LayoutOptions, type Motion, resolveMotion } from '../../motion'
import { IDENTITY_MATRIX } from '../../scope/constants'
import { descendantsOf, ResidualPlanner } from '../../scope/drive/residual'
import type { Drive, Geometry, Participant, Run } from '../../scope/model'

const a = { x: 100, y: 50, w: 80, h: 40 }
const drawn = { x: 160, y: 90, w: 100, h: 60 }
const velocity = { x: 90, y: 50, w: 12, h: -8 }
const h = { x: 20, y: 10 }
const dh = { x: 30, y: 10 }
const authored = { tx: 0, ty: 0, sx: 1, sy: 1 }
const timingMotion = resolveMotion([
    { type: 'timing', duration: 2, delay: 0.4, timing: timing.linear() },
])

function geometry(box: Box): Geometry {
    return {
        a: box,
        box,
        ox: box.x + box.w / 2,
        oy: box.y + box.h / 2,
        fx: 0.5,
        fy: 0.5,
        authored,
        matrix: IDENTITY_MATRIX,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        radius: null,
        radiusSource: null,
        unsupported: null,
    }
}

function drive(origin: number | null = null): Drive {
    return {
        kind: 'static',
        track: null,
        timeline: null,
        target: null,
        elapsed: 3,
        origin,
        fade: null,
        frozen: null,
        radiusBlend: null,
        lead: null,
        inert: null,
        saved: new Map(),
        authored,
        radius: null,
        mode: 'none',
        run: null,
        release: null,
        written: new Map(),
    }
}

function participant(
    element = document.createElement('div'),
    options: LayoutOptions = {}
): Participant {
    return {
        element,
        options,
        order: 0,
        changed: false,
        keyChanged: false,
        dependency: null,
        lastBox: null,
        drive: drive(),
        hold: null,
        ride: null,
        geometry: geometry(a),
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

function run(p: Participant): Run {
    return {
        id: 7,
        nodes: new Set([p]),
        all: new Set([p]),
        snapped: [],
        resolve: vi.fn(),
        done: false,
        resolved: false,
        pending: null,
    }
}

function fixture(motion: Motion = timingMotion) {
    const config = {
        clock: { now: vi.fn(() => 42) },
        motionOf: vi.fn(() => motion),
    }
    const diagnostics = { diagnose: vi.fn() }
    const runs = { interrupt: vi.fn() }
    const warn = vi.fn()
    const p = participant()
    const planner = new ResidualPlanner(config, diagnostics, runs, warn)
    return { config, diagnostics, runs, warn, p, planner }
}

afterEach(() => {
    document.body.innerHTML = ''
})

describe('residual planning', () => {
    it('does no planning or clock read if drive, geometry, box or rate is absent', () => {
        for (const missing of ['drive', 'geometry', 'box', 'rate'] as const) {
            const f = fixture()
            const d = f.p.drive!
            if (missing === 'drive') f.p.drive = null
            if (missing === 'geometry') f.p.geometry = null
            f.planner.plan(
                f.p,
                missing === 'box' ? null : drawn,
                missing === 'rate' ? null : velocity,
                h,
                dh,
                'none'
            )
            expect(d.elapsed).toBe(3)
            expect(d.track).toBeNull()
            expect(f.config.motionOf).not.toHaveBeenCalled()
            expect(f.config.clock.now).not.toHaveBeenCalled()
            expect(f.diagnostics.diagnose).not.toHaveBeenCalled()
        }
    })

    it('subtracts common displacement and velocity, drops delay, and interrupts the old run before installing the residual', () => {
        const f = fixture()
        const d = f.p.drive!
        const old = run(f.p)
        d.run = old
        f.runs.interrupt.mockImplementation(() => {
            expect(old.nodes.has(f.p)).toBe(false)
            expect(d.run).toBeNull()
            expect(d.track).toBeNull()
        })
        f.planner.plan(f.p, drawn, velocity, h, dh, 'none')
        // B-h = (140,80,100,60); origin at center; rate=(60,40,12,-8).
        expect(d.track).toMatchObject({
            b: [190, 110, 100, 60],
            a: [140, 70, 80, 40],
            seed: [182, 112, 44, 4],
            moving: true,
            delay: 0,
        })
        expect(d.kind).toBe('track')
        expect(d.target).toBe(a)
        expect(d.origin).toBeNull()
        expect(d.elapsed).toBe(0)
        expect(f.runs.interrupt).toHaveBeenCalledExactlyOnceWith(old)
        expect(f.config.clock.now).not.toHaveBeenCalled()
    })

    it('preserves an undrawn rest origin (including a retake override), not an unpresented rate', () => {
        const f = fixture()
        const d = f.p.drive!
        d.origin = 17
        f.planner.plan(f.p, drawn, velocity, h, dh, 'none')
        expect(d.origin).toBe(17)
        expect(d.track).toMatchObject({
            moving: false,
            seed: [0, 0, 0, 0],
            delay: 0.4,
        })
        f.planner.plan(
            f.p,
            drawn,
            velocity,
            h,
            dh,
            'none',
            null,
            null,
            null,
            23
        )
        expect(d.origin).toBe(23)
        expect(d.track?.moving).toBe(false)
        // Explicit null means the caught residual was moving, even if the
        // live drive now has a pending rest origin.
        f.planner.plan(
            f.p,
            drawn,
            velocity,
            h,
            dh,
            'none',
            null,
            null,
            null,
            null
        )
        expect(d.origin).toBe(23)
        expect(d.track).toMatchObject({ moving: true, delay: 0 })
        f.planner.plan(f.p, drawn, velocity, h, dh, 'none')
        expect(d.origin).toBe(23)
        expect(d.track).toMatchObject({ moving: true, delay: 0 })
        expect(f.config.clock.now).not.toHaveBeenCalled()
    })

    it('starts a presented stationary residual at now when its relative velocity is zero', () => {
        const f = fixture()
        f.planner.plan(f.p, drawn, { ...dh, w: 0, h: 0 }, h, dh, 'none')
        expect(f.p.drive).toMatchObject({
            origin: 42,
            track: { moving: false, delay: 0.4 },
        })
        expect(f.config.clock.now).toHaveBeenCalledTimes(1)
    })

    it('preserves the anchored residual against the drawn parent anchor, including the parent size and rate', () => {
        const f = fixture()
        f.p.options = { layoutAnchor: { x: 0.25, y: 0.75 } }
        const parent = participant()
        parent.geometry = geometry({ x: 20, y: 10, w: 200, h: 100 })
        f.planner.plan(
            f.p,
            drawn,
            velocity,
            h,
            dh,
            'none',
            parent,
            { x: 50, y: 30, w: 8, h: 4 },
            { w: 240, h: 120 }
        )
        expect(f.p.drive!.track!.anchor).toEqual({
            u: 0.25,
            v: 0.75,
            fromX: 105,
            fromY: 35,
            toX: 50,
            toY: -5,
            seedX: 137,
            seedY: 62,
        })
    })

    it('uses the parent rest anchor and zero parent rate when drawn parent information is absent', () => {
        const f = fixture()
        f.p.options = { layoutAnchor: { x: 0.25, y: 0.75 } }
        const parent = participant()
        parent.geometry = geometry({ x: 20, y: 10, w: 200, h: 100 })
        f.planner.plan(f.p, drawn, velocity, h, dh, 'none', parent)
        expect(f.p.drive!.track!.anchor).toEqual({
            u: 0.25,
            v: 0.75,
            fromX: 95,
            fromY: 40,
            toX: 50,
            toY: -5,
            seedX: 171,
            seedY: 113,
        })
        // Rest origins do not seed anchor momentum either.
        f.planner.plan(
            f.p,
            drawn,
            velocity,
            h,
            dh,
            'none',
            parent,
            null,
            null,
            19
        )
        expect(f.p.drive!.track!.anchor).toMatchObject({ seedX: 0, seedY: 0 })
    })

    it('jumps a rider to its own A without interrupting its run or resolving motion', () => {
        const f = fixture()
        const d = f.p.drive!
        f.planner.plan(f.p, drawn, velocity, h, dh, 'none')
        expect(d.track).not.toBeNull()
        f.config.motionOf.mockClear()
        const ride = { state: 'held' } as NonNullable<Participant['ride']>
        const old = run(f.p)
        d.run = old
        f.p.ride = ride
        f.planner.plan(f.p, drawn, velocity, h, dh, 'jump')
        expect(f.p.drive).toBe(d)
        expect(f.p.ride).toBe(ride)
        expect(d.run).toBe(old)
        expect(old.nodes.has(f.p)).toBe(true)
        expect(d).toMatchObject({
            kind: 'static',
            track: null,
            timeline: null,
            target: a,
            elapsed: 0,
            origin: 42,
            mode: 'jump',
        })
        expect(f.config.motionOf).not.toHaveBeenCalled()
        expect(f.runs.interrupt).not.toHaveBeenCalled()
        expect(f.diagnostics.diagnose).not.toHaveBeenCalled()
    })

    it('reports a reduced no-fit before making the original drive a static rider', () => {
        const f = fixture({
            kind: 'spring',
            duration: 1,
            delay: 0,
            bounce: 0,
            maxDuration: 0,
        })
        const original = f.p.drive!
        const replacement = drive(9)
        f.diagnostics.diagnose.mockImplementation(() => {
            expect(original.elapsed).toBe(3)
            f.p.drive = replacement
        })
        f.planner.plan(f.p, drawn, velocity, h, dh, 'clamp')
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
            f.p.element,
            'reduced motion found no residual path that fits maxDuration; the descendant residual jumps to its layout.'
        )
        expect(f.diagnostics.diagnose).toHaveBeenCalledExactlyOnceWith(
            'reduced-no-fit',
            'snap',
            { element: f.p.element, reason: 'reduced' }
        )
        expect(original).toMatchObject({
            kind: 'static',
            target: a,
            elapsed: 0,
            origin: 42,
            mode: 'clamp',
        })
        expect(f.p.drive).toBe(replacement)
        expect(replacement.elapsed).toBe(3)
    })

    it('reports spring refusal with settle milliseconds, not the reduced warning', () => {
        const f = fixture({
            kind: 'spring',
            duration: 100,
            delay: 0,
            bounce: 0,
            maxDuration: null,
        })
        f.planner.plan(f.p, drawn, velocity, h, dh, 'none')
        expect(f.diagnostics.diagnose).toHaveBeenCalledTimes(1)
        expect(f.diagnostics.diagnose).toHaveBeenCalledWith(
            'spring-timeout',
            'snap',
            {
                element: f.p.element,
                reason: 'unsupported',
                springSettleMs: expect.any(Number),
            }
        )
        expect(
            f.diagnostics.diagnose.mock.calls[0]![2].springSettleMs
        ).toBeGreaterThan(10_000)
        expect(f.warn).not.toHaveBeenCalled()
        expect(f.p.drive).toMatchObject({
            kind: 'static',
            target: a,
            elapsed: 0,
            origin: 42,
        })
    })
})

describe('descendantsOf', () => {
    it('keeps registry order and flat descendants through a shadow host, excluding self, removed, detached and outsiders', () => {
        const ancestor = document.createElement('div')
        const host = document.createElement('div')
        const child = document.createElement('div')
        const removed = document.createElement('div')
        ancestor.append(host, child, removed)
        const shadow = host.attachShadow({ mode: 'closed' })
        const inner = document.createElement('div')
        shadow.append(inner)
        const outsider = document.createElement('div')
        document.body.append(ancestor, outsider)
        const p = participant(ancestor)
        const nested = participant(inner)
        const direct = participant(child)
        const gone = participant(removed)
        gone.removed = true
        const others = [
            participant(outsider),
            nested,
            p,
            gone,
            participant(),
            direct,
        ]
        const registry = { values: () => others.values() }
        expect(descendantsOf(ancestor, registry)).toEqual([nested, direct])
    })

    it('does not return a detached descendant even of a detached ancestor', () => {
        const ancestor = document.createElement('div')
        const child = document.createElement('div')
        ancestor.append(child)
        const others = [participant(child)]
        const registry = { values: () => others.values() }
        expect(descendantsOf(ancestor, registry)).toEqual([])
    })
})
