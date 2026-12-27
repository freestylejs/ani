import type { Readable } from 'svelte/store'

export function isReadable<T>(value: unknown): value is Readable<T> {
    return (
        typeof (value as { subscribe?: unknown } | null | undefined)
            ?.subscribe === 'function'
    )
}

/** The styles written last, and their text: the rows of a list mostly look alike. */
let last: object | null = null
let text = ''

/** Styles by camelCase name or custom property, as the text of a `style` attribute. */
export function toDeclarations(
    sheet: Readonly<Record<string, string | number>>
): string {
    if (sheet === last) return text
    const declarations: string[] = []
    for (const key in sheet) {
        const name = key.includes('-')
            ? key
            : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
        declarations.push(`${name}: ${String(sheet[key])}`)
    }
    last = sheet
    return (text = declarations.join('; '))
}
