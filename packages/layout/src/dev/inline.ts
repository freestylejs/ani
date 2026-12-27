/**
 * Inline declarations as the development checks compare them (§7.5, §7.6):
 * parsed through a detached scratch declaration's `cssText` only, so no style
 * API an author could instrument is called on the page's behalf.
 */

import { ownedWritesOf } from '@freestylejs/ani-core/adapter'

const scratches = new WeakMap<Document, CSSStyleDeclaration>()
const expanded = new Map<string, readonly string[]>()

function scratchOf(owner: Element): CSSStyleDeclaration {
    const document = owner.ownerDocument
    let scratch = scratches.get(document)
    if (scratch === undefined) {
        scratch = document.createElement('div').style
        scratches.set(document, scratch)
    }
    return scratch
}

const kebab = (key: string) =>
    key.startsWith('--') || key.includes('-')
        ? key
        : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/** `value!priority` per longhand of a style text. */
function parse(text: string | null, owner: Element): Map<string, string> {
    const scratch = scratchOf(owner)
    scratch.cssText = text ?? ''
    const values = new Map<string, string>()
    for (let i = 0; i < scratch.length; i++) {
        const name = scratch.item(i)
        values.set(
            name,
            `${scratch.getPropertyValue(name)}!${scratch.getPropertyPriority(name)}`
        )
    }
    scratch.cssText = ''
    return values
}

/** The longhands whose value or priority differs between `old` and `element`'s style now. */
export function changedLonghands(
    old: string | null,
    element: Element
): Set<string> {
    const before = parse(old, element)
    const after = parse(element.getAttribute('style'), element)
    const changed = new Set<string>()
    for (const [name, value] of after)
        if (before.get(name) !== value) changed.add(name)
    for (const name of before.keys()) if (!after.has(name)) changed.add(name)
    return changed
}

/** The longhands a written key (camelCase or hyphenated, shorthand or not) covers. */
function expandLonghands(key: string, owner: Element): readonly string[] {
    const known = expanded.get(key)
    if (known !== undefined) return known
    const property = kebab(key)
    const scratch = scratchOf(owner)
    scratch.cssText = `${property}: initial`
    const list: string[] = []
    for (let i = 0; i < scratch.length; i++) list.push(scratch.item(i))
    scratch.cssText = ''
    const result = list.length > 0 ? list : [property]
    expanded.set(key, result)
    return result
}

/** The longhands Ani wrote on `element` in this batch, as the write ledger tells (§7.5). */
export function ownedLonghands(element: Element): Set<string> {
    const longhands = new Set<string>()
    for (const key of ownedWritesOf(element)?.keys() ?? [])
        for (const longhand of expandLonghands(key, element))
            longhands.add(longhand)
    return longhands
}
