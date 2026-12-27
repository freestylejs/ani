import { fileURLToPath } from 'node:url'
import tsconfigPaths from 'vite-tsconfig-paths'
import { configDefaults, defineConfig } from 'vitest/config'
import { solidJsx } from './scripts/solid_jsx'

const packageFloor = {
    statements: 92,
    branches: 85,
    functions: 90,
    lines: 92,
}

export default defineConfig({
    root: process.cwd(),
    plugins: [solidJsx(), tsconfigPaths()],
    test: {
        root: 'packages',
        // React 18 only: run by `pnpm test:react18` (vitest.react18.config.mts)
        exclude: [
            ...configDefaults.exclude,
            'react/vitest.react18.resolution.test.mts',
        ],
        // Hang detectors, never a performance judgment: a loaded machine makes
        // a test slower, not wrong. Compute-bound property tests size their work
        // with ANI_PROPERTY_RUNS instead of a per-test timeout, and nothing is
        // retried.
        testTimeout: 60_000,
        hookTimeout: 30_000,
        retry: 0,
        // Solid's packages import each other: processed here, they take the browser builds the aliases
        // name, not the server ones
        server: { deps: { inline: [/solid-js/, /@solidjs/] } },
        coverage: {
            provider: 'v8',
            reporter: ['html', 'text', 'json-summary'],
            // Count every source file (unloaded ones as 0%), never build output.
            include: ['*/src/**/*.{ts,tsx}'],
            exclude: [
                '**/dist/**',
                '**/__tests__/**',
                '**/*.test.{ts,tsx}',
                '**/index.ts',
                '**/types.ts',
                '**/*_types.ts',
                '**/binding_api.ts',
                '**/utils/types/**',
                'web/**',
                // the layout DOM engine needs real layout: its coverage is
                // gated in Chromium (`pnpm test:browser --coverage`,
                // tests/browser/coverage.ts)
                'layout/src/scope/layout_group.ts',
                'layout/src/dom.ts',
                'layout/src/realize/**',
            ],
            // Floors set a few points below the measured values (v1 hardening:
            // overall 94.3 / 86.5 / 95.1 / 95.0; bindings >= 97.7 / 84.6 /
            // 95.5 / 98.3), so regressions fail CI but noise does not.
            thresholds: {
                statements: 92,
                branches: 85,
                functions: 90,
                lines: 92,
                'core/src/**': packageFloor,
                'gesture/src/**': packageFloor,
                'react/src/**': {
                    statements: 85,
                    branches: 70,
                    functions: 85,
                    lines: 89,
                },
                'react/src/ani/**': packageFloor,
                'react/src/layout/**': {
                    statements: 85,
                    branches: 70,
                    functions: 85,
                    lines: 89,
                },
                'layout/src/**': {
                    statements: 85,
                    branches: 78,
                    functions: 90,
                    lines: 90,
                },
                'vue/src/**': packageFloor,
                'solid/src/**': packageFloor,
                'svelte/src/**': packageFloor,
            },
        },
    },
    resolve: {
        alias: {
            // Binding tests run against core *source*, so they never depend on a
            // stale/missing git-ignored `core/dist` (no build-order coupling).
            '@freestylejs/ani-core/adapter': fileURLToPath(
                new URL('./packages/core/src/adapter.ts', import.meta.url)
            ),
            '@freestylejs/ani-core/testing': fileURLToPath(
                new URL('./packages/core/src/testing/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-core/next': fileURLToPath(
                new URL('./packages/core/src/next.ts', import.meta.url)
            ),
            '@freestylejs/ani-core/ani': fileURLToPath(
                new URL('./packages/core/src/motion/namespace.ts', import.meta.url)
            ),
            '@freestylejs/ani-core/values': fileURLToPath(
                new URL('./packages/core/src/values/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-vue': fileURLToPath(
                new URL('./packages/vue/src/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-svelte': fileURLToPath(
                new URL('./packages/svelte/src/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-codemod': fileURLToPath(
                new URL('./packages/codemod/src/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-solid/layout': fileURLToPath(
                new URL('./packages/solid/src/layout/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-solid/gesture': fileURLToPath(
                new URL(
                    './packages/solid/src/gesture/index.ts',
                    import.meta.url
                )
            ),
            '@freestylejs/ani-solid': fileURLToPath(
                new URL('./packages/solid/src/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-react/layout': fileURLToPath(
                new URL('./packages/react/src/layout/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-layout/next': fileURLToPath(
                new URL('./packages/layout/src/next.ts', import.meta.url)
            ),
            '@freestylejs/ani-layout/adapter': fileURLToPath(
                new URL('./packages/layout/src/adapter.ts', import.meta.url)
            ),
            '@freestylejs/ani-core': fileURLToPath(
                new URL('./packages/core/src/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-layout': fileURLToPath(
                new URL('./packages/layout/src/index.ts', import.meta.url)
            ),
            // the more specific alias first: a string alias matches by prefix
            '@freestylejs/ani-gesture/testing': fileURLToPath(
                new URL('./packages/gesture/src/testing/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-gesture': fileURLToPath(
                new URL('./packages/gesture/src/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-react/next/layout': fileURLToPath(
                new URL(
                    './packages/react/src/next/layout/index.ts',
                    import.meta.url
                )
            ),
            '@freestylejs/ani-react/next': fileURLToPath(
                new URL('./packages/react/src/next/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-react/gesture': fileURLToPath(
                new URL('./packages/react/src/gesture/index.ts', import.meta.url)
            ),
            '@freestylejs/ani-react': fileURLToPath(
                new URL('./packages/react/src/index.ts', import.meta.url)
            ),
            react: fileURLToPath(new URL('./node_modules/react', import.meta.url)),
            'react/jsx-runtime': fileURLToPath(
                new URL('./node_modules/react/jsx-runtime.js', import.meta.url)
            ),
            'react/jsx-dev-runtime': fileURLToPath(
                new URL(
                    './node_modules/react/jsx-dev-runtime.js',
                    import.meta.url
                )
            ),
            '@solidjs/web': fileURLToPath(
                new URL(
                    './node_modules/@solidjs/web/dist/web.dev.js',
                    import.meta.url
                )
            ),
            '@solidjs/signals': fileURLToPath(
                new URL(
                    './node_modules/@solidjs/signals/dist/dev.js',
                    import.meta.url
                )
            ),
            'solid-js/internal': fileURLToPath(
                new URL(
                    './node_modules/solid-js/dist/internal.js',
                    import.meta.url
                )
            ),
            'solid-js': fileURLToPath(
                new URL(
                    './node_modules/solid-js/dist/solid.dev.js',
                    import.meta.url
                )
            ),
        },
    },
})
