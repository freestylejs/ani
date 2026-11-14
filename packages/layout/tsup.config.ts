import { defineConfig } from 'tsup'

const entry = {
    index: 'src/index.ts',
}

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
        // production: DEV folds to false, every development message is removed
        define: { __ANI_DEV__: 'false' },
        minifySyntax: true,
        // drop the never-constructed development modules
        treeshake: true,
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
        // development: DEV is true, every message and warning is kept
        define: { __ANI_DEV__: 'true' },
    },
])
