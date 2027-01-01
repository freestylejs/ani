import { color as colorCodec, oklabIntoSrgb } from '~/values/color'
import { lengthIn as lengthCodec } from '~/values/length'
import { readsColors } from './reads'
import type { AniText, Codec, Written } from './shape'

const written = (kind: string, codec: Codec, value: string): AniText => {
    const text: Written = { kind, codec, value }
    return text as unknown as AniText
}

/** A color a value starts from; it moves through OKLab, and is read and written as text. */
export const color = (value: string): AniText => {
    // `readInto` writes this codec's colors in sRGB: told here, so a bundle with no color has no color code
    readsColors(colorCodec, oklabIntoSrgb)
    return written('color', colorCodec, value)
}

/** One codec a unit. */
const LENGTHS = /*@__PURE__*/ new Map<string, Codec>()

/** A length a value starts from, in the unit it keeps: `ani.length('50%')`. */
export function length(value: string): AniText {
    const unit = /[a-z%]+$/.exec(value)?.[0] ?? 'px'
    let codec = LENGTHS.get(unit)
    if (codec === undefined) {
        codec = lengthCodec(unit as Parameters<typeof lengthCodec>[0])
        LENGTHS.set(unit, codec)
    }
    return written(unit, codec, value)
}
