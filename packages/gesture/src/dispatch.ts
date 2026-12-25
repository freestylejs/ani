/**
 * Handler isolation (G-3.2). Every entry into the package (a DOM listener, a
 * timer, a public method) and every user handler runs inside
 * {@link Dispatch.run} or {@link Dispatch.call}. A throwing handler does not
 * stop the other recognizers' events or terminals: its error is kept, and
 * the first one is rethrown when the outermost entry returns, so the host
 * reports it.
 *
 * {@link Dispatch.call} takes the function, its `this` and its argument
 * rather than a closure, so the pointermove path allocates nothing for
 * isolation (G-11.2, "Hot path").
 */
let depth = 0
let first: { error: unknown } | null = null

export const Dispatch = {
    run(entry: () => void): void {
        Dispatch.call(entry, undefined, undefined)
    },

    /** Calls `fn` on `self` with `arg`; returns whether it threw. */
    call<S, A>(fn: (this: S, arg: A) => void, self: S, arg: A): boolean {
        depth += 1
        let threw = false
        try {
            fn.call(self, arg)
        } catch (error) {
            first ??= { error }
            threw = true
        }
        depth -= 1
        if (depth === 0 && first !== null) {
            const { error } = first
            first = null
            throw error
        }
        return threw
    },
}
