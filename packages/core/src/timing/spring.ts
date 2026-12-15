import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import { springOf } from '~/physics/registry'
import type { SettleTolerance, Spring, SpringOptions } from '~/physics/spring'
import { TimingFunction, type TimingFunctionContext } from './function'

declare const __ANI_DEV__: boolean

/** `timing.spring`'s settling rule, in the animated values' units. */
export interface SpringTimingOptions {
    /**
     * The segment ends once the displacement stays within `position` and the
     * speed within `speed` (units/s).
     * @default { position: 1e-3, speed: 1e-3 }
     */
    readonly tolerance?: SettleTolerance | undefined
}

const DEFAULT_TOLERANCE = 1e-3

interface SpringTimingState {
    /** the segment the cached settle time belongs to */
    from: number
    to: number
    seed: number
    /** exact time after which the motion stays within the tolerances */
    settle: number
    /** velocity at the last queried time (units/s), read by the runtime */
    velocity: number
}

function tolerance(
    value: number | undefined,
    name: 'position' | 'speed'
): number {
    if (value === undefined) return DEFAULT_TOLERANCE
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value
    }
    throw numericError(
        'ANI_INVALID_CONFIG',
        __ANI_DEV__
            ? `[timing.spring] \`tolerance.${name}\` must be a finite number > 0, received ${String(value)}.`
            : '',
        value
    )
}

/**
 * The physical spring as a timing (core ARCHITECTURE C-3.1, C-7): the segment
 * moves from `from` to `to` on `physics.spring` in closed form, in real time,
 * seeded with the timeline's velocity (`play({ velocity })`, a retarget over a
 * running spring). Ends at the exact settle time or at the segment `duration`,
 * whichever is first, and lands on `to`. A pure function of the queried time:
 * frame-rate independent and exact under seek.
 */
export class SpringTimingFunction extends TimingFunction {
    public override readonly stateful = true
    /** The physical spring this timing evaluates. */
    public readonly spring: Spring
    private readonly position: number
    private readonly speed: number
    private readonly standaloneState: Partial<SpringTimingState> = {}

    public constructor(
        spring: SpringOptions | Spring,
        options: SpringTimingOptions = {}
    ) {
        super()
        this.spring = springOf(spring, 'timing.spring')
        if (typeof options !== 'object' || options === null) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[timing.spring] options must be an object, received ${String(options)}.`
                    : ''
            )
        }
        const settle = options.tolerance ?? {}
        this.position = tolerance(settle.position, 'position')
        this.speed = tolerance(settle.speed, 'speed')
    }

    public step(
        time: number,
        context: TimingFunctionContext
    ): { value: number; endOfAnimation: boolean } {
        const s = (context.state ??
            this.standaloneState) as Partial<SpringTimingState>
        const { from, to } = context
        const seed = context.velocity ?? 0
        if (s.from !== from || s.to !== to || s.seed !== seed) {
            s.from = from
            s.to = to
            s.seed = seed
            s.settle = this.spring.settleTime(from - to, seed, {
                position: this.position,
                speed: this.speed,
            })
        }
        if (time >= context.duration || time >= s.settle!) {
            s.velocity = 0
            return { value: to, endOfAnimation: true }
        }
        const x0 = from - to
        s.velocity = this.spring.velocity(time, x0, seed)
        return {
            value: to + this.spring.at(time, x0, seed),
            endOfAnimation: false,
        }
    }
}
