import type { ExecutionPlan, Groupable } from '~/ani/core'
import type { TimingFunction } from '~/timing'
import type { Footprint } from './footprint'

export type AnimationId = string
export type AnimationNodeType = string
export type AnimationDuration = number

/**
 * Options for configuring an animation node.
 */
export interface NodeOptions {
    /** Timing / easing function applied to the node. */
    timing?: TimingFunction | undefined
    /** Optional identifier for the node. */
    id?: AnimationId | undefined
}

/**
 * Nodes in the animation tree
 */
export abstract class AnimationNode<G extends Groupable> {
    abstract readonly type: AnimationNodeType
    /** Seconds; `Infinity` when the node contains an endless loop. */
    abstract readonly duration: AnimationDuration
    /** The properties the node writes (used to reject endless overlaps). */
    abstract readonly footprint: Footprint

    readonly id?: AnimationId

    constructor(id?: AnimationId) {
        if (id) {
            this.id = id
        }
    }

    /**
     * Constructs self node and its children into a flat execution plan.
     * @param plan Execution plans to which segments will be added.
     * @param startTime The absolute current start time for this node within the master timeline.
     */
    public abstract construct(plan: ExecutionPlan<G>, startTime: number): void
}

export type ExtractAnimationNode<AnimeNode> =
    AnimeNode extends AnimationNode<infer Group> ? Group : never
