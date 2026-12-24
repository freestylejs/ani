// The react package's tests on React 18.3.1 (`react-18`, `react-dom-18` of the
// root devDependencies), beside the default run on 19:
//   pnpm test:react18 [vitest args]   (from the repository root)
//
// `react-dom-18` is CommonJS and `require`s `react` by its bare name, which Node
// resolves to the hoisted React 19; `vitest.react18.setup.mts` redirects those
// requests (a Vite alias never reaches a native `require`).
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tsconfigPaths from 'vite-tsconfig-paths'
import { defineConfig } from 'vitest/config'

const here = dirname(fileURLToPath(import.meta.url))
const react18 = resolve(here, '../../node_modules/react-18')
const reactDom18 = resolve(here, '../../node_modules/react-dom-18')

export default defineConfig({
    root: resolve(here, '..'),
    plugins: [tsconfigPaths({ root: resolve(here, '../..') })],
    test: {
        testTimeout: 60_000,
        hookTimeout: 30_000,
        retry: 0,
        setupFiles: [resolve(here, 'vitest.react18.setup.mts')],
    },
    resolve: {
        alias: [
            // subpath entries first: an alias is a prefix match, so the package roots below
            // would otherwise swallow them (`.../index.ts/adapter`)
            {
                find: '@freestylejs/ani-core/adapter',
                replacement: resolve(here, '../core/src/adapter.ts'),
            },
            {
                find: '@freestylejs/ani-core/next',
                replacement: resolve(here, '../core/src/next.ts'),
            },
            {
                find: '@freestylejs/ani-core/ani',
                replacement: resolve(here, '../core/src/motion/namespace.ts'),
            },
            {
                find: '@freestylejs/ani-core/testing',
                replacement: resolve(here, '../core/src/testing/index.ts'),
            },
            {
                find: '@freestylejs/ani-core/values',
                replacement: resolve(here, '../core/src/values/index.ts'),
            },
            {
                find: '@freestylejs/ani-layout/next',
                replacement: resolve(here, '../layout/src/next.ts'),
            },
            {
                find: '@freestylejs/ani-layout/adapter',
                replacement: resolve(here, '../layout/src/adapter.ts'),
            },
            {
                find: '@freestylejs/ani-react/layout',
                replacement: resolve(here, 'src/layout/index.ts'),
            },
            {
                find: '@freestylejs/ani-gesture/testing',
                replacement: resolve(here, '../gesture/src/testing/index.ts'),
            },
            {
                find: '@freestylejs/ani-core',
                replacement: resolve(here, '../core/src/index.ts'),
            },
            {
                find: '@freestylejs/ani-layout',
                replacement: resolve(here, '../layout/src/index.ts'),
            },
            {
                find: /^@freestylejs\/ani-react$/,
                replacement: resolve(here, 'src/index.ts'),
            },
            {
                find: '@freestylejs/ani-gesture',
                replacement: resolve(here, '../gesture/src/index.ts'),
            },
            { find: /^react$/, replacement: react18 },
            { find: /^react\/jsx-runtime$/, replacement: `${react18}/jsx-runtime.js` },
            {
                find: /^react\/jsx-dev-runtime$/,
                replacement: `${react18}/jsx-dev-runtime.js`,
            },
            { find: /^react-dom$/, replacement: reactDom18 },
            { find: /^react-dom\/client$/, replacement: `${reactDom18}/client.js` },
            { find: /^react-dom\/server$/, replacement: `${reactDom18}/server.js` },
        ],
    },
})
