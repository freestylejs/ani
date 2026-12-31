// The packed-artifact gate (production-grade task 3.D, devcycle W2): what a
// consumer installs works, not just `src`. `pnpm pack` each published
// package, install the tarballs into a temporary consumer outside the
// repository, then import and require every `exports` entry, server-render a
// React layout scope, bundle with esbuild in production, lint with publint and
// @arethetypeswrong/cli, and assert the 'use client' directive (F-09). The
// negative controls break a packed package and require the gate to fail.
// Run by the `artifacts` job of .github/workflows/test.yml (a Node matrix):
//
//   pnpm build && pnpm test:artifacts
import assert from 'node:assert/strict'
import {
    existsSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import test, { before } from 'node:test'
import { build } from 'esbuild'
import {
    checkExports,
    checkSsr,
    checkTarballs,
    checkUseClient,
    lint,
} from './artifacts/gate.ts'
import {
    enginesFloor,
    makeConsumer,
    mutateTarball,
    nodeMatrix,
    PACKAGES,
    packAll,
    ROOT,
    specifier,
    tempDir,
} from './artifacts/lib.ts'

let tarballs: Record<string, string>
let consumer: string

before(() => {
    for (const pkg of PACKAGES) {
        for (const entry of pkg.entries) {
            assert.ok(
                existsSync(
                    join(ROOT, 'packages', pkg.dir, 'dist', `${entry.stem}.js`)
                ),
                `packages/${pkg.dir}/dist is not built: run pnpm build`
            )
        }
    }
    tarballs = packAll(tempDir('packs'))
    consumer = makeConsumer(tarballs)
})

test('every published package declares the same Node floor in engines, or that of its framework', () => {
    assert.equal(enginesFloor(), '18')
})

const NODES = nodeMatrix()

test('the Node matrix has the current Node and the oldest supported one', () => {
    assert.ok(
        NODES.length >= 2,
        `only ${NODES.map((n) => n.label).join(', ')}: set ANI_ARTIFACT_NODE_OLD`
    )
})

/** Every packages/* directory whose manifest is not private. */
function listPublished(): string[] {
    return readdirSync(join(ROOT, 'packages')).filter((dir) => {
        const manifest = join(ROOT, 'packages', dir, 'package.json')
        return (
            existsSync(manifest) &&
            (
                JSON.parse(readFileSync(manifest, 'utf8')) as {
                    private?: boolean
                }
            ).private !== true
        )
    })
}

test('every published package is covered by the gate', () => {
    assert.deepEqual(PACKAGES.map((p) => p.dir).sort(), listPublished().sort())
})

test('the tarballs hold exactly the published files, with real dependency ranges', () => {
    assert.deepEqual(checkTarballs(tarballs), [])
})

for (const node of NODES) {
    for (const development of [false, true]) {
        const label = `${node.label}, ${development ? 'development' : 'production'} condition`
        test(`every entry imports and requires, and import and require agree (${label})`, () => {
            assert.deepEqual(checkExports(consumer, node.bin, development), [])
        })
        test(`a React layout scope server-renders through import and require (${label})`, () => {
            assert.deepEqual(checkSsr(consumer, node.bin, development), [])
        })
    }
}

test("F-09: the 'use client' directive heads every React entry in every build", () => {
    assert.deepEqual(checkUseClient(consumer), [])
})

const registered = (): { text: string; package: string }[] => {
    const read = (file: string) =>
        JSON.parse(
            readFileSync(join(ROOT, 'packages/core/spec', file), 'utf8')
        ) as Record<string, unknown>[]
    return [
        ...read('dev_warnings.json').flatMap((row) =>
            [
                ...(row.fragments as string[]),
                ...((row.extra as string[] | undefined) ?? []),
            ].map((text) => ({
                text,
                package: row.package as string,
            }))
        ),
        ...read('dev_errors.json').map((row) => ({
            text: row.fragment as string,
            package: row.package as string,
        })),
    ]
}

async function bundleConsumer(options: {
    platform: 'browser' | 'node'
    development: boolean
}): Promise<string> {
    const entries = PACKAGES.filter((pkg) =>
        [
            'core',
            'gesture',
            'layout',
            'react',
            'vue',
            'solid',
            'svelte',
        ].includes(pkg.dir)
    ).flatMap((pkg) => pkg.entries.map((entry) => specifier(pkg, entry)))
    const result = await build({
        stdin: {
            contents: `${entries.map((s, i) => `import * as m${i} from '${s}'`).join('\n')}\nglobalThis.__all__ = [${entries.map((_, i) => `m${i}`).join(',')}]\n`,
            resolveDir: consumer,
            sourcefile: 'consumer-entry.js',
        },
        bundle: true,
        minify: true,
        write: false,
        format: options.platform === 'node' ? 'cjs' : 'esm',
        platform: options.platform,
        conditions: options.development ? ['development'] : [],
        external: [
            'react',
            'react-dom',
            'react/jsx-runtime',
            'vue',
            'solid-js',
            '@solidjs/web',
            'svelte',
            'svelte/*',
        ],
        define: {
            'process.env.NODE_ENV': JSON.stringify(
                options.development ? 'development' : 'production'
            ),
        },
        logLevel: 'silent',
    })
    return result.outputFiles.map((file) => file.text).join('\n')
}

for (const platform of ['browser', 'node'] as const) {
    test(`esbuild bundles the installed packages in production (${platform}) with no development text, and in development with it`, async () => {
        const production = await bundleConsumer({
            platform,
            development: false,
        })
        assert.ok(
            production.length > 10_000,
            'the production bundle is not empty'
        )
        const survivors = registered()
            .filter((row) => production.includes(row.text))
            .map((row) => row.text)
        assert.deepEqual(
            survivors,
            [],
            `development text in the production bundle: ${survivors.join(' | ')}`
        )
        const development = await bundleConsumer({
            platform,
            development: true,
        })
        const missing = registered()
            .filter((row) => !development.includes(row.text))
            .map((row) => row.text)
        assert.deepEqual(
            missing,
            [],
            `registered text absent from the development bundle: ${missing.join(' | ')}`
        )
    })
}

test('esbuild keeps only what is used of `import * as ani` from the entry of its names', async () => {
    const sizeOf = async (line: string) => {
        const { outputFiles } = await build({
            stdin: {
                contents: `${line}\nglobalThis.x = ani.value({ x: 0 }).to({ x: 1 }, ani.spring({ duration: 0.4 }))`,
                resolveDir: consumer,
                sourcefile: 'one-value.js',
            },
            bundle: true,
            minify: true,
            write: false,
            format: 'esm',
            define: { 'process.env.NODE_ENV': '"production"' },
            logLevel: 'silent',
        })
        return outputFiles[0]!.text.length
    }
    // esbuild takes a namespace that is exported again whole
    const whole = await sizeOf("import { ani } from '@freestylejs/ani-core'")
    const used = await sizeOf(
        "import * as ani from '@freestylejs/ani-core/ani'"
    )
    // a value holds both engines, since it chooses between them; the list, the
    // grammar, texts and keyframes are what is left out
    assert.ok(used < 0.8 * whole, `${used} of ${whole} bytes`)
})

for (const pkg of PACKAGES) {
    test(`publint and attw pass on the ${pkg.name} tarball`, () => {
        const tarball = tarballs[pkg.dir] as string
        assert.deepEqual(lint(pkg, tarball), [])
    })
}

// ---- negative controls: a broken packed package fails the gate ----

const core = PACKAGES.find((p) => p.dir === 'core') as (typeof PACKAGES)[number]
const layout = PACKAGES.find(
    (p) => p.dir === 'layout'
) as (typeof PACKAGES)[number]
const react = PACKAGES.find(
    (p) => p.dir === 'react'
) as (typeof PACKAGES)[number]

function edit(
    path: string,
    change: (manifest: Record<string, any>) => void
): void {
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<
        string,
        any
    >
    change(manifest)
    writeFileSync(path, JSON.stringify(manifest, null, 2))
}

test('mutant: a broken `exports` entry fails the tarball check, the import and publint', () => {
    const broken = mutateTarball(tarballs.layout as string, (dir) =>
        edit(join(dir, 'package.json'), (m) => {
            m.exports['.'].import.default = './dist/missing.js'
        })
    )
    assert.match(
        checkTarballs({ ...tarballs, layout: broken }, [layout]).join('\n'),
        /exports target .*missing\.js/
    )
    const small = makeConsumer(
        { core: tarballs.core as string, layout: broken },
        [core, layout]
    )
    const failures = checkExports(small, process.execPath, false, [
        core,
        layout,
    ])
    assert.ok(failures.length > 0, 'import of the broken entry must fail')
    assert.ok(
        lint(layout, broken).some((line) => line.startsWith('publint')),
        'publint must flag it'
    )
})

test('mutant: a dropped dist/dev fails the tarball check and the development condition', () => {
    const broken = mutateTarball(tarballs.layout as string, (dir) => {
        rmSync(join(dir, 'dist/dev'), { recursive: true })
    })
    assert.match(
        checkTarballs({ ...tarballs, layout: broken }, [layout]).join('\n'),
        /dist\/dev/
    )
    const small = makeConsumer(
        { core: tarballs.core as string, layout: broken },
        [core, layout]
    )
    assert.ok(
        checkExports(small, process.execPath, true, [core, layout]).length > 0
    )
})

test("mutant: a stripped 'use client' fails F-09", () => {
    const broken = mutateTarball(tarballs.react as string, (dir) => {
        for (const file of ['dist/layout.js', 'dist/layout.cjs']) {
            const path = join(dir, file)
            writeFileSync(
                path,
                readFileSync(path, 'utf8').replace(/^\s*'use client';?\s*/, '')
            )
        }
    })
    const small = makeConsumer(
        {
            core: tarballs.core as string,
            layout: tarballs.layout as string,
            react: broken,
        },
        [core, layout, react]
    )
    const failures = checkUseClient(small)
    assert.equal(failures.length, 2, failures.join('\n'))
})

test('mutant: a workspace range and a leaked src file fail the tarball check', () => {
    const broken = mutateTarball(tarballs.react as string, (dir) => {
        edit(join(dir, 'package.json'), (m) => {
            m.peerDependencies['@freestylejs/ani-core'] = 'workspace:^'
        })
        writeFileSync(join(dir, 'leak.ts'), 'export {}\n')
    })
    const failures = checkTarballs({ ...tarballs, react: broken }, [
        react,
    ]).join('\n')
    assert.match(failures, /workspace:\^/)
    assert.match(failures, /unexpected file in the tarball: package\/leak\.ts/)
})
