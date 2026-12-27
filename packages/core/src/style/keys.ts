/**
 * Steps per unit of the grid a number is rounded to before it is compared and
 * written (ARCHITECTURE C-7.1). Each grid keeps the error a
 * rounding adds to any point within 1000 CSS px of the element's origin at or
 * below 5e-4 px, half the px step, so no kind is drawn coarser than another:
 * - px lengths and translations: 1/1000 px, 1/250 of a device pixel at 4x;
 * - scale factors: 1e-6, the px step on a 1000 px box (3 decimals would move
 *   its edge by up to 0.5 px);
 * - angles: 1e-5 deg, 1.7e-7 rad, 1.7e-4 px at a 1000 px radius;
 * - opacity: 1e-4, a tenth of one step of a 10-bit alpha channel;
 * - any other number (`zIndex`, `lineHeight`, a custom property): 1e-6, as a
 *   scale factor, since such a value is most often a multiplier.
 */
const STEPS_PX = 1e3
const STEPS_SCALE = 1e6
const STEPS_ANGLE = 1e5
const STEPS_OPACITY = 1e4
const STEPS_NUMBER = 1e6

interface TransformKind {
    // `fn(` and `unit)` pre-joined so a part is built with two concatenations
    readonly open: string
    readonly close: string
    readonly steps: number
}

/** Sentinel: value is written as `<n>px`. */
const PX = /*@__PURE__*/ Symbol('px')

/**
 * One lookup classifies a key: transform function, px length, or (absent)
 * unitless / pass-through. Null prototype: keys like `constructor` must not
 * hit `Object.prototype`.
 */
function classifyKeys(): Record<string, TransformKind | typeof PX> {
    const kinds: Record<string, TransformKind | typeof PX> = Object.create(null)
    const functions = (fn: string, unit: string, steps: number): void => {
        for (const axis of ['', 'X', 'Y', 'Z'])
            kinds[fn + axis] = {
                open: `${fn}${axis}(`,
                close: `${unit})`,
                steps,
            }
    }
    functions('rotate', 'deg', STEPS_ANGLE)
    functions('skew', 'deg', STEPS_ANGLE)
    // CSS has no such function
    delete kinds.skewZ
    functions('translate', 'px', STEPS_PX)
    functions('scale', '', STEPS_SCALE)
    for (const side of ['', 'Top', 'Bottom', 'Left', 'Right'])
        kinds[`margin${side}`] = kinds[`padding${side}`] = PX
    for (const key of [
        'width',
        'height',
        'top',
        'left',
        'right',
        'bottom',
        'borderWidth',
        'borderRadius',
    ])
        kinds[key] = PX
    return kinds
}

// Built by a call a bundler may drop (C-1.4): a consumer that never formats a
// style carries neither the table nor the code that fills it.
const KEY_KIND = /*@__PURE__*/ classifyKeys()

/**
 * The grid for `key`, in steps per unit (ARCHITECTURE C-7.1): the one place a
 * key's rounding is decided. `@freestylejs/ani-core/testing` reads it to
 * predict a write.
 */
export function stepsOf(key: string): number {
    const kind = KEY_KIND[key]
    if (kind === PX) return STEPS_PX
    if (kind !== undefined) return kind.steps
    if (key.includes('-')) return STEPS_NUMBER
    return key === 'opacity' ? STEPS_OPACITY : STEPS_NUMBER
}

/**
 * How a frame writes the number of `key`: `open`, the number on the grid of
 * `steps`, `close`; `transform` when it is one function of a transform.
 */
export function formOf(key: string): {
    readonly open: string
    readonly close: string
    readonly steps: number
    readonly transform: boolean
} {
    const kind = KEY_KIND[key]
    return kind !== undefined && kind !== PX
        ? { ...kind, transform: true }
        : {
              open: '',
              close: kind === PX ? 'px' : '',
              steps: stepsOf(key),
              transform: false,
          }
}

/** 2^52: from there on every double is an integer, already on any grid. */
const EXACT = 4503599627370496

/**
 * `value` on the grid of `steps` per unit (ARCHITECTURE C-7.1). The step is
 * a power of ten, so the result is the double nearest a short decimal and
 * formats as one. NaN and values too large to carry a fraction pass as they
 * are.
 */
export function quantize(value: number, steps: number): number {
    const scaled = value * steps
    return Math.abs(scaled) < EXACT ? Math.round(scaled) / steps : value
}
