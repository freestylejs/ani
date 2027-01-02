import { Core, type CoreOptions } from './core'
import type { AniStyle } from './css'
import { STRAIGHT } from './how'
import type { Render, Target } from './look'
import type { Run } from './run'
import type { Initial, On, Options, ValueOn, ValuesOf } from './types'

/** One set of keys that move together or apart. */
export class Value extends Core {
    timeline(motion: unknown, how?: unknown): Run {
        return this.prepare(motion, how)
    }

    scrub(motion: unknown, progress: () => number): Run {
        return this.prepare(motion, STRAIGHT).scrub(progress)
    }

    bind(target: Target, render?: Render | AniStyle): () => void {
        return this.bindAt(0, target, render)
    }

    /** One number, as it is now: nothing is made to read it. */
    get(name: string): number {
        return this.readAt(0, name)
    }
}

/** A value that moves: it is given definitions, and draws itself on what it is bound to. */
export function value<const I extends Initial, E extends On = undefined>(
    initial: I,
    options: Options<ValuesOf<I>, E> = {}
): ValueOn<E, ValuesOf<I>> {
    return new Value(
        initial,
        1,
        options as CoreOptions,
        true
    ) as unknown as ValueOn<E, ValuesOf<I>>
}
