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
        name: 'motion',
        description: 'value from @freestylejs/ani-core/ani',
        entry: `import * as ani from '@freestylejs/ani-core/ani'\nglobalThis.__size_bench__ = [ani.value]\n`,
    },
    {
        name: 'motion-browser',
        description: 'value and the browser engine from ani-core/ani',
        entry: `import * as ani from '@freestylejs/ani-core/ani'\nglobalThis.__size_bench__ = [ani.value, ani.browser]\n`,
    },
    {
        name: 'motion-react',
        description: 'useAni from ani-react/next',
        entry: use('useAni', '@freestylejs/ani-react/next'),
    },
    {
        name: 'motion-react-all',
        description: 'import * from ani-react/next and ani-core/ani',
        entry: [
            "import * as react from '@freestylejs/ani-react/next'",
            "import * as ani from '@freestylejs/ani-core/ani'",
            'globalThis.__size_bench__ = [react, ani]',
            '',
        ].join('\n'),
    },
    {
        name: 'motion-react-layout',
        description:
            'LayoutGroup, useLayout, AnimatePresence, usePresence from ani-react/next/layout',
        entry: use(
            'LayoutGroup, useLayout, AnimatePresence, usePresence',
            '@freestylejs/ani-react/next/layout'
        ),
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
        name: 'adapter-vue',
        description: 'useAni, useTimeline from @freestylejs/ani-vue',
        entry: use('useAni, useTimeline', '@freestylejs/ani-vue'),
    },
    {
        name: 'motion-solid',
        description: 'useAni from ani-solid',
        entry: use('useAni', '@freestylejs/ani-solid'),
    },
    {
        name: 'motion-solid-all',
        description: 'import * from ani-solid and ani-core/ani',
        entry: [
            "import * as solid from '@freestylejs/ani-solid'",
            "import * as ani from '@freestylejs/ani-core/ani'",
            'globalThis.__size_bench__ = [solid, ani]',
            '',
        ].join('\n'),
    },
    {
        name: 'motion-solid-layout',
        description:
            'LayoutGroup, useLayout, AnimatePresence, usePresence from ani-solid/layout',
        entry: use(
            'LayoutGroup, useLayout, AnimatePresence, usePresence',
            '@freestylejs/ani-solid/layout'
        ),
    },
    {
        name: 'solid-gesture',
        description: 'every hook of @freestylejs/ani-solid/gesture',
        entry: use(
            'usePan, useTap, useLongPress, usePinch, useRotation',
            '@freestylejs/ani-solid/gesture'
        ),
    },
    {
        name: 'adapter-svelte',
        description: 'useAni, useTimeline from @freestylejs/ani-svelte',
        entry: use('useAni, useTimeline', '@freestylejs/ani-svelte'),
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
        name: 'gesture-kinematics',
        description: 'the kinematics functions alone from ani-gesture',
        entry: use(
            'recordSample, sampleVelocity, project, snapTarget, decayPosition, rubberBand',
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

/** Peers a consumer provides: never part of an Ani bundle. */
const PEERS = [
    'react',
    'react-dom',
    'react/jsx-runtime',
    'vue',
    'solid-js',
    'solid-js/*',
    '@solidjs/web',
    'svelte',
    'svelte/*',
]

/**
 * `@freestylejs/ani-react` and its `/layout` and `/gesture` entries, and the
 * Vue, Solid and Svelte bindings, resolve to the built files of this checkout
 * (a package cannot resolve itself from its own folder everywhere, and the
 * React package does not depend on the others); core, layout and gesture
 * resolve through their `exports`.
 */
function ownDist(): Plugin {
    return {
        name: 'ani-size-own-dist',
        setup(builder) {
            builder.onResolve(
                {
                    filter: /^@freestylejs\/ani-(vue|svelte|solid(\/(layout|gesture))?)$/,
                },
                (args) => {
                    const [dir, entry = 'index'] = args.path
                        .slice('@freestylejs/ani-'.length)
                        .split('/')
                    return {
                        path: join(
                            REPO_ROOT,
                            `packages/${dir}/dist/${entry}.js`
                        ),
                    }
                }
            )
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
                { filter: /^@freestylejs\/ani-react\/next(\/layout)?$/ },
                (args) => ({
                    path: join(
                        REPO_ROOT,
                        `packages/react/dist/next${args.path.endsWith('/layout') ? '-layout' : ''}.js`
                    ),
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
        external: PEERS,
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

/**
 * The production entries whose import runs nothing a bundler must keep
 * (core C-1.4, gesture G-1.2): every module-level binding is a literal,
 * numeric arithmetic, or a construction or call annotated `@__PURE__`.
 */
export const PURE_ENTRIES: readonly string[] = [
    'packages/core/dist/index.js',
    'packages/core/dist/values.js',
    'packages/core/dist/testing.js',
    'packages/core/dist/adapter.js',
    'packages/core/dist/next.js',
    'packages/core/dist/ani.js',
    'packages/gesture/dist/index.js',
    'packages/gesture/dist/testing.js',
    'packages/react/dist/index.js',
    'packages/react/dist/gesture.js',
    'packages/react/dist/next.js',
    'packages/vue/dist/index.js',
    'packages/vue/dist/next.js',
    'packages/solid/dist/index.js',
    'packages/solid/dist/gesture.js',
    'packages/svelte/dist/index.js',
    'packages/svelte/dist/next.js',
]

/**
 * Every module a bundle reaches is taken as having side effects, whatever its
 * manifest says, so the output of an import that names nothing is exactly the
 * module-level code a bundler cannot drop.
 */
function keepEveryModule(): Plugin {
    return {
        name: 'ani-size-keep-every-module',
        setup(builder) {
            builder.onResolve({ filter: /.*/ }, async (args) => {
                if (args.pluginData === keepEveryModule) return undefined
                const resolved = await builder.resolve(args.path, {
                    kind: args.kind,
                    importer: args.importer,
                    resolveDir: args.resolveDir,
                    pluginData: keepEveryModule,
                })
                return resolved.external
                    ? resolved
                    : { ...resolved, sideEffects: true }
            })
        },
    }
}

/**
 * The minified module-level code a bundler must keep for `contents`, an entry
 * module (for a package, `import '<file>'`), without the import statements of
 * the other packages, which are external (each package is judged alone).
 */
export async function moduleEffects(contents: string): Promise<string> {
    const result = await build({
        stdin: {
            contents,
            resolveDir: join(REPO_ROOT, 'packages/react'),
            sourcefile: 'module-effects-entry.js',
        },
        bundle: true,
        minify: true,
        treeShaking: true,
        format: 'esm',
        platform: 'browser',
        conditions: ['browser'],
        external: [...PEERS, 'react-dom/*', '@freestylejs/*'],
        define: { 'process.env.NODE_ENV': '"production"' },
        plugins: [keepEveryModule()],
        logLevel: 'silent',
        write: false,
    })
    const output = result.outputFiles[0]
    if (!output) throw new Error('esbuild produced no output')
    return Buffer.from(output.contents)
        .toString('utf8')
        .replace(/import\s*(?:[^;'"]*?from\s*)?["'][^"']+["'];?/g, '')
        .trim()
}

/**
 * The parts of `effects` that are more than numeric constants: an object, an
 * array, a string, a function or a class (a brace, bracket or quote), a `new`,
 * a loop, or a call of anything but a `Math` function.
 */
export function impureParts(effects: string): string[] {
    return effects
        .split(/;|\n/)
        .map((statement) => statement.trim())
        .filter((statement) => statement !== '')
        .filter(
            (statement) =>
                /[{}[\]'"`]|\bnew\b|\bfor\b|\bwhile\b/.test(statement) ||
                /[\w$]\(/.test(statement.replace(/Math\.\w+\(/g, '('))
        )
}
