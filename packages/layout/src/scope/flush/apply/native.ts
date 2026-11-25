import { knownTransformAnchoring } from '../../../feature'
import { play } from '../../../realize/waapi'
import {
    drawnBoxes,
    type SolveNode,
    type Track,
    type TrackLaw,
    trackEnded,
    trackEndTime,
} from '../../../solve'
import type { ReadCounts } from '../../ledger/read_stats'
import type { FrameNode, Participant } from '../../model'

interface NativeFrame {
    readonly nodes: readonly FrameNode[]
    solveNodes(at: readonly FrameNode[]): SolveNode[]
    prune(): void
}

interface NativeTracks {
    get(
        p: Participant
    ): { readonly animation: Animation; readonly track: Track } | undefined
    stop(p: Participant): void
    adopt(p: Participant, animation: Animation, track: Track): void
    readonly count: number
}

interface NativeSettling {
    settle(p: Participant): void
}

interface NativeWrites {
    commit(): void
}

function now(): number {
    return typeof performance === 'undefined' ? Date.now() : performance.now()
}

/* ───────────────────────── WAAPI (§10) ───────────────────────── */

/**
 * One animation per track that does not have one: from the track's start
 * pose to the authored translate, keeping the running ones.
 */
function playTracks(
    frame: NativeFrame,
    native: NativeTracks,
    settling: NativeSettling,
    writes: NativeWrites,
    stats: Pick<ReadCounts, 'tracks'>
): void {
    // §4.5: every WAAPI track starts from rest at this flush (§10)
    const origin = now()
    let settled = false
    for (const node of frame.nodes) {
        const p = node.p
        const d = p.drive
        if (d?.kind !== 'track' || !d.track) continue
        if (native.get(p)?.track === d.track) continue
        native.stop(p)
        const track = d.track
        if (trackEnded(track, d.elapsed)) {
            // A zero-delay timing jump is already at A. Do not create a
            // paused native animation that would need another frame.
            settling.settle(p)
            settled = true
            continue
        }
        // the WAAPI engine rejects springs at validation (§10)
        const law = track.law as Extract<TrackLaw, { kind: 'timing' }>
        const start = drawnBoxes(
            frame.solveNodes([{ ...node, parent: -1 }])
        )[0]!
        const a = node.geometry.a
        const au = d.authored
        const animation = play(
            p.element,
            {
                from: [start.x - a.x + au.tx, start.y - a.y + au.ty],
                to: [au.tx, au.ty],
                duration: law.duration,
                delay: track.delay,
                curve: law.curve,
                // §11.4 S2: where a transform moves the scroll anchor
                noAnchor:
                    knownTransformAnchoring(p.element.ownerDocument) === true,
                origin,
            },
            () => {
                if (native.get(p)?.animation !== animation) return
                d.elapsed = trackEndTime(track)
                settling.settle(p)
                writes.commit()
                frame.prune()
                stats.tracks = native.count
            }
        )
        native.adopt(p, animation, track)
    }
    if (settled) {
        writes.commit()
        frame.prune()
    }
    stats.tracks = native.count
}

export interface RealizePorts {
    readonly config: { readonly waapi: boolean }
    readonly frame: NativeFrame
    readonly native: NativeTracks
    readonly settling: NativeSettling
    readonly writes: NativeWrites
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly stepper: { step(dt: null): boolean }
    readonly realizer: { start(): void; stop(): void }
}

export function realize(ports: RealizePorts): void {
    const {
        config,
        frame,
        native,
        settling,
        writes,
        stats,
        stepper: frameStepper,
        realizer,
    } = ports
    if (config.waapi) {
        writes.commit()
        playTracks(frame, native, settling, writes, stats)
    } else {
        // the pose at each node's current time (t = 0 for a new track)
        const running = frame.nodes.length > 0 && frameStepper.step(null)
        writes.commit()
        if (running) realizer.start()
        else realizer.stop()
    }
}
