// Pure rafGroup preparation/runtime packing; depends downward on core plan/value helpers, never on the group engine.
import type { Groupable } from '~/ani/core'
import { normalizeRepeatCount } from '~/ani/core'
import { type CompiledPlan, PlanRuntime } from '~/ani/core/plan_runtime'
import { resolveGroup } from '~/ani/core/resolver'
import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import {
    createValueStylePlan,
    type Resolver,
    type ValueStylePlan,
} from '~/style/create_sheet'
import { TransformText } from '~/style/writer'
import { scaleVelocitySeed } from './motion_policy'
import { isFiniteNumber } from './shared'
import { readVelocitySeed } from './velocity_seed'

declare const __ANI_DEV__: boolean

type GroupStagger = number | ((index: number, count: number) => number)

type StyleResolver = Resolver<Record<string, number>>

export interface SeedInfo {
    readonly seed: number[] | null
    readonly key: string
}

export const NO_SEED: SeedInfo = { seed: null, key: '' }

interface SheetCache {
    readonly sheets: Array<Record<string, unknown> | undefined>
    // `rev` of the runtime a sheet was built from
    readonly stamps: Int32Array
}

/**
 * One run: the distinct `PlanRuntime`s and the targets that share them.
 * Targets of one runtime are listed in index order in `members`.
 */
export interface Run {
    readonly count: number
    readonly keys: readonly string[] | null
    readonly laneCount: number
    readonly planDuration: number
    /** One run, offsets included. */
    readonly duration: number
    readonly runtimes: readonly PlanRuntime[]
    readonly offsets: Float64Array
    readonly runtimeOf: Int32Array
    readonly members: Int32Array
    readonly memberStart: Int32Array
    readonly done: Uint8Array
    /** Frame delta of the last evaluation of each runtime (0: none). */
    readonly lastDt: Float64Array
    /** Bumped whenever a runtime is evaluated. */
    readonly rev: Int32Array
    readonly snapshots: Array<Readonly<Groupable> | null>
    readonly caches: Map<StyleResolver | undefined, SheetCache>
    /** Declarations of a record run; no style object is built for plain binds. */
    readonly valuePlan: ValueStylePlan | null
    /**
     * Transform declaration per runtime, shared by its targets (empty when
     * the plan has no transform part).
     */
    readonly transforms: readonly TransformText[]
    readonly scratch: Record<string, number>
    /** Runtimes that changed since the last notification. */
    readonly changed: number[]
    readonly dirty: Uint8Array
    doneCount: number
}

export interface Prepared {
    readonly run: Run
    readonly delay: number
    readonly repeat: number
    readonly speed: number
}

interface GroupPrepareConfig<G extends Groupable> {
    readonly from: G | ((index: number) => G)
    readonly delay?: number
}

interface GroupPrelude<G extends Groupable> {
    readonly count: number
    readonly delay: number
    readonly offsets: Float64Array
    readonly fromOf: ((index: number) => G) | null
    readonly firstRead: number[]
    readonly keys: readonly string[] | null
    readonly laneCount: number
}

export function assertGroupPlayConfig(
    config: unknown
): asserts config is GroupPrepareConfig<Groupable> {
    if (typeof config !== 'object' || config === null) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__ ? '[Group] `play()` needs a config object.' : ''
        )
    }
}

export function resolveGroupCount(
    requested: number | undefined,
    bound: number
): number {
    if (requested !== undefined) {
        if (!Number.isInteger(requested) || requested <= 0) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Group] \`count\` must be a positive integer, received ${requested}.`
                    : '',
                requested
            )
        }
        return requested
    }
    if (bound === 0) {
        throw createAniError(
            RangeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? '[Group] `count` is required when no array of targets is bound; `bindAt` bindings do not set the count.'
                : ''
        )
    }
    return bound
}

export function checkGroupOffset(offset: unknown, index: number): number {
    if (!isFiniteNumber(offset) || offset < 0) {
        throw numericError(
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[Group] \`stagger\` must be a finite number >= 0 (seconds), received ${offset} for target ${index}.`
                : '',
            offset
        )
    }
    return offset
}

function resolveGroupOffsets(
    count: number,
    stagger: GroupStagger
): Float64Array {
    const offsets = new Float64Array(count)
    if (typeof stagger === 'number') {
        for (let i = 0; i < count; i++) offsets[i] = i * stagger
    } else {
        for (let i = 0; i < count; i++) {
            offsets[i] = checkGroupOffset(stagger(i, count), i)
        }
    }
    return offsets
}

/**
 * Reads one target's `from` in the layout of the first one (`keys`, or an
 * array of `laneCount` values), validating shape and finiteness.
 */
function readGroupFrom(
    from: unknown,
    keys: readonly string[] | null,
    laneCount: number,
    index: number
): number[] {
    if (typeof from !== 'object' || from === null) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[Group] \`from\` must be an array or a record of numbers (target ${index}).`
                : ''
        )
    }
    const values = new Array<number>(laneCount)
    if (keys === null) {
        if (!Array.isArray(from)) {
            // a structure that differs (a record for an array target): TypeError
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Group] \`from\` of target ${index} must be an array of ${laneCount} numbers like the first target.`
                    : ''
            )
        }
        if (from.length !== laneCount) {
            // a count that differs: RangeError
            throw createAniError(
                RangeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Group] \`from\` of target ${index} must be an array of ${laneCount} numbers like the first target, received ${from.length}.`
                    : ''
            )
        }
        for (let i = 0; i < laneCount; i++) {
            const value = from[i]
            if (!isFiniteNumber(value)) {
                throw numericError(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `[Group] \`from\` [${i}] must be a finite number, received ${value} (target ${index}).`
                        : '',
                    value
                )
            }
            values[i] = value
        }
        return values
    }

    const record = from as Record<string, unknown>
    if (Array.isArray(from) || Object.keys(record).length !== laneCount) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[Group] \`from\` of target ${index} must be a record with the keys of the first target.`
                : ''
        )
    }
    for (let i = 0; i < laneCount; i++) {
        const value = Object.hasOwn(record, keys[i]!)
            ? record[keys[i]!]
            : undefined
        if (!isFiniteNumber(value)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Group] \`from\` "${keys[i]}" must be a finite number, received ${value} (target ${index}).`
                    : '',
                value
            )
        }
        values[i] = value
    }
    return values
}

export function prepareGroupPrelude<G extends Groupable>(
    config: GroupPrepareConfig<G>,
    count: number,
    stagger: GroupStagger
): GroupPrelude<G> {
    const delay = config.delay ?? 0
    if (!Number.isFinite(delay) || delay < 0) {
        throw numericError(
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[Group] \`delay\` must be a finite number >= 0 (seconds), received ${delay}.`
                : '',
            delay
        )
    }
    const offsets = resolveGroupOffsets(count, stagger)

    const source = config.from as unknown
    const fromOf =
        typeof source === 'function' ? (source as (index: number) => G) : null
    const first = fromOf ? fromOf(0) : source
    if (typeof first !== 'object' || first === null) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? '[Group] `from` must be an array or a record of numbers (or a function returning one).'
                : ''
        )
    }
    const { keyMap, values: firstValues } = resolveGroup(first as Groupable)
    const keys = keyMap ? [...keyMap.keys()] : null
    if (keys?.includes('__proto__')) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? '[Group] `__proto__` can not be used as an animated property name.'
                : ''
        )
    }
    const laneCount = firstValues.length
    const firstRead = readGroupFrom(first, keys, laneCount, 0)

    return {
        count,
        delay,
        offsets,
        fromOf,
        firstRead,
        keys,
        laneCount,
    }
}

/** Validates `velocity` and aligns it with the `from` layout. */
export function resolveGroupVelocitySeed(
    velocity: unknown,
    keys: readonly string[] | null,
    count: number
): SeedInfo {
    const seed = readVelocitySeed(velocity, keys, count, 'Group')
    return { seed, key: seed.join(',') }
}

export function groupDuration(
    planDuration: number,
    offsets: Float64Array
): number {
    let maxOffset = 0
    for (let i = 0; i < offsets.length; i++) {
        if (offsets[i]! > maxOffset) maxOffset = offsets[i]!
    }
    return planDuration + maxOffset
}

export function finishGroupPreparation<G extends Groupable>(
    prelude: GroupPrelude<G>,
    compiled: CompiledPlan,
    planDuration: number,
    duration: number,
    fixed: SeedInfo | null,
    inherit: ((index: number) => SeedInfo) | null,
    speed: number,
    repeat: number | undefined
): Prepared {
    const { count, keys, laneCount, offsets, fromOf, firstRead } = prelude

    // distinct (offset, from, seed) triples share one runtime
    const runtimeIndex = new Map<string, number>()
    const runtimes: PlanRuntime[] = []
    const runtimeOffsets: number[] = []
    const runtimeOf = new Int32Array(count)
    for (let i = 0; i < count; i++) {
        const values =
            i === 0 || !fromOf
                ? firstRead
                : readGroupFrom(fromOf(i), keys, laneCount, i)
        const info = fixed ?? inherit?.(i) ?? NO_SEED
        let seed = info.seed
        if (seed !== null && speed !== 1) {
            seed = scaleVelocitySeed(seed, speed, true)
        }
        const seedKey = seed ? seed.join(',') : ''
        const id = `${offsets[i]}|${fromOf ? values.join(',') : ''}|${seedKey}`
        let r = runtimeIndex.get(id)
        if (r === undefined) {
            r = runtimes.length
            runtimeIndex.set(id, r)
            runtimes.push(new PlanRuntime(compiled, values, seed))
            runtimeOffsets.push(offsets[i]!)
        }
        runtimeOf[i] = r
    }

    const total = runtimes.length
    const memberStart = new Int32Array(total + 1)
    for (let i = 0; i < count; i++) memberStart[runtimeOf[i]! + 1]!++
    for (let r = 0; r < total; r++) memberStart[r + 1]! += memberStart[r]!
    const members = new Int32Array(count)
    const fill = memberStart.slice(0, total)
    for (let i = 0; i < count; i++) members[fill[runtimeOf[i]!]!++] = i
    const valuePlan = keys === null ? null : createValueStylePlan(keys)

    const run: Run = {
        count,
        keys,
        laneCount,
        planDuration,
        duration,
        runtimes,
        offsets: Float64Array.from(runtimeOffsets),
        runtimeOf,
        members,
        memberStart,
        done: new Uint8Array(total),
        lastDt: new Float64Array(total),
        rev: new Int32Array(total),
        snapshots: new Array<Readonly<Groupable> | null>(total).fill(null),
        caches: new Map(),
        valuePlan,
        transforms: transformTexts(valuePlan, total),
        scratch: {},
        changed: [],
        dirty: new Uint8Array(total),
        doneCount: 0,
    }
    return {
        run,
        delay: prelude.delay,
        repeat: normalizeRepeatCount(repeat),
        speed,
    }
}

/** One `TransformText` per runtime, or none when `plan` writes no transform. */
export function transformTexts(
    plan: ValueStylePlan | null,
    count: number
): TransformText[] {
    if (plan === null || plan.parts.length === 0) return []
    return Array.from({ length: count }, () => new TransformText(plan))
}
