import { defineConfig } from 'tsup'

// No development build: the package has no development-only text (decision
// O4 keeps the export pair to core, layout and react).
export default defineConfig((options) => ({
    entry: { index: 'src/index.ts' },
    watch: options.watch ? ['src/**/*'] : false,
    clean: true,
    dts: true,
    outDir: 'dist',
    target: 'esnext',
    format: ['cjs', 'esm'],
    sourcemap: false,
    treeshake: true,
}))
