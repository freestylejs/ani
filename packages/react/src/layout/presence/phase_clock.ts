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
 * New presence phases join the clock selected by their commit. A departing
 * timeline or watchdog still unsubscribes from the clock it joined.
 */
export class PresencePhaseClock implements AnimationClockInterface {
    private readonly subscriptions = new Map<Animatable, Clock>()

    constructor(public current: Clock) {}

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
        const clock = this.subscriptions.get(animatable) ?? this.current
        clock.subscribe(animatable)
        this.subscriptions.set(animatable, clock)
    }

    unsubscribe(animatable: Animatable): void {
        this.subscriptions.get(animatable)?.unsubscribe(animatable)
        this.subscriptions.delete(animatable)
    }
}
