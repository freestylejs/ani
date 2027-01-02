/**
 * `ani.css` and `ani.style`: what an element shows, written once as text with
 * keys in it. Unlike a render function it is a definition: it is turned into
 * declarations once, a frame writes only the numbers that moved, and the
 * browser's engine can be given it as it is.
 */
import { camel, formOf, stepsOf } from '~/style/keys'
import { FREE, type Reach, reachOf } from '~/style/reach'
import { fail, shown } from './fault'
import type { Declaration, Part } from './look'
import { after, compile } from './look'
import { isFields } from './node'
import type { Key, Shape } from './shape'
import type { CustomName, StyleName } from './styles'

declare const __ANI_DEV__: boolean

const CSS = /*@__PURE__*/ Symbol('ani.css')
const STYLE = /*@__PURE__*/ Symbol('ani.style')

/** Text with keys in it: `` ani.css`translateX(${'x'}px)` ``. */
export interface Css<K extends string = string> {
    readonly [CSS]: true
    readonly strings: readonly string[]
    readonly keys: readonly K[]
}

/** Styles by name, each written from a key or from a text with keys in it. */
export interface AniStyle<K extends string = string> {
    readonly [STYLE]: true
    readonly styles: { readonly [name: string]: Css<K> }
    /** Where set, only these of the keys no text names are written, as the styles of their names; the rest are not. */
    readonly draws?: readonly string[] | undefined
}

/** `` ani.css`...` ``: a style's text, with the keys whose numbers go in it. */
export function css<const K extends string>(
    strings: TemplateStringsArray,
    ...keys: K[]
): Css<K> {
    for (const key of keys)
        if (typeof key !== 'string' || key === '')
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `ani.css takes the names of keys in its slots, received ${shown(key)}.`
                    : ''
            )
    return Object.freeze({
        [CSS]: true as const,
        strings: Object.freeze([...strings]),
        keys: Object.freeze([...keys]),
    })
}

/** A text with keys in it, made from its pieces (`ani.animate`). */
export function textWith(
    strings: readonly string[],
    keys: readonly string[]
): Css {
    return Object.freeze({
        [CSS]: true as const,
        strings: Object.freeze([...strings]),
        keys: Object.freeze([...keys]),
    })
}

/** A style that writes `draws` as the styles of their names, and no key that it does not name. */
export function lookWith(
    styles: Readonly<Record<string, Css>>,
    draws: readonly string[]
): AniStyle {
    return Object.freeze({
        [STYLE]: true as const,
        styles: Object.freeze({ ...styles }),
        draws: Object.freeze([...draws]),
    })
}

export const isCss = (value: unknown): value is Css =>
    typeof value === 'object' && value !== null && CSS in value

/** `ani.style({ transform: ani.css`...` })`: how a value is drawn, as a definition. */
export function style<
    const S extends { readonly [N in StyleName | CustomName]?: Css },
>(
    styles: S & {
        readonly [N in Exclude<keyof S, StyleName | CustomName>]: never
    }
): AniStyle<KeysOf<S>> {
    if (!isFields(styles))
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__ ? 'ani.style takes styles by name.' : ''
        )
    const own: Record<string, Css> = {}
    const given = styles as unknown as Record<string, unknown>
    for (const name in given) {
        const one = given[name]
        if (!isCss(one))
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `ani.style: \`${name}\` is written with ani.css\`...\`.`
                    : ''
            )
        own[name] = one
    }
    return Object.freeze({
        [STYLE]: true as const,
        styles: Object.freeze(own),
    }) as unknown as AniStyle<never>
}

/** The keys the texts of a style name. */
type KeysOf<S> = {
    [N in keyof S]: S[N] extends Css<infer K> ? K : never
}[keyof S]

export const isStyle = (value: unknown): value is AniStyle =>
    typeof value === 'object' && value !== null && STYLE in value

/* ───────────── what it compiles to ───────────── */

const STEPS_LENGTH = 1e3
const STEPS_ANGLE = 1e5
const STEPS_NUMBER = 1e6
const LENGTH =
    /^(?:px|%|r?em|ch|ex|cap|ic|r?lh|[slvd]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max)|cm|mm|q|in|pt|pc)\b/i
const ANGLE = /^(?:deg|grad)\b/i

/** The grid of a number written just before `after`: its unit says. */
function stepsAfter(after: string): number {
    if (LENGTH.test(after)) return STEPS_LENGTH
    if (ANGLE.test(after)) return STEPS_ANGLE
    return STEPS_NUMBER
}

/** What a style says, as one text: styles written alike, even in two objects, draw alike. */
const signatures = new WeakMap<AniStyle, string>()

function signatureOf(look: AniStyle): string {
    let known = signatures.get(look)
    if (known !== undefined) return known
    known = ''
    for (const name in look.styles) {
        const { strings, keys } = look.styles[name]!
        known += `${name}\u0001${strings.join('\u0002')}\u0001${keys.join('\u0002')}\u0003`
    }
    if (look.draws !== undefined) known += `\u0004${look.draws.join('\u0002')}`
    signatures.set(look, known)
    return known
}

/** The shapes an item of each shape is drawn with, by what the style says. */
const drawn = new WeakMap<Shape, Map<string, Shape>>()

/** How an item of `shape` is drawn with `look`: its declarations, in a shape of their own. */
export function styled(shape: Shape, look: AniStyle): Shape {
    let shapes = drawn.get(shape)
    if (shapes === undefined) drawn.set(shape, (shapes = new Map()))
    const signature = signatureOf(look)
    const known = shapes.get(signature)
    if (known !== undefined) return known
    const declarations: Declaration[] = []
    const used = new Set<string>()
    const seats: Seats = { taken: new Set(), next: shape.count }
    for (const name in look.styles)
        declarations.push(declare(shape, name, look.styles[name]!, used, seats))
    // the keys no text names are written as the styles of their names
    const { draws } = look
    const rest = shape.keys.filter(
        (key) =>
            !used.has(key.name) &&
            (draws === undefined
                ? isStyleName(key.name)
                : draws.includes(key.name))
    )
    const own = shape.drawnAs([...compile(rest), ...declarations])
    shapes.set(signature, own)
    return own
}

/**
 * Whether a key no text names is a style a look writes by its name: a
 * transform function, a custom property, or a name the page's style knows.
 * Without a page (a server, a test) every name is. One that is not (a
 * `progress` the application reads) is left undrawn, as a render function
 * would leave it.
 */
function isStyleName(name: string): boolean {
    if (name.startsWith('--') || formOf(name).transform) return true
    const style = (
        globalThis as {
            document?: { documentElement?: { style?: object } }
        }
    ).document?.documentElement?.style
    return style === undefined || camel(name) in style
}

/** The lanes a part writes already, and the next seat for one that writes a lane twice. */
interface Seats {
    readonly taken: Set<number>
    next: number
}

/** Where a part that writes `lane` keeps what it wrote. */
function seatOf(seats: Seats, lane: number): number {
    if (!seats.taken.has(lane)) {
        seats.taken.add(lane)
        return lane
    }
    return seats.next++
}

function declare(
    shape: Shape,
    name: string,
    { strings, keys }: Css,
    used: Set<string>,
    seats: Seats
): Declaration {
    const parts: Part[] = []
    const slots: Key[] = []
    let text = false
    // what is said up to a slot, with a number or a color in each before it
    let said = strings[0]!
    for (let i = 0; i < keys.length; i++) {
        const key = shape.byName.get(keys[i]!)
        if (key === undefined)
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `ani.style: \`${name}\` names \`${keys[i]}\`, a key this value does not have.`
                    : ''
            )
        if (key.text === null && key.size !== 1)
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `ani.style: \`${keys[i]}\` is ${key.size} numbers; a slot takes a key of one number, or a color.`
                    : ''
            )
        used.add(key.name)
        slots.push(key)
        const last = i === keys.length - 1
        // a length says its unit
        const unit =
            key.text !== null && key.size === 1
                ? key.text.decode([0]).replace(/^[\d.]+/, '')
                : ''
        const reach =
            key.size > 1
                ? FREE
                : reachOf(
                      camel(name),
                      said,
                      unit + strings.slice(i + 1).join('1')
                  )
        said += (key.size > 1 ? 'red' : '1') + strings[i + 1]!
        if (key.text !== null) {
            text = true
            for (let lane = 0; lane < key.size; lane++)
                parts.push(part(key.first + lane, '', '', 0, seats, reach))
            continue
        }
        parts.push(
            part(
                key.first,
                strings[i]!,
                last ? strings[i + 1]! : '',
                // CSS takes no fraction of an integer, whatever is around it;
                // `columns` has a width too
                stepsOf(name) === 1 && !LENGTH.test(strings[i + 1]!)
                    ? 1
                    : stepsAfter(strings[i + 1]!),
                seats,
                reach
            )
        )
    }
    if (parts.length === 0)
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `ani.style: \`${name}\` has no key in it: a style that does not move is the page's to write.`
                : ''
        )
    // one number with nothing around it is written as it is, on the grid of its style
    const bare =
        !text &&
        parts.length === 1 &&
        strings[0] === '' &&
        strings[1] === '' &&
        name !== 'transform'
    if (bare) parts[0] = { ...parts[0]!, steps: stepsOf(name) }
    return {
        name,
        parts,
        bare,
        decode: text ? decoder(strings, slots) : null,
    }
}

const part = (
    lane: number,
    open: string,
    close: string,
    steps: number,
    seats: Seats,
    reach: Reach
): Part => ({
    ...reach,
    lane,
    at: seatOf(seats, lane),
    open,
    close,
    steps,
    near: Number.NaN,
    text: '',
})

/** The whole text of a style that has a color in it. */
function decoder(
    strings: readonly string[],
    slots: readonly Key[]
): (numbers: ArrayLike<number>) => string {
    return (numbers) => {
        let out = strings[0]!
        let n = 0
        for (let i = 0; i < slots.length; i++) {
            const { size, text } = slots[i]!
            if (text === null) out = after(out, numbers[n]!)
            else {
                const own = new Array<number>(size)
                for (let k = 0; k < size; k++) own[k] = numbers[n + k]!
                out += text.decode(own)
            }
            n += size
            out += strings[i + 1]!
        }
        return out
    }
}
