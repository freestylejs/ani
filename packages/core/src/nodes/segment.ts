import type { ExecutionPlan, Groupable, SegmentTiming } from '~/ani/core'
import { planStateOf } from '~/ani/core/plan_state'
import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import { type AnimationId, AnimationNode } from './base'
import { type Footprint, segmentFootprint } from './footprint'

declare const __ANI_DEV__: boolean

/**
 * The first member of a target container (`to`, a `keyframes` entry) that is
 * not a finite number, or `null` when every member is one. The caller throws
 * through `numericError` with that member as the subject: a member that is
 * not a number is a wrong type, a non-finite one is out of range (E1 (2)).
 */
export function badTargetMember(
    target: object
): { readonly value: unknown } | null {
    for (const value of Object.values(target)) {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            return { value }
        }
    }
    return null
}

function describe(value: unknown): string {
    return value === null ? 'null' : typeof value
}

export interface SegmentNodeProps<G extends Groupable> {
    readonly to: G
    readonly duration: number
    readonly timing?: SegmentTiming<G>
}

/**
 * Leaf node in the animation tree
 */
export class SegmentNode<G extends Groupable> extends AnimationNode<G> {
    readonly type = 'SEGMENT'
    readonly props: SegmentNodeProps<G>
    readonly footprint: Footprint

    constructor(
        props: SegmentNodeProps<G> & { id?: AnimationId },
        id?: AnimationId
    ) {
        const resolvedId = id === undefined ? props.id : id
        super(resolvedId)
        if (!Number.isFinite(props.duration) || props.duration < 0) {
            throw numericError(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `[SegmentNode] duration must be a finite number >= 0 (seconds), received ${props.duration}.`
                    : '',
                props.duration
            )
        }
        // Snapshot caller-owned numeric containers once. Plan/footprint caches
        // must never observe a later mutation through an input alias.
        const input = props.to
        const to = (
            input !== null && typeof input === 'object'
                ? Array.isArray(input)
                    ? input.slice()
                    : { ...input }
                : input
        ) as G
        if (typeof to !== 'object' || to === null) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `[SegmentNode] to must be an array or a record of finite numbers, received ${describe(props.to)}.`
                    : ''
            )
        }
        const bad = badTargetMember(to)
        if (bad !== null) {
            throw numericError(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `[SegmentNode] to must be an array or a record of finite numbers, received ${String(bad.value)} as a member.`
                    : '',
                bad.value
            )
        }
        const nodeProps: SegmentNodeProps<G> = {
            to: Object.freeze(to) as G,
            duration: props.duration,
            ...(props.timing !== undefined && { timing: props.timing }),
        }
        this.props = Object.freeze(nodeProps)
        this.footprint = segmentFootprint(to, props.duration)
    }

    public get duration(): number {
        return this.props.duration
    }

    public construct(plan: ExecutionPlan<G>, startTime: number): void {
        const state = planStateOf(plan)
        const slot = state.slot++
        state.slotStart[slot] ??= startTime
        plan.push({
            node: this,
            startTime: startTime,
            endTime: startTime + this.duration,
            slot,
        })
    }
}

/**
 * Single animation segment.
 *
 * @param props Animation config with optional node ID.
 */
export function ani<G extends Groupable>(
    props: SegmentNodeProps<G> & { id?: AnimationId }
): SegmentNode<G>
export function ani<G extends Groupable>(
    props: SegmentNodeProps<G> & { id?: AnimationId },
    ...extra: unknown[]
): SegmentNode<G> {
    if (extra.length > 0) {
        throw createAniError(
            TypeError,
            'ANI_REMOVED_API',
            __ANI_DEV__
                ? '[ani] Unexpected extra argument. Pass the id in the props: `ani({ to, duration, id })`.'
                : ''
        )
    }
    return new SegmentNode(props)
}
