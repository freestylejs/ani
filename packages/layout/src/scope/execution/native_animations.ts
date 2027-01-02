import { restyled } from '../../realize/waapi'
import type { Track } from '../../solve'
import type { Participant } from '../model'

/** Owns the running WAAPI animation map. */
export class NativeAnimations {
    /** The running animation of each WAAPI track, with the track it draws. */
    readonly #animations = new Map<
        Participant,
        { readonly animation: Animation; readonly track: Track }
    >()

    stop(p: Participant): void {
        const running = this.#animations.get(p)
        if (!running) return
        this.#animations.delete(p)
        running.animation.cancel()
    }

    /**
     * Each WAAPI track's elapsed time is its animation's, and the page's rects
     * follow: WebKit leaves an element that its compositor moves where the
     * main thread last styled it, until its animation is set again.
     */
    syncElapsed(): void {
        for (const [p, { animation }] of this.#animations) {
            if (p.drive) p.drive.elapsed = restyled(animation)
        }
    }

    adopt(p: Participant, animation: Animation, track: Track): void {
        this.#animations.set(p, { animation, track })
    }

    get(
        p: Participant
    ): { readonly animation: Animation; readonly track: Track } | undefined {
        return this.#animations.get(p)
    }

    get count(): number {
        return this.#animations.size
    }
}
