import { timing } from '@freestylejs/ani-core/adapter'
import { describe, expect, it, vi } from 'vitest'
import { DriveOutcome } from '../../drive_outcome'
import { IDENTITY_MAP } from '../../geometry'
import { HeldSize } from '../../held_size'
import { curveOf, resolveMotion } from '../../motion'
import { IDENTITY_MATRIX } from '../../scope/constants'
import { FrameList } from '../../scope/execution/frame_list'
import { FrameStepper } from '../../scope/execution/frame_stepper'
import type {
    Drive,
    DriveHold,
    FrameNode,
    Geometry,
    Participant,
} from '../../scope/model'
import { type AnchorPath, createTrack, type Track } from '../../solve'

/**
 * L3: a node that settled in a clock step leaves the frame at the end of that
 * step, so it costs no frame work afterwards; a step in which nothing settled
 * keeps the frame array (and its layer memo). The real FrameList and
 * FrameStepper run here; only the DOM writes and the settle bookkeeping are
 * stubs (a settle drops the drive, as `Settling.settle` does).
 */
function geometryAt(x: number, y: number, w = 100, h = 50): Geometry {
    return {
        a: { x, y, w, h },
        box: { x, y, w, h },
        ox: x + w / 2,
        oy: y + h / 2,
        fx: 0.5,
        fy: 0.5,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        authored: { tx: 0, ty: 0, sx: 1, sy: 1 },
        matrix: IDENTITY_MATRIX,
        radius: null,
        radiusSource: null,
        unsupported: null,
    }
}

const linear = (duration: number) =>
    resolveMotion([{ duration, timing: timing.linear() }])

function trackTo(
    g: Geometry,
    duration: number,
    anchor: AnchorPath | null = null
): Track {
    const b = { ...g.a, x: g.a.x - 40 }
    const t = createTrack(
        b,
        g.a,
        null,
        g.fx,
        g.fy,
        true,
        linear(duration),
        anchor
    )
    if (typeof t === 'string') throw new Error(t)
    return t
}

function driveOf(kind: Drive['kind'], g: Geometry, track: Track | null): Drive {
    return {
        kind,
        track,
        target: g.a,
        elapsed: 0,
        origin: null,
        timeline: null,
        fade: null,
        lead: null,
        radiusBlend: null,
        frozen: null,
        authored: g.authored,
        saved: new Map(),
        written: new Map(),
        release: null,
        inert: null,
    } as unknown as Drive
}

function frameNode(
    name: string,
    g: Geometry,
    d: Drive | null,
    parent: FrameNode | null,
    index: number
): FrameNode {
    const p = {
        element: { name } as unknown as HTMLElement,
        drive: d,
        parent: parent?.p ?? null,
        hold: null,
        ride: null,
        options: {},
        geometry: g,
        removed: false,
    } as unknown as Participant
    return {
        p,
        parent: parent ? index : -1,
        geometry: g,
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}

function scene(nodes: FrameNode[]) {
    const frame = new FrameList({ syncElapsed: vi.fn() }, { waapi: false })
    frame.replace(nodes)
    const prune = vi.spyOn(frame, 'prune')
    const solveNodes = vi.spyOn(frame, 'solveNodes')
    const settle = vi.fn((p: Participant) => {
        p.drive = null
    })
    const writes = { writeValue: vi.fn(), commit: vi.fn() }
    const stats = { tracks: -1 }
    const stepper = new FrameStepper({
        frame,
        settling: { settle, invalidateHold: vi.fn() },
        fades: { endFade: vi.fn() },
        writes,
        promotion: { write: vi.fn() },
        diagnostics: { diagnose: vi.fn() },
        warn: vi.fn(),
        stats,
        clock: { now: () => 0, startDelta: () => 0.1 },
        runs: { deferring: true },
        realizer: { stop: vi.fn() },
    })
    return { frame, prune, solveNodes, settle, writes, stats, stepper }
}

const elementsOf = (frame: FrameList) =>
    frame.nodes.map((n) => (n.p.element as unknown as { name: string }).name)

describe('scope/frame prune of settled nodes (L3)', () => {
    it('drops the nodes that settled in a step, once, and solves only the live ones after it', () => {
        const nodes: FrameNode[] = []
        for (let i = 0; i < 10; i++) {
            const g = geometryAt(i * 120, 0)
            // nine short tracks and one long one
            nodes.push(
                frameNode(
                    `n${i}`,
                    g,
                    driveOf('track', g, trackTo(g, i === 3 ? 5 : 0.25)),
                    null,
                    -1
                )
            )
        }
        const s = scene(nodes)
        expect(s.stepper.step(0.1)).toBe(true)
        expect(s.stepper.step(0.1)).toBe(true)
        // nothing settled yet: the frame array (and its layer memo) is kept
        expect(s.prune).not.toHaveBeenCalled()
        const before = s.frame.nodes
        expect(s.stepper.step(0.1)).toBe(true)
        expect(s.settle).toHaveBeenCalledTimes(9)
        expect(s.prune).toHaveBeenCalledTimes(1)
        expect(elementsOf(s.frame)).toEqual(['n3'])
        expect(s.frame.nodes).not.toBe(before)
        expect(s.stats.tracks).toBe(1)
        s.solveNodes.mockClear()
        s.writes.writeValue.mockClear()
        expect(s.stepper.step(0.1)).toBe(true)
        expect(s.solveNodes.mock.calls[0]![0]).toHaveLength(1)
        expect(s.prune).toHaveBeenCalledTimes(1)
        // only the live node writes
        for (const call of s.writes.writeValue.mock.calls)
            expect((call[0] as unknown as { name: string }).name).toBe('n3')
    })

    it('keeps a settled ancestor of a live node and re-links the survivors', () => {
        const ga = geometryAt(0, 0, 400, 400)
        const gb = geometryAt(500, 0)
        const gc = geometryAt(10, 10)
        const parent = frameNode(
            'parent',
            ga,
            driveOf('track', ga, trackTo(ga, 0.15)),
            null,
            -1
        )
        const sibling = frameNode(
            'sibling',
            gb,
            driveOf('track', gb, trackTo(gb, 0.15)),
            null,
            -1
        )
        const child = frameNode(
            'child',
            gc,
            driveOf('track', gc, trackTo(gc, 5)),
            parent,
            0
        )
        const s = scene([parent, sibling, child])
        s.stepper.step(0.1)
        s.stepper.step(0.1)
        expect(parent.p.drive).toBeNull()
        expect(sibling.p.drive).toBeNull()
        expect(elementsOf(s.frame)).toEqual(['parent', 'child'])
        expect(s.frame.nodes[1]!.parent).toBe(0)
        // the child keeps being drawn through its (settled) parent
        expect(s.stepper.step(0.1)).toBe(true)
        // three steps of 0.1 s along a 5 s linear track from 40 px left
        expect(child.solved!.drawn.x).toBeCloseTo(
            gc.a.x - 40 + (40 * 0.3) / 5,
            9
        )
    })

    it('keeps the settled lead of a follower that is still drawn at it', () => {
        const gl = geometryAt(0, 0)
        const gf = geometryAt(300, 200)
        const lead = frameNode(
            'lead',
            gl,
            driveOf('track', gl, trackTo(gl, 0.15)),
            null,
            -1
        )
        const fd = driveOf('follow', gf, null)
        fd.lead = lead.p
        // a finished follower fade: drawn at the lead, latched, not live
        fd.fade = {
            role: 'follower',
            from: 1,
            elapsed: 1,
            origin: null,
            law: {
                kind: 'timing',
                duration: 0.5,
                curve: curveOf(timing.linear()),
            },
            finished: true,
        } as Drive['fade']
        const follower = frameNode('follower', gf, fd, null, -1)
        const other = frameNode('other', geometryAt(800, 0), null, null, -1)
        other.p.drive = driveOf(
            'track',
            other.geometry,
            trackTo(other.geometry, 5)
        )
        const s = scene([lead, follower, other])
        s.stepper.step(0.1)
        s.stepper.step(0.1)
        expect(lead.p.drive).toBeNull()
        expect(s.prune).toHaveBeenCalled()
        expect(elementsOf(s.frame)).toEqual(['lead', 'follower', 'other'])
        s.stepper.step(0.1)
        // still drawn at the lead's box, not at its own
        expect(follower.solved!.drawn).toEqual(lead.solved!.drawn)
        expect(follower.solved!.drawn.x).toBe(gl.a.x)
    })

    it('H13-08R: an anchored residual of a live hold keeps its ended track and its frame node while others are pruned', () => {
        const go = geometryAt(0, 0, 400, 300)
        const gr = geometryAt(20, 20, 80, 40)
        const gs = geometryAt(600, 0)
        const owner = frameNode(
            'owner',
            go,
            driveOf('held', go, null),
            null,
            -1
        )
        const anchored = trackTo(gr, 0.15, {
            u: 0.5,
            v: 0.5,
            fromX: -120,
            fromY: -110,
            toX: -140,
            toY: -110,
            velocity: null,
        })
        expect(anchored.anchor).not.toBeNull()
        const rider = frameNode(
            'rider',
            gr,
            driveOf('track', gr, anchored),
            owner,
            0
        )
        const plain = frameNode(
            'plain',
            geometryAt(40, 200, 80, 40),
            null,
            owner,
            0
        )
        plain.p.drive = driveOf(
            'track',
            plain.geometry,
            trackTo(plain.geometry, 0.15)
        )
        const settler = frameNode(
            'settler',
            gs,
            driveOf('track', gs, trackTo(gs, 0.15)),
            null,
            -1
        )
        const hold = {
            owner: owner.p,
            state: 'held',
            outcome: new DriveOutcome(),
            hx: 200,
            hy: 150,
            shiftX: 0,
            shiftY: 0,
            size: new HeldSize({
                track: null,
                elapsed: 0,
                origin: null,
                w: 400,
                h: 300,
                vw: 0,
                vh: 0,
                targetW: 400,
                targetH: 300,
            }),
            releaseTrack: null,
            releaseElapsed: 0,
            releaseOrigin: null,
            releaseDrawn: false,
            lastDrawn: null,
            paintedBox: null,
            painted: false,
            invalidReason: null,
            override: null,
            rides: new Set([rider.p, plain.p]),
        } as unknown as DriveHold
        owner.p.hold = hold
        rider.p.ride = hold
        plain.p.ride = hold
        const s = scene([owner, rider, plain, settler])
        s.frame.hold(owner.p)
        s.stepper.step(0.1)
        s.stepper.step(0.1)
        // the unrelated node settled and the frame was pruned in that step
        expect(settler.p.drive).toBeNull()
        expect(s.prune).toHaveBeenCalled()
        expect(elementsOf(s.frame)).toEqual(['owner', 'rider', 'plain'])
        // the anchored residual keeps its (ended) track: it rides the parent's
        // drawn anchor while the hold is live
        expect(rider.p.drive!.kind).toBe('track')
        expect(rider.p.drive!.track).toBe(anchored)
        // an unanchored residual that ended rests at A + h, still in the frame
        expect(plain.p.drive!.kind).toBe('static')
        expect(s.settle).not.toHaveBeenCalledWith(rider.p)
        expect(s.settle).not.toHaveBeenCalledWith(plain.p)
        s.writes.writeValue.mockClear()
        expect(s.stepper.step(0.1)).toBe(true)
        const written = s.writes.writeValue.mock.calls.map(
            (c) => (c[0] as unknown as { name: string }).name
        )
        expect(written).toContain('rider')
    })
})
