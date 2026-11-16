/**
 * Handler isolation (G-3.2). Every entry into the package (a DOM listener, a
 * timer, a public method) runs inside {@link Dispatch.run} or
 * {@link Dispatch.call}; every user handler runs inside
 * {@link Dispatch.isolate} or {@link Dispatch.call}. A throwing handler does
 * not stop the other recognizers' events or terminals: its error is kept, and
 * the first one is rethrown when the outermost entry returns, so the host
 * reports it.
 *
 * {@link Dispatch.call} takes the function, its `this` and its argument
 * rather than a closure, so the pointermove path allocates nothing for
 * isolation (G-11.2, "Hot path").
 */
let depth = 0
let first: { error: unknown } | null = null

/** Outside every entry, rethrows the first kept error. */
function settle(): void {
    if (depth > 0 || !first) return
    const { error } = first
    first = null
    throw error
}

export const Dispatch = {
    run<T>(entry: () => T): T {
        depth += 1
        let result: T
        try {
            result = entry()
        } catch (error) {
            first ??= { error }
            result = undefined as T
        } finally {
            depth -= 1
        }
        settle()
        return result
    },

    /** Runs `handler`; returns whether it threw (the error is kept for {@link run}). */
    isolate(handler: () => void): boolean {
        return Dispatch.call(handler, undefined, undefined)
    },

    /**
     * Calls `fn` (when there is one) on `self` with `arg`, isolated; returns
     * whether it threw. Outside every entry it is the entry: the error is
     * rethrown once the call is done.
     */
    call<S, A>(
        fn: ((this: S, arg: A) => void) | undefined,
        self: S,
        arg: A
    ): boolean {
        depth += 1
        let threw = false
        try {
            fn?.call(self, arg)
        } catch (error) {
            first ??= { error }
            threw = true
        } finally {
            depth -= 1
        }
        settle()
        return threw
    },
}
