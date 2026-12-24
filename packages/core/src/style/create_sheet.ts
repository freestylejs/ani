import { inheritsIndex } from '../utils/array'

const TransformFunctionMap = {
    // deg
    rotate: { fn: 'rotate', unit: 'deg' },
    rotateX: { fn: 'rotateX', unit: 'deg' },
    rotateY: { fn: 'rotateY', unit: 'deg' },
    rotateZ: { fn: 'rotateZ', unit: 'deg' },
    skew: { fn: 'skew', unit: 'deg' },
    skewX: { fn: 'skewX', unit: 'deg' },
    skewY: { fn: 'skewY', unit: 'deg' },
    // px
    translate: { fn: 'translate', unit: 'px' },
    translateX: { fn: 'translateX', unit: 'px' },
    translateY: { fn: 'translateY', unit: 'px' },
    translateZ: { fn: 'translateZ', unit: 'px' },
    // unitless
    scale: { fn: 'scale' },
    scaleX: { fn: 'scaleX' },
    scaleY: { fn: 'scaleY' },
    scaleZ: { fn: 'scaleZ' },
} as const satisfies Record<string, { fn: string; unit?: string }>

type TransformPropertiesLiteral = keyof typeof TransformFunctionMap

type PxPropertiesLiteral =
    | 'width'
    | 'height'
    | 'margin'
    | 'marginTop'
    | 'marginBottom'
    | 'marginLeft'
    | 'marginRight'
    | 'padding'
    | 'paddingTop'
    | 'paddingBottom'
    | 'paddingLeft'
    | 'paddingRight'
    | 'top'
    | 'left'
    | 'right'
    | 'bottom'
    | 'borderWidth'
    | 'borderRadius'

type UnitlessPropertiesLiteral =
    | 'opacity'
    | 'zIndex'
    | 'lineHeight'
    | 'fontWeight'

export type StylesheetSupportedLiteral =
    | TransformPropertiesLiteral
    | PxPropertiesLiteral
    | UnitlessPropertiesLiteral

/** How one declaration of a value plan is written. */
export const VALUE_NUMBER = 0
export const VALUE_PX = 1
export const VALUE_PROPERTY = 2
export const VALUE_TRANSFORM = 3
export const VALUE_OPACITY = 4

/**
 * Steps per unit of the grid the frame-clock writer rounds a lane to before it
 * compares and formats it (ARCHITECTURE C-12.2). Each grid keeps the error a
 * rounding adds to any point within 1000 CSS px of the element's origin at or
 * below 5e-4 px, half the px step, so no kind is drawn coarser than another:
 * - px lengths and translations: 1/1000 px, 1/250 of a device pixel at 4x;
 * - scale factors: 1e-6, the px step on a 1000 px box (3 decimals would move
 *   its edge by up to 0.5 px);
 * - angles: 1e-5 deg, 1.7e-7 rad, 1.7e-4 px at a 1000 px radius;
 * - opacity: 1e-4, a tenth of one step of a 10-bit alpha channel;
 * - any other number (`zIndex`, `lineHeight`, a custom property): 1e-6, as a
 *   scale factor, since such a value is most often a multiplier.
 * Only the frame-clock writer rounds: `createStyleSheet`, and with it every
 * WAAPI keyframe, keeps the exact value (C-7.1, C-11.6).
 */
export const STEPS_PX = 1e3
export const STEPS_SCALE = 1e6
export const STEPS_ANGLE = 1e5
export const STEPS_OPACITY = 1e4
export const STEPS_NUMBER = 1e6

/** One transform part of a value plan (`translateX(` + value + `px)`). */
export interface ValueStylePart {
    readonly lane: number
    readonly open: string
    readonly close: string
    /** Steps per unit of the lane's rounding grid (`STEPS_*`). */
    readonly steps: number
}

/** One declaration of a value plan, fed straight from a runtime's values. */
export interface ValueStyleDeclaration {
    readonly key: string
    readonly lane: number
    /** `VALUE_NUMBER`, `VALUE_PX`, `VALUE_PROPERTY`, `VALUE_TRANSFORM` or `VALUE_OPACITY`. */
    readonly kind: number
    /** Steps per unit of the lane's rounding grid (`STEPS_*`); unused by `VALUE_TRANSFORM`. */
    readonly steps: number
}

/**
 * A key layout compiled once: writing a frame means formatting these
 * declarations from the runtime values, without building a style object.
 * The driver that owns the key layout compiles it once and keeps it
 * (ARCHITECTURE C-12.1).
 */
export interface ValueStylePlan {
    readonly signature: string
    readonly laneCount: number
    readonly parts: readonly ValueStylePart[]
    readonly declarations: readonly ValueStyleDeclaration[]
}

interface MutableDeclaration {
    readonly key: string
    readonly lane: number
    kind: number
    readonly steps: number
}

/**
 * Compiled plans by signature: a plan is immutable, so every driver of one
 * key layout shares it. Bounded: a table that reaches the limit starts over.
 */
const PLANS = /*@__PURE__*/ new Map<string, ValueStylePlan>()
const PLAN_LIMIT = 256

/**
 * Compiles the declarations `createStyleSheet` would build for a `from`
 * layout, in the same insertion order. Interned by signature, unless a key
 * holds the separator (such a layout could alias another one), or unless
 * the compile's `push`es would reach an index property of `Array.prototype`
 * or `Object.prototype` (a setter runs, a getter alone throws): it then
 * compiles every time, as before.
 */
export function createValueStylePlan(keys: readonly string[]): ValueStylePlan {
    const signature = keys.join('\u0000')
    for (let i = 0; i < keys.length; i++) {
        if (keys[i]!.includes('\u0000'))
            return compileValueStylePlan(keys, signature)
    }
    // at most one declaration per key, and a transform
    for (let i = 0; i <= keys.length; i++) {
        if (inheritsIndex(i)) return compileValueStylePlan(keys, signature)
    }
    let plan = PLANS.get(signature)
    if (plan === undefined) {
        if (PLANS.size >= PLAN_LIMIT) PLANS.clear()
        plan = compileValueStylePlan(keys, signature)
        PLANS.set(signature, plan)
    }
    return plan
}

function compileValueStylePlan(
    keys: readonly string[],
    signature: string
): ValueStylePlan {
    const parts: ValueStylePart[] = []
    const declarations: MutableDeclaration[] = []
    let transform: MutableDeclaration | null = null

    for (let lane = 0; lane < keys.length; lane++) {
        const key = keys[lane]!
        const kind = KEY_KIND[key]
        if (kind !== undefined && kind !== PX) {
            parts.push({
                lane,
                open: kind.open,
                close: kind.close,
                steps: stepsOf(key),
            })
            continue
        }
        const steps = stepsOf(key)
        const declaration: MutableDeclaration =
            kind === PX
                ? { key, lane, kind: VALUE_PX, steps }
                : key.includes('-')
                  ? { key, lane, kind: VALUE_PROPERTY, steps }
                  : key === 'opacity'
                    ? { key, lane, kind: VALUE_OPACITY, steps }
                    : { key, lane, kind: VALUE_NUMBER, steps }
        if (key === 'transform') transform = declaration
        declarations.push(declaration)
    }
    if (parts.length > 0) {
        if (transform) {
            transform.kind = VALUE_TRANSFORM
        } else {
            declarations.push({
                key: 'transform',
                lane: -1,
                kind: VALUE_TRANSFORM,
                steps: STEPS_NUMBER,
            })
        }
    }

    return {
        signature,
        laneCount: keys.length,
        parts,
        declarations,
    }
}

export type Resolver<T> = {
    [Key in keyof T]?: (target: T[keyof T]) => {
        key: string
        value: string | number
    }
}

const PX_KEYS = [
    'width',
    'height',
    'margin',
    'marginTop',
    'marginBottom',
    'marginLeft',
    'marginRight',
    'padding',
    'paddingTop',
    'paddingBottom',
    'paddingLeft',
    'paddingRight',
    'top',
    'left',
    'right',
    'bottom',
    'borderWidth',
    'borderRadius',
] as const

type StylesheetValueTarget = Record<string, number>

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
    for (const [key, def] of Object.entries(TransformFunctionMap)) {
        const unit = 'unit' in def ? def.unit : ''
        kinds[key] = {
            open: `${def.fn}(`,
            close: `${unit})`,
            steps:
                unit === 'px'
                    ? STEPS_PX
                    : unit === 'deg'
                      ? STEPS_ANGLE
                      : STEPS_SCALE,
        }
    }
    for (const key of PX_KEYS) {
        kinds[key] = PX
    }
    return kinds
}

// Built by a call a bundler may drop (C-1.4): a consumer that never formats a
// style carries neither the table nor the code that fills it.
const KEY_KIND = /*@__PURE__*/ classifyKeys()

/**
 * The frame-clock writer's grid for `key`, in steps per unit (ARCHITECTURE
 * C-12.2): the one place a key's rounding is decided. Value plans read it at
 * compile time; `@freestylejs/ani-core/testing` reads it to predict a write.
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
 * `value` on the grid of `steps` per unit (ARCHITECTURE C-12.2). The step is
 * a power of ten, so the result is the double nearest a short decimal and
 * formats as one. NaN and values too large to carry a fraction pass as they
 * are.
 */
export function quantize(value: number, steps: number): number {
    const scaled = value * steps
    return Math.abs(scaled) < EXACT ? Math.round(scaled) / steps : value
}

/**
 * Whether a sheet built with `key` holds it as an own data property, as an
 * assignment to a plain record does: `Object.prototype` has no property of
 * that name (no inherited setter or read-only property, no `__proto__`).
 */
export function isPlainKey(key: string): boolean {
    return !(key in Object.prototype)
}

/**
 * Whether `for…in` over a plain record visits only its own keys: nothing
 * enumerable was added to `Object.prototype`. A write straight from
 * declarations skips the sheet, so it is exact only then.
 */
export function inheritsNoKeys(): boolean {
    for (const _ in Object.prototype) return false
    return true
}

/**
 * Writes `createStyleSheet({ [key]: value }, resolver)` to `writer`, for a
 * record of one own key (`key` plain, `value` a number), without the record
 * or the sheet: the same reads of `resolver`, the same call, the same
 * destructuring (a thrown error reads the same), then the one declaration
 * through `writeOne`, which is `write` of a sheet holding only it. A resolved
 * key that is not a plain string, or keys added to `Object.prototype`, take
 * the sheet as before.
 */
export function writeOneDeclaration(
    writer: {
        write(style: Readonly<Record<string, unknown>>): void
        writeOne(key: string, value: unknown): void
    },
    key: string,
    value: number,
    resolver: Resolver<StylesheetValueTarget> | undefined
): void {
    const styleResolver = resolver?.[key]
    if (styleResolver) {
        const { key: resolvedKey, value: resolvedValue } = styleResolver(value)
        if (
            typeof resolvedKey === 'string' &&
            isPlainKey(resolvedKey) &&
            inheritsNoKeys()
        ) {
            writer.writeOne(resolvedKey, resolvedValue)
        } else {
            const styleAccumulator: Record<string, any> = {}
            styleAccumulator[resolvedKey] = resolvedValue
            writer.write(styleAccumulator)
        }
        return
    }
    const kind = KEY_KIND[key]
    if (kind !== undefined && kind !== PX) {
        const transform = `${kind.open}${value}${kind.close}`
        if (isPlainKey('transform') && inheritsNoKeys())
            writer.writeOne('transform', transform)
        else writer.write(createStyleSheet({ [key]: value }))
    } else if (!inheritsNoKeys()) {
        writer.write(createStyleSheet({ [key]: value }))
    } else if (kind === PX) {
        writer.writeOne(key, `${value}px`)
    } else {
        writer.writeOne(key, value)
    }
}

export function createStyleSheet(
    animeStyleValue: StylesheetValueTarget,
    resolver?: Resolver<StylesheetValueTarget>
): Record<string, any> {
    const styleAccumulator: Record<string, any> = {}
    let transform = ''

    for (const key in animeStyleValue) {
        if (!Object.hasOwn(animeStyleValue, key)) {
            continue
        }
        const value = animeStyleValue[key]

        if (typeof value !== 'number') {
            continue
        }

        // Custom Resolver
        const styleResolver = resolver?.[key]
        if (styleResolver) {
            const { key: resolvedKey, value: resolvedValue } =
                styleResolver(value)

            styleAccumulator[resolvedKey] = resolvedValue
            continue
        }

        const kind = KEY_KIND[key]

        // Transform (parts are joined with a single space, in key order)
        if (kind !== undefined && kind !== PX) {
            const part = `${kind.open}${value}${kind.close}`
            transform = transform === '' ? part : `${transform} ${part}`
            continue
        }

        // PX
        if (kind === PX) {
            styleAccumulator[key] = `${value}px`
            continue
        }

        // Unitless & fallback
        styleAccumulator[key] = value
    }

    // Combine Transform Syntax
    if (transform !== '') {
        styleAccumulator['transform'] = transform
    }

    return styleAccumulator
}
