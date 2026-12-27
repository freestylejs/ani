import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import { springOf } from '~/physics/registry'
import type { Spring, SpringOptions } from '~/physics/spring'
import { filledArray } from '~/utils/array'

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

export const DEFAULT_FOLLOW_SPRING: SpringOptions = /*@__PURE__*/ Object.freeze(
    {
        duration: 0.5,
        bounce: 0,
    }
)
const DEFAULT_TOLERANCE = 1e-3

export function resolveFollowSpring(
    source: SpringOptions | Spring | undefined
): Spring {
    return springOf(source ?? DEFAULT_FOLLOW_SPRING)
}

export function resolveFollowTolerance(
    source: FollowTolerance | undefined,
    owner: FollowOwner
): { position: number; speed: number } {
    const { position = DEFAULT_TOLERANCE, speed = DEFAULT_TOLERANCE } =
        source ?? {}
    for (const [name, value] of [
        ['position', position],
        ['speed', speed],
    ] as const) {
        if (!Number.isFinite(value) || value <= 0) {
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
    initial: G,
    owner: FollowOwner
): FollowInitial<G> {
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
        const value = initial[key]!
        if (!Number.isFinite(value)) {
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
 * Reads a command's record (`set`'s target or velocity, `jump`'s value) into
 * lanes, after checking each key belongs to the follower: the finite number
 * of the key at `keys[i]` goes to `out[at + i]`, and `out[givenAt + i]`
 * becomes 1 unless `givenAt` is -1. Lanes of keys the record does not give
 * are left as they are. Throws on the first bad entry, so a caller that reads
 * into scratch lanes changes nothing on a throw. Allocates nothing for a
 * plain record.
 */
export function readFollowRecord(
    record: Readonly<Record<string, number | undefined>>,
    keys: readonly string[],
    method: string,
    what: string,
    owner: FollowOwner,
    out: number[],
    at: number,
    givenAt: number
): void {
    for (const key in record) {
        const index = keys.indexOf(key)
        if (index === -1) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[${owner}] \`${method}()\` received unknown key "${key}"; keys are fixed by \`initial\` (${keys.join(', ')}).`
                    : ''
            )
        }
        const entry = record[key]!
        if (!Number.isFinite(entry)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[${owner}] \`${method}()\` ${what} "${key}" must be a finite number, received ${String(entry)}.`
                    : '',
                entry
            )
        }
        out[at + index] = entry
        if (givenAt !== -1) out[givenAt + index] = 1
    }
}

/**
 * The finite numbers of a command's record, by key ({@link readFollowRecord}
 * as a record, for the native follower, which builds a run per command).
 */
export function validateFollowRecord(
    record: Readonly<Record<string, number | undefined>>,
    keys: readonly string[],
    method: string,
    what: string,
    owner: FollowOwner
): Record<string, number> {
    const count = keys.length
    // the values, then whether each was given
    const lanes = filledArray(2 * count, 0)
    readFollowRecord(record, keys, method, what, owner, lanes, 0, count)
    const changes = Object.create(null) as Record<string, number>
    for (let i = 0; i < count; i++) {
        if (lanes[count + i] !== 0) changes[keys[i]!] = lanes[i]!
    }
    return changes
}

/** `base` with the validated `partial` laid over it, frozen. */
export function mergeFollowRecord<G extends Record<string, number>>(
    base: Readonly<G>,
    partial: Readonly<Record<string, number | undefined>>,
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
