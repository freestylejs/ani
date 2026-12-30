import {
    type Animatable,
    type AnimationClockInterface,
    type Clock,
    defaultClock,
} from '@freestylejs/ani-core'

/**
 * The presence clock by the one-clock rule (layout ARCHITECTURE §9.6): an
 * explicit `clock` wins, else the enclosing `LayoutGroup`'s, else
 * `defaultClock`. The exit and its watchdog run on it.
 */
export function presenceClock(
    explicit: AnimationClockInterface | undefined,
    group: AnimationClockInterface | undefined
): AnimationClockInterface {
    return explicit ?? group ?? defaultClock
}

/**
 * The clock of one element's presence: each phase runs on the clock its commit
 * selected. What is still moving when a phase starts on another clock goes on
 * there, from where it is.
 */
export class PresencePhaseClock implements AnimationClockInterface {
    readonly #subscribed = new Set<Animatable>()
    #current: Clock

    constructor(current: Clock) {
        this.#current = current
    }

    get current(): Clock {
        return this.#current
    }

    set current(clock: Clock) {
        const before = this.#current
        if (clock === before) return
        this.#current = clock
        for (const animatable of this.#subscribed) {
            before.unsubscribe(animatable)
            clock.subscribe(animatable)
        }
    }

    get reducedMotion(): boolean {
        return this.current.reducedMotion
    }

    now(): number {
        return this.current.now()
    }

    startDelta(origin: number): number {
        return this.current.startDelta(origin)
    }

    subscribe(animatable: Animatable): void {
        this.#subscribed.add(animatable)
        this.#current.subscribe(animatable)
    }

    unsubscribe(animatable: Animatable): void {
        if (this.#subscribed.delete(animatable))
            this.#current.unsubscribe(animatable)
    }
}
