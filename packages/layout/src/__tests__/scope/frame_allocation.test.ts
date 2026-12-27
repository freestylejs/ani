/**
 * Per-frame garbage of the layout frame path (§4.5): a steady frame of
 * moving nodes allocates the declaration text it writes and a few boxed
 * numbers, never per-node records. `solve` rewrites each node's solved record
 * in place (its drawn box, full map and pose in the record's own storage),
 * and the stepper refills its solve input and record arrays by index.
 *
 * Method: core's AllocationProbe (young-generation bytes per call in the
 * optimized steady state) on one `FrameStepper.step` plus `commit` of N
 * nodes on long linear tracks, against a control that builds the same two
 * declaration texts per node and compares them with the last written ones;
 * windows agree within 40 B per node, since a frame allocates strings.
 * With the records rewritten in place a frame costs about 240 B per node
 * above that control (the writer's own keyed entries and the numbers the
 * compiler boxes); a fresh solved record, map and pose per node put it at
 * about 630 B (desktop Node 24, development sources). The bound sits between
 * the two, so a per-node record coming back fails while the writer's own
 * text stays free to change.
 */
import { timing } from '@freestylejs/ani-core/adapter'
import { describe, expect, it } from 'vitest'
import { AllocationProbe } from '../../../../core/src/__tests__/support/allocation_probe'
import { IDENTITY_MAP } from '../../geometry'
import { resolveMotion } from '../../motion'
import { IDENTITY_MATRIX } from '../../scope/constants'
import { Promotion } from '../../scope/drive/promotion'
import { FrameList } from '../../scope/execution/frame_list'
import { FrameStepper } from '../../scope/execution/frame_stepper'
import { OwnedWrites } from '../../scope/ledger/writes'
import type { Drive, FrameNode, Geometry, Participant } from '../../scope/model'
import { format } from '../../scope/track_math'
import { createTrack } from '../../solve'

const N = 100
/** A port that records nothing (a mock would allocate per call). */
const none = (): undefined => undefined
/** Bytes per node a frame may allocate above its declaration text. */
const ABOVE_TEXT = 400

function geometryAt(x: number, y: number): Geometry {
    const a = { x, y, w: 32, h: 32 }
    return {
        a,
        box: a,
        ox: x + 16,
        oy: y + 16,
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

function scene() {
    const dom = {
        put(
            element: { style: Record<string, string> },
            property: string,
            value: string
        ) {
            element.style[property] = value
        },
        putAttribute: none,
        adoptAuthored: () => false,
        saveInert: () => ({ present: false, value: null }),
    }
    const writes = new OwnedWrites(dom as never, { at: none } as never)
    const frame = new FrameList({ syncElapsed: none }, { waapi: false })
    // long tracks: every node moves in every measured frame
    const motion = resolveMotion([{ duration: 1e6, timing: timing.linear() }])
    const nodes: FrameNode[] = []
    for (let i = 0; i < N; i++) {
        const g = geometryAt((i % 10) * 40, Math.floor(i / 10) * 40)
        const track = createTrack(
            { ...g.a, x: g.a.x + 400 },
            g.a,
            null,
            0.5,
            0.5,
            true,
            motion,
            null
        )
        if (typeof track === 'string') throw new Error(track)
        const drive = {
            kind: 'track',
            track,
            timeline: null,
            target: g.a,
            elapsed: 0,
            origin: null,
            fade: null,
            frozen: null,
            radiusBlend: null,
            lead: null,
            saved: new Map([
                ['translate', ['', '']],
                ['scale', ['', '']],
            ]),
            authored: g.authored,
            radius: null,
            mode: 'ignore',
            run: null,
            release: null,
            written: new Map(),
            inert: null,
        } as unknown as Drive
        const p = {
            element: { style: {} },
            drive,
            hold: null,
            ride: null,
            geometry: g,
            removed: false,
            options: {},
            parent: null,
        } as unknown as Participant
        nodes.push({
            p,
            parent: -1,
            geometry: g,
            ancestry: new Map(),
            solveNode: null,
            solved: null,
        })
    }
    frame.replace(nodes)
    const stepper = new FrameStepper({
        frame,
        settling: { settle: none, invalidateHold: none },
        fades: { endFade: none },
        writes,
        promotion: new Promotion({ waapi: false } as never, writes),
        diagnostics: { diagnose: none },
        warn: none,
        stats: { tracks: 0 },
        clock: { now: () => 0, startDelta: () => 1 / 120 },
        runs: { deferring: true },
        realizer: { stop: none },
    } as never)
    return {
        frame() {
            stepper.step(1 / 120)
            writes.commit()
            return 0
        },
    }
}

/** The declaration texts a frame writes, built and compared as the writer does. */
function texts() {
    const written = Array.from({ length: N }, () => new Map<string, string>())
    let x = 0
    return {
        frame() {
            x += 1e-3
            for (let i = 0; i < N; i++) {
                const tx = x + i
                const translate = `${format(tx)}px ${format(-0)}px`
                const scale = `${format(1)} ${format(1)}`
                const last = written[i]!
                if (last.get('translate') !== translate)
                    last.set('translate', translate)
                if (last.get('scale') !== scale) last.set('scale', scale)
            }
            return 0
        },
    }
}

const probe = new AllocationProbe({
    window: 200,
    warm: 600,
    cycles: 6,
    agreement: 40 * N,
})

describe('layout frame allocation (§4.5)', () => {
    it('a steady frame of moving nodes allocates no per-node record beyond its declaration text', async () => {
        const frame = scene()
        const text = texts()
        const perNode = (await probe.bytesPerCall(() => frame.frame())) / N
        const textPerNode = (await probe.bytesPerCall(() => text.frame())) / N
        expect(perNode - textPerNode).toBeLessThan(ABOVE_TEXT)
    }, 120_000)
})
