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
import { FollowBinding, type WaapiFollowTarget } from './follow_binding'
import { FollowRun, planRun, type RunHost } from './follow_run'

declare const __ANI_DEV__: boolean

export type { WaapiFollowTarget } from './follow_binding'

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
     * key). The promise resolves `'ended'` when the run lands,
     * `'interrupted'` when a later `set` / `jump` replaces it and
     * `'disposed'` after `dispose()`. Invalid input throws synchronously and
     * changes nothing.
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
 * one run; every transfer between the inline writer and the browser happens
 * inside one task.
 */
class WaapiFollowerImpl<G extends Record<string, number>>
    implements WaapiFollower<G>, RunHost
{
    readonly #keys: readonly string[]
    readonly #zeros: Readonly<G>
    readonly #motion: ChannelMotion
    readonly #tolerance: { readonly position: number; readonly speed: number }
    readonly #reducedMotion: FollowReducedMotion
    readonly #bindings = new Set<FollowBinding>()
    #run: FollowRun | null = null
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
    }

    get value(): Readonly<G> {
        const run = this.#run
        return run === null
            ? this.#rest
            : this.#record(run.stateAt(performance.now()), 'value')
    }

    get velocity(): Readonly<G> {
        const run = this.#run
        return run === null
            ? this.#zeros
            : this.#record(run.stateAt(performance.now()), 'velocity')
    }

    get target(): Readonly<G> {
        return this.#target
    }

    get status(): FollowStatus {
        return this.#run === null ? 'IDLE' : 'PLAYING'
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
        if (
            this.#run === null &&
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
        const plan = planRun(
            this.#keys,
            state,
            merged,
            this.#motion,
            this.#tolerance
        )
        if (plan.sampled.horizon === 0) {
            // every Channel is already at rest on its target: land at once
            this.#place(merged)
            return Promise.resolve('ended')
        }
        const next = new FollowRun(this.#keys, plan, merged, this.#bindings, at)

        // ---- commit: no user code
        next.activate()
        const previous = this.#run
        previous?.cancel()
        this.#run = next
        this.#target = merged
        previous?.settle('interrupted')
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
        const value = this.value
        const binding = new FollowBinding(
            target,
            this.#keys,
            options?.resolver,
            value
        )
        const sheet = binding.sheet(value)
        // joins first: a throw leaves nothing written or registered
        this.#run?.join(binding)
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
        const run = this.#run
        for (const binding of this.#bindings) this.#release(binding, value)
        this.#bindings.clear()
        this.#run = null
        this.#rest = value
        this.#target = value
        if (run !== null) {
            run.cancel()
            run.settle('disposed')
        }
    }

    /** @private The run's clock finished (C-11.8): the target inline, no animation left. */
    land(run: FollowRun): void {
        if (this.#run !== run) return
        for (const binding of this.#bindings) {
            const final = run.final(binding)
            if (final !== undefined) binding.write(final)
        }
        run.cancel()
        this.#run = null
        this.#rest = run.target as Readonly<G>
        run.settle('ended')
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
        const run = this.#run
        this.#run = null
        this.#rest = value
        this.#target = value
        if (run !== null) {
            run.cancel()
            run.settle('interrupted')
        }
    }

    /** Ends one binding (C-11.11): the scheduled state inline, its animation stopped, its writer released. */
    #release(binding: FollowBinding, value: Readonly<G>): void {
        try {
            binding.write(binding.sheet(value))
        } catch (error) {
            report(error)
        }
        this.#run?.detach(binding)
        binding.release()
    }

    /** The state at wall instant `at`, per key (C-11.5). */
    #state(at: number): ChannelState[] {
        const run = this.#run
        if (run !== null) return run.stateAt(at)
        return this.#keys.map((key) => ({
            value: this.#rest[key]!,
            velocity: 0,
        }))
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
