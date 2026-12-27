import {
    physics,
    type Spring,
    TimingFunction,
    type TimingFunctionContext,
} from '@freestylejs/ani-core'

/** The envelope settle of a unit release: |x| ≤ 1e-3 of the amplitude. */
const ENVELOPE = -Math.log(1e-3)

/**
 * A stateless spring-shaped curve for rows that need a sampled, non-bezier
 * curve over a segment (`ani.curve({ ease })`, WAAPI `linear()` easing): the
 * physical spring `{ duration: 1, bounce }` released at rest, time-scaled so its
 * envelope settle (1e-3 of the amplitude, `−ln(1e-3)/(ζω₀)`; `/ω₀` when
 * critically damped) falls on the segment's end: the stretched spring curve the
 * rows were calibrated on. `ani.spring` is not it: that one settles in its
 * own time.
 */
export class SpringCurve extends TimingFunction {
    private readonly spring: Spring
    private readonly settle: number

    public constructor(public readonly opt: { readonly bounce: number }) {
        super()
        this.spring = physics.spring({ duration: 1, bounce: opt.bounce })
        const { omega, zeta } = this.spring
        this.settle = ENVELOPE / (zeta === 1 ? omega : zeta * omega)
    }

    /** The same curve as a function of the progress, for `ani.curve`. */
    public readonly ease = (progress: number): number =>
        progress < 1 ? 1 - this.spring.at(progress * this.settle, 1, 0) : 1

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
