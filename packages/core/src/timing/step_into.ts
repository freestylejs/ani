import type { TimingFunctionContext } from './function'

/*
 * The engine's call of a built-in stepped timing, without the result object
 * a step returns: `STEP_IO[0]` is the time the call takes, and the call
 * leaves the value in `STEP_IO[1]` and 1 or 0 for `endOfAnimation` in
 * `STEP_IO[2]`. `stepInto(self, context)` makes the same reads and calls,
 * in the same order, as `intoStep.call(self, time, context)`; a runtime
 * that finds `intoStep` as a timing's `step` calls it instead. Registered by
 * the timing's constructor, so a bundle that never builds one carries none.
 */
export const STEP_IO = /*@__PURE__*/ new Float64Array(3)
export let intoStep: unknown = null
export let stepInto:
    | ((self: unknown, context: TimingFunctionContext) => void)
    | null = null

/** Registers a built-in step and its `STEP_IO` form (the first one stays). */
export function noteStepInto(
    step: unknown,
    into: (self: unknown, context: TimingFunctionContext) => void
): void {
    if (intoStep !== null) return
    intoStep = step
    stepInto = into
}
