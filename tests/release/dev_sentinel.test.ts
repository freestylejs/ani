// The production sentinel (production-grade task 3.C, decision O4, Q-H): a
// production bundle carries no development text. Every string the
// development-warning catalogue registers as development-only
// (packages/layout/spec/dev_warnings.json, with the validation-error texts of
// dev_errors.json) must be absent from every production file of every package
// and from a minified consumer bundle, and present in the development build,
// so that the grep strings are known to be the strings the code really prints.
//
//   pnpm build && node --test tests/release/dev_sentinel.test.ts
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { bundleText, SCENARIOS } from '../../bench/size/measure.ts'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** The packages with a development build (`dist/dev`) and registered text. */
const DEV_PACKAGES = [
    'core',
    'gesture',
    'layout',
    'react',
    'vue',
    'svelte',
] as const
type DevPackage = (typeof DEV_PACKAGES)[number]

interface Row {
    code: string
    package: DevPackage
    fragments: string[]
    extra?: string[]
}

interface ErrorRow {
    package: DevPackage
    fragment: string
}

const rows = JSON.parse(
    readFileSync(join(ROOT, 'packages/layout/spec/dev_warnings.json'), 'utf8')
) as Row[]
const errors = JSON.parse(
    readFileSync(join(ROOT, 'packages/layout/spec/dev_errors.json'), 'utf8')
) as ErrorRow[]

/** Every registered development-only string of a package, with its owner. */
function registered(pkg: string): { text: string; owner: string }[] {
    return [
        ...rows
            .filter((row) => row.package === pkg)
            .flatMap((row) =>
                [...row.fragments, ...(row.extra ?? [])].map((text) => ({
                    text,
                    owner: row.code,
                }))
            ),
        ...errors
            .filter((row) => row.package === pkg)
            .map((row) => ({
                text: row.fragment,
                owner: 'ANI_INVALID_OPTIONS',
            })),
    ]
}

function files(dir: string): string[] {
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
            ? []
            : /\.(c|m)?js$/.test(entry.name)
              ? [join(dir, entry.name)]
              : []
    )
}

/** The built production files of a package: `dist`, never `dist/dev`. */
const production = (pkg: string): string[] =>
    files(join(ROOT, 'packages', pkg, 'dist'))
const development = (pkg: string): string[] =>
    files(join(ROOT, 'packages', pkg, 'dist/dev'))

const all = (list: string[]): string =>
    list.map((file) => readFileSync(file, 'utf8')).join('\n')

const PACKAGES = readdirSync(join(ROOT, 'packages'), { withFileTypes: true })
    .filter(
        (entry) =>
            entry.isDirectory() &&
            existsSync(join(ROOT, 'packages', entry.name, 'dist'))
    )
    .map((entry) => entry.name)

test('the registry has one row per AniDevWarningCode', () => {
    const source = readFileSync(
        join(ROOT, 'packages/core/src/error/ani_error.ts'),
        'utf8'
    )
    const start = source.indexOf('export type AniDevWarningCode')
    const union = [
        ...source
            .slice(start, source.indexOf('\n\n', start))
            .matchAll(/'(ANI_DEV_[A-Z_]+)'/g),
    ].map((match) => match[1])
    assert.deepEqual(rows.map((row) => row.code).sort(), union.sort())
    assert.equal(union.length, 31)
})

/** The source files of a package, tests excluded. */
function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
            ? entry.name === '__tests__'
                ? []
                : sources(join(dir, entry.name))
            : /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
              ? [join(dir, entry.name)]
              : []
    )
}

test('every published package whose sources read a development flag has a development build checked here', () => {
    const readers = readdirSync(join(ROOT, 'packages'), { withFileTypes: true })
        .filter((entry) => {
            const manifest = join(ROOT, 'packages', entry.name, 'package.json')
            return (
                entry.isDirectory() &&
                existsSync(manifest) &&
                (
                    JSON.parse(readFileSync(manifest, 'utf8')) as {
                        private?: boolean
                    }
                ).private !== true
            )
        })
        .map((entry) => entry.name)
        .filter((pkg) =>
            sources(join(ROOT, 'packages', pkg, 'src')).some((file) =>
                /\bDEV\b|__ANI_DEV__/.test(readFileSync(file, 'utf8'))
            )
        )
    assert.deepEqual(readers.sort(), [...DEV_PACKAGES].sort())
})

test('the production packages are built', () => {
    for (const pkg of DEV_PACKAGES) {
        assert.ok(
            production(pkg).length > 0,
            `no production build of ${pkg}: run pnpm build`
        )
        assert.ok(
            development(pkg).length > 0,
            `no development build of ${pkg}: run pnpm build`
        )
    }
})

for (const pkg of DEV_PACKAGES) {
    test(`control: every registered string of ${pkg} is in its development build`, () => {
        const text = all(development(pkg))
        for (const { text: fragment, owner } of registered(pkg)) {
            assert.ok(
                text.includes(fragment),
                `${owner}: "${fragment}" is not in packages/${pkg}/dist/dev (the registry is stale)`
            )
        }
    })
}

for (const pkg of PACKAGES) {
    test(`no registered development string survives in the production build of ${pkg}`, () => {
        const survivors: string[] = []
        for (const file of production(pkg)) {
            const text = readFileSync(file, 'utf8')
            for (const owner of DEV_PACKAGES) {
                for (const { text: fragment, owner: code } of registered(
                    owner
                )) {
                    if (text.includes(fragment)) {
                        survivors.push(
                            `${relative(ROOT, file)}: ${code}: "${fragment}"`
                        )
                    }
                }
            }
        }
        assert.deepEqual(survivors, [], survivors.join('\n'))
    })
}

test('no registered development string survives in a minified consumer bundle', async () => {
    const survivors: string[] = []
    for (const scenario of SCENARIOS) {
        const text = await bundleText(scenario)
        for (const owner of DEV_PACKAGES) {
            for (const { text: fragment, owner: code } of registered(owner)) {
                if (text.includes(fragment)) {
                    survivors.push(`${scenario.name}: ${code}: "${fragment}"`)
                }
            }
        }
    }
    assert.deepEqual(survivors, [], survivors.join('\n'))
})
