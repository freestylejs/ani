import { defineConfig, type Options } from 'tsup'
import { ownNames } from '../../scripts/tsup_names'
import { numbers } from '../../scripts/tsup_numbers'

type Plugin = NonNullable<Options['esbuildPlugins']>[number]

const entry = {
    index: 'src/index.ts',
    values: 'src/values/index.ts',
    testing: 'src/testing/index.ts',
    adapter: 'src/adapter.ts',
    engine: 'src/engine/index.ts',
    ani: 'src/motion/namespace.ts',
}

/** The same numbers by a name an application's bundler writes in three letters. */
const short = { 'Number.POSITIVE_INFINITY': 'Infinity', 'Number.NaN': 'NaN' }

/**
 * Leaves `export * as ani from './ani.js'` as it is. Bundled, the namespace
 * becomes one object of getters, which no bundler of an application can drop
 * the unused names of.
 */
const namespace: Plugin = {
    name: 'ani-namespace',
    setup(build) {
        const extension = build.initialOptions.outExtension?.['.js'] ?? '.js'
        build.onResolve({ filter: /\/namespace$/ }, () => ({
            path: `./ani${extension}`,
            external: true,
        }))
    },
}

export default defineConfig((options) => [
    {
        entry,
        esbuildPlugins: [namespace, numbers],
        watch: options.watch ? ['src/**/*'] : false,
        clean: true,
        // one shared chunk per format, so `AniError` is a single class in cjs too
        splitting: true,
        dts: true,
        outDir: 'dist',
        target: 'esnext',
        format: ['cjs', 'esm'],
        sourcemap: false,
        // production: DEV folds to false, long error text is removed
        define: { __ANI_DEV__: 'false', ...short },
        // fold the dead `if (false)` branches, so the shipped file itself
        // carries no development text (the sentinel greps it)
        minifySyntax: true,
        // the names of members nobody else says, in a letter or two
        esbuildOptions: ownNames('core'),
    },
    {
        entry,
        esbuildPlugins: [namespace],
        watch: options.watch ? ['src/**/*'] : false,
        clean: false,
        splitting: true,
        dts: false,
        outDir: 'dist/dev',
        target: 'esnext',
        format: ['cjs', 'esm'],
        sourcemap: false,
        // development: DEV is true, every message and warning is kept
        define: { __ANI_DEV__: 'true' },
    },
])
