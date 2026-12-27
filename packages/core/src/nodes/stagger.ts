import { numericError } from '~/error/numeric'
import type { NodeOptions } from './base'
import {
    type CompositionChildren,
    CompositionNode,
    type CompositionPlan,
} from './composition'
import {
    assertNoEndlessOverlap,
    type Footprint,
    mergeFootprints,
} from './footprint'

declare const __ANI_DEV__: boolean

/**
 * Options for configuring a stagger node.
 */
export interface StaggerOptions extends NodeOptions {
    /** Fixed delay between each child start time, in seconds. */
    offset: number
}

/**
 * Composition node that runs its children with a fixed delay between each start time.
 */
export class StaggerNode<
    const Children extends CompositionChildren,
> extends CompositionNode<Children> {
    readonly type = 'STAGGER'
    readonly duration: number
    readonly offset: number
    readonly footprint: Footprint

    constructor(children: Children, options: StaggerOptions) {
        const { offset } = options
        if (!Number.isFinite(offset) || offset < 0) {
            throw numericError(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `[stagger] offset must be a finite number >= 0 (seconds), received ${offset}.`
                    : '',
                offset
            )
        }
        super(children, options.timing, options.id)

        this.offset = offset
        // True temporal coverage: each child ends at (i * offset + duration).
        // Plain loop: spreading into Math.max overflows the stack for large
        // child counts.
        let duration = 0
        for (let i = 0; i < children.length; i++) {
            const end = i * offset + children[i]!.duration
            if (end > duration) duration = end
        }
        this.duration = duration

        const placed = this.children.map((child, i) => ({
            footprint: child.footprint,
            offset: i * offset,
        }))
        assertNoEndlessOverlap('stagger', placed)
        this.footprint = mergeFootprints(placed)
    }

    public construct(plan: CompositionPlan<Children>, startTime: number): void {
        let currentTime = startTime
        for (const child of this.children) {
            child.construct(plan, currentTime)
            currentTime += this.offset
        }
    }
}

/**
 * Stagger composition animation
 * @param children Stagger children nodes.
 * @param options `{ offset, timing, id }`: offset between child start times in seconds, timing inherited by children without their own, optional node ID.
 */
export function stagger<const Children extends CompositionChildren>(
    children: Children,
    options: StaggerOptions
): StaggerNode<Children> {
    return new StaggerNode(children, options)
}
