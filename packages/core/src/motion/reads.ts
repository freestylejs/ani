import { fail } from './fault'
import type { Codec, Shape } from './shape'

declare const __ANI_DEV__: boolean

/** What a key is, in a buffer `readInto` writes. */
export type LayoutKind = 'number' | 'numbers' | 'color' | 'length'

/** Where one key sits in what `readInto` writes. */
export interface LayoutKey {
    readonly name: string
    /** Its first number, from the item's own start. */
    readonly offset: number
    /** How many numbers it takes: a color 4 (sRGB red, green, blue in 0..1, then alpha). */
    readonly size: number
    readonly kind: LayoutKind
    /** The unit of a length (`'px'`, `'%'`). */
    readonly unit?: string
}

/** How the numbers of one item sit in what `readInto` writes: `stride` a item, keys in order. */
export interface Layout {
    readonly stride: number
    readonly keys: readonly LayoutKey[]
}

/** Anything numbers are written into by index: a `Float32Array`, a `Float64Array`, an array. */
export interface NumberBuffer {
    [index: number]: number
    readonly length: number
}

const LAYOUTS = /*@__PURE__*/ new WeakMap<Shape, Layout>()

/**
 * The codec of `ani.color` and its way to sRGB, told by `ani.color` itself
 * when it is first called: a bundle that never makes a color carries no
 * color code for reads.
 */
let colorCodec: Codec | null = null
let toSrgb:
    | ((
          l: number,
          a: number,
          b: number,
          alpha: number,
          out: { [index: number]: number },
          at: number
      ) => void)
    | null = null

export function readsColors(
    codec: Codec,
    convert: NonNullable<typeof toSrgb>
): void {
    colorCodec = codec
    toSrgb = convert
}

/** One layout a shape. */
export function layoutOf(shape: Shape): Layout {
    let layout = LAYOUTS.get(shape)
    if (layout !== undefined) return layout
    const keys: LayoutKey[] = shape.keys.map(
        ({ name, first, size, text, single }): LayoutKey => {
            if (single) return { name, offset: first, size, kind: 'number' }
            if (text !== null && text === colorCodec)
                return { name, offset: first, size, kind: 'color' }
            if (text !== null && size === 1) {
                const unit = /[a-z%]+$/i.exec(text.decode([0]))?.[0]
                return unit === undefined
                    ? { name, offset: first, size, kind: 'numbers' }
                    : { name, offset: first, size, kind: 'length', unit }
            }
            return { name, offset: first, size, kind: 'numbers' }
        }
    )
    layout = Object.freeze({
        stride: shape.count,
        keys: Object.freeze(keys.map((key) => Object.freeze(key))),
    })
    LAYOUTS.set(shape, layout)
    return layout
}

/** Shapes with a color, and where each color starts: the rest is copied as it is. */
const COLORS = /*@__PURE__*/ new WeakMap<Shape, readonly number[]>()

export function colorsOf(shape: Shape): readonly number[] {
    let colors = COLORS.get(shape)
    if (colors === undefined) {
        colors = shape.keys
            .filter((key) => key.text !== null && key.text === colorCodec)
            .map((key) => key.first)
        COLORS.set(shape, colors)
    }
    return colors
}

/** Writes colors already copied at `at` as sRGB, in place. */
export function colorsToSrgb(
    colors: readonly number[],
    block: readonly number[],
    out: NumberBuffer,
    at: number
): void {
    for (let c = 0; c < colors.length; c++) {
        const first = colors[c]!
        // from the block: a Float32Array or an integer array would round OKLab first
        toSrgb!(
            block[first]!,
            block[first + 1]!,
            block[first + 2]!,
            block[first + 3]!,
            out,
            at + first
        )
    }
}

export function assertRoom(
    out: NumberBuffer,
    offset: number,
    needed: number
): void {
    if (
        out === null ||
        typeof out !== 'object' ||
        !(offset >= 0 && Number.isInteger(offset)) ||
        out.length < offset + needed
    )
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `readInto(out, offset): out needs room for ${needed} numbers from ${String(offset)}, and has length ${String(out?.length)}.`
                : '',
            RangeError
        )
}
