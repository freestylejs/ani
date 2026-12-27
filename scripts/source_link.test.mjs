// Guards of the source-linked dev loop (CONTRIBUTING.md "Development loop").
//   node --test scripts/source_link.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    utimesSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { staleDistReason } from './assert_fresh_dist.mjs'
import { SOURCE_ENTRIES, SOURCE_PACKAGES } from './source_link.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const web = join(root, 'packages/web')

function webSourceFiles(dir, found = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.next') continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) webSourceFiles(path, found)
        else if (/\.(?:ts|tsx)$/.test(entry.name)) found.push(path)
    }
    return found
}

/** The next config of the web app, as loaded under `nodeEnv`. */
function loadWebConfig(nodeEnv) {
    const script = `
        const { default: config } = await import('./packages/web/next.config.mjs')
        const webpackConfig = { resolve: { alias: {} }, module: { rules: [] }, plugins: [] }
        const applied = config.webpack?.(webpackConfig, { defaultLoaders: { babel: {} } })
        console.log(JSON.stringify({
            transpilePackages: config.transpilePackages ?? null,
            turbopackAlias: config.turbopack?.resolveAlias ?? null,
            webpackAlias: applied?.resolve.alias ?? null,
        }))`
    const out = execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script],
        {
            cwd: root,
            // _FUMADOCS_MDX=1 stops fumadocs-mdx from starting its dev watcher
            env: { ...process.env, NODE_ENV: nodeEnv, _FUMADOCS_MDX: '1' },
            encoding: 'utf8',
        }
    )
    return JSON.parse(out)
}

test('every workspace specifier the web app imports has a source entry', () => {
    const specifiers = new Set()
    for (const file of webSourceFiles(join(web, 'src'))) {
        for (const m of readFileSync(file, 'utf8').matchAll(
            /from\s+['"](@freestylejs\/[^'"]+)['"]/g
        )) {
            specifiers.add(m[1])
        }
    }
    assert.ok(specifiers.size > 0)
    for (const specifier of specifiers) {
        assert.ok(
            specifier in SOURCE_ENTRIES,
            `${specifier} is imported by packages/web/src but has no source alias in scripts/source_link.mjs`
        )
    }
    for (const entry of Object.values(SOURCE_ENTRIES)) {
        assert.ok(
            readFileSync(join(root, entry), 'utf8').length > 0,
            `${entry} must exist`
        )
    }
})

test('every workspace dependency of the web app is source-linked', () => {
    const manifest = JSON.parse(readFileSync(join(web, 'package.json'), 'utf8'))
    const workspaceDeps = Object.entries(manifest.dependencies)
        .filter(([, range]) => String(range).startsWith('workspace:'))
        .map(([name]) => name)
        .sort()
    assert.deepEqual([...SOURCE_PACKAGES].sort(), workspaceDeps)
})

test('next dev links sources; next build keeps dist', () => {
    const dev = loadWebConfig('development')
    for (const specifier of Object.keys(SOURCE_ENTRIES)) {
        assert.ok(dev.turbopackAlias[specifier], `turbopack alias ${specifier}`)
        assert.ok(
            dev.webpackAlias[`${specifier}$`],
            `webpack alias ${specifier}`
        )
    }
    assert.ok(
        dev.turbopackAlias['~/*'] && dev.webpackAlias['~'],
        'core ~/ alias'
    )
    assert.deepEqual(dev.transpilePackages, SOURCE_PACKAGES)

    const prod = loadWebConfig('production')
    assert.equal(prod.transpilePackages, null)
    assert.equal(prod.turbopackAlias, null)
    assert.deepEqual(prod.webpackAlias, {})
})

test('no published manifest points at src', () => {
    for (const pkg of readdirSync(join(root, 'packages'))) {
        let manifest
        try {
            manifest = JSON.parse(
                readFileSync(
                    join(root, 'packages', pkg, 'package.json'),
                    'utf8'
                )
            )
        } catch {
            continue
        }
        // built into the packages that use it, and never published
        if (manifest.private === true) continue
        const published = JSON.stringify({
            main: manifest.main,
            module: manifest.module,
            types: manifest.types,
            exports: manifest.exports,
            bin: manifest.bin,
        })
        assert.ok(!/(^|["/])src\//.test(published), `${pkg} publishes src`)
    }
})

const OLD = 1000
const BUILT = 2000
const NEWER = 3000

test('the dist freshness guard fails on stale or missing dist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fresh-dist-'))
    const at = (path, seconds) => utimesSync(path, seconds, seconds)
    mkdirSync(join(dir, 'src'))
    mkdirSync(join(dir, 'dist'))
    writeFileSync(join(dir, 'tsup.config.ts'), '')
    writeFileSync(join(dir, 'src/index.ts'), '')
    writeFileSync(join(dir, 'dist/index.js'), '')

    assert.match(staleDistReason(join(dir, 'nope')), /dist is missing|ENOENT/)
    for (const f of ['tsup.config.ts', 'src/index.ts']) at(join(dir, f), OLD)
    at(join(dir, 'dist/index.js'), BUILT)
    assert.equal(staleDistReason(dir), null)

    at(join(dir, 'src/index.ts'), NEWER)
    assert.match(staleDistReason(dir), /src\/index\.ts is newer than dist/)

    at(join(dir, 'src/index.ts'), OLD)
    at(join(dir, 'tsup.config.ts'), NEWER)
    assert.match(staleDistReason(dir), /tsup\.config\.ts is newer than dist/)
})
