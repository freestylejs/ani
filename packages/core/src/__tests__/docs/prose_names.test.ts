// P8 phase E (E-03): the type names the prose of the public documents names are names a consumer can
// import. A fence is checked by the compiler; a sentence is not, so this reads the inline code of every
// public document and compares its type-like names with the declaration snapshots (`surface/*.txt`,
// reached types included), so a prose that names `FollowerOptions` where the export is `FollowOptions`
// fails here.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { publicDocFiles } from './extractor'

const ROOT = resolve(__dirname, '../../../../..')

/** The names a snapshot declares or reaches (`reached` lines are consumer-visible, not exports). */
function declaredNames(): Set<string> {
    const names = new Set<string>()
    const dir = join(ROOT, 'surface')
    for (const file of readdirSync(dir)) {
        for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
            const match =
                /^(?:reached )?(?:export )?(?:declare )?(?:type )?(?:abstract class|class|function|const|interface|type|enum|namespace) ([\w$]+)/.exec(
                    line
                )
            if (match) names.add((match[1] as string).replace(/\$\d+$/, ''))
        }
    }
    return names
}

/** Names of the platform and the frameworks, which no snapshot declares. */
const EXTERNAL = new Set([
    'KeyframeEffectOptions',
    'PointerEvent',
    'StrictMode',
    'ReactNode',
    'CSSProperties',
    'CSSStyleDeclaration',
    'ErrorOptions',
    'MediaQueryList',
])

/** A type-like name: a PascalCase word that ends as a type usually does. */
const TYPE_LIKE =
    /`([A-Z][A-Za-z0-9]*(?:Options|Props|Config|Handle|State|Result|Event|Node|Controller|Policy|Shape|Frame|Motion|Group|Timeline|Literal|Record|Target|Hooks|Control|Status|Mode|Reason|Code|Sink|Tolerance|Sample|Model|Engine|Entry|Report|Runtime|Stats|Key|Id))(?:<[^`]*)?`/g

/** A line that states a removal or a rename names the old name on purpose. */
const STATES_REMOVAL =
    /\bremoved\b|\bis now\b|\bno longer\b|\bgone\b|\brenamed\b|\bformerly\b/i

export function unknownTypeNames(
    file: string,
    text: string,
    declared: ReadonlySet<string>
): string[] {
    if (file.endsWith('guides/migration-v2.mdx')) return [] // names the removed API on purpose
    const found: string[] = []
    let inFence = false
    let paragraph: { at: number; line: string }[] = []
    const flush = (): void => {
        // a paragraph that states a removal or a rename names the old names on purpose
        const states = paragraph.some(({ line }) => STATES_REMOVAL.test(line))
        if (!states)
            for (const { at, line } of paragraph)
                for (const match of line.matchAll(TYPE_LIKE)) {
                    const name = match[1] as string
                    if (!declared.has(name) && !EXTERNAL.has(name))
                        found.push(`${file}:${at}: \`${name}\``)
                }
        paragraph = []
    }
    text.split('\n').forEach((line, index) => {
        if (/^\s*```/.test(line)) {
            flush()
            inFence = !inFence
            return
        }
        if (inFence) return
        if (line.trim() === '') flush()
        else paragraph.push({ at: index + 1, line })
    })
    flush()
    return found
}

describe('P8-E: the prose names only types a consumer can import', () => {
    it('finds no unexported type name in a README, an API.md or a docs page', () => {
        const declared = declaredNames()
        const found = publicDocFiles(ROOT).flatMap((path) =>
            unknownTypeNames(
                relative(ROOT, path),
                readFileSync(path, 'utf8'),
                declared
            )
        )
        expect(found).toEqual([])
    })

    it('the snapshots declare the names the check relies on', () => {
        const declared = declaredNames()
        expect(declared.has('FollowOptions')).toBe(true)
        expect(declared.has('FollowerOptions')).toBe(false)
    })

    it('finds a name that no snapshot declares, and accepts a removal statement (negative controls)', () => {
        const declared = declaredNames()
        expect(
            unknownTypeNames(
                'x.md',
                'The `FollowerOptions` object takes a spring.',
                declared
            )
        ).toEqual(['x.md:1: `FollowerOptions`'])
        expect(
            unknownTypeNames(
                'x.md',
                '`LayoutResult` is now `LayoutReport`.',
                declared
            )
        ).toEqual([])
        expect(
            unknownTypeNames(
                'x.md',
                'The `FollowOptions` object takes a spring.',
                declared
            )
        ).toEqual([])
    })
})

/**
 * P8 phase E (E-03): a public page that names the owned-write warning states it as measured. The warning is
 * printed for a change layout cannot take in as the author's value; a plain inline replacement is the silent
 * author path. A paragraph that names the code outside the two pages that state the rule must say so, or link to them.
 */
export function overbroadWarnings(file: string, text: string): string[] {
    // the rule's own two pages, and the generated reference (a union of codes, no promise)
    if (/errors\.mdx$|who-writes-what\.mdx$|\/reference\//.test(file)) return []
    const bounded = (paragraph: string): boolean =>
        paragraph.includes('who-writes-what') ||
        paragraph.includes('no author path') ||
        paragraph.includes('/en/docs/errors#ani_dev_layout_owned_write') ||
        (/\bplain\b/.test(paragraph) && /!important|author/.test(paragraph))
    return text
        .split(/\n\s*\n/)
        .filter(
            (paragraph) =>
                paragraph.includes('ANI_DEV_LAYOUT_OWNED_WRITE') &&
                !bounded(paragraph)
        )
        .map((paragraph) => `${file}: ${paragraph.trim().slice(0, 80)}`)
}

describe('P8-E: the owned-write warning is promised only as measured', () => {
    it('no public page promises it for any foreign write', () => {
        const found = publicDocFiles(ROOT).flatMap((path) =>
            overbroadWarnings(relative(ROOT, path), readFileSync(path, 'utf8'))
        )
        expect(found).toEqual([])
    })

    it('finds the overbroad promise of the drag recipe and accepts a bounded one (negative control)', () => {
        expect(
            overbroadWarnings(
                'recipes/x.mdx',
                'A foreign write of `translate` while the card is held would print `ANI_DEV_LAYOUT_OWNED_WRITE`.'
            )
        ).toHaveLength(1)
        expect(
            overbroadWarnings(
                'recipes/x.mdx',
                "A plain inline replacement is the author path and is silent; a change at layout's `!important` priority prints `ANI_DEV_LAYOUT_OWNED_WRITE`."
            )
        ).toEqual([])
    })
})
