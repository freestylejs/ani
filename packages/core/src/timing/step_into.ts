import type { TimingFunction, TimingFunctionContext } from './function'

/**
 * The engine's call of the built-in stepped timing (`SpringTimingFunction`),
 * without the result object a step returns: `STEP_IO[0]` is the time the call
 * takes, and the call leaves the value in `STEP_IO[1]` and 1 or 0 for
 * `endOfAnimation` in `STEP_IO[2]`.
 */
export const STEP_IO = /*@__PURE__*/ new Float64Array(3)

/**
 * That timing's class and its step. Set by its constructor, so a bundle that
 * never builds one carries none.
 */
export let steppedClass: unknown = null
export let stepInto:
    | ((timing: TimingFunction, context: TimingFunctionContext) => void)
    | null = null

export function noteStepInto(
    of: unknown,
    into: (timing: TimingFunction, context: TimingFunctionContext) => void
): void {
    steppedClass = of
    stepInto = into
}
