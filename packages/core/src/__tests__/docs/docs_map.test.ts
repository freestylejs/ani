// P8 phase E (E-02): the map of docs/recipes/index.mdx is checked, not just written. Every link of every
// public docs page resolves to a page (and anchor), and every row of the map names oracles that exist and
// that mention what the row says they run.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { docsFor } from '../../error'
import { publicDocFiles } from './extractor'

const ROOT = resolve(__dirname, '../../../../..')
const DOCS = join(ROOT, 'packages/web/content/docs')

const slug = (text: string): string =>
    text
        .replace(/`/g, '')
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-')

function walk(
    dir: string,
    pick: (name: string) => boolean,
    skip: Set<string>
): string[] {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
            if (!skip.has(entry.name)) out.push(...walk(full, pick, skip))
        } else if (pick(entry.name)) out.push(full)
    }
    return out
}

/** Every page of the site: its route key and the anchors of its headings. */
export function sitePages(docs: string = DOCS): Map<string, Set<string>> {
    const pages = new Map<string, Set<string>>()
    for (const file of walk(docs, (n) => /\.mdx?$/.test(n), new Set())) {
        let key = relative(docs, file).replace(/\.mdx?$/, '')
        if (key.endsWith('/index')) key = key.slice(0, -'/index'.length)
        const anchors = new Set<string>()
        let inFence = false
        for (const line of readFileSync(file, 'utf8').split('\n')) {
            if (line.startsWith('```')) inFence = !inFence
            else if (!inFence && /^#{1,6} /.test(line))
                anchors.add(slug(line.replace(/^#+/, '')))
        }
        pages.set(key, anchors)
    }
    return pages
}

/** The links of a page that do not resolve: a missing page or a missing anchor. */
export function brokenLinks(
    key: string,
    text: string,
    pages: Map<string, Set<string>>
): string[] {
    const broken: string[] = []
    let inFence = false
    text.split('\n').forEach((line, at) => {
        if (line.startsWith('```')) inFence = !inFence
        if (inFence) return
        for (const m of line.matchAll(
            /\]\((\/en\/docs\/[^)#\s]+)?(#[^)\s]+)?\)/g
        )) {
            const target = m[1] ? m[1].slice('/en/docs/'.length) : key
            const anchor = m[2]?.slice(1)
            const page = pages.get(target)
            if (!page) broken.push(`${key}:${at + 1}: ${m[1]}`)
            else if (
                anchor &&
                !target.startsWith('reference') &&
                !page.has(anchor)
            )
                broken.push(`${key}:${at + 1}: ${m[1] ?? ''}#${anchor}`)
        }
    })
    return broken
}

describe('P8-E: the site links resolve', () => {
    const pages = sitePages()

    it('every in-site link of every docs page reaches a page and a heading', () => {
        const broken = [...pages.keys()].flatMap((key) => {
            const file =
                ['mdx', 'md']
                    .map((e) => join(DOCS, `${key}.${e}`))
                    .find(existsSync) ?? join(DOCS, key, 'index.mdx')
            return brokenLinks(key, readFileSync(file, 'utf8'), pages)
        })
        expect(broken).toEqual([])
    })

    it('a readme and a changeset link to the site the errors link to, and reach a page there', () => {
        const site = new URL(docsFor('ANI_INVALID_NODE')).origin
        const files = publicDocFiles(ROOT)
            .filter((file) => !file.startsWith(DOCS))
            .concat(
                walk(
                    join(ROOT, '.changeset'),
                    (n) => n.endsWith('.md'),
                    new Set()
                )
            )
        const links = files.flatMap((file) =>
            [
                ...readFileSync(file, 'utf8').matchAll(
                    /\]\((https:\/\/[\w.-]*(?:vercel\.app|freestylejs\.dev))([^)\s]*)\)/g
                ),
            ].map((m) => ({ file: relative(ROOT, file), m }))
        )
        expect(links.length).toBeGreaterThan(10)
        expect(links.filter(({ m }) => m[1] !== site)).toEqual([])
        expect(
            links.flatMap(({ file, m }) =>
                brokenLinks(file, `](${m[2]})`, pages)
            )
        ).toEqual([])
    })

    it('a link to a missing page or heading is found (negative control)', () => {
        expect(
            brokenLinks(
                'x',
                'See [a](/en/docs/guides/no-such-page) and [b](/en/docs/guides/layout#no-such-heading).',
                pages
            )
        ).toHaveLength(2)
        expect(
            brokenLinks('x', 'See [a](/en/docs/guides/layout).', pages)
        ).toEqual([])
    })
})

describe('P8-E: the concept and recipe map (recipes/index.mdx)', () => {
    const text = readFileSync(join(DOCS, 'recipes/index.mdx'), 'utf8')
    const tests = walk(
        join(ROOT, 'packages'),
        (n) => /\.test\.tsx?$/.test(n),
        new Set(['node_modules', 'dist', '.next'])
    ).concat(
        walk(join(ROOT, 'scripts'), (n) => /\.test\.tsx?$/.test(n), new Set())
    )
    const rows = text
        .split('\n')
        .filter(
            (l) =>
                /^\| (R\d+|[A-Z][a-z])/.test(l) &&
                !l.startsWith('| Case') &&
                !l.startsWith('| Concept')
        )

    const oracleFiles = (cell: string): string[] =>
        [...cell.matchAll(/`([\w/.-]+\.test\.tsx?)`/g)].map(
            (m) => m[1] as string
        )

    it('lists R1 to R10 and every concept of the documentation strategy', () => {
        const names = rows.map((r) => r.split('|')[1]?.trim() ?? '')
        for (let n = 1; n <= 10; n++)
            expect(
                names.some((c) => c.startsWith(`R${n} `)),
                `R${n}`
            ).toBe(true)
        for (const concept of [
            'Motions',
            'Values',
            'Lists',
            'Timelines',
            'Springs',
            'Drawn by the browser',
            'Time and the clock',
            'Components of React',
            'Components of Vue',
            'Components of Svelte',
            'Components of Solid',
            'Channels and engines',
            'Reduced motion',
            'Who writes what',
            'Input lifecycle',
            'Layout: reflow',
            'Layout: shared elements',
            'Layout: presence',
            'Layout: direct manipulation',
            'Development warnings',
            'Generated reference',
        ])
            expect(
                names.some((c) => c.startsWith(concept)),
                concept
            ).toBe(true)
    })

    it('every row links to pages that exist and names oracles that exist and mention what the row says they run', () => {
        const problems: string[] = []
        for (const row of rows) {
            const cells = row.split('|').map((c) => c.trim())
            const oracleCell = cells[3] ?? ''
            const files = oracleFiles(oracleCell).map((name) => {
                const hits = tests.filter((t) => t.endsWith(`/${name}`))
                if (hits.length !== 1)
                    problems.push(
                        `${cells[1]}: "${name}" matches ${hits.length} test files`
                    )
                return hits[0]
            })
            const marks = [
                ...[...oracleCell.matchAll(/: `([^`]+\.mdx)`/g)].map(
                    (m) => m[1] as string
                ),
                ...[...oracleCell.matchAll(/"([^"]+)"/g)].map(
                    (m) => m[1] as string
                ),
            ]
            const bodies = files
                .filter(Boolean)
                .map((f) => readFileSync(f as string, 'utf8').toLowerCase())
            for (const mark of marks)
                if (!bodies.some((b) => b.includes(mark.toLowerCase())))
                    problems.push(`${cells[1]}: no oracle mentions "${mark}"`)
        }
        expect(problems).toEqual([])
    })

    it('a row whose oracle does not mention its page is found (negative control)', () => {
        const row =
            '| R1 x | [p](/en/docs/recipes/drag-and-handoff) | `published.test.tsx`: `no-such-page.mdx` |'
        const cell = row.split('|')[3]?.trim() ?? ''
        const file = tests.find((t) =>
            t.endsWith('/published.test.tsx')
        ) as string
        expect(
            readFileSync(file, 'utf8')
                .toLowerCase()
                .includes('no-such-page.mdx')
        ).toBe(false)
        expect(oracleFiles(cell)).toEqual(['published.test.tsx'])
    })
})
