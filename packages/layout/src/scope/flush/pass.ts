import type { TimeOrigin } from '../../held_size'
import type { KeepPath } from '../../measure'
import type { Action, Plan, PlanNode, SnapReason } from '../../plan'
import type { BoxVelocity } from '../../solve'
import type {
    Capture,
    EngineState,
    FrameNode,
    Participant,
    ParticipantTree,
    ReducedMode,
    StyleReader,
    Timeline,
} from '../model'
import type { ReadScratch } from '../read/scratch'

/**
 * Cross-stage values of one normal flush (D-30 census). Each slot is
 * published once; the borrowed arrays/maps retain their original mutability.
 * These records never outlive the synchronous flush (D-34).
 */
export interface FlushEntry {
    readonly id: number
    readonly scratch: ReadScratch['flush']
    readonly cap: Capture | null
    readonly fresh: Capture | null
    readonly drawnFrame: readonly FrameNode[]
    readonly drawnState: readonly {
        origin: TimeOrigin
        timeline: Timeline | null
    }[]
    readonly topology: ParticipantTree
}

export interface FlushReadState {
    readonly focusChain: ReadonlySet<Element> | null
    readonly anyHold: boolean
    readonly anyRide: boolean
    readonly stale: boolean
    readonly engine: EngineState
    readonly frozen: Map<Participant, FrameNode>
    readonly anchorFallback: boolean
    /** The existing batch reader, also used by the late stale-bound read. */
    readonly styleOf: StyleReader
    readonly velocity: Map<Participant, BoxVelocity>
    readonly reduced: ReducedMode
    readonly reexpress: ({
        dx: number
        dy: number
        exact: boolean
        path: KeepPath | null
        astray?: true
    } | null)[]
    readonly unowned: readonly (string | null)[]
    readonly nodes: (PlanNode | null)[]
    readonly result: Plan
}

export interface FlushDecision {
    /** A7 appends to the same array published by the outcome stage (D-34 A1). */
    readonly snapped: { element: HTMLElement; reason: SnapReason }[]
    readonly actions: readonly Action[]
    readonly disabled: boolean
}
