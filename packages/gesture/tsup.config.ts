import { defineConfig } from 'tsup'
import { ownNames } from '../../scripts/tsup_names'
import { numbers } from '../../scripts/tsup_numbers'

const entry = {
    index: 'src/index.ts',
    testing: 'src/testing/index.ts',
}

// Two builds, as in core, layout and react (G-8.1): production (`dist`) folds
// `__ANI_DEV__` to false and drops every development message; development
// (`dist/dev`, selected by the `development` export condition) keeps the
// package's own warning texts and print site.
export default defineConfig((options) => [
    {
        entry,
        watch: options.watch ? ['src/**/*'] : false,
        clean: true,
        dts: true,
        outDir: 'dist',
        target: 'esnext',
        format: ['cjs', 'esm'],
        sourcemap: false,
        treeshake: true,
        define: {
            __ANI_DEV__: 'false',
            // the same number by a name a bundler writes in three letters
            'Number.POSITIVE_INFINITY': 'Infinity',
        },
        // fold the dead `if (false)` branches, so the shipped file itself
        // carries no development text (the release sentinel greps it)
        minifySyntax: true,
        // the names of members nobody else says, in a letter or two
        esbuildOptions: ownNames('gesture'),
        esbuildPlugins: [numbers],
    },
    {
        entry,
        watch: options.watch ? ['src/**/*'] : false,
        clean: false,
        dts: false,
        outDir: 'dist/dev',
        target: 'esnext',
        format: ['cjs', 'esm'],
        sourcemap: false,
        treeshake: true,
        define: { __ANI_DEV__: 'true' },
    },
])
