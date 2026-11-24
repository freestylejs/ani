import { OPACITY_PROPERTIES } from '../../dom'
import type { Drive, Participant } from '../model'

interface FadeWrites {
    queueRestore(
        element: HTMLElement,
        d: Drive,
        properties: readonly string[]
    ): void
    writeValue(
        element: HTMLElement,
        d: Drive,
        property: string,
        value: string
    ): void
    releaseInert(element: HTMLElement, d: Drive): void
}

/** Ends or drops a crossfade's opacity and presence ownership without settling its pose. */
export class Fades {
    readonly #writes: FadeWrites

    constructor(writes: FadeWrites) {
        this.#writes = writes
    }

    restoreOpacity(element: HTMLElement, d: Drive): void {
        if (!d.saved.has('opacity')) return
        this.#writes.queueRestore(element, d, OPACITY_PROPERTIES)
        d.written.delete('opacity')
    }

    /** Ends a crossfade: the lead owns no opacity any more, a follower stays invisible. */
    endFade(p: Participant): void {
        const d = p.drive!
        const fade = d.fade!
        if (fade.role === 'lead') {
            d.fade = null
            this.restoreOpacity(p.element, d)
            return
        }
        if (fade.finished) return
        // The follower's opacity and presence release end at `p = 1` (§5.8);
        // its pose keeps following the lead's clamped track to its own end so
        // the pair never draws at two different timelines (§9.4). A jump
        // converts this drive to `held` at the caller.
        fade.finished = true
        this.#writes.writeValue(p.element, d, 'opacity', '0')
        d.release?.()
        d.release = null
    }

    /**
     * §5.8/§9.1: when the scope settles for a cause that is not the author's
     * removal, a live crossfade still ends as a completed fade. The exiting
     * follower belongs to presence, so it is held invisible and inert at its
     * last pose until presence unmounts it; `settle` must not restore its
     * authored opacity and `inert` while it is still mounted.
     */
    holdFinishedFollower(p: Participant): void {
        const d = p.drive
        if (!d || d.kind === 'held' || d.fade?.role !== 'follower') return
        this.endFade(p)
        d.kind = 'held'
    }

    /**
     * Ends a pair's crossfade without settling its pose: a pair whose handoff
     * was skipped for focus (§8) gives both opacities back at A, and a
     * follower that stays in the frame under a moving ancestor releases its
     * presence hold and its `inert` as it exits under presence alone.
     */
    dropCrossfade(p: Participant): void {
        const d = p.drive
        if (!d?.fade) return
        const role = d.fade.role
        d.fade = null
        this.restoreOpacity(p.element, d)
        if (role === 'follower') {
            d.release?.()
            d.release = null
        }
        this.#writes.releaseInert(p.element, d)
    }
}
