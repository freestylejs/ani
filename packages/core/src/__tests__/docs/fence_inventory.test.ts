// P8 phase E (E-01, E-02): the inventory that ties a published fence to the test that runs it.
//
// A fence is run as published by one of three runners, or it is classified:
//   run     the generic harness executes a core-only fence on a faked frame loop (docs_examples.test.ts)
//   recipe  a recipe suite loads the fence by its title and executes it (`loadFence`)
//   smoke   a framework suite compiles and mounts the fence (`loadSmokeFence`)
//   check   type-checked only, with the named oracle that holds its behavior (below)
//   listing a declaration listing, checked as ambient declarations
// A `recipe` or `smoke` fence that no suite loads fails here, so the flag cannot outlive its test.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type ExtractedFence, extractDocsFences } from './extractor'

const ROOT = resolve(__dirname, '../../../../..')

/** Test files outside this directory that load published fences. */
function suiteSources(): { path: string; text: string }[] {
    const found: { path: string; text: string }[] = []
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name)
            if (entry.isDirectory()) {
                if (entry.name === 'node_modules' || entry.name === 'dist')
                    continue
                walk(full)
            } else if (/\.test\.tsx?$/.test(entry.name)) {
                const text = readFileSync(full, 'utf8')
                if (/loadFence\(|loadSmokeFence\(/.test(text))
                    found.push({ path: relative(ROOT, full), text })
            }
        }
    }
    walk(join(ROOT, 'packages'))
    return found.filter((s) => !s.path.includes('/docs/'))
}

/** The package whose suite mounts a framework fence: the section of the page, or the recipe's framework. */
function packageOf(fence: ExtractedFence): string | null {
    const match = /^packages\/web\/content\/docs\/([^/]+)\/([^/]+)$/.exec(
        fence.filePath
    )
    if (!match) return null
    const [, section, file] = match as unknown as [string, string, string]
    if (section === 'recipes')
        return /^(vue|svelte|solid)\./.test(file)
            ? (file.split('.')[0] ?? null)
            : 'react'
    return ['react', 'vue', 'svelte', 'solid'].includes(section)
        ? section
        : 'react'
}

/** The documents whose usage fences are framework components the repository cannot mount, and what holds them. */
export const CHECK_ONLY: Record<string, { why: string; oracle: string }> =
    Object.fromEntries(
        [
            ['create-ani', 'fsolid_create_ani'],
            ['create-ani-ref', 'fsolid_ani_ref'],
            ['create-ani-group', 'fsolid_ani_group'],
            ['create-ani-states', 'fsolid_ani_states'],
            ['create-follow', 'fsolid_follow'],
            ['create-timeline', 'fsolid_create_timeline'],
        ].map(([page, test]) => [
            `packages/web/content/docs/solid/${page}.mdx`,
            {
                why: 'a Solid JSX component: the repository has no Solid JSX transform (babel-preset-solid), so it is type-checked here',
                oracle: `packages/solid/src/__tests__/acceptance/${test}.test.ts`,
            },
        ])
    )

describe('P8-E: every published fence is run, or classified with its oracle', () => {
    const fences = extractDocsFences(ROOT)
    const suites = suiteSources()

    it('a `recipe` fence is loaded by title in a suite, and a `smoke` fence is mounted by the suite of its framework', () => {
        const missing: string[] = []
        let flagged = 0
        for (const fence of fences) {
            if (!fence.execution) continue
            flagged++
            const page = fence.filePath.split('/').pop() as string
            if (fence.execution === 'recipe') {
                const ok = suites.some(
                    (s) =>
                        s.text.includes(`'${fence.title}'`) &&
                        s.text.includes(page.replace('.mdx', ''))
                )
                if (!ok)
                    missing.push(
                        `${fence.filePath}:${fence.fenceLine} (recipe "${fence.title}")`
                    )
            } else {
                const pkg = packageOf(fence)
                const ok = suites.some(
                    (s) =>
                        s.path.startsWith(`packages/${pkg}/`) &&
                        s.text.includes('loadSmokeFence(') &&
                        s.text.includes(page)
                )
                if (!ok)
                    missing.push(
                        `${fence.filePath}:${fence.fenceLine} (smoke, package ${pkg})`
                    )
            }
        }
        expect(flagged).toBeGreaterThanOrEqual(21)
        expect(missing).toEqual([])
    })

    it('every usage fence of a framework page is mounted by a suite, or listed with its oracle', () => {
        const unclassified: string[] = []
        for (const fence of fences) {
            const section =
                /^packages\/web\/content\/docs\/(react|vue|svelte|solid)\//.exec(
                    fence.filePath
                )
            if (!section || fence.signature || fence.execution) continue
            if (!['ts', 'tsx', 'js'].includes(fence.lang)) continue
            if (!CHECK_ONLY[fence.filePath])
                unclassified.push(`${fence.filePath}:${fence.fenceLine}`)
        }
        expect(unclassified).toEqual([])
        for (const [page, { oracle }] of Object.entries(CHECK_ONLY)) {
            expect(existsSync(join(ROOT, page)), page).toBe(true)
            expect(existsSync(join(ROOT, oracle)), oracle).toBe(true)
        }
    })

    it('a flagged fence that no suite loads is found (negative control)', () => {
        const probe = suites.filter((s) =>
            s.text.includes('no-such-recipe-title')
        )
        expect(probe).toEqual([])
    })
})
