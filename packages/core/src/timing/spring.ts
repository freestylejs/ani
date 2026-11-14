import { numericError } from '~/error/numeric'
import { TimingFunction, type TimingFunctionContext } from './function'

declare const __ANI_DEV__: boolean

export interface SpringTimingFunctionOpt {
    /**
     * Mass constant.
     */
    m: number
    /**
     * Spring constant.
     */
    k: number
    /**
     * Damping constant.
     */
    c: number
    /**
     * End of spring animation threshold.
     * @default 1e-3
     */
    tolerance?: number
}
export class SpringTimingFunction extends TimingFunction {
    public readonly opt: SpringTimingFunctionOpt

    public constructor(opt: SpringTimingFunctionOpt) {
        super()
        const { m, k, c } = opt as { m: unknown; k: unknown; c: unknown }
        if (
            typeof m !== 'number' ||
            typeof k !== 'number' ||
            typeof c !== 'number' ||
            !(m > 0) ||
            !(k > 0) ||
            !(c >= 0)
        ) {
            throw numericError(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `[SpringTimingFunction] requires m > 0, k > 0 and c >= 0, received m=${opt.m}, k=${opt.k}, c=${opt.c}.`
                    : '',
                opt.m,
                opt.k,
                opt.c
            )
        }
        const DEFAULT_TOLERANCE = 1e-3 as const
        // own copy: never mutate (or alias) the caller's option object
        this.opt = { ...opt, tolerance: opt.tolerance || DEFAULT_TOLERANCE }
    }

    public step(
        time: number,
        context: TimingFunctionContext
    ): {
        value: number
        endOfAnimation: boolean
    } {
        // mass-spring-damper
        // ODE
        const m = this.opt.m
        const k = this.opt.k
        const c = this.opt.c
        const tolerance = this.opt.tolerance!

        // Initial D
        const d0 = context.from - context.to

        const wN = Math.sqrt(k / m)
        const zetta = c / (2 * Math.sqrt(m * k))

        if (zetta === 0) {
            // Undamped: never settles, so the settling-time scaling below is
            // undefined (Infinity * 0 = NaN at time 0). Run in natural time
            // and end with the segment duration.
            return {
                value: d0 * Math.cos(wN * time) + context.to,
                endOfAnimation: time >= context.duration,
            }
        }

        if (zetta < 1) {
            // under-damped system
            const settlingTime = (-1 / (zetta * wN)) * Math.log(tolerance)
            const t = context?.duration
                ? (settlingTime / context.duration) * time
                : time

            const C1 = d0
            const C2 = (zetta / Math.sqrt(1 - zetta ** 2)) * d0
            const ode =
                Math.exp(-zetta * wN * t) *
                    (C1 * Math.cos(wN * Math.sqrt(1 - zetta ** 2) * t) +
                        C2 * Math.sin(wN * Math.sqrt(1 - zetta ** 2) * t)) +
                context.to

            return {
                value: ode,
                // Envelope-based: amplitude is bounded by |d0| * tolerance past
                // the settling time, which makes the predicate sticky.
                endOfAnimation: t >= settlingTime,
            }
        }

        if (zetta === 1) {
            // critically-damped system
            const settlingTime = (-1 / wN) * Math.log(tolerance)
            const t = context?.duration
                ? (settlingTime / context.duration) * time
                : time

            const C1 = d0
            const C2 = wN * d0
            const ode = (C1 + C2 * t) * Math.exp(-wN * t) + context.to

            return {
                value: ode,
                endOfAnimation: t >= settlingTime,
            }
        }

        // overdamped system (zetta > 1)
        const settlingTime = (-1 / (zetta * wN)) * Math.log(tolerance)
        const t = context?.duration
            ? (settlingTime / context.duration) * time
            : time

        const delta = Math.sqrt(zetta ** 2 - 1)
        const lambda1 = -zetta * wN + wN * delta
        const lambda2 = -zetta * wN - wN * delta

        const C2 = (-lambda1 * d0) / (lambda2 - lambda1)
        const C1 = d0 - C2

        // ODE solution
        const ode =
            C1 * Math.exp(lambda1 * t) + C2 * Math.exp(lambda2 * t) + context.to

        return {
            value: ode,
            endOfAnimation: t >= settlingTime,
        }
    }
}
