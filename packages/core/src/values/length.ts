import {
    assertFiniteValues,
    type Codec,
    formatNumber,
    mismatch,
    NUMBER_SOURCE,
} from './codec'

declare const __ANI_DEV__: boolean

/**
 * Units a length codec can carry. There is no unit conversion: a codec only
 * ever parses and prints its own unit.
 */
export type LengthUnit = 'px' | 'rem' | 'em' | '%' | 'vw' | 'vh' | 'deg'

/**
 * Codec for a length string with a fixed unit:
 * `lengthIn('rem').encode('12.5rem')` is `[12.5]` and
 * `lengthIn('rem').decode([12.5])` is `'12.5rem'`.
 *
 * Accepts signed decimals and exponents, ignores surrounding whitespace and
 * accepts the unitless `0` for every unit. A different unit, a missing unit
 * (other than `0`) or trailing text throws `AniError` with code
 * `ANI_CODEC_MISMATCH`.
 */
export function lengthIn(unit: LengthUnit): Codec<string> {
    const withUnit = new RegExp(`^(${NUMBER_SOURCE})${unit}$`)
    const unitless = new RegExp(`^(${NUMBER_SOURCE})$`)
    return {
        size: 1,
        encode(value) {
            const text = value.trim().toLowerCase()
            const match = withUnit.exec(text)
            if (match !== null) {
                const parsed = Number(match[1])
                if (!Number.isFinite(parsed)) {
                    throw mismatch(
                        __ANI_DEV__
                            ? `Cannot encode "${value}" because its numeric value is not finite.`
                            : ''
                    )
                }
                // -0 is 0
                return [parsed === 0 ? 0 : parsed]
            }
            const zero = unitless.exec(text)
            if (zero !== null && Number(zero[1]) === 0) return [0]
            throw mismatch(
                __ANI_DEV__
                    ? `Cannot parse "${value}" as a length in "${unit}".`
                    : ''
            )
        },
        decode(values) {
            if (values.length !== 1) {
                throw mismatch(
                    __ANI_DEV__
                        ? `A length decodes 1 number, received ${values.length}.`
                        : ''
                )
            }
            assertFiniteValues(values)
            return `${formatNumber(values[0]!)}${unit}`
        },
    }
}
