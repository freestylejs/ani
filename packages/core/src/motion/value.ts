import { Core, type CoreOptions } from './core'
import { STRAIGHT } from './how'
import type { Render, Target } from './look'
import type { Run } from './run'
import type { AniValue, Initial, Options, ValuesOf } from './types'

/** One set of keys that move together or apart. */
export class Value extends Core {
    timeline(motion: unknown, how?: unknown): Run {
        return this.prepare(motion, how)
    }

    scrub(motion: unknown, progress: () => number): Run {
        return this.prepare(motion, STRAIGHT).scrub(progress)
    }

    bind(target: Target, render?: Render): () => void {
        return this.bindAt(0, target, render)
    }
}

/** A value that moves: it is given definitions, and draws itself on what it is bound to. */
export function value<const I extends Initial>(
    initial: I,
    options: Options<ValuesOf<I>> = {}
): AniValue<ValuesOf<I>> {
    return new Value(
        initial,
        1,
        options as CoreOptions,
        true
    ) as unknown as AniValue<ValuesOf<I>>
}
