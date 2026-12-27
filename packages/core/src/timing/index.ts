import { BezierTimingFunction } from './bezier'
import { LinearTimingFunction } from './linear'

export { BezierTimingFunction } from './bezier'
export { TimingFunction } from './function'
export { LinearTimingFunction } from './linear'

const bezier = (x1: number, y1: number, x2: number, y2: number) =>
    new BezierTimingFunction({ p2: { x: x1, y: y1 }, p3: { x: x2, y: y2 } })

/** The curves of CSS, for the layout engine. */
export const timing = {
    linear: () => new LinearTimingFunction(),
    ease: () => bezier(0.25, 0.1, 0.25, 1),
    easeIn: () => bezier(0.42, 0, 1, 1),
    easeOut: () => bezier(0, 0, 0.58, 1),
    easeInOut: () => bezier(0.42, 0, 0.58, 1),
} as const
