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
import { type Spring, type SpringOptions, spring } from './spring'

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
     * The shared spring of the pair (an omitted `bounce` and −0 are 0),
     * validated by `spring()` on first use.
     */
    public get(duration: number, bounce?: number): Spring {
        const b = bounce === undefined || bounce === 0 ? 0 : bounce
        const found = this.current.get(duration)?.get(b)
        if (found !== undefined) return found
        const value =
            this.previous.get(duration)?.get(b) ??
            spring({ duration, bounce: b })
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
 * `{ duration, bounce }` as the shared spring of the pair (C-3.4).
 */
export function springOf(source: SpringOptions | Spring): Spring {
    return 'at' in source
        ? source
        : registry.get(source.duration, source.bounce)
}
