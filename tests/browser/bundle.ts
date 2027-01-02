import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformAsync } from '@babel/core'
import { type BuildOptions, build, type Plugin, transform } from 'esbuild'
import { compileSolid } from '../../scripts/solid_jsx.ts'

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))

// The packages are always bundled from source, so no build step is needed.
// `root` is the repository whose sources are bundled (bench/perf builds a
// merge-base checkout's packages with the head's page module).
function aliases(root: string): Record<string, string> {
    // a merge-base from before the package roots took Ani 3 over has it on `next`
    const src = (now: string, before = now): string => {
        const old = join(root, 'packages', before)
        return existsSync(old) ? old : join(root, 'packages', now)
    }
    return {
        '@freestylejs/ani-binding': src('binding/src/index.ts'),
        '@freestylejs/ani-core/testing': src('core/src/testing/index.ts'),
        '@freestylejs/ani-core/adapter': src('core/src/adapter.ts'),
        '@freestylejs/ani-core/engine': src('core/src/engine/index.ts'),
        '@freestylejs/ani-core/ani': src('core/src/motion/namespace.ts'),
        '@freestylejs/ani-core': src('core/src/index.ts', 'core/src/next.ts'),
        '@freestylejs/ani-layout/adapter': src('layout/src/adapter.ts'),
        '@freestylejs/ani-layout': src(
            'layout/src/index.ts',
            'layout/src/next.ts'
        ),
        '@freestylejs/ani-gesture/testing': src('gesture/src/testing/index.ts'),
        '@freestylejs/ani-gesture': src('gesture/src/index.ts'),
        '@freestylejs/ani-react/layout': src(
            'react/src/layout/index.ts',
            'react/src/next/layout/index.ts'
        ),
        '@freestylejs/ani-react/gesture': src('react/src/gesture/index.ts'),
        '@freestylejs/ani-react': src(
            'react/src/index.ts',
            'react/src/next/index.ts'
        ),
        '@freestylejs/ani-vue': src(
            'vue/src/index.ts',
            'vue/src/next/index.ts'
        ),
        '@freestylejs/ani-svelte': src(
            'svelte/src/index.ts',
            'svelte/src/next/index.ts'
        ),
        '@freestylejs/ani-solid/layout': src('solid/src/layout/index.ts'),
        '@freestylejs/ani-solid/gesture': src('solid/src/gesture/index.ts'),
        '@freestylejs/ani-solid': src('solid/src/index.ts'),
    }
}

/**
 * A merge-base from before the package roots took Ani 3 over: its own sources
 * read the roots of then (the pages read `next`, as {@link aliases} says).
 */
function rootsOfThen(root: string): Plugin[] {
    if (!existsSync(join(root, 'packages/core/src/next.ts'))) return []
    return [
        {
            name: 'roots-of-then',
            setup(builder) {
                builder.onResolve(
                    { filter: /^@freestylejs\/ani-(core|layout)(\/next)?$/ },
                    ({ path, importer }) => {
                        if (!importer.startsWith(join(root, 'packages')))
                            return undefined
                        const [, name, entry = 'index'] = path
                            .replace('ani-', '')
                            .split('/')
                        return {
                            path: join(
                                root,
                                `packages/${name}/src/${entry}.ts`
                            ),
                        }
                    }
                )
            },
        },
    ]
}

export type BrowserBuildMode = 'development' | 'production'

/**
 * Packed-artifact mode (production-grade task 3.D): when `ANI_PACKED_CONSUMER`
 * names a consumer project that has the packed tarballs installed, every
 * `@freestylejs/ani-*` import resolves through that project's `node_modules`
 * and the packages' `exports`, so a page runs the published files and not
 * `src`. React and the other framework peers always come from the repository,
 * so a page loads exactly one copy of each.
 */
export function packedConsumer(): string | null {
    return process.env.ANI_PACKED_CONSUMER ?? null
}

export function packedPlugin(consumer: string): Plugin {
    return {
        name: 'packed-artifacts',
        setup(builder) {
            builder.onResolve(
                { filter: /^@freestylejs\/ani-[a-z]+(\/.*)?$/ },
                (args) => {
                    if (args.pluginData === 'packed') return undefined
                    return builder.resolve(args.path, {
                        resolveDir: consumer,
                        kind: args.kind,
                        pluginData: 'packed',
                    })
                }
            )
            builder.onResolve(
                {
                    filter: /^(react|react-dom|vue|solid-js|@solidjs\/web|svelte)(\/.*)?$/,
                },
                (args) => {
                    if (args.pluginData === 'repo') return undefined
                    return builder.resolve(args.path, {
                        resolveDir: REPO_ROOT,
                        kind: args.kind,
                        pluginData: 'repo',
                    })
                }
            )
        },
    }
}

function defines(mode: BrowserBuildMode): Record<string, string> {
    return {
        'process.env.NODE_ENV': JSON.stringify(mode),
        __ANI_DEV__: mode === 'development' ? 'true' : 'false',
        __VUE_OPTIONS_API__: 'true',
        __VUE_PROD_DEVTOOLS__: 'false',
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    }
}

/**
 * How a page module is built: against React 18.3 instead of 19, and/or with
 * the showcase fixtures (`*_fixtures.tsx`) compiled by the React Compiler, as
 * an app would compile them.
 */
export interface BrowserVariant {
    readonly react18?: boolean
    readonly compiler?: boolean
    readonly mode?: BrowserBuildMode
    /** Repository root of the bundled `packages/*\/src` (default: this checkout). */
    readonly root?: string
}

const REACT_18_ALIAS: Record<string, string> = {
    react: 'react-18',
    'react-dom': 'react-dom-18',
}

function reactCompiler(react18: boolean): Plugin {
    return {
        name: 'react-compiler',
        setup(builder) {
            builder.onLoad({ filter: /_fixtures\.tsx$/ }, async (args) => {
                const source = await readFile(args.path, 'utf8')
                const stripped = await transform(source, {
                    loader: 'tsx',
                    jsx: 'automatic',
                    format: 'esm',
                })
                const compiled = await transformAsync(stripped.code, {
                    filename: args.path,
                    babelrc: false,
                    configFile: false,
                    plugins: [
                        [
                            'babel-plugin-react-compiler',
                            {
                                target: react18 ? '18' : '19',
                                panicThreshold: 'all_errors',
                            },
                        ],
                    ],
                })
                // a compiled component reads the compiler's memo cache
                if (!compiled?.code?.includes('compiler-runtime')) {
                    throw new Error(
                        `React Compiler compiled nothing in ${args.path}`
                    )
                }
                return { contents: compiled.code, loader: 'js' }
            })
        },
    }
}

/** The JSX of Solid's pages, by Solid's own compiler. */
const solidPages: Plugin = {
    name: 'solid-pages',
    setup(builder) {
        builder.onLoad({ filter: /solid\w*\.tsx$/ }, async ({ path }) => ({
            contents: (await compileSolid(await readFile(path, 'utf8'), path))
                .code,
            loader: 'ts',
        }))
    },
}

const sveltePages: Plugin = {
    name: 'svelte-pages',
    setup(builder) {
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
            const { compile } = await import('svelte/compiler')
            return { contents: compile(await readFile(path, 'utf8'), { filename: path, generate: 'client', dev: false }).js.code, loader: 'js' as const }
        })
    },
}

async function bundle(
    options: BuildOptions,
    variant: BrowserVariant = {}
): Promise<string> {
    const consumer = packedConsumer()
    const sources = consumer ? {} : aliases(variant.root ?? REPO_ROOT)
    const result = await build({
        bundle: true,
        write: false,
        format: 'esm',
        alias: variant.react18 ? { ...sources, ...REACT_18_ALIAS } : sources,
        define: defines(variant.mode ?? 'development'),
        // the iOS bed gate injects the lab's stylesheet as text
        loader: { '.css': 'text' },
        logLevel: 'silent',
        plugins: [
            ...(consumer
                ? [packedPlugin(consumer)]
                : rootsOfThen(variant.root ?? REPO_ROOT)),
            solidPages,
            sveltePages,
            ...(variant.compiler
                ? [reactCompiler(variant.react18 === true)]
                : []),
        ],
        ...options,
    })
    if (result.warnings.length > 0) {
        const lines = result.warnings.map((warning) =>
            `${warning.location?.file ?? ''}: ${warning.text}`.trim()
        )
        throw new Error(`esbuild warnings:\n${lines.join('\n')}`)
    }
    const output = result.outputFiles?.[0]
    if (!output) throw new Error('esbuild produced no output')
    return output.text
}

/**
 * Bundles a page-side module (ESM, real browser conditions), with an inline
 * source map when coverage is collected.
 */
export function bundleForBrowser(
    entry: string,
    variant: BrowserVariant = {},
    sourcemap = false
): Promise<string> {
    return bundle(
        {
            entryPoints: [entry],
            platform: 'browser',
            conditions: ['browser'],
            ...(sourcemap && { sourcemap: 'inline' as const }),
        },
        variant
    )
}

/**
 * Bundles a Node-side module into one self-contained ESM string, so it can be
 * imported from memory (`data:` URL) without writing a file.
 */
export function bundleForNode(
    entry: string,
    mode: BrowserBuildMode = process.env.NODE_ENV === 'production'
        ? 'production'
        : 'development'
): Promise<string> {
    return bundle(
        {
            entryPoints: [entry],
            platform: 'node',
            banner: {
                js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(${JSON.stringify(import.meta.url)});`,
            },
        },
        { mode }
    )
}

/**
 * Bundles module source text (a `bench/size` consumer entry, say) for the
 * browser as one minified classic script (IIFE), so a page can parse and run
 * it on demand: the native harness's parse measurement (R4). The variant's
 * `root` picks whose `packages/*\/src` it resolves to.
 */
export function bundleSourceForBrowser(
    contents: string,
    name: string,
    variant: BrowserVariant = {}
): Promise<string> {
    return bundle(
        {
            stdin: {
                contents,
                resolveDir: variant.root ?? REPO_ROOT,
                sourcefile: `${name}-entry.js`,
                loader: 'js',
            },
            platform: 'browser',
            conditions: ['browser'],
            format: 'iife',
            minify: true,
        },
        variant
    )
}
