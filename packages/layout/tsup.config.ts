import { defineConfig } from 'tsup'
import { ownNames } from '../../scripts/tsup_names'
import { numbers } from '../../scripts/tsup_numbers'

const entry = {
    index: 'src/index.ts',
    adapter: 'src/adapter.ts',
    next: 'src/next.ts',
}

export default defineConfig((options) => [
    {
        entry,
        watch: options.watch ? ['src/**/*'] : false,
        clean: true,
        // one shared chunk per format, so the adapter entry and the root share their modules
        splitting: true,
        dts: true,
        outDir: 'dist',
        target: 'esnext',
        format: ['cjs', 'esm'],
        sourcemap: false,
        // production: DEV folds to false, every development message is removed
        define: {
            __ANI_DEV__: 'false',
            // the same number by a name a bundler writes in three letters
            'Number.POSITIVE_INFINITY': 'Infinity',
        },
        minifySyntax: true,
        // the names of members nobody else says, in a letter or two
        esbuildOptions: ownNames('layout'),
        esbuildPlugins: [numbers],
        // drop the never-constructed development modules
        treeshake: true,
    },
    {
        entry,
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
