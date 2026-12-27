import { flush } from 'solid-js'

/** What an event does, and all that follows from it in the same task. */
export async function act(fn: () => unknown = () => undefined): Promise<void> {
    await fn()
    for (let i = 0; i < 10; i++) {
        flush()
        await Promise.resolve()
    }
}
