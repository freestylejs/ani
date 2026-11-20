import { perceptual, settleTime, spring } from './spring'

export type {
    SettleTolerance,
    Spring,
    SpringOptions,
} from './spring'

/**
 * Pure numeric physics: the physical spring, its settle time and perceptual
 * timeline (ARCHITECTURE §3). The release projection is gesture's `project`.
 */
export const physics = {
    /**
     * A physical spring of perceptual duration and bounce. `at(t, x0, v0)` is
     * the displacement from the target.
     */
    spring,
    /** First time a spring stays within the settle tolerances. */
    settleTime,
    /** Perceptual progress of a spring of perceptual duration `D`, 0–1. */
    perceptual,
} as const
