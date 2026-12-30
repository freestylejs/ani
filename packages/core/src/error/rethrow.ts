/**
 * Tells an error of the application's own function as an uncaught one, in a
 * microtask: the frame, the motion, and everyone else's functions, go on.
 */
export function rethrow(error: unknown): void {
    queueMicrotask(() => {
        throw error
    })
}
