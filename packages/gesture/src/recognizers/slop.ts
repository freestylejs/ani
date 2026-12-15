import { assertAtLeast, invalidOptions } from '../errors'
import type { PointerKind } from '../types'
import type { Slop } from './options'

/** Pan's default slops (G-4.1): touch measured; mouse provisional; pen no data. */
export const PAN_SLOP = /*@__PURE__*/ Object.freeze({
    touch: 4,
    mouse: 6,
    pen: 4,
})

export type ResolvedSlop = Readonly<Record<PointerKind, number>>

/** Validates a slop option and fills the per-type defaults. */
export function resolveSlop(
    slop: Slop | undefined,
    defaults: ResolvedSlop
): ResolvedSlop {
    if (slop === undefined) return defaults
    if (typeof slop === 'number') {
        assertAtLeast(slop, 0, 'slop')
        return Object.freeze({ touch: slop, mouse: slop, pen: slop })
    }
    if (typeof slop !== 'object' || slop === null)
        throw invalidOptions(
            'slop must be a number or a per-pointer-type object.'
        )
    const out = { ...defaults }
    for (const kind of ['touch', 'mouse', 'pen'] as const) {
        const value = slop[kind]
        if (value === undefined) continue
        assertAtLeast(value, 0, `slop.${kind}`)
        out[kind] = value
    }
    return Object.freeze(out)
}
