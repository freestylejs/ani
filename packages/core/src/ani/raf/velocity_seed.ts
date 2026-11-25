// Shared velocity-seed validation for RAF engines; depends on core errors plus raf/shared finiteness.
import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import { isFiniteNumber } from './shared'

declare const __ANI_DEV__: boolean

type VelocitySeedLabel = 'Timeline' | 'Group'

export function readVelocitySeed(
    velocity: unknown,
    keys: readonly string[] | null,
    count: number,
    label: VelocitySeedLabel
): number[] {
    if (velocity === null || typeof velocity !== 'object') {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[${label}] \`velocity\` must be an array or record shaped like \`from\`.`
                : ''
        )
    }

    const seed = new Array<number>(count).fill(0)
    const source = velocity as Record<string, unknown>
    if (keys === null) {
        if (!Array.isArray(velocity)) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[${label}] \`velocity\` must be an array when \`from\` is an array.`
                    : ''
            )
        }
    } else if (Array.isArray(velocity)) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[${label}] \`velocity\` must be a record when \`from\` is a record.`
                : ''
        )
    }

    for (let i = 0; i < count; i++) {
        const value = source[keys ? keys[i]! : i]
        if (value === undefined) continue
        if (!isFiniteNumber(value)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[${label}] \`velocity\` ${keys ? `"${keys[i]}"` : `[${i}]`} must be a finite number, received ${value}.`
                    : '',
                value
            )
        }
        seed[i] = value
    }
    return seed
}
