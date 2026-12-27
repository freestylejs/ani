import type { JSX } from '@solidjs/web'

/** The names Solid writes, by those Ani gives. */
const NAMES = /*@__PURE__*/ new Map<string, string>()

function nameOf(key: string): string {
    if (key.includes('-')) return key
    let name = NAMES.get(key)
    if (name === undefined) {
        name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
        NAMES.set(key, name)
    }
    return name
}

/** Styles by camelCase name or custom property, by the names Solid writes. */
export function toCssNames(
    sheet: Readonly<Record<string, string | number>>
): JSX.CSSProperties {
    const style: Record<string, string | number> = {}
    for (const key of Object.keys(sheet)) style[nameOf(key)] = sheet[key]!
    return style as JSX.CSSProperties
}
