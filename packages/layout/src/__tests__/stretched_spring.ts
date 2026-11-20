import {
    TimingFunction,
    type TimingFunctionContext,
} from '@freestylejs/ani-core'

/** Mass-spring-damper constants of the test curve. */
export interface MassSpringDamper {
    readonly m: number
    readonly k: number
    readonly c: number
}

const TOLERANCE = 1e-3

/**
 * A stateless overshooting curve for the layout tests: a mass-spring-damper
 * released at rest, time-stretched so its settle time fills the segment.
 * Layout's `type: 'timing'` takes stateless curves only (`timing.spring` is the
 * stateful physical spring, which layout spells `type: 'spring'`), so the
 * tests that need a non-bezier, sampled curve with overshoot use this one.
 */
export class StretchedSpringCurve extends TimingFunction {
    public constructor(public readonly opt: MassSpringDamper) {
        super()
    }

    public step(
        time: number,
        context: TimingFunctionContext
    ): { value: number; endOfAnimation: boolean } {
        const { m, k, c } = this.opt
        const d0 = context.from - context.to
        const wN = Math.sqrt(k / m)
        const zeta = c / (2 * Math.sqrt(m * k))
        const settle =
            zeta === 1
                ? (-1 / wN) * Math.log(TOLERANCE)
                : (-1 / (zeta * wN)) * Math.log(TOLERANCE)
        const t = context.duration ? (settle / context.duration) * time : time
        let value: number
        if (zeta < 1) {
            const wd = wN * Math.sqrt(1 - zeta ** 2)
            value =
                Math.exp(-zeta * wN * t) *
                (d0 * Math.cos(wd * t) +
                    (zeta / Math.sqrt(1 - zeta ** 2)) * d0 * Math.sin(wd * t))
        } else if (zeta === 1) {
            value = (d0 + wN * d0 * t) * Math.exp(-wN * t)
        } else {
            const delta = Math.sqrt(zeta ** 2 - 1)
            const l1 = -zeta * wN + wN * delta
            const l2 = -zeta * wN - wN * delta
            const c2 = (-l1 * d0) / (l2 - l1)
            value = (d0 - c2) * Math.exp(l1 * t) + c2 * Math.exp(l2 * t)
        }
        return { value: value + context.to, endOfAnimation: t >= settle }
    }
}

export function stretchedSpring(opt: MassSpringDamper): StretchedSpringCurve {
    return new StretchedSpringCurve(opt)
}
