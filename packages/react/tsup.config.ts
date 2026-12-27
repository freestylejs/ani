import { defineConfig } from 'tsup'
import { ownNames } from '../../scripts/tsup_names'

const entries = [
    { index: 'src/index.ts' },
    { layout: 'src/layout/index.ts' },
    { gesture: 'src/gesture/index.ts' },
    { next: 'src/next/index.ts' },
    { 'next-layout': 'src/next/layout/index.ts' },
]

// production (`dist`) folds `__ANI_DEV__` to false and drops every development
// message; development (`dist/dev`) keeps them. The `development` export
// condition selects `dist/dev`, exactly as in @freestylejs/ani-core.
const modes = [
    { outDir: 'dist', dev: 'false', types: true },
    { outDir: 'dist/dev', dev: 'true', types: false },
] as const

const shorten = ownNames('react')

export default defineConfig((options) =>
    modes.flatMap((mode) =>
        entries.map((entry) => {
            const [name] = Object.keys(entry)
            return {
                entry,
                watch: options.watch
                    ? [name === 'index' ? 'src/**/*' : `src/${name}/**/*`]
                    : false,
                clean: false,
                dts: mode.types,
                outDir: mode.outDir,
                target: 'esnext',
                format: ['cjs', 'esm'] as ('cjs' | 'esm')[],
                sourcemap: false,
                define: { __ANI_DEV__: mode.dev },
                // production folds `DEV` and drops the dead development text
                minifySyntax: mode.dev === 'false',
                // the names of members nobody else says, in a letter or two
                ...(mode.dev === 'false' && { esbuildOptions: shorten }),
                // the hook entries are client modules (React Server Components)
                ...(name !== 'index' && {
                    banner: { js: "'use client';" },
                }),
            }
        })
    )
)
