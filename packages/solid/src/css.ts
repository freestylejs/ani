import type { JSX } from '@solidjs/web'

/** The names Solid writes, by those Ani gives; `true`: its numbers are pixels. */
const NAMES = /*@__PURE__*/ new Map<string, readonly [string, boolean]>()

/** Properties whose numbers have no unit, as React has them. */
const PLAIN =
    /^-|acity$|^(animationIter|aspectR|borderIm|boxFlex|boxOrd|columnCount|columns|flex(?!B)|fontWeight|grid(Area|(Row|Column)(Start|End|Span)?)$|line[CH]|order$|orphans|scale$|stroke[DMW]|tabSize|widows|zIndex|zoom)/

function nameOf(key: string): readonly [string, boolean] {
    let name = NAMES.get(key)
    if (name === undefined) {
        name = [
            key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`),
            !PLAIN.test(key) && !key.includes('-'),
        ]
        NAMES.set(key, name)
    }
    return name
}

/** Styles by camelCase name or custom property, by the names Solid writes. */
export function toCssNames(
    sheet: Readonly<Record<string, string | number>>
): JSX.CSSProperties {
    const style: Record<string, string | number> = {}
    for (const key of Object.keys(sheet)) {
        const value = sheet[key]!
        const [name, pixels] = nameOf(key)
        style[name] =
            pixels && typeof value === 'number' && value !== 0
                ? `${value}px`
                : value
    }
    return style as JSX.CSSProperties
}
