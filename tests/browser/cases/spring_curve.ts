import {
    physics,
    type Spring,
    TimingFunction,
    type TimingFunctionContext,
} from '@freestylejs/ani-core'

const SETTLE = { position: 1e-3, speed: 1e-3 }

/**
 * A stateless spring-shaped curve for rows that need a sampled, non-bezier
 * curve over a segment (layout `type: 'timing'`, WAAPI `linear()` easing): the
 * physical spring `{ duration: 1, bounce }` released at rest, time-scaled so it
 * settles at the segment's end. Layout's physical spring is `type: 'spring'`
 * and core's is `timing.spring` (stateful, real time); this is neither.
 */
export class SpringCurve extends TimingFunction {
    private readonly spring: Spring
    private readonly settle: number

    public constructor(public readonly opt: { readonly bounce: number }) {
        super()
        this.spring = physics.spring({ duration: 1, bounce: opt.bounce })
        this.settle = this.spring.settleTime(1, 0, SETTLE)
    }

    public step(
        time: number,
        context: TimingFunctionContext
    ): { value: number; endOfAnimation: boolean } {
        if (!(time < context.duration)) {
            return { value: context.to, endOfAnimation: true }
        }
        const tau = (Math.max(time, 0) / context.duration) * this.settle
        const left = this.spring.at(tau, 1, 0)
        return {
            value: context.to + (context.from - context.to) * left,
            endOfAnimation: false,
        }
    }
}

export function springCurve(bounce: number): SpringCurve {
    return new SpringCurve({ bounce })
}
