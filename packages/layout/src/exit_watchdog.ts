import type { Animatable, AnimationClockInterface } from '@freestylejs/ani-core'
import { DEV } from './env'
import { invalidOptions } from './motion'

/**
 * `maxExit` validated (ARCHITECTURE §9.6): a finite number of seconds ≥ 0 or
 * `Infinity`, else `ANI_INVALID_OPTIONS`. `undefined` keeps the caller's
 * default.
 */
export function resolveMaxExit(
    value: unknown,
    owner: string
): number | undefined {
    const limit = value as number | undefined
    if (limit === undefined || limit >= 0) return limit
    throw invalidOptions(
        'range',
        DEV
            ? `${owner}: \`maxExit\` must be a finite number of seconds >= 0 or Infinity, received ${limit}.`
            : ''
    )
}

/**
 * The presence exit watchdog (ARCHITECTURE §9.6): one `Animatable` on the
 * presence's clock, subscribed only while armed. It adds each frame's `dt`
 * (seconds) and fires once the sum reaches the limit, so it follows the clock's
 * `timeScale`, stands still with a paused clock or a hidden document (the
 * clock's lag rule), and is driven by a manual clock's frames. No wall timer.
 */
export class ExitWatchdog implements Animatable {
    readonly #clock: AnimationClockInterface
    #elapsed = 0
    #limit = Infinity
    #onExpire: (() => void) | null = null

    constructor(clock: AnimationClockInterface) {
        this.#clock = clock
    }

    /** Whether a sum is running. */
    get armed(): boolean {
        return this.#onExpire !== null
    }

    /**
     * Starts a fresh sum toward `limit` seconds; `onExpire` runs once when it is
     * reached. An `Infinity` limit arms nothing. Re-arming drops the previous
     * sum and callback.
     */
    arm(limit: number, onExpire: () => void): void {
        this.disarm()
        if (limit === Infinity) return
        this.#elapsed = 0
        this.#limit = limit
        this.#onExpire = onExpire
        this.#clock.subscribe(this)
    }

    /** Stops the sum without firing. Idempotent. */
    disarm(): void {
        if (this.#onExpire === null) return
        this.#onExpire = null
        this.#clock.unsubscribe(this)
    }

    update(dt: number): void {
        if (this.#onExpire === null) return
        this.#elapsed += dt
        if (this.#elapsed < this.#limit) return
        const expire = this.#onExpire
        this.disarm()
        expire()
    }
}
