import {
    type Clock,
    defaultClock,
    type ReducedMotionPolicy,
} from '@freestylejs/ani-core'
import {
    clampMotion,
    type LayoutMotion,
    type Motion,
    resolveMotion,
} from '../../motion'
import type { LayoutGroupOptions } from '../../types'
import {
    DEFAULT_MAX_NODES,
    DEFAULT_MAX_PARTICIPANTS,
    DEFAULT_RETAIN,
    DEFAULT_THRESHOLD,
} from '../constants'
import type { Participant, ReducedMode } from '../model'

/** What a collaborator reads of the configuration, and of its clock. */
export type ConfigView<
    K extends keyof ScopeConfig,
    C extends keyof Clock = 'now',
> = Pick<ScopeConfig, K> & { readonly clock: Pick<Clock, C> }

/** Resolves and owns the immutable group configuration at construction; reduced preference stays live. */
export class ScopeConfig {
    readonly clock: Clock
    readonly #policy: ReducedMotionPolicy
    readonly threshold: number
    readonly maxNodes: number
    readonly maxParticipants: number
    readonly retain: number
    readonly groupMotion: LayoutMotion | undefined
    readonly waapi: boolean

    constructor(options: LayoutGroupOptions) {
        this.clock = options.clock ?? defaultClock
        const policy = options.reducedMotion ?? 'jump'
        this.#policy = typeof policy === 'object' ? { ...policy } : policy
        this.threshold = options.threshold ?? DEFAULT_THRESHOLD
        this.maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES
        this.maxParticipants =
            options.maxParticipants ?? DEFAULT_MAX_PARTICIPANTS
        this.retain = options.retain ?? DEFAULT_RETAIN
        this.groupMotion = options.motion
        this.waapi = options.engine === 'waapi'
    }

    get reducedMode(): ReducedMode {
        if (this.#policy === 'ignore' || !this.clock.reducedMotion)
            return 'none'
        return this.#policy === 'jump' ? 'jump' : 'clamp'
    }

    motionOf(p: Participant, reduced: ReducedMode): Motion {
        if (p.motion?.mode === reduced) return p.motion.value
        const motion = resolveMotion([this.groupMotion, p.options.motion])
        const value =
            reduced === 'clamp' && typeof this.#policy === 'object'
                ? clampMotion(motion, this.#policy.maxDuration)
                : motion
        p.motion = { mode: reduced, value }
        return value
    }
}
