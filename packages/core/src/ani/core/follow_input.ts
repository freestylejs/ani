import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import { springOf } from '~/physics/registry'
import type { Spring, SpringOptions } from '~/physics/spring'

declare const __ANI_DEV__: boolean

/**
 * The input contract shared by the keyed followers of both backends, `follow`
 * (frame clock, ARCHITECTURE C-6.1) and `waapiFollow` (document timeline,
 * C-11.1): one validation, one set of defaults, one wording per owner.
 */

/** When a follower counts as settled, in its keys' units (ARCHITECTURE C-6.1). */
export interface FollowTolerance {
    /** @default 1e-3 */
    readonly position?: number
    /** Units per second. @default 1e-3 */
    readonly speed?: number
}

export interface FollowSetOptions<G extends Record<string, number>> {
    /**
     * Velocity per key in units per second, replacing the carried velocity of
     * the given keys (the other keys keep theirs).
     */
    velocity?: Partial<G>
}

export type FollowStatus = 'IDLE' | 'PLAYING'

/** What a follower does while the user prefers reduced motion. */
export type FollowReducedMotion = 'jump' | 'ignore'

/** A follower's name in its messages: `[follow]`, `[waapiFollow]`. */
export type FollowOwner = 'follow' | 'waapiFollow'

export const DEFAULT_FOLLOW_SPRING: SpringOptions = Object.freeze({
    duration: 0.5,
    bounce: 0,
})
const DEFAULT_TOLERANCE = 1e-3

export function describe(value: unknown): string {
    return Array.isArray(value)
        ? 'array'
        : value === null
          ? 'null'
          : typeof value
}

export function resolveFollowReducedMotion(
    policy: unknown,
    owner: FollowOwner
): FollowReducedMotion {
    if (policy === undefined || policy === 'jump') return 'jump'
    if (policy === 'ignore') return 'ignore'
    if (
        typeof policy === 'object' &&
        policy !== null &&
        'maxDuration' in policy
    ) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[${owner}] \`reducedMotion\` must be 'jump' or 'ignore'; a spring has no duration, received ${JSON.stringify(policy)}.`
                : ''
        )
    }
    throw createAniError(
        TypeError,
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `[${owner}] \`reducedMotion\` must be 'jump' or 'ignore', received ${String(policy)}.`
            : ''
    )
}

export function resolveFollowSpring(
    source: unknown,
    owner: FollowOwner
): Spring {
    return springOf(
        (source ?? DEFAULT_FOLLOW_SPRING) as SpringOptions | Spring,
        owner
    )
}

export function resolveFollowTolerance(
    source: unknown,
    owner: FollowOwner
): { position: number; speed: number } {
    if (source === undefined)
        return { position: DEFAULT_TOLERANCE, speed: DEFAULT_TOLERANCE }
    if (typeof source !== 'object' || source === null) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[${owner}] \`tolerance\` must be { position?, speed? }, received ${describe(source)}.`
                : ''
        )
    }
    const { position = DEFAULT_TOLERANCE, speed = DEFAULT_TOLERANCE } =
        source as FollowTolerance
    for (const [name, value] of [
        ['position', position],
        ['speed', speed],
    ] as const) {
        if (
            typeof value !== 'number' ||
            !Number.isFinite(value) ||
            value <= 0
        ) {
            throw numericError(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[${owner}] \`tolerance.${name}\` must be a finite number > 0, received ${String(value)}.`
                    : '',
                value
            )
        }
    }
    return { position, speed }
}

/** A follower's initial value, validated: its keys (fixed for life), the frozen value and zeros. */
export interface FollowInitial<G extends Record<string, number>> {
    readonly keys: readonly string[]
    readonly value: Readonly<G>
    readonly zeros: Readonly<G>
}

export function parseFollowInitial<G extends Record<string, number>>(
    initial: unknown,
    owner: FollowOwner
): FollowInitial<G> {
    if (
        typeof initial !== 'object' ||
        initial === null ||
        Array.isArray(initial)
    ) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[${owner}] \`initial\` must be a record of numbers, received ${describe(initial)}.`
                : ''
        )
    }
    const keys = Object.keys(initial)
    const start: Record<string, number> = {}
    const zeros: Record<string, number> = {}
    for (const key of keys) {
        if (key === '__proto__') {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[${owner}] \`__proto__\` can not be used as a property name.`
                    : ''
            )
        }
        const value = (initial as Record<string, unknown>)[key]
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw numericError(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[${owner}] \`initial\` "${key}" must be a finite number, received ${String(value)}.`
                    : '',
                value
            )
        }
        start[key] = value
        zeros[key] = 0
    }
    return {
        keys,
        value: Object.freeze(start) as Readonly<G>,
        zeros: Object.freeze(zeros) as Readonly<G>,
    }
}

/**
 * The finite numbers of a command's record (`set`'s target or velocity,
 * `jump`'s value), by key, after checking every key belongs to the follower.
 */
export function validateFollowRecord(
    input: unknown,
    keys: readonly string[],
    method: string,
    what: string,
    owner: FollowOwner
): Record<string, number> {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[${owner}] \`${method}()\` ${what} must be a record of numbers, received ${describe(input)}.`
                : ''
        )
    }
    const changes = Object.create(null) as Record<string, number>
    const record = input as Record<string, unknown>
    for (const key of Object.keys(record)) {
        if (!keys.includes(key)) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[${owner}] \`${method}()\` received unknown key "${key}"; keys are fixed by \`initial\` (${keys.join(', ')}).`
                    : ''
            )
        }
        const entry = record[key]
        if (typeof entry !== 'number' || !Number.isFinite(entry)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[${owner}] \`${method}()\` ${what} "${key}" must be a finite number, received ${String(entry)}.`
                    : '',
                entry
            )
        }
        changes[key] = entry
    }
    return changes
}

/** `base` with the validated `partial` laid over it, frozen. */
export function mergeFollowRecord<G extends Record<string, number>>(
    base: Readonly<G>,
    partial: unknown,
    keys: readonly string[],
    method: string,
    what: string,
    owner: FollowOwner
): Readonly<G> {
    const changes = validateFollowRecord(partial, keys, method, what, owner)
    const merged: Record<string, number> = {}
    for (const key of keys) {
        merged[key] = key in changes ? changes[key]! : base[key]!
    }
    return Object.freeze(merged) as Readonly<G>
}

export function equalFollowRecords(
    a: Readonly<Record<string, number>>,
    b: Readonly<Record<string, number>>,
    keys: readonly string[]
): boolean {
    for (const key of keys) {
        if (a[key] !== b[key]) return false
    }
    return true
}
