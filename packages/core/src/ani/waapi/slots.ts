import type { ChannelState } from '~/engine/channel'
import { createAniError } from '~/error'

declare const __ANI_DEV__: boolean

/**
 * The two properties a native follower animates an element on (ARCHITECTURE
 * C-11.16): `transform` carries the rest and is written inline; `translate` (the
 * individual transform property) only ever holds an animated offset from 0.
 */
export const SLOT_TRANSFORM = 'transform'
export const SLOT_TRANSLATE = 'translate'
export type Slot = typeof SLOT_TRANSFORM | typeof SLOT_TRANSLATE

/** `retarget`'s values (C-11.1). */
export type WaapiFollowRetarget = 'replace' | 'compose'

/** The keys a `'compose'` follower may have: pure translations (C-11.15). */
const TRANSLATION_KEYS: ReadonlySet<string> = new Set([
    'translate',
    'translateX',
    'translateY',
    'translateZ',
])

/** A leg as the composition reads it (C-11.16, C-11.18). */
export interface StatefulLeg {
    readonly slot: Slot
    /** Per key (the follower's key order), the slot's value at the leg's end. */
    readonly target: readonly number[]
    /** `true` once the leg's local time has reached its horizon (C-11.5). */
    settledAt(at: number): boolean
    /** Per key, the slot's state at wall instant `at` (ms). */
    stateAt(at: number): ChannelState[]
}

/**
 * Where a `set` goes (C-11.16, C-11.19):
 * - `launch`: a launch leg on `transform` from the composed state; every leg
 *   of the current composition is cancelled (`'replace'`, and the fallback);
 * - `step`: a from-rest leg on `slot` from `held` to `held + Δ`, replacing the
 *   settled leg `replaces` on that slot, if any; nothing flying is cancelled;
 * - `keep`: Δ is 0 for every key, so the composition stays as it is.
 */
export type Placement<L extends StatefulLeg> =
    | { readonly kind: 'launch' }
    | {
          readonly kind: 'step'
          readonly slot: Slot
          readonly held: readonly number[]
          readonly replaces: L | null
      }
    | { readonly kind: 'keep' }

/** What a `set` asks of the policy. */
export interface RetargetCommand {
    /** `options.velocity` was given: a replaced velocity is not a sum (C-4.4). */
    readonly velocityGiven: boolean
    /** Per key, the new target minus the previous one. */
    readonly delta: readonly number[]
}

/** A leg on `transform`: the one leg a composition starts with (C-11.16). */
export type LaunchLeg<L extends StatefulLeg> = L & {
    readonly slot: typeof SLOT_TRANSFORM
}

/**
 * The legs of one composition, at most one per slot; `transform` always holds
 * one (C-11.16). Immutable: a step returns a new set.
 */
export class LegSet<L extends StatefulLeg> {
    readonly #transform: L
    readonly #translate: L | null

    private constructor(transform: L, translate: L | null) {
        this.#transform = transform
        this.#translate = translate
    }

    /** A composition of one launch leg; its slot is checked by its type. */
    static launched<L extends StatefulLeg>(leg: LaunchLeg<L>): LegSet<L> {
        return new LegSet<L>(leg, null)
    }

    /** The leg on `slot`, if any. */
    on(slot: Slot): L | null {
        return slot === SLOT_TRANSFORM ? this.#transform : this.#translate
    }

    /** This set with `leg` on its slot, replacing what held it. */
    with(leg: L): LegSet<L> {
        return leg.slot === SLOT_TRANSFORM
            ? new LegSet(leg, this.#translate)
            : new LegSet(this.#transform, leg)
    }

    /** Every leg, `transform` first. */
    all(): L[] {
        return this.#translate === null
            ? [this.#transform]
            : [this.#transform, this.#translate]
    }

    /** Whether `leg` is one of this set's legs. */
    has(leg: L): boolean {
        return leg === this.#transform || leg === this.#translate
    }

    /**
     * The composed state at wall instant `at`: per key, the sum of every leg's
     * state (a settled leg contributes its target, velocity 0; C-11.18).
     */
    stateAt(at: number): ChannelState[] {
        const base = this.#transform.stateAt(at)
        const offset = this.#translate?.stateAt(at)
        if (offset === undefined) return base
        return base.map((s, i) => ({
            value: s.value + offset[i]!.value,
            velocity: s.velocity + offset[i]!.velocity,
        }))
    }

    /** Per key, the sum of the legs' targets: the follower's `target` to rounding (C-11.16). */
    target(): number[] {
        const base = [...this.#transform.target]
        const offset = this.#translate?.target
        if (offset === undefined) return base
        return base.map((v, i) => v + offset[i]!)
    }
}

/** Decides where a `set` goes; `null` legs means idle. */
export interface RetargetPolicy {
    place<L extends StatefulLeg>(
        legs: LegSet<L> | null,
        at: number,
        command: RetargetCommand
    ): Placement<L>
}

const LAUNCH = /*@__PURE__*/ Object.freeze({ kind: 'launch' as const })
const KEEP = /*@__PURE__*/ Object.freeze({ kind: 'keep' as const })

/**
 * The most the two slots may offset each other on a key, in the keys' units
 * (px, C-11.19): a step that would leave them of opposite signs, both beyond
 * it, re-launches instead. Unbounded, retargets that alternate direction at a
 * rhythm between half and one settle time fold onto each slot in turn, the
 * composition never lands, and the slots drift apart by about one Δ per fold
 * while only their sum is the target; the engines keep a translation in
 * single precision, so the drawn sum would lose the sub-pixel, then the
 * pixel. Within 2^16 px of the target, a slot's single-precision step is at
 * most 2^-7 px more than the target's own.
 */
export const MAX_SLOT_OFFSET = 65_536

/**
 * Whether a step taking its slot to `stepped` (per key) beside the other
 * slot's target `other` leaves them offsetting each other beyond
 * MAX_SLOT_OFFSET on some key.
 */
function drifts(stepped: readonly number[], other: readonly number[]): boolean {
    return stepped.some((a, i) => {
        const b = other[i]!
        return a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) > MAX_SLOT_OFFSET
    })
}

/** Per key, `held + delta`: where a step takes its slot (C-11.16). */
function stepTo(held: readonly number[], delta: readonly number[]): number[] {
    return held.map((v, i) => v + delta[i]!)
}

/** `'replace'` (C-11.4): every `set` launches from the current state. */
export class ReplacePolicy implements RetargetPolicy {
    place<L extends StatefulLeg>(
        _legs: LegSet<L> | null,
        _at: number,
        _command: RetargetCommand
    ): Placement<L> {
        return LAUNCH
    }
}

/**
 * `'compose'` (C-11.16, C-11.19): a step on `translate` when no leg of it
 * flies, else on `transform` when its leg has settled, else the fallback
 * launch; a step that would offset the slots beyond MAX_SLOT_OFFSET launches
 * too. Total and deterministic in the legs' settled flags and targets.
 */
export class ComposePolicy implements RetargetPolicy {
    place<L extends StatefulLeg>(
        legs: LegSet<L> | null,
        at: number,
        command: RetargetCommand
    ): Placement<L> {
        if (legs === null || command.velocityGiven) return LAUNCH
        const delta = command.delta
        if (delta.every((d) => d === 0)) return KEEP
        const translate = legs.on(SLOT_TRANSLATE)
        const transform = legs.on(SLOT_TRANSFORM)!
        if (translate === null || translate.settledAt(at)) {
            const held = translate?.target ?? delta.map(() => 0)
            if (drifts(stepTo(held, delta), transform.target)) return LAUNCH
            return {
                kind: 'step',
                slot: SLOT_TRANSLATE,
                held,
                replaces: translate,
            }
        }
        if (transform.settledAt(at)) {
            if (drifts(stepTo(transform.target, delta), translate.target))
                return LAUNCH
            return {
                kind: 'step',
                slot: SLOT_TRANSFORM,
                held: transform.target,
                replaces: transform,
            }
        }
        return LAUNCH
    }
}

/** Validates `retarget` (C-11.1) and the keys it allows (C-11.15). */
export function resolveRetarget(
    retarget: unknown,
    keys: readonly string[]
): RetargetPolicy {
    if (retarget === undefined || retarget === 'replace') {
        return new ReplacePolicy()
    }
    if (retarget !== 'compose') {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[waapiFollow] \`retarget\` is 'replace' or 'compose' (ARCHITECTURE C-11.1); received ${JSON.stringify(retarget) ?? String(retarget)}.`
                : ''
        )
    }
    const foreign = keys.filter((key) => !TRANSLATION_KEYS.has(key))
    if (foreign.length > 0) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[waapiFollow] retarget: 'compose' composes translations only (ARCHITECTURE C-11.15): keys are translate, translateX, translateY or translateZ; received "${foreign.join('", "')}". Use retarget: 'replace'.`
                : ''
        )
    }
    return new ComposePolicy()
}
