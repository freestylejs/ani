/**
 * The one authority that turns a public `spring` option into a `Spring`
 * (C-3.1), and the one bounded store of physical springs shared per numeric
 * `{ duration, bounce }` pair (C-3.4). A `Spring` is pure (C-3.2), so every
 * holder of the same pair may share one instance: timelines, followers and
 * channels resolve their springs here, and layout reaches the store through
 * `/adapter`. Only a pair `spring()` accepts is stored, so a call is accepted
 * or rejected the same way whatever ran before it (C-4.6). A lookup allocates
 * nothing: the pair is two nested number keys, never a string.
 */
import { createAniError } from '../error'
import { invalid, type Spring, type SpringOptions, spring } from './spring'

declare const __ANI_DEV__: boolean

/** Springs by duration, then by bounce. */
type Table = Map<number, Map<number, Spring>>

/**
 * A bounded store of springs in two generations: a lookup that misses the
 * current generation and hits the previous one moves its spring forward, and
 * a full current generation becomes the previous one. A spring used again
 * before a full generation of other springs has passed through is never
 * rebuilt, so a working set within the capacity stays shared whatever else
 * passes through; at most twice the capacity is held.
 */
export class SpringRegistry {
    private current: Table = new Map()
    private previous: Table = new Map()
    private size = 0

    /** @param capacity the springs of one generation. */
    public constructor(private readonly capacity: number) {}

    /**
     * The shared spring of the pair (`bounce` `undefined`, `null` and −0 are
     * 0, as `spring()` reads them), validated by `spring()` on first use.
     */
    public get(duration: number, bounce?: number | null): Spring {
        // −0 and an omitted bounce are the pair of 0, and are stored as it
        const b =
            bounce === undefined || bounce === null || bounce === 0 ? 0 : bounce
        const found = this.current.get(duration)?.get(b)
        if (found !== undefined) return found
        const kept = this.previous.get(duration)?.get(b)
        const value = kept ?? spring({ duration, bounce: b })
        this.store(duration, b, value)
        return value
    }

    /** How many springs the current generation holds (for tests and diagnostics). */
    public get count(): number {
        return this.size
    }

    private store(duration: number, bounce: number, value: Spring): void {
        if (this.size >= this.capacity) {
            this.previous = this.current
            this.current = new Map()
            this.size = 0
        }
        let byBounce = this.current.get(duration)
        if (byBounce === undefined) {
            byBounce = new Map()
            this.current.set(duration, byBounce)
        }
        byBounce.set(bounce, value)
        this.size += 1
    }
}

/** The process-wide registry (C-3.4); a bundler may drop it unused (C-1.4). */
const registry = /*@__PURE__*/ new SpringRegistry(256)

/**
 * The shared physical spring of `{ duration, bounce }` (C-3.4). Throws as
 * `spring()` does for an invalid pair.
 */
export function sharedSpring(duration: number, bounce?: number): Spring {
    return registry.get(duration, bounce)
}

/**
 * The spring a public `spring` option names (C-3.1): a `Spring` as given,
 * `{ duration, bounce }` as the shared spring of the pair (C-3.4). The
 * removed `{ m, k, c }` form throws `ANI_REMOVED_API` (`TypeError`) naming
 * `owner`; an object that is half a `Spring` throws `ANI_INVALID_CONFIG`;
 * every other invalid input throws as `spring()` does.
 */
export function springOf(
    source: SpringOptions | Spring,
    owner: string
): Spring {
    if (typeof source !== 'object' || source === null) {
        // not an object: `spring()` names the wrong type
        return spring(source as SpringOptions)
    }
    const candidate = source as Partial<Spring>
    if (typeof candidate.at === 'function') {
        if (
            typeof candidate.velocity !== 'function' ||
            typeof candidate.settleTime !== 'function'
        ) {
            throw invalid(
                __ANI_DEV__
                    ? `[${owner}] a Spring must provide callable "at", "velocity", and "settleTime" methods.`
                    : '',
                source
            )
        }
        return source as Spring
    }
    if ('m' in source || 'k' in source || 'c' in source) {
        throw createAniError(
            TypeError,
            'ANI_REMOVED_API',
            __ANI_DEV__
                ? `[${owner}] a spring is \`{ duration, bounce }\` (ARCHITECTURE C-3.1); the \`{ m, k, c }\` form was removed. SwiftUI \`response\` is \`duration\`, \`dampingFraction ζ\` is \`bounce = 1 − ζ\` (ζ ≤ 1) or \`1/ζ − 1\` (ζ > 1).`
                : ''
        )
    }
    if (
        'at' in source ||
        'velocity' in source ||
        'settleTime' in source ||
        'omega' in source ||
        'zeta' in source
    ) {
        throw invalid(
            __ANI_DEV__
                ? `[${owner}] a Spring must provide callable "at", "velocity", and "settleTime" methods.`
                : '',
            source
        )
    }
    return registry.get(source.duration, source.bounce)
}
