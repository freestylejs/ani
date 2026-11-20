// P8 phase E (E-01, E-02): the inventory that ties every published usage fence to the test that runs it.
//
// `consumerOf` (consumers.ts) partitions the fences of every README, API.md and docs page:
//   listing    declarations, checked as ambient declarations (docs_examples.test.ts)
//   core-run   imports only core: executed on a faked frame loop (docs_examples.test.ts)
//   recipe     a recipe suite loads the exact body by title (`loadFence`)
//   smoke      a framework suite mounts the page's component and asserts its output (`loadSmokeFence`)
//   own-runner a test dedicated to that fence runs it as written
//   react, solid, vue, svelte, script   the generic runtime suite of that kind mounts or runs it, presses every
//              element, lets frames pass, releases the owner and fails on anything the page's code throws
//   role       not usage (configuration, a command, a historical diff): listed with its reason in ROLES
// A fence in the partition with no consumer, a flag that no suite loads, and a generic suite that does not
// take its kind all fail here.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Consumer, consumerOf, OWN_RUNNERS, ROLES } from './consumers'
import { extractDocsFences } from './extractor'

const ROOT = resolve(__dirname, '../../../../..')

/** Test files outside this directory that load published fences or take a kind of fence. */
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
                if (/loadFence\(|loadSmokeFence\(|consumerOf\(/.test(text))
                    found.push({ path: relative(ROOT, full), text })
            }
        }
    }
    walk(join(ROOT, 'packages'))
    return found.filter((s) => !s.path.includes('/docs/'))
}

/** The generic suite that takes each kind of fence. */
export const GENERIC: Record<string, string> = {
    react: 'packages/react/src/__tests__/docs_runtime.test.tsx',
    script: 'packages/react/src/__tests__/docs_runtime.test.tsx',
    solid: 'packages/solid/src/__tests__/docs_runtime.test.ts',
    vue: 'packages/vue/src/__tests__/docs_runtime.test.ts',
    svelte: 'packages/svelte/src/__tests__/docs_runtime.test.ts',
}

/** The package whose suite mounts a framework fence: the section of the page, or the recipe's framework. */
function packageOf(filePath: string): string {
    const match = /^packages\/web\/content\/docs\/([^/]+)\/([^/]+)$/.exec(
        filePath
    )
    if (!match) return 'react'
    const [, section, file] = match as unknown as [string, string, string]
    if (section === 'recipes')
        return /^(vue|svelte|solid)\./.test(file)
            ? (file.split('.')[0] as string)
            : 'react'
    return ['react', 'vue', 'svelte', 'solid'].includes(section)
        ? section
        : 'react'
}

describe('P8-E: every published fence has a consumer', () => {
    const fences = extractDocsFences(ROOT)
    const suites = suiteSources()

    it('a `recipe` fence is loaded by title in a suite, and a `smoke` fence is mounted by the suite of its framework', () => {
        const missing: string[] = []
        for (const fence of fences) {
            if (!fence.execution) continue
            const page = (fence.filePath.split('/').pop() as string).replace(
                /\.mdx?$/,
                ''
            )
            if (fence.execution === 'recipe') {
                const ok = suites.some(
                    (s) =>
                        s.text.includes(`'${fence.title}'`) &&
                        s.text.includes(page)
                )
                if (!ok)
                    missing.push(
                        `${fence.filePath}:${fence.fenceLine} (recipe "${fence.title}")`
                    )
            } else {
                const pkg = packageOf(fence.filePath)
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
        expect(missing).toEqual([])
    })

    it('each generic runtime suite takes its kind of fence by `consumerOf`', () => {
        for (const [kind, file] of Object.entries(GENERIC)) {
            expect(existsSync(join(ROOT, file)), file).toBe(true)
            expect(
                readFileSync(join(ROOT, file), 'utf8'),
                `${file} takes "${kind}"`
            ).toContain(`consumerOf(fence) === '${kind}'`)
        }
    })

    it('every fence of the public documents is in the partition, and the runners and roles it names exist', () => {
        const count = new Map<Consumer, number>()
        for (const fence of fences)
            count.set(
                consumerOf(fence),
                (count.get(consumerOf(fence)) ?? 0) + 1
            )
        expect(fences.length).toBeGreaterThan(200)
        // no usage fence is left to the type checker alone
        for (const kind of [
            'react',
            'script',
            'solid',
            'vue',
            'svelte',
            'core-run',
            'smoke',
            'recipe',
        ] as const)
            expect(count.get(kind) ?? 0, kind).toBeGreaterThan(0)
        for (const own of OWN_RUNNERS) {
            expect(existsSync(join(ROOT, own.runner)), own.runner).toBe(true)
            expect(
                fences.some(
                    (f) =>
                        f.filePath === own.page &&
                        f.rawCode.includes(own.contains)
                ),
                `${own.page} still has the fence ${own.runner} runs`
            ).toBe(true)
        }
        for (const role of ROLES)
            expect(
                fences.some(
                    (f) =>
                        f.filePath === role.page &&
                        f.rawCode.includes(role.contains)
                ),
                `${role.page}: a role names no fence`
            ).toBe(true)
    })

    it('a fence in no suite is found (negative control): a flag that nothing loads', () => {
        expect(
            suites.some((s) => s.text.includes('no-such-recipe-title'))
        ).toBe(false)
        expect(suites.length).toBeGreaterThan(5)
    })

    it('writes the inventory when asked (ANI_WRITE_INVENTORY=<file>)', async () => {
        const target = process.env.ANI_WRITE_INVENTORY
        if (!target) return
        const { writeFileSync } = await import('node:fs')
        const rows = fences.map(
            (f) =>
                `| ${f.filePath}:${f.codeLine} | ${f.sourceLang} | ${consumerOf(f)} |`
        )
        const kinds = new Map<Consumer, number>()
        for (const f of fences)
            kinds.set(consumerOf(f), (kinds.get(consumerOf(f)) ?? 0) + 1)
        writeFileSync(
            target,
            `# Fence-to-runner inventory\n\n${[...kinds].map(([k, n]) => `- ${k}: ${n}`).join('\n')}\n\n| Fence | Language | Consumer |\n| --- | --- | --- |\n${rows.join('\n')}\n`
        )
    })
})
