import { defineConfig } from 'tsup'

const entry = { index: 'src/index.ts', next: 'src/next/index.ts' }

// Two builds, as in core, gesture and react: production (`dist`) folds
// `__ANI_DEV__` to false and drops every development message; development
// (`dist/dev`, selected by the `development` export condition) keeps them.
export default defineConfig((options) => [
    {
        entry,
        watch: options.watch ? ['src/**/*'] : false,
        clean: false,
        dts: true,
        outDir: 'dist',
        target: 'esnext',
        format: ['cjs', 'esm'],
        sourcemap: false,
        define: { __ANI_DEV__: 'false' },
        // fold the dead `DEV ? text : ''` branches, so the shipped file itself
        // carries no development text (the release sentinel greps it)
        minifySyntax: true,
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
        define: { __ANI_DEV__: 'true' },
    },
])
