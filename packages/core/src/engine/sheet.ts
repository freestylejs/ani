/**
 * What a sheet-based engine draws at one instant (ARCHITECTURE C-5.7): per
 * element, its declarations. Names are the camelCase names of
 * `CSSStyleDeclaration` (and of Web Animations keyframes) or custom
 * properties (`--name`); values are CSS text. `''` removes an inline
 * declaration.
 */
export type SheetStyle = Readonly<Record<string, string>>

export interface SheetEntry {
    readonly element: Element
    readonly style: SheetStyle
}

/** A pure function of the engine's time: the same time draws the same sheet. */
export type Sheet = readonly SheetEntry[]

interface Styled {
    readonly style: CSSStyleDeclaration
}

function styleOf(element: Element): CSSStyleDeclaration {
    return (element as unknown as Styled).style
}

/** Writes one declaration inline: a custom property through `setProperty`. */
export function writeDeclaration(
    element: Element,
    name: string,
    value: string
): void {
    const style = styleOf(element)
    if (name.startsWith('--')) {
        if (value === '') style.removeProperty(name)
        else style.setProperty(name, value)
        return
    }
    ;(style as unknown as Record<string, string>)[name] = value
}

/**
 * Writes sheets inline, each declaration only when it changes (C-5.7): the
 * inline backend's whole work, and the native backend's at a landing, a hold
 * and for what a run keeps constant. It remembers what it wrote, which is
 * what the element shows once no animation covers it.
 */
export class SheetWriter {
    readonly #written = new WeakMap<Element, Map<string, string>>()

    write(sheet: Sheet): void {
        for (const { element, style } of sheet) this.writeStyle(element, style)
    }

    writeStyle(element: Element, style: SheetStyle): void {
        let written = this.#written.get(element)
        if (!written) {
            written = new Map()
            this.#written.set(element, written)
        }
        for (const name in style) {
            const value = style[name]!
            if (written.get(name) === value) continue
            written.set(name, value)
            writeDeclaration(element, name, value)
        }
    }

    /** Forgets an element (it left the engine); its inline styles stay. */
    forget(element: Element): void {
        this.#written.delete(element)
    }
}
