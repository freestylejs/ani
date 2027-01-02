/**
 * What a browser takes of a number, by where in a style it stands. A spring
 * goes past its goal, and what CSS has no meaning for there (a width or a blur
 * below 0) makes it refuse the whole style: the element would go on showing
 * what was written before.
 */

export interface Reach {
    /** From where to where the browser takes it. */
    readonly least: number
    readonly most: number
    /**
     * Whether what it shows halfway between two keyframes is halfway between
     * their numbers. A hue is not: the browser mixes the colors. Nor is what
     * it does not mix at all, as a gradient.
     */
    readonly even: boolean
}

/** Styles of no number below 0. */
const UPWARD =
    /^(?:aspect|border|outline(?!O)|columnR|columns|flex|font(?:$|Size|Stretch)|gridA.*s$|gridT|perspective$|shapeM|zoom|r[xy]?$|stroke(?:D.*y$|M))|padding|clipMargin|textStroke$|(?:width|height|size|radius|gap|basis|duration)$/i
/**
 * Those the browser mixes in a way of its own, or not at all. Safari lets a line
 * height go below 0 between two keyframes, and draws the line as if none was set.
 */
const UNEVEN =
    /^(?:-|animation|aspectR|background$|grid(?!.*gap)|mask$|font$|lineH)|image|ineClamp$/i

/** Functions of no number below 0, up to what is said in them. */
const RISING =
    /^(?:blur|brightness|contrast|saturate|perspective|minmax|fit-content) |^repeat [^,]*,|^(?:circle|ellipse) (?!.*\bat\b)|^(?:inset|rect|xywh) .*\bround\b|^xywh \S+ \S+ |^(?:repeating-)?radial-gradient (?:circle |ellipse )?(?:[-+.\d]\S* )?$/
/** Functions of a part of a whole. */
const PARTIAL = /^(?:grayscale|sepia|invert|opacity)$/
/** Functions whose numbers the browser mixes otherwise. */
const MIXED =
    /(?:rgba?|hsla?|hwb|lab|lch|color|color-mix|gradient|light-dark|matrix(?:3d)?|rotate3d|perspective|min|max|clamp)\(/i
/** A length, where a shadow says one. */
const LENGTHS = /(?:^|\s)(?:[-+.\d]|calc)/g

const INFINITE = Number.POSITIVE_INFINITY

/**
 * The reach of a number in `style`, by its camelCase name, which says `before`
 * it and `after` it, with a number in place of each other slot, and a color in
 * place of one that takes a color.
 */
export function reachOf(style: string, before = '', after = ''): Reach {
    // what is closed by then says nothing of it
    let said = before.toLowerCase()
    for (let was = ''; was !== said; )
        said = (was = said).replace(/\([^()]*\)/g, '')
    const even =
        !UNEVEN.test(style) &&
        !MIXED.test(said) &&
        !/calc\([^)]*[*/]/.test(before + after)
    let least = -INFINITE
    let most = INFINITE
    // a digit or a sign before it, and it is another number
    if (!style.startsWith('-') && /(?:^|[\s,(/])$/.test(said)) {
        const at = said.lastIndexOf('(')
        const own = said.slice(at + 1)
        const fn = /[\w-]*$/.exec(said.slice(0, Math.max(at, 0)))![0]
        const whole = after.startsWith('%') ? 100 : 1
        const shadow = at < 0 ? /shadow$/i.test(style) : fn === 'drop-shadow'
        if (shadow) {
            const layer = own.slice(own.lastIndexOf(',') + 1)
            if (layer.match(LENGTHS)?.length === 2) least = 0
        } else if (at < 0) {
            if (/acity$/.test(style)) {
                least = 0
                most = whole
            } else if (/^(?:columnCo|orphans|widows)|ineClamp$/.test(style))
                least = 1
            else if (style === 'fontWeight') {
                least = 1
                most = 1000
            } else if (
                UPWARD.test(style) ||
                // the size a picture is drawn in
                (/^(?:background|mask)$/.test(style) &&
                    /\/\s*(?:[^\s,]+\s+)?$/.test(own))
            )
                least = 0
        } else if (PARTIAL.test(fn)) {
            least = 0
            most = whole
        } else if (RISING.test(`${fn} ${own}`)) least = 0
    }
    return { least, most, even }
}

/** That of each number of a color, in any style: what is past a channel is another color. */
export const FREE: Reach = { least: -INFINITE, most: INFINITE, even: true }

/** `x`, or the nearest the browser takes. */
export const within = ({ least, most }: Reach, x: number): number =>
    x < least ? least : x > most ? most : x
