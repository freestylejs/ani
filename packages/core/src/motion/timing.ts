/** A way of moving as the layout engine reads it, which has a clockwork of its own. */
import { BezierTimingFunction } from '~/timing/bezier'
import { TimingFunction, type TimingFunctionContext } from '~/timing/function'
import { LinearTimingFunction } from '~/timing/linear'
import { wayOf } from './core'
import { type Curve, type How, pointsOf } from './how'

/** A curve of the application's own. Told apart by the function it is. */
class EaseTiming extends TimingFunction {
    readonly opt: { readonly ease: unknown }
    private readonly ease: Curve

    constructor(how: How) {
        super()
        this.opt = { ease: how.shape }
        this.ease = how.ease!
    }

    step(
        time: number,
        { from, to, duration }: TimingFunctionContext
    ): { value: number; endOfAnimation: boolean } {
        const progress =
            duration === 0 ? 1 : Math.max(0, Math.min(time / duration, 1))
        return {
            value: from + (to - from) * this.ease(progress),
            endOfAnimation: time >= duration,
        }
    }
}

export type Way =
    | {
          readonly type: 'spring'
          readonly duration: number
          readonly bounce: number
      }
    | {
          readonly type: 'timing'
          readonly duration: number
          readonly timing: TimingFunction
      }

const KNOWN = /*@__PURE__*/ new WeakMap<How, Way>()

/** What an `ani.spring(...)` or `ani.curve(...)` says, in the words of the layout engine. */
export function layoutWay(transition: unknown): Way {
    const how = wayOf(transition)
    let way = KNOWN.get(how)
    if (way === undefined) {
        way = read(how)
        KNOWN.set(how, way)
    }
    return way
}

function read(how: How): Way {
    const { duration, shape } = how
    if (how.type === 'spring')
        return { type: 'spring', duration, bounce: shape as number }
    if (typeof shape === 'function')
        return { type: 'timing', duration, timing: new EaseTiming(how) }
    const points = pointsOf(shape)
    return {
        type: 'timing',
        duration,
        timing:
            points === null
                ? new LinearTimingFunction()
                : new BezierTimingFunction({
                      p2: { x: points[0], y: points[1] },
                      p3: { x: points[2], y: points[3] },
                  }),
    }
}
