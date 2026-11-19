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

const GROUP = [
    '@freestylejs/ani-core',
    '@freestylejs/ani-layout',
    '@freestylejs/ani-react',
    '@freestylejs/ani-solid',
    '@freestylejs/ani-svelte',
    '@freestylejs/ani-vue',
]
const DIRS = ['core', 'layout', 'react', 'solid', 'svelte', 'vue']

// The release shape (strategy §3.5, core ARCHITECTURE C-10.1): one fixed group
// released under one version number, gesture alone, every peer range the caret of
// the peered package's current version (changesets keeps it so at `version`).
test('core, layout, react, vue, svelte and solid are one fixed group; gesture is outside it', async () => {
    const config = JSON.parse(
        await readFile(
            new URL('../../.changeset/config.json', import.meta.url),
            'utf8'
        )
    ) as { fixed: string[][] }
    assert.equal(config.fixed.length, 1)
    assert.deepEqual([...(config.fixed[0] ?? [])].sort(), GROUP)
    const gesture = await manifest('gesture')
    assert.ok(!GROUP.includes(gesture.name))
    for (const field of ['dependencies', 'peerDependencies'] as const) {
        assert.deepEqual(
            Object.keys(gesture[field] ?? {}).filter((n) =>
                n.startsWith('@freestylejs/')
            ),
            [],
            `gesture imports no other Ani package (${field})`
        )
    }
})

test('every Ani peer range is the caret of the peered package version', async () => {
    const all = await Promise.all(
        [...DIRS, 'gesture'].map(async (dir) => manifest(dir))
    )
    const version = new Map(all.map((m) => [m.name, m.version]))
    for (const m of all) {
        for (const [name, range] of Object.entries(m.peerDependencies ?? {})) {
            if (!name.startsWith('@freestylejs/')) continue
            assert.equal(
                range,
                `^${version.get(name)}`,
                `${m.name} peers ${name} at ${range}`
            )
        }
    }
})

test('core is a peer dependency of layout and of every adapter, never a dependency', async () => {
    for (const dir of ['layout', 'react', 'vue', 'svelte', 'solid']) {
        const m = (await manifest(dir)) as Manifest & {
            devDependencies?: Record<string, string>
        }
        assert.ok(
            m.peerDependencies?.['@freestylejs/ani-core'],
            `${m.name} must peer core`
        )
        assert.equal(
            m.dependencies?.['@freestylejs/ani-core'],
            undefined,
            `${m.name} must not depend on core`
        )
        assert.equal(
            m.devDependencies?.['@freestylejs/ani-core'],
            'workspace:^',
            `${m.name} develops against the workspace core`
        )
    }
    const react = await manifest('react')
    for (const optional of [
        '@freestylejs/ani-layout',
        '@freestylejs/ani-gesture',
    ]) {
        assert.equal(
            react.peerDependenciesMeta?.[optional]?.optional,
            true,
            'the base React entry must still work without the layout and gesture entries'
        )
    }
})

// Explicit entries: no `"./*"`, and the subpaths a package exports are exactly
// the entries of its surface snapshots (scripts/surface.ts).
test('every published manifest has explicit exports that match the surface snapshots', async () => {
    const { ENTRIES } = await import('../../scripts/surface.ts')
    for (const dir of [...DIRS, 'gesture']) {
        const exported = Object.keys(
            ((await manifest(dir)) as unknown as { exports: object }).exports
        ).sort()
        const wanted = ENTRIES.filter((e) => e.dir === dir)
            .map((e) => (e.subpath === '' ? '.' : `.${e.subpath}`))
            .sort()
        assert.deepEqual(exported, wanted, `${dir} exports`)
        assert.ok(
            !exported.some((key) => key.includes('*')),
            `${dir} has a pattern export`
        )
    }
})

test('the release carries immutable core inputs and the showcase installs its layout peer', async () => {
    const web = await manifest('web')
    assert.equal(web.dependencies?.['@freestylejs/ani-layout'], 'workspace:^')
})

// Source tests use the repository's exact-optional configuration. Consumers do
// not have to, and emitted declarations must work with strict checks in both.
for (const exactOptionalPropertyTypes of [false, true]) {
    test(`built ESM/CJS declarations support strict consumers (exact optional: ${exactOptionalPropertyTypes})`, () => {
        const roots = [
            'core/dist/index.d.ts',
            'core/dist/index.d.cts',
            'core/dist/adapter.d.ts',
            'core/dist/adapter.d.cts',
            'layout/dist/index.d.ts',
            'layout/dist/index.d.cts',
            'layout/dist/adapter.d.ts',
            'layout/dist/adapter.d.cts',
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

/** What the literal `test:ci` command must contain, in order, after the build. */
export function ciProblems(script: string): string[] {
    const steps = script.split('&&').map((step) => step.trim())
    const at = (step: string): number => steps.indexOf(step)
    const problems: string[] = []
    for (const step of [
        'pnpm build',
        'pnpm surface:check',
        'pnpm test:surface',
        'pnpm surface:gate',
        'pnpm test:artifacts',
    ]) {
        if (at(step) < 0) problems.push(`test:ci lacks \`${step}\``)
    }
    for (const after of [
        'pnpm surface:check',
        'pnpm surface:gate',
        'pnpm test:artifacts',
    ]) {
        if (
            at(after) >= 0 &&
            at('pnpm build') >= 0 &&
            at(after) < at('pnpm build')
        ) {
            problems.push(`\`${after}\` runs before the build it needs`)
        }
    }
    return problems
}

// J-015: the tarball, publint and attw gate runs inside the literal `test:ci`, after the
// build, so the publish workflow's verification (which runs `pnpm test:ci`) cannot skip it.
test('test:ci runs the surface checks and the packed-artifact gate after the build', async () => {
    const root = new URL('../../', import.meta.url)
    const scripts = (
        JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
            scripts: Record<string, string>
        }
    ).scripts
    assert.deepEqual(ciProblems(scripts['test:ci'] ?? ''), [])
    assert.match(
        scripts['test:artifacts'] ?? '',
        /tests\/release\/artifacts\.test\.ts/
    )
    const publish = await readFile(
        new URL('.github/workflows/publish.yml', root),
        'utf8'
    )
    assert.match(publish, /run: pnpm test:ci\n[\s\S]*pnpm pkg:publish/)
})

test('the test:ci check rejects a script without the packed-artifact gate or with it before the build', () => {
    const full =
        'pnpm check && pnpm build && pnpm surface:check && pnpm test:surface && pnpm surface:gate && pnpm test:artifacts && pnpm test:size'
    assert.deepEqual(ciProblems(full), [])
    assert.match(
        ciProblems(full.replace(' && pnpm test:artifacts', '')).join(),
        /lacks `pnpm test:artifacts`/
    )
    assert.match(
        ciProblems(
            'pnpm check && pnpm test:artifacts && pnpm build && pnpm surface:check && pnpm test:surface && pnpm surface:gate'
        ).join(),
        /test:artifacts` runs before the build/
    )
})

/** A step that runs the full gate or the packed-artifact gate alone. */
const RUNS_GATE = /run: pnpm test:(?:ci|artifacts)\s*$/m

/**
 * The jobs of a workflow file: `[name, text]` for each top-level key under `jobs:`.
 */
export function jobsOf(workflow: string): [string, string][] {
    const body = workflow.split(/^jobs:\n/m)[1] ?? ''
    const jobs: [string, string][] = []
    const heads = [...body.matchAll(/^ {2}([\w-]+):\n/gm)]
    heads.forEach((head, at) => {
        const end = heads[at + 1]?.index ?? body.length
        jobs.push([head[1] as string, body.slice(head.index, end)])
    })
    return jobs
}

/**
 * What a job that runs the packed-artifact gate (`pnpm test:ci`, `pnpm test:artifacts`)
 * must set up: the declared floor Node as a binary, before the current Node is set up.
 * A job that skips it fails the gate's Node matrix on a clean runner.
 */
export function nodeFloorProblems(job: string): string[] {
    if (!RUNS_GATE.test(job)) return []
    const floor = job.indexOf('uses: ./.github/actions/node-floor')
    const current = job.search(
        /uses: actions\/setup-node@v\d+\n\s+name: Setup Node\.js/
    )
    const problems: string[] = []
    if (floor < 0) problems.push('does not set up the floor Node')
    else if (current >= 0 && floor > current)
        problems.push('sets up the floor Node after the current Node')
    return problems
}

// J-015: every job that runs `test:ci` or `test:artifacts` supplies the floor binary the
// packed-artifact gate's Node matrix needs (the main test job, the artifacts job and publish).
test('every workflow job that runs the packed-artifact gate sets up the floor Node first', async () => {
    const root = new URL('../../', import.meta.url)
    const { readdir } = await import('node:fs/promises')
    const gated: string[] = []
    for (const file of await readdir(new URL('.github/workflows/', root))) {
        if (!file.endsWith('.yml')) continue
        const workflow = await readFile(
            new URL(`.github/workflows/${file}`, root),
            'utf8'
        )
        for (const [name, job] of jobsOf(workflow)) {
            if (!RUNS_GATE.test(job)) continue
            gated.push(`${file}:${name}`)
            assert.deepEqual(nodeFloorProblems(job), [], `${file} job ${name}`)
        }
    }
    assert.deepEqual(gated.sort(), [
        'publish.yml:publish',
        'test.yml:artifacts',
        'test.yml:test',
    ])
})

test('the floor Node action reads engines.node and records the binary the gate reads', async () => {
    const root = new URL('../../', import.meta.url)
    const action = await readFile(
        new URL('.github/actions/node-floor/action.yml', root),
        'utf8'
    )
    assert.match(action, /using: composite/)
    assert.match(action, /packages\/core\/package\.json'\)\.engines\.node/)
    assert.match(
        action,
        /node-version: \$\{\{ steps\.floor\.outputs\.node \}\}/
    )
    assert.match(
        action,
        /ANI_ARTIFACT_NODE_OLD=\$\(command -v node\)" >> "\$GITHUB_ENV"/
    )
    // the variable the harness reads is the one the action writes
    const lib = await readFile(
        new URL('tests/release/artifacts/lib.ts', root),
        'utf8'
    )
    assert.match(lib, /process\.env\.ANI_ARTIFACT_NODE_OLD/)
})

test('the floor-Node check rejects a gated job without it or with it after the current Node', () => {
    const good = [
        '  test:',
        '    steps:',
        '      - uses: ./.github/actions/node-floor',
        '        name: Setup the oldest supported Node',
        '      - uses: actions/setup-node@v4',
        '        name: Setup Node.js',
        '      - name: Verify',
        '        run: pnpm test:ci',
    ].join('\n')
    assert.deepEqual(nodeFloorProblems(good), [])
    assert.match(
        nodeFloorProblems(
            good.replace('      - uses: ./.github/actions/node-floor\n', '')
        ).join(),
        /does not set up the floor Node/
    )
    const after = [
        '  test:',
        '    steps:',
        '      - uses: actions/setup-node@v4',
        '        name: Setup Node.js',
        '      - uses: ./.github/actions/node-floor',
        '      - name: Verify',
        '        run: pnpm test:ci',
    ].join('\n')
    assert.match(nodeFloorProblems(after).join(), /after the current Node/)
    // a job that runs no gate needs nothing
    assert.deepEqual(
        nodeFloorProblems('  lint:\n    steps:\n      - run: pnpm check\n'),
        []
    )
})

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
    assert.match(job, /uses: \.\/\.github\/actions\/node-floor/)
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
