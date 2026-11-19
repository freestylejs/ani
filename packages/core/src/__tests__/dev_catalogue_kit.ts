// The development-warning catalogue (production-grade task 3.C; findings F-05
// and F-12): one row per `AniDevWarningCode`, in
// `packages/layout/spec/dev_warnings.json`. Each package's catalogue test
// triggers every one of its rows through the real code path and asserts the
// code string, the message text the row registers, the subject and the
// once-per-(code, subject) key (ARCHITECTURE §7.5). The same rows are the
// registry of development-only strings that the production sentinel
// (`tests/release/dev_sentinel.test.ts`) greps every production bundle for.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, vi } from 'vitest'
import { devKey, devWarn } from '../dev'
import { type AniDevWarningCode, docsFor } from '../error'

const here = dirname(fileURLToPath(import.meta.url))
const REPO = join(here, '../../../..')

export type CataloguePackage = 'core' | 'layout' | 'react' | 'gesture'

export interface CatalogueRow {
    readonly code: AniDevWarningCode
    readonly package: CataloguePackage
    /** Who the warning is keyed by (ARCHITECTURE §7.5). */
    readonly subject: string
    /** Literal, development-only message text the production bundles must lack. */
    readonly fragments: readonly string[]
    /** More development-only text of the same code (other message variants). */
    readonly extra?: readonly string[]
}

export function loadRegistry(): CatalogueRow[] {
    return JSON.parse(
        readFileSync(
            join(REPO, 'packages/layout/spec/dev_warnings.json'),
            'utf8'
        )
    ) as CatalogueRow[]
}

/** The members of the `AniDevWarningCode` union, read from its declaration. */
export function unionCodes(): string[] {
    const source = readFileSync(
        join(REPO, 'packages/core/src/error/ani_error.ts'),
        'utf8'
    )
    const start = source.indexOf('export type AniDevWarningCode')
    const end = source.indexOf('\n\n', start)
    return [...source.slice(start, end).matchAll(/'(ANI_DEV_[A-Z_]+)'/g)].map(
        (m) => m[1] as string
    )
}

/**
 * A triggered condition. `subject` is the object the warning is keyed by,
 * when a test can name it; `fire` meets the condition again for the same
 * subject (it must stay silent); `once` is `'page'` for a warning whose
 * subject is shared by every caller.
 */
export interface Rig {
    readonly subject?: object
    readonly fire?: () => void | Promise<void>
    readonly once?: 'page'
}

/** Meets the row's condition on fresh subjects, once, and returns the rig. */
export type Recipe = () => Rig | Promise<Rig>

const printed = (spy: ReturnType<typeof vi.spyOn>, code: string): string[] =>
    spy.mock.calls
        .map((call: unknown[]) => String(call[0]))
        .filter((line: string) => line.startsWith(`[${code}] `))

/**
 * Registers one test per registry row of `pkg` and the coverage test: every
 * row has a recipe and every recipe a row.
 */
export function defineCatalogue(
    pkg: CataloguePackage,
    recipes: Partial<Record<AniDevWarningCode, Recipe>>
): void {
    const rows = loadRegistry().filter((row) => row.package === pkg)

    it(`every registry row of ${pkg} has a recipe, and every recipe a row`, () => {
        expect(Object.keys(recipes).sort()).toEqual(
            rows.map((row) => row.code).sort()
        )
    })

    for (const row of rows) {
        const recipe = recipes[row.code]
        it(`${row.code}: code, subject (${row.subject}) and once-per-key`, async () => {
            if (!recipe) throw new Error(`no recipe for ${row.code}`)
            const warn = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            try {
                const rig = await recipe()
                const lines = printed(warn, row.code)
                expect(lines, 'exactly one warning of the code').toHaveLength(1)
                const line = lines[0] as string
                // `[CODE] message <docs url>`, the channel's one format
                expect(line.endsWith(` ${docsFor(row.code)}`)).toBe(true)
                for (const fragment of row.fragments) {
                    expect(line).toContain(fragment)
                }
                expect(row.fragments.length).toBeGreaterThan(0)

                // the key is (code, subject): the subject's own key is spent...
                if (rig.subject) {
                    const before = warn.mock.calls.length
                    devWarn(row.code, 'probe', devKey(rig.subject, row.code))
                    expect(
                        warn.mock.calls.length,
                        'the subject key is spent'
                    ).toBe(before)
                    // ...and another subject's is not
                    devWarn(row.code, 'probe', devKey({}, row.code))
                    expect(warn.mock.calls.length).toBe(before + 1)
                }
                // the same condition for the same subject stays silent
                if (rig.fire) {
                    const before = printed(warn, row.code).length
                    await rig.fire()
                    expect(printed(warn, row.code)).toHaveLength(before)
                }
                // a different subject warns again, unless the subject is the page
                const before = printed(warn, row.code).length
                await recipe()
                expect(printed(warn, row.code)).toHaveLength(
                    rig.once === 'page' ? before : before + 1
                )
                expect(
                    rig.subject !== undefined || rig.fire !== undefined,
                    'a recipe proves its once-per-key rule by its subject or by firing again'
                ).toBe(true)
            } finally {
                warn.mockRestore()
            }
        })
    }
}
