import type { AnimationClockInterface, RunResult } from '@freestylejs/ani-core'
import { ExitWatchdog } from './exit_watchdog'
import { linkPresence } from './presence_link'
import type { PresenceExitResult, PresenceHandle } from './types'

/** The watchdog's limit (s) when the exit has no finite duration (§9.6). */
const ENDLESS_MAX_EXIT = 10

/** An exit that has started: how it ends, and how long it takes. */
interface Leaving {
    readonly finished: Promise<RunResult>
    readonly duration: number
    /** Stops it where the watchdog's limit is reached. */
    stop(): void
}

/**
 * One element's phase, its pending exit and the layout crossfades that exit
 * must outlive (presence_link.ts): what both forms of `createPresence` keep
 * beside the motion they play. The exit and its watchdog run on one clock.
 */
export class PresenceLife {
    phase: PresenceHandle['phase'] = 'present'
    disposed = false
    /** Counts the phases: what an earlier one still answers says nothing now. */
    #turn = 0
    #pending: Promise<PresenceExitResult> | null = null
    #resolve: ((result: PresenceExitResult) => void) | null = null
    readonly #maxExit: number | undefined
    readonly #watchdog: ExitWatchdog
    readonly #holds = new Set<Promise<void>>()
    readonly #unlink: () => void

    constructor(
        element: HTMLElement,
        opacity: boolean,
        clock: AnimationClockInterface,
        maxExit: number | undefined
    ) {
        this.#maxExit = maxExit
        this.#watchdog = new ExitWatchdog(clock)
        const life = this
        const holds = this.#holds
        this.#unlink = linkPresence(element, {
            // an ended exit is still leaving: the element waits for its owner to
            // unmount it (a reduced-motion exit ends before the flush that pairs it)
            get exiting() {
                return life.phase === 'exiting' || life.phase === 'exited'
            },
            opacity,
            hold(until) {
                holds.add(until)
                void until.then(() => holds.delete(until))
            },
        })
    }

    /** Begins a phase; the answer says whether it is still the one. */
    #begin(phase: PresenceHandle['phase']): () => boolean {
        const mine = ++this.#turn
        this.phase = phase
        return () => mine === this.#turn && !this.disposed
    }

    /** Begins an entrance; it turns back an exit under way. */
    enter(): () => boolean {
        if (this.phase === 'exiting') this.#left('interrupted')
        return this.#begin('entering')
    }

    /** The exit under way, if there is one. */
    get pending(): Promise<PresenceExitResult> | null {
        return this.#pending
    }

    /** Begins an exit, played by `start`. */
    exit(start: () => Leaving): Promise<PresenceExitResult> {
        const current = this.#begin('exiting')
        const promise = new Promise<PresenceExitResult>((resolve) => {
            this.#resolve = resolve
        })
        this.#pending = promise
        const { finished, duration, stop } = start()
        void finished.then(async (result) => {
            // the release waits for every crossfade on this element
            while (result === 'ended' && this.#holds.size > 0 && current())
                await Promise.all(this.#holds)
            if (!current()) return
            this.#left(
                result === 'ended'
                    ? 'exited'
                    : result === 'disposed'
                      ? 'disposed'
                      : 'interrupted'
            )
        })
        this.#watchdog.arm(
            this.#maxExit ??
                (Number.isFinite(duration) ? duration + 1 : ENDLESS_MAX_EXIT),
            () => {
                if (!current()) return
                this.#turn++
                stop()
                this.#left('timeout')
            }
        )
        return promise
    }

    #left(result: PresenceExitResult): void {
        if (result === 'exited' || result === 'timeout') this.phase = 'exited'
        this.#watchdog.disarm()
        const resolve = this.#resolve
        this.#resolve = null
        this.#pending = null
        resolve?.(result)
    }

    dispose(): void {
        this.disposed = true
        this.#left('disposed')
        this.phase = 'exited'
        this.#unlink()
    }
}
