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
 * - what CSS counts in integers (`zIndex`, `order`): 1, since it takes no
 *   fraction and would go on showing what was written before;
 * - any other number (`lineHeight`, a custom property): 1e-6, as a scale
 *   factor, since such a value is most often a multiplier.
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

/**
 * The names whose number has no unit, as React has them. The number of any
 * other style is in px, so a binding, a server and a frame say the same. The
 * types of what a value draws are read from this list (`motion/styles.ts`).
 */
export const PLAIN_NAMES = [
    'animationIterationCount',
    'aspectRatio',
    'borderImageOutset',
    'borderImageSlice',
    'borderImageWidth',
    'columnCount',
    'columns',
    'fillOpacity',
    'flex',
    'flexGrow',
    'flexShrink',
    'floodOpacity',
    'fontWeight',
    'gridArea',
    'gridColumn',
    'gridColumnEnd',
    'gridColumnStart',
    'gridRow',
    'gridRowEnd',
    'gridRowStart',
    'lineClamp',
    'lineHeight',
    'opacity',
    'order',
    'orphans',
    'scale',
    'stopOpacity',
    'strokeDasharray',
    'strokeDashoffset',
    'strokeMiterlimit',
    'strokeOpacity',
    'strokeWidth',
    'tabSize',
    'WebkitLineClamp',
    'widows',
    'zIndex',
    'zoom',
] as const

/** Those CSS takes no fraction of: written as the nearest integer. */
const WHOLE =
    /^(?:columnCount|order|orphans|widows|zIndex|(?:Webkit|webkit)?[lL]ineClamp|grid(?:Column|Row)(?:Start|End)?)$/

/**
 * What a transform function is written as. Null prototype: keys like
 * `constructor` must not hit `Object.prototype`.
 */
function transformKinds(): Record<string, TransformKind> {
    const kinds: Record<string, TransformKind> = Object.create(null)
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
    return kinds
}

// Built by calls a bundler may drop (C-1.4): a consumer that never formats a
// style carries neither the tables nor the code that fills them.
const TRANSFORMS = /*@__PURE__*/ transformKinds()
const PLAIN = /*@__PURE__*/ new Set<string>(PLAIN_NAMES)

/** `border-radius` is `borderRadius`; a custom property has the name it has. */
export const camel = (name: string): string =>
    !name.includes('-') || name.startsWith('--')
        ? name
        : name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())

/** Whether the number of a style is a length. Only asked of what is no transform function. */
const isLength = (name: string): boolean =>
    !name.startsWith('--') && !PLAIN.has(name) && name !== 'webkitLineClamp'

/**
 * The grid for `key`, in steps per unit (ARCHITECTURE C-7.1): the one place a
 * key's rounding is decided. `@freestylejs/ani-core/testing` reads it to
 * predict a write.
 */
export function stepsOf(key: string): number {
    const kind = TRANSFORMS[key]
    if (kind !== undefined) return kind.steps
    const name = camel(key)
    if (isLength(name)) return STEPS_PX
    if (WHOLE.test(name)) return 1
    return name === 'opacity' ? STEPS_OPACITY : STEPS_NUMBER
}

/** How a number a render function gave is written, by the name it gave: asked for on every frame. */
const SAID = /*@__PURE__*/ new Map<string, 'px' | 'whole' | 'plain'>()

/** What a render function gave, as CSS has it: the number of a length is in px. */
export function cssOf(key: string, value: string | number): string | number {
    if (typeof value !== 'number') return value
    let kind = SAID.get(key)
    if (kind === undefined) {
        const name = camel(key)
        kind = isLength(name) ? 'px' : WHOLE.test(name) ? 'whole' : 'plain'
        SAID.set(key, kind)
    }
    if (kind === 'px') return `${value}px`
    return kind === 'whole' ? Math.round(value) : value
}

/** A sheet a render function gave, as CSS has it. */
export function sheetOf(
    sheet: Readonly<Record<string, string | number | undefined>>
): Record<string, string | number> {
    const out: Record<string, string | number> = {}
    for (const name in sheet) {
        const value = sheet[name]
        if (value !== undefined) out[name] = cssOf(name, value)
    }
    return out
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
    const kind = TRANSFORMS[key]
    return kind !== undefined
        ? { ...kind, transform: true }
        : {
              open: '',
              close: isLength(camel(key)) ? 'px' : '',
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
