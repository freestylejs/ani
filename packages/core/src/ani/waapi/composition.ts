import type { RunResult } from '~/ani/core'
import type { ChannelState } from '~/engine/channel'
import type { FollowBinding } from './follow_binding'
import type { FollowLeg, LegHost } from './follow_leg'
import { type LaunchLeg, LegSet, SLOT_TRANSFORM } from './slots'

type Sheet = Readonly<Record<string, string | number>>

/** What a composition calls back into: its follower, which owns the landing. */
export interface CompositionHost {
    land(composition: Composition): void
}

/**
 * One FLYING motion of a native follower (ARCHITECTURE C-11.4, C-11.16 to
 * C-11.18): its legs, at most one per slot, and the last `set`'s target, its
 * per-binding target declarations (written at landing, no resolver run) and
 * its promise. Under `'replace'` it is a single launch leg, a run.
 */
export class Composition implements LegHost {
    #legs: LegSet<FollowLeg>
    #target: Readonly<Record<string, number>>
    #finals: Map<FollowBinding, Sheet>
    #promise: Promise<RunResult>
    #resolve: ((result: RunResult) => void) | null = null
    #host: CompositionHost | null = null

    /** A composition of one launch leg (C-11.16); plays nothing yet. */
    constructor(
        leg: LaunchLeg<FollowLeg>,
        target: Readonly<Record<string, number>>,
        finals: Map<FollowBinding, Sheet>
    ) {
        this.#legs = LegSet.launched(leg)
        this.#target = target
        this.#finals = finals
        this.#promise = this.#open()
    }

    /** The last `set`'s target. */
    get target(): Readonly<Record<string, number>> {
        return this.#target
    }

    /** The last `set`'s promise: `'ended'` at the landing (C-11.18). */
    get promise(): Promise<RunResult> {
        return this.#promise
    }

    get legs(): LegSet<FollowLeg> {
        return this.#legs
    }

    /** Commit's only throwing step for a launch: the launch leg paused at τ = 0 (C-11.4). */
    activate(): void {
        this.#legs.on(SLOT_TRANSFORM)!.activate()
    }

    /** Starts the launch leg (C-11.7) and arms the landing (C-11.18). */
    schedule(host: CompositionHost): void {
        this.#host = host
        this.#legs.on(SLOT_TRANSFORM)!.schedule(this)
    }

    /**
     * Commits a step (C-11.16): activates it (the one step that can throw,
     * changing nothing), cancels only the settled leg it replaces, swaps the
     * target and settles the previous `set`'s promise as `'interrupted'`,
     * then starts the step (C-11.17). Runs no user code.
     */
    admit(
        leg: FollowLeg,
        replaces: FollowLeg | null,
        target: Readonly<Record<string, number>>,
        finals: Map<FollowBinding, Sheet>
    ): Promise<RunResult> {
        leg.activate()
        replaces?.cancel()
        this.#legs = this.#legs.with(leg)
        this.#retarget(target, finals)
        leg.schedule(this)
        return this.#promise
    }

    /** A `set` whose Δ is 0 for every key (C-11.16): no leg, a new promise. */
    keep(target: Readonly<Record<string, number>>): Promise<RunResult> {
        this.#retarget(target, this.#finals)
        return this.#promise
    }

    /** The composed state at wall instant `at` (C-11.18). */
    stateAt(at: number): ChannelState[] {
        return this.#legs.stateAt(at)
    }

    /** @private A leg's clock finished: the composition lands when every leg has (C-11.18). */
    finished(leg: FollowLeg): void {
        if (!this.#legs.has(leg)) return
        if (this.#legs.all().every((l) => l.finishedPlaying))
            this.#host?.land(this)
    }

    /** The target's declarations of `binding`, resolved at the `set` or when it joined. */
    final(binding: FollowBinding): Sheet | undefined {
        return this.#finals.get(binding)
    }

    /**
     * A binding added during the composition joins every leg, settled legs
     * included (C-11.18). Builds everything first: a throw joins nothing.
     */
    join(binding: FollowBinding, final: Sheet): void {
        const joined: FollowLeg[] = []
        try {
            for (const leg of this.#legs.all()) {
                leg.join(binding)
                joined.push(leg)
            }
        } catch (error) {
            for (const leg of joined) leg.detach(binding)
            throw error
        }
        this.#finals.set(binding, final)
    }

    /** Cancels `binding`'s animations on every slot; the legs continue for the others (C-11.11). */
    detach(binding: FollowBinding): void {
        for (const leg of this.#legs.all()) leg.detach(binding)
        this.#finals.delete(binding)
    }

    /** Ends every leg: no frame, no landing, every animation cancelled. */
    cancel(): void {
        for (const leg of this.#legs.all()) leg.cancel()
    }

    /** Resolves the current `set`'s promise once. */
    settle(result: RunResult): void {
        const resolve = this.#resolve
        this.#resolve = null
        resolve?.(result)
    }

    #retarget(
        target: Readonly<Record<string, number>>,
        finals: Map<FollowBinding, Sheet>
    ): void {
        this.#target = target
        this.#finals = finals
        const previous = this.#resolve
        this.#promise = this.#open()
        previous?.('interrupted')
    }

    #open(): Promise<RunResult> {
        return new Promise<RunResult>((resolve) => {
            this.#resolve = resolve
        })
    }
}
