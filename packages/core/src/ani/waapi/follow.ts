import { prefersReducedMotion, type RunResult } from '~/ani/core'
import {
    equalFollowRecords,
    type FollowReducedMotion,
    type FollowSetOptions,
    type FollowStatus,
    type FollowTolerance,
    mergeFollowRecord,
    parseFollowInitial,
    resolveFollowReducedMotion,
    resolveFollowSpring,
    resolveFollowTolerance,
    validateFollowRecord,
} from '~/ani/core/follow_input'
import { devKey, devWarn } from '~/dev'
import type { ChannelMotion, ChannelState } from '~/engine/channel'
import { createAniError } from '~/error'
import { defaultClock } from '~/loop'
import type { Spring, SpringOptions } from '~/physics/spring'
import type { Resolver } from '~/style/create_sheet'
import { Composition, type CompositionHost } from './composition'
import { FollowBinding, type WaapiFollowTarget } from './follow_binding'
import {
    FollowLeg,
    type LegPlan,
    type LegStart,
    planLeg,
    planStep,
} from './follow_leg'
import { type SlotFormat, TranslateFormat } from './slot_format'
import {
    type RetargetPolicy,
    resolveRetarget,
    SLOT_TRANSFORM,
    type Slot,
    type WaapiFollowRetarget,
} from './slots'

declare const __ANI_DEV__: boolean

/** The SVG namespace: an `SVGElement` of any realm (C-11.15). */
const SVG_NS = 'http://www.w3.org/2000/svg'

export type { WaapiFollowTarget } from './follow_binding'
export type { WaapiFollowRetarget } from './slots'

export interface WaapiFollowOptions {
    /**
     * The spring that pulls each key toward its target: `{ duration, bounce }`
     * (ARCHITECTURE C-3.1) or a `Spring` from `physics.spring`.
     * @default { duration: 0.5, bounce: 0 }
     */
    spring?: SpringOptions | Spring | undefined
    /** When a run counts as settled, in the keys' units. */
    tolerance?: FollowTolerance | undefined
    /**
     * What `set` does while the user prefers reduced motion, read from
     * `defaultClock.reducedMotion` at each `set`. There is no clock option:
     * time always comes from the document timeline.
     * @default 'jump'
     */
    reducedMotion?: 'jump' | 'ignore' | undefined
    /**
     * What a `set` does while a run flies (ARCHITECTURE C-11.15 to C-11.19).
     * `'replace'` starts a fresh run from the current state and cancels the
     * flying one. `'compose'` keeps the flying motion and adds the change of
     * target as a from-rest spring on the element's individual `translate`,
     * so the browser draws both summed and a retarget stays continuous while
     * the main thread is blocked. `'compose'` takes translation keys only
     * (`translate`, `translateX`, `translateY`, `translateZ`) and binds an
     * `HTMLElement` with no resolver, whose own `translate`, `rotate`, `scale`
     * and `offset-path` are `none`.
     * @default 'replace'
     */
    retarget?: WaapiFollowRetarget | undefined
    /**
     * Drops keyframes while the drawn path stays within this many CSS
     * pixels of the full 1/120 s run on translation keys (one tenth of it in
     * degrees on rotate and skew, a thousandth on scale, a hundredth on
     * opacity). A kept segment is a chord, or a curve (a keyframe `easing`
     * `cubic-bezier(1/3, y1, 2/3, y2)`, the spring's cubic Hermite in time)
     * that also stays within the limit between samples (ARCHITECTURE C-11.6).
     * The kept keyframes keep their exact times and values, and the
     * run's state, velocity and landing are unchanged. WebKit's cost to start
     * a native animation grows faster than its keyframe count (measured on
     * iPad Pro, Safari 27.4, standalone: a 694-keyframe spring held the next
     * frame 330 ms, 9 ms once thinned at 0.1, against a 9 ms baseline), so a
     * run starts sooner with fewer keyframes. `0` keeps every keyframe.
     * @default 0.1
     */
    keyframeTolerance?: number | undefined
}

export interface WaapiFollower<G extends Record<string, number>> {
    /**
     * The state the native timeline is scheduled to show now: the current
     * run's Channels at its local time (ARCHITECTURE C-11.5), else the value
     * last written inline. Frozen.
     */
    readonly value: Readonly<G>
    /** Velocity in units per second, from the run's Channels; zeros when idle. */
    readonly velocity: Readonly<G>
    /** Where the motion is heading; equals `value` when idle. */
    readonly target: Readonly<G>
    /** `PLAYING` from a `set` until its run lands; `IDLE` otherwise. */
    readonly status: FollowStatus
    /**
     * Merges `target` into the current target and releases the bound
     * elements to the browser: a fresh run of native animations from the
     * current state, its velocity carried (`options.velocity` replaces it per
     * key). Under `retarget: 'compose'` a `set` while a run flies keeps it
     * and adds the change of target as a step instead (ARCHITECTURE C-11.15
     * to C-11.19). The promise resolves `'ended'` when the run lands,
     * `'interrupted'` when a later `set` / `jump` replaces it or composes
     * onto it and `'disposed'` after `dispose()`. Invalid input throws
     * synchronously and changes nothing.
     */
    set(target: Partial<G>, options?: FollowSetOptions<G>): Promise<RunResult>
    /**
     * Merges `value` into the current value and writes it inline at once,
     * ending any run: velocity 0, `IDLE`. Use it for the held phase (a finger
     * on the element).
     */
    jump(value: Partial<G>): void
    /**
     * Binds an element: its footprint (the declarations the value resolves
     * to, `transform` and/or `opacity`) is fixed here and the current value is
     * written at once. A binding added during a run joins it.
     * @returns Unbind (idempotent): writes the current state inline and stops
     * the element's animation.
     */
    bind(
        target: WaapiFollowTarget,
        options?: { resolver?: Resolver<Record<string, number>> }
    ): () => void
    /** Writes the current state inline, stops every animation, drops bindings. Idempotent. */
    dispose(): void
    /** `true` once `dispose()` ran. */
    readonly disposed: boolean
}

/**
 * Creates a native follower: the document-timeline counterpart of `follow`
 * (ARCHITECTURE §11). Held motion is written inline with `jump`; every `set`
 * becomes one native animation per bound element, sampled every 1/120 s
 * from Ani's closed-form springs, so the browser keeps the release moving on
 * its own animation engine. Construction touches no DOM and is server-safe;
 * the first `bind` or `set` needs the Web Animations API (no fallback).
 *
 * @param initial Initial value; its keys are fixed for the follower's life.
 * @param options Spring, tolerance and reduced-motion policy.
 */
export function waapiFollow<G extends Record<string, number>>(
    initial: G,
    options: WaapiFollowOptions = {}
): WaapiFollower<G> {
    return new WaapiFollowerImpl<G>(initial, options)
}

function assertWebAnimations(): void {
    const scope = globalThis as {
        KeyframeEffect?: unknown
        Animation?: unknown
        requestAnimationFrame?: unknown
        document?: { timeline?: unknown }
    }
    if (
        typeof scope.KeyframeEffect !== 'function' ||
        typeof scope.Animation !== 'function' ||
        typeof scope.requestAnimationFrame !== 'function' ||
        typeof scope.document?.timeline !== 'object' ||
        scope.document.timeline === null
    ) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? '[waapiFollow] needs the Web Animations API (KeyframeEffect, Animation, document.timeline) and requestAnimationFrame; there is no frame-clock fallback (ARCHITECTURE C-1.1, C-11.14). Use follow() instead.'
                : ''
        )
    }
}

function report(error: unknown): void {
    queueMicrotask(() => {
        throw error
    })
}

/**
 * The native follower (ARCHITECTURE §11). It owns the bindings and at most
 * one composition (a run under `'replace'`, C-11.16); every transfer between
 * the inline writer and the browser happens inside one task.
 */
class WaapiFollowerImpl<G extends Record<string, number>>
    implements WaapiFollower<G>, CompositionHost
{
    readonly #keys: readonly string[]
    readonly #zeros: Readonly<G>
    readonly #motion: ChannelMotion
    readonly #tolerance: { readonly position: number; readonly speed: number }
    readonly #reducedMotion: FollowReducedMotion
    readonly #policy: RetargetPolicy
    readonly #compose: boolean
    readonly #translate: TranslateFormat
    readonly #limits: readonly number[] | null
    readonly #bindings = new Set<FollowBinding>()
    #flight: Composition | null = null
    /** The value last written inline: the state whenever no run flies. */
    #rest: Readonly<G>
    #target: Readonly<G>
    #disposed = false

    constructor(initial: G, options: WaapiFollowOptions) {
        const parsed = parseFollowInitial<G>(initial, 'waapiFollow')
        this.#keys = parsed.keys
        this.#zeros = parsed.zeros
        this.#rest = parsed.value
        this.#target = parsed.value
        this.#motion = {
            kind: 'spring',
            spring: resolveFollowSpring(options.spring, 'waapiFollow'),
        }
        this.#tolerance = resolveFollowTolerance(
            options.tolerance,
            'waapiFollow'
        )
        this.#reducedMotion = resolveFollowReducedMotion(
            options.reducedMotion,
            'waapiFollow'
        )
        this.#policy = resolveRetarget(options.retarget, this.#keys)
        this.#compose = options.retarget === 'compose'
        this.#translate = new TranslateFormat(this.#keys)
        this.#limits = keyframeLimits(this.#keys, options.keyframeTolerance)
    }

    get value(): Readonly<G> {
        const flight = this.#flight
        return flight === null
            ? this.#rest
            : this.#record(flight.stateAt(performance.now()), 'value')
    }

    get velocity(): Readonly<G> {
        const flight = this.#flight
        return flight === null
            ? this.#zeros
            : this.#record(flight.stateAt(performance.now()), 'velocity')
    }

    get target(): Readonly<G> {
        return this.#target
    }

    get status(): FollowStatus {
        return this.#flight === null ? 'IDLE' : 'PLAYING'
    }

    get disposed(): boolean {
        return this.#disposed
    }

    set(target: Partial<G>, options?: FollowSetOptions<G>): Promise<RunResult> {
        const merged = mergeFollowRecord(
            this.#target,
            target,
            this.#keys,
            'set',
            'value',
            'waapiFollow'
        )
        const velocity =
            options?.velocity === undefined
                ? null
                : validateFollowRecord(
                      options.velocity,
                      this.#keys,
                      'set',
                      'velocity',
                      'waapiFollow'
                  )
        if (this.#disposed) {
            this.#warnDisposed('set')
            return Promise.resolve('disposed')
        }
        assertWebAnimations()

        // ---- prepare (C-11.4): may throw, changes nothing. One command
        // instant: the launch state is read at it and the first frame
        // advances from it (C-11.7), however long preparing takes.
        const at = performance.now()
        const state = this.#state(at)
        if (velocity !== null) {
            for (let i = 0; i < this.#keys.length; i++) {
                const key = this.#keys[i]!
                if (key in velocity)
                    state[i] = {
                        value: state[i]!.value,
                        velocity: velocity[key]!,
                    }
            }
        }
        const still = state.every((s) => s.velocity === 0)
        const flight = this.#flight
        if (
            flight === null &&
            still &&
            equalFollowRecords(merged, this.#rest, this.#keys)
        ) {
            return Promise.resolve('ended')
        }
        if (
            this.#reducedMotion === 'jump' &&
            prefersReducedMotion(defaultClock)
        ) {
            // C-11.10: the target inline at once, no run
            this.#place(merged)
            return Promise.resolve('ended')
        }
        const delta = this.#keys.map((key) => merged[key]! - this.#target[key]!)
        const placement = this.#policy.place(flight?.legs ?? null, at, {
            velocityGiven: velocity !== null,
            delta,
        })
        if (placement.kind === 'keep') {
            // C-11.16: no leg; the last `set`'s target and promise (C-11.18)
            const promise = flight!.keep(merged)
            this.#target = merged
            return promise
        }
        if (placement.kind === 'step') {
            // C-11.16: from rest at the slot's held value, by the change of
            // target; nothing flying is cancelled
            const plan = planStep(
                placement.held,
                delta,
                this.#motion,
                this.#tolerance,
                this.#limits
            )
            const leg = this.#leg(placement.slot, 'rest', plan, at)
            const finals = this.#finals(merged)
            // ---- commit (C-11.16): no user code
            const promise = flight!.admit(
                leg,
                placement.replaces,
                merged,
                finals
            )
            this.#target = merged
            return promise
        }
        const plan = planLeg(
            state,
            this.#keys.map((key) => merged[key]!),
            this.#motion,
            this.#tolerance,
            this.#limits
        )
        if (plan.sampled.horizon === 0) {
            // every Channel is already at rest on its target: land at once
            this.#place(merged)
            return Promise.resolve('ended')
        }
        const next = new Composition(
            this.#leg(SLOT_TRANSFORM, 'frame', plan, at),
            merged,
            this.#finals(merged)
        )

        // ---- commit: no user code
        next.activate()
        flight?.cancel()
        this.#flight = next
        this.#target = merged
        flight?.settle('interrupted')
        next.schedule(this)
        return next.promise
    }

    jump(value: Partial<G>): void {
        const merged = mergeFollowRecord(
            this.value,
            value,
            this.#keys,
            'jump',
            'value',
            'waapiFollow'
        )
        if (this.#disposed) {
            this.#warnDisposed('jump')
            return
        }
        this.#place(merged)
    }

    bind(
        target: WaapiFollowTarget,
        options?: { resolver?: Resolver<Record<string, number>> }
    ): () => void {
        if (this.#disposed) {
            this.#warnDisposed('bind')
            return () => undefined
        }
        assertWebAnimations()
        for (const bound of this.#bindings) {
            if (bound.element === target) {
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__
                        ? '[waapiFollow] the element is already bound to this follower: one binding per element (ARCHITECTURE C-11.3). Unbind it first.'
                        : ''
                )
            }
        }
        if (this.#compose) this.#assertComposable(target, options?.resolver)
        const value = this.value
        const binding = new FollowBinding(
            target,
            this.#keys,
            options?.resolver,
            value
        )
        const sheet = binding.sheet(value)
        // joins first: a throw leaves nothing written or registered
        this.#flight?.join(binding, binding.sheet(this.#target))
        binding.write(sheet)
        this.#bindings.add(binding)
        return () => {
            if (!this.#bindings.delete(binding)) return
            this.#release(binding, this.value)
        }
    }

    dispose(): void {
        if (this.#disposed) return
        this.#disposed = true
        const value = this.value
        const flight = this.#flight
        // the run ends before its elements are released, so no leg hands its
        // time to a clock it would cancel at once (C-11.5); nothing renders
        // in between: the task writes every element before the next frame
        flight?.cancel()
        for (const binding of this.#bindings) this.#release(binding, value)
        this.#bindings.clear()
        this.#flight = null
        this.#rest = value
        this.#target = value
        flight?.settle('disposed')
    }

    /**
     * @private Every leg's clock finished (C-11.8, C-11.18): the target
     * inline, no animation left.
     */
    land(flight: Composition): void {
        if (this.#flight !== flight) return
        for (const binding of this.#bindings) {
            const final = flight.final(binding)
            if (final !== undefined) binding.write(final)
        }
        flight.cancel()
        this.#flight = null
        this.#rest = flight.target as Readonly<G>
        flight.settle('ended')
    }

    /**
     * Writes `value` inline on every binding and ends any run (C-11.2): the
     * declarations are resolved first, so a throwing resolver changes nothing.
     */
    #place(value: Readonly<G>): void {
        const sheets = [...this.#bindings].map(
            (binding) => [binding, binding.sheet(value)] as const
        )
        for (const [binding, sheet] of sheets) binding.write(sheet)
        const flight = this.#flight
        this.#flight = null
        this.#rest = value
        this.#target = value
        if (flight !== null) {
            flight.cancel()
            flight.settle('interrupted')
        }
    }

    /** Ends one binding (C-11.11): the scheduled state inline, its animation stopped, its writer released. */
    #release(binding: FollowBinding, value: Readonly<G>): void {
        try {
            binding.write(binding.sheet(value))
        } catch (error) {
            report(error)
        }
        this.#flight?.detach(binding)
        binding.release()
    }

    /** The state at wall instant `at`, per key (C-11.5). */
    #state(at: number): ChannelState[] {
        const flight = this.#flight
        if (flight !== null) return flight.stateAt(at)
        return this.#keys.map((key) => ({
            value: this.#rest[key]!,
            velocity: 0,
        }))
    }

    /** Builds a leg on `slot` for every binding (C-11.16); plays nothing. */
    #leg<S extends Slot>(
        slot: S,
        start: LegStart,
        plan: LegPlan,
        at: number
    ): FollowLeg<S> {
        const format = (binding: FollowBinding): SlotFormat =>
            slot === SLOT_TRANSFORM ? binding : this.#translate
        return new FollowLeg(slot, start, plan, format, this.#bindings, at)
    }

    /** Per binding, the target's declarations, resolved at prepare (C-11.8). */
    #finals(
        target: Readonly<G>
    ): Map<FollowBinding, Readonly<Record<string, string | number>>> {
        const finals = new Map<
            FollowBinding,
            Readonly<Record<string, string | number>>
        >()
        for (const binding of this.#bindings)
            finals.set(binding, binding.sheet(target))
        return finals
    }

    /**
     * C-11.15: a `'compose'` binding is an `HTMLElement` with no resolver
     * (its keys, translations only, were checked at construction).
     */
    #assertComposable(
        target: WaapiFollowTarget,
        resolver: Resolver<Record<string, number>> | undefined
    ): void {
        // by namespace too: an element of another realm (an iframe) fails
        // this realm's `instanceof`
        const svg =
            (typeof SVGElement !== 'undefined' &&
                target instanceof SVGElement) ||
            (target as { namespaceURI?: unknown }).namespaceURI === SVG_NS
        if (resolver === undefined && !svg) return
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[waapiFollow] retarget: 'compose' binds an HTMLElement with no resolver (ARCHITECTURE C-11.15); received ${svg ? 'an SVGElement, whose individual translate Chromium does not composite' : 'a resolver'}. Use retarget: 'replace'.`
                : ''
        )
    }

    #record(
        state: readonly ChannelState[],
        field: 'value' | 'velocity'
    ): Readonly<G> {
        const record: Record<string, number> = {}
        for (let i = 0; i < this.#keys.length; i++)
            record[this.#keys[i]!] = state[i]![field]
        return Object.freeze(record) as Readonly<G>
    }

    #warnDisposed(method: string): void {
        if (__ANI_DEV__) {
            devWarn(
                'ANI_DEV_DISPOSED_USE',
                `[waapiFollow] \`${method}()\` on a disposed follower is a no-op.`,
                devKey(this, method)
            )
        }
    }
}

/** `keyframeTolerance` when omitted (WaapiFollowOptions). */
const DEFAULT_KEYFRAME_TOLERANCE = 0.1

/** Per-key limits of `keyframeTolerance` (WaapiFollowOptions), or `null` to keep every keyframe. */
function keyframeLimits(
    keys: readonly string[],
    tolerance: number | undefined
): readonly number[] | null {
    if (tolerance === undefined) tolerance = DEFAULT_KEYFRAME_TOLERANCE
    if (tolerance === 0) return null
    if (
        typeof tolerance !== 'number' ||
        !Number.isFinite(tolerance) ||
        tolerance < 0
    ) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[waapiFollow] keyframeTolerance must be a finite number >= 0; received ${String(tolerance)}.`
                : ''
        )
    }
    return keys.map((key) =>
        /^(rotate|skew)/.test(key)
            ? tolerance / 10
            : /^scale/.test(key)
              ? tolerance / 1000
              : key === 'opacity'
                ? tolerance / 100
                : tolerance
    )
}
