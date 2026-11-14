import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { PACKAGES } from './artifacts/lib.ts'

interface Manifest {
    name: string
    version: string
    dependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
    peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

const manifest = async (name: string): Promise<Manifest> =>
    JSON.parse(
        await readFile(
            new URL(`../../packages/${name}/package.json`, import.meta.url),
            'utf8'
        )
    ) as Manifest

// This is the ABI boundary, not a requirement to remove valid core timing APIs.
// The new adapter cannot mount against the old symbol-only layout release.
test('the native-layout release pair excludes the symbol-only layout ABI', async () => {
    const [layout, react] = await Promise.all([
        manifest('layout'),
        manifest('react'),
    ])
    assert.equal(layout.version, '0.2.0')
    assert.equal(layout.peerDependencies?.['@freestylejs/ani-core'], '^2.0.0')
    assert.equal(react.version, '2.0.0')
    assert.equal(react.peerDependencies?.['@freestylejs/ani-layout'], '^0.2.0')
    assert.equal(
        react.peerDependenciesMeta?.['@freestylejs/ani-layout']?.optional,
        true,
        'the base React entry must still work without the layout entry'
    )
})

test('the release carries immutable core inputs and the showcase installs its layout peer', async () => {
    const [core, web] = await Promise.all([manifest('core'), manifest('web')])
    assert.equal(core.version, '2.0.0')
    assert.equal(web.dependencies?.['@freestylejs/ani-layout'], 'workspace:^')
})

// Source tests use the repository's exact-optional configuration. Consumers do
// not have to, and emitted declarations must work with strict checks in both.
for (const exactOptionalPropertyTypes of [false, true]) {
    test(`built ESM/CJS declarations support strict consumers (exact optional: ${exactOptionalPropertyTypes})`, () => {
        const roots = [
            'core/dist/index.d.ts',
            'core/dist/index.d.cts',
            'layout/dist/index.d.ts',
            'layout/dist/index.d.cts',
            'react/dist/layout.d.ts',
            'react/dist/layout.d.cts',
        ].map((path) =>
            fileURLToPath(new URL(`../../packages/${path}`, import.meta.url))
        )
        const program = ts.createProgram(roots, {
            noEmit: true,
            strict: true,
            skipLibCheck: false,
            exactOptionalPropertyTypes,
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.NodeNext,
            moduleResolution: ts.ModuleResolutionKind.NodeNext,
            types: [],
        })
        const diagnostics = ts.getPreEmitDiagnostics(program)
        assert.equal(
            diagnostics.length,
            0,
            ts.formatDiagnosticsWithColorAndContext(diagnostics, {
                getCanonicalFileName: (file) => file,
                getCurrentDirectory: () => process.cwd(),
                getNewLine: () => '\n',
            })
        )
    })
}

// The packed-artifact gate (3.D): the tarballs, not src, are what is tested as
// published. This contract links the release to the CI job that runs it.
test('the packed-artifact gate runs in CI and covers every published package', async () => {
    const root = new URL('../../', import.meta.url)
    const workflow = await readFile(
        new URL('.github/workflows/test.yml', root),
        'utf8'
    )
    const job = /\n {2}artifacts:\n([\s\S]*?)(?=\n {2}[a-z][\w-]*:\n|$)/.exec(
        workflow
    )?.[1]
    assert.ok(job, 'test.yml has no `artifacts` job')
    assert.match(job, /pnpm test:artifacts\b(?!-)/)
    assert.match(job, /pnpm test:artifacts-browser/)
    assert.match(job, /ANI_ARTIFACT_NODE_OLD/)
    const scripts = (
        JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
            scripts: Record<string, string>
        }
    ).scripts
    assert.match(
        scripts['test:artifacts'] ?? '',
        /tests\/release\/artifacts\.test\.ts/
    )
    assert.match(
        scripts['test:artifacts-browser'] ?? '',
        /tests\/release\/artifacts_browser\.test\.ts/
    )
    // every non-private package under packages/ is packed and checked
    const { readdir } = await import('node:fs/promises')
    const published: string[] = []
    for (const dir of await readdir(new URL('packages/', root))) {
        try {
            const manifest = JSON.parse(
                await readFile(
                    new URL(`packages/${dir}/package.json`, root),
                    'utf8'
                )
            ) as { private?: boolean }
            if (manifest.private !== true) published.push(dir)
        } catch {
            // not a package directory
        }
    }
    assert.deepEqual(PACKAGES.map((pkg) => pkg.dir).sort(), published.sort())
})

// The production proxy report (4.C) runs on demand and nightly, advisory (G4):
// pinned here so the workflow cannot be dropped silently.
test('the qualification proxy workflow runs on dispatch and nightly and uploads latest.md', async () => {
    const root = new URL('../../', import.meta.url)
    const workflow = await readFile(
        new URL('.github/workflows/qualification.yml', root),
        'utf8'
    )
    assert.match(workflow, /\n {2}workflow_dispatch:/)
    assert.match(workflow, /\n {2}schedule:\n {4}- cron:/)
    assert.match(workflow, /run: pnpm qualification:proxies\b/)
    assert.match(workflow, /actions\/upload-artifact@v4/)
    assert.match(workflow, /bench\/qualification\/results\/latest\.md/)
    const scripts = (
        JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
            scripts: Record<string, string>
        }
    ).scripts
    assert.match(
        scripts['qualification:proxies'] ?? '',
        /tests\/browser\/qualification_report\.ts/
    )
})
