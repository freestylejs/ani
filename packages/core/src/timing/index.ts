export * from './bezier'
export * from './function'
export * from './linear'
export * from './spring'

import type { Spring, SpringOptions } from '~/physics/spring'
import * as Bezier from './bezier'
import { LinearTimingFunction } from './linear'
import { SpringTimingFunction, type SpringTimingOptions } from './spring'

/**
 * Core timing function presets.
 */
export const timing = {
    /**
     * Creates a new Bezier timing function instance.
     *
     * @param {Bezier.BezierTimingFunctionOpt} opt - Options for configuring the Bezier curve.
     */
    bezier: (opt: Bezier.BezierTimingFunctionOpt) =>
        new Bezier.BezierTimingFunction(opt),

    /**
     * The physical spring `{ duration, bounce }` (or a `physics.spring`) as a
     * timing: closed form in real time, seeded with the timeline's velocity,
     * ending when settled (`options.tolerance`, 1e-3 by default) or at the
     * segment's duration.
     */
    spring: (spring: SpringOptions | Spring, options?: SpringTimingOptions) =>
        new SpringTimingFunction(spring, options),

    /**
     * Creates linear timing function instance.
     */
    linear: () => new LinearTimingFunction(),

    /**
     * Standard CSS 'ease' timing function (0.25, 0.1, 0.25, 1.0).
     */
    ease: () =>
        new Bezier.BezierTimingFunction({
            p2: { x: 0.25, y: 0.1 },
            p3: { x: 0.25, y: 1.0 },
        }),

    /**
     * Standard CSS 'ease-in' timing function (0.42, 0, 1.0, 1.0).
     */
    easeIn: () =>
        new Bezier.BezierTimingFunction({
            p2: { x: 0.42, y: 0 },
            p3: { x: 1.0, y: 1.0 },
        }),

    /**
     * Standard CSS 'ease-out' timing function (0, 0, 0.58, 1.0).
     */
    easeOut: () =>
        new Bezier.BezierTimingFunction({
            p2: { x: 0, y: 0 },
            p3: { x: 0.58, y: 1.0 },
        }),

    /**
     * Standard CSS 'ease-in-out' timing function (0.42, 0, 0.58, 1.0).
     */
    easeInOut: () =>
        new Bezier.BezierTimingFunction({
            p2: { x: 0.42, y: 0 },
            p3: { x: 0.58, y: 1.0 },
        }),
} as const
