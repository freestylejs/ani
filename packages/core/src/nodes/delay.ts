import type { AnimationId } from './base'
import { SegmentNode } from './segment'

type PreserveRecord = Record<string, any>

/**
 * Options for configuring a delay node.
 */
export interface DelayOptions {
    /** Optional identifier for the node. */
    id?: AnimationId
}

/**
 * Creates a pause in an animation sequence.
 * @param duration Duration of the delay in `seconds`.
 * @param options Optional `{ id }`.
 */
export function delay(
    duration: number,
    options?: DelayOptions
): SegmentNode<PreserveRecord> {
    return new SegmentNode<PreserveRecord>({ to: {}, duration }, options?.id)
}
