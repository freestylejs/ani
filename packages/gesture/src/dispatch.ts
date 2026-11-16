/**
 * Handler isolation (G-3.2). Every entry into the package (a DOM listener, a
 * timer, a public method) runs inside {@link Dispatch.run}; every user handler
 * runs inside {@link Dispatch.isolate}. A throwing handler does not stop the
 * other recognizers' events or terminals: its error is kept, and the first one
 * is rethrown when the outermost entry returns, so the host reports it.
 */
let depth = 0
let first: { error: unknown } | null = null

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
        if (depth === 0 && first) {
            const { error } = first
            first = null
            throw error
        }
        return result
    },

    /** Runs `handler`; returns whether it threw (the error is kept for {@link run}). */
    isolate(handler: () => void): boolean {
        if (depth === 0) {
            // Outside any entry: still keep the remaining work going, then rethrow.
            let threw = false
            Dispatch.run(() => {
                threw = Dispatch.isolate(handler)
            })
            return threw
        }
        try {
            handler()
            return false
        } catch (error) {
            first ??= { error }
            return true
        }
    },
}
