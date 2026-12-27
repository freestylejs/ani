// The qualification proxies against the packed bundle (production-grade task
// 3.D, devcycle W2): the `qualification:*` production cases of the browser
// runner run in Chromium with every `@freestylejs/ani-*` import resolved
// through the temporary consumer that installed the packed tarballs, so the
// "production" label is literally true: the page runs the published files, not
// `src`. A broken packed package must fail it.
//
//   pnpm build && pnpm exec playwright install chromium && pnpm test:artifacts-browser
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { before } from 'node:test'
import { build } from 'esbuild'
import { packedPlugin } from '../browser/bundle.ts'
import {
    makeConsumer,
    mutateTarball,
    PACKAGES,
    packAll,
    ROOT,
    run,
    tempDir,
} from './artifacts/lib.ts'

let tarballs: Record<string, string>
let consumer: string

before(() => {
    for (const pkg of PACKAGES) {
        const file = join(
            ROOT,
            'packages',
            pkg.dir,
            'dist',
            `${pkg.entries[0]?.stem}.js`
        )
        assert.ok(existsSync(file), `${file} is not built: run pnpm build`)
    }
    tarballs = packAll(tempDir('packs'))
    consumer = makeConsumer(tarballs)
})

function qualification(dir: string) {
    return run(
        process.execPath,
        [
            'tests/browser/run.ts',
            '--browser',
            'chromium',
            '--build',
            'production',
            // the cheap qualification cases: the full 30-trial beds run in
            // `pnpm qualification:proxies` (tests/browser/qualification_report.ts)
            '--case',
            'qualification:PRODUCT_SCENE_COVERAGE_OBSERVATION',
            '--case',
            'qualification:RAF_CADENCE_PROXY',
        ],
        { env: { ...process.env, ANI_PACKED_CONSUMER: dir } }
    )
}

test('the qualification page bundle takes every Ani import from the installed tarballs', async () => {
    const result = await build({
        entryPoints: [join(ROOT, 'tests/browser/cases/qualification.ts')],
        bundle: true,
        write: false,
        metafile: true,
        format: 'esm',
        platform: 'browser',
        conditions: ['browser'],
        define: {
            'process.env.NODE_ENV': '"production"',
            __ANI_DEV__: 'false',
        },
        plugins: [packedPlugin(consumer)],
        loader: { '.css': 'text' },
        logLevel: 'silent',
    })
    const inputs = Object.keys(result.metafile.inputs)
    const packed = inputs.filter((path) =>
        path.includes('node_modules/@freestylejs/')
    )
    assert.ok(packed.length > 0, 'no packed file in the bundle')
    for (const path of packed) {
        assert.ok(
            !/\/(src|dev)\//.test(path),
            `${path} is neither src nor the development build`
        )
    }
    // test oracles under __tests__ are the cases' own inputs, not the package
    const fromSource = inputs.filter(
        (path) =>
            /(^|\/)packages\/(core|layout|react|vue|solid|svelte)\/src\//.test(
                path
            ) && !path.includes('/__tests__/')
    )
    assert.deepEqual(fromSource, [], 'a package was bundled from src')
})

test('the qualification cases pass in production in Chromium against the packed bundle', () => {
    const result = qualification(consumer)
    const output = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 0, output.slice(-1500))
    assert.match(output, /artifact=packed tarballs installed in /)
    assert.match(output, /2 passed, 0 failed/)
})

test('mutant: a broken packed ani-react/next/layout fails the qualification', () => {
    const broken = mutateTarball(tarballs.react as string, (dir) => {
        const path = join(dir, 'dist/next-layout.js')
        // the named export the fixtures import disappears from the bundle
        writeFileSync(
            path,
            readFileSync(path, 'utf8').replace(
                /\bLayoutGroup\b/g,
                'LayoutGroupGone'
            )
        )
    })
    const dir = makeConsumer({ ...tarballs, react: broken })
    const result = qualification(dir)
    assert.notEqual(
        result.status,
        0,
        'the qualification must fail on a broken packed export'
    )
})
