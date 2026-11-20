// Real-consumer bundle size (production-grade task 3.C, perf W4, decision O4).
//
// A consumer bundles an entry of the built packages with esbuild, minified,
// browser platform and no `development` condition: it takes the production
// half of every export pair. React stays external (a peer of the consumer).
// The gzip and brotli sizes of the minified output are the numbers a user pays.

import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { build, type Plugin } from 'esbuild'

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

export interface SizeScenario {
    readonly name: string
    readonly description: string
    /** The consumer's entry module. */
    readonly entry: string
}

const use = (names: string, from: string): string =>
    `import { ${names} } from '${from}'\nglobalThis.__size_bench__ = [${names}]\n`

/** The real-consumer entries of decision O4, and the gesture entries (4.A). */
export const SCENARIOS: readonly SizeScenario[] = [
    {
        name: 'core-raf-minimal',
        description: 'ani, rafTimeline from @freestylejs/ani-core',
        entry: use('ani, rafTimeline', '@freestylejs/ani-core'),
    },
    {
        name: 'layout',
        description: 'createLayoutGroup, createPresence from ani-layout',
        entry: use(
            'createLayoutGroup, createPresence',
            '@freestylejs/ani-layout'
        ),
    },
    {
        name: 'react-layout',
        description:
            'LayoutGroup, useLayout, AnimatePresence from ani-react/layout',
        entry: use(
            'LayoutGroup, useLayout, AnimatePresence',
            '@freestylejs/ani-react/layout'
        ),
    },
    {
        name: 'adapter-react',
        description: 'useAni, useTimeline from @freestylejs/ani-react',
        entry: use('useAni, useTimeline', '@freestylejs/ani-react'),
    },
    {
        name: 'gesture-pan',
        description: 'Pan from ani-gesture (a Pan-only consumer)',
        entry: use('Pan', '@freestylejs/ani-gesture'),
    },
    {
        name: 'gesture',
        description:
            'every recognizer, PointerTracker and the kinematics from ani-gesture',
        entry: use(
            'Pan, Tap, LongPress, Pinch, Rotation, PointerTracker, recordSample, sampleVelocity, project, snapTarget, decayPosition, rubberBand',
            '@freestylejs/ani-gesture'
        ),
    },
    {
        name: 'gesture-scroll',
        description: 'ScrollModel alone from ani-gesture (a scroller binding)',
        entry: use('ScrollModel', '@freestylejs/ani-gesture'),
    },
    {
        name: 'react-gesture',
        description: 'every hook of @freestylejs/ani-react/gesture',
        entry: use(
            'usePan, useTap, useLongPress, usePinch, useRotation',
            '@freestylejs/ani-react/gesture'
        ),
    },
    {
        name: 'everything',
        description: 'import * from ani-core, ani-layout and ani-react/layout',
        entry: [
            "import * as core from '@freestylejs/ani-core'",
            "import * as layout from '@freestylejs/ani-layout'",
            "import * as reactLayout from '@freestylejs/ani-react/layout'",
            'globalThis.__size_bench__ = [core, layout, reactLayout]',
            '',
        ].join('\n'),
    },
]

export interface Size {
    readonly min: number
    readonly gzip: number
    readonly brotli: number
}

export interface MeasureOptions {
    /** Text appended to the bundle's entry (the +4 % mutant uses it). */
    readonly extra?: string
}

/**
 * `@freestylejs/ani-react` and its `/layout` and `/gesture` entries resolve to the built
 * files of this checkout (a package cannot resolve itself from its own
 * folder everywhere); core and layout resolve through their `exports`.
 */
function ownDist(): Plugin {
    return {
        name: 'ani-size-own-dist',
        setup(builder) {
            builder.onResolve({ filter: /^@freestylejs\/ani-react$/ }, () => ({
                path: join(REPO_ROOT, 'packages/react/dist/index.js'),
            }))
            builder.onResolve(
                { filter: /^@freestylejs\/ani-react\/layout$/ },
                () => ({
                    path: join(REPO_ROOT, 'packages/react/dist/layout.js'),
                })
            )
            builder.onResolve(
                { filter: /^@freestylejs\/ani-react\/gesture$/ },
                () => ({
                    path: join(REPO_ROOT, 'packages/react/dist/gesture.js'),
                })
            )
        },
    }
}

/** The minified consumer bundle of a scenario. */
async function bundle(
    scenario: SizeScenario,
    options: MeasureOptions = {}
): Promise<Buffer> {
    const result = await build({
        stdin: {
            contents: scenario.entry + (options.extra ?? ''),
            // a package that depends on core, layout and react (resolution
            // goes through the `exports` of the linked workspace packages)
            resolveDir: join(REPO_ROOT, 'packages/react'),
            sourcefile: `${scenario.name}-entry.js`,
        },
        bundle: true,
        minify: true,
        treeShaking: true,
        format: 'esm',
        platform: 'browser',
        conditions: ['browser'],
        external: ['react', 'react-dom', 'react/jsx-runtime'],
        define: { 'process.env.NODE_ENV': '"production"' },
        plugins: [ownDist()],
        logLevel: 'silent',
        write: false,
    })
    const output = result.outputFiles[0]
    if (!output)
        throw new Error(`esbuild produced no output for ${scenario.name}`)
    return Buffer.from(output.contents)
}

export async function bundleText(
    scenario: SizeScenario,
    options: MeasureOptions = {}
): Promise<string> {
    return (await bundle(scenario, options)).toString('utf8')
}

export async function measure(
    scenario: SizeScenario,
    options: MeasureOptions = {}
): Promise<Size> {
    const bytes = await bundle(scenario, options)
    return {
        min: bytes.length,
        gzip: gzipSync(bytes, { level: 9 }).length,
        brotli: brotliCompressSync(bytes, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
        }).length,
    }
}

export async function measureAll(): Promise<Record<string, Size>> {
    const sizes: Record<string, Size> = {}
    for (const scenario of SCENARIOS)
        sizes[scenario.name] = await measure(scenario)
    return sizes
}
