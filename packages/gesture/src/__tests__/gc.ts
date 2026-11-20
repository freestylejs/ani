/**
 * Forced collection for the retention tests (G-2.7), as the layout package's
 * gate does (`tests/release/retention_key.test.ts`): the flag is set at run
 * time, so no execArgv or config change is needed.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

setFlagsFromString('--expose_gc')
/** A full, synchronous collection. */
export const gc = runInNewContext('gc') as () => void

const tasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A weak reference is only collectable after the job that made it, so yield between collections. */
export async function collect(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await tasks()
        gc()
    }
}

export type Refs = Record<string, WeakRef<object>>

/** The names of the references whose target is still alive. */
export const alive = (refs: Refs): string[] =>
    Object.entries(refs)
        .filter(([, ref]) => ref.deref() !== undefined)
        .map(([name]) => name)
        .sort()

/** Weak references to every argument a handler received (events are objects the library built). */
export class Seen {
    readonly refs: WeakRef<object>[] = []
    record(value: object): void {
        this.refs.push(new WeakRef(value))
    }
    get alive(): number {
        return this.refs.filter((ref) => ref.deref() !== undefined).length
    }
}
