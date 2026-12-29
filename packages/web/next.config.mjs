import { createMDX } from 'fumadocs-mdx/next'
import { devSourceConfig } from '../../scripts/source_link.mjs'

const withMdx = createMDX()

// Same development detection as fumadocs-mdx: `next dev` only. `next build`
// and `next start` keep consuming the packages' built `dist` (production truth).
const isDev = process.env.NODE_ENV === 'development'
const source = isDev ? devSourceConfig() : null

/** Pages of 1.x, and where what they said is now. */
const MOVED = {
    'core-api/ani': 'core-api/motion',
    'core-api/dynamic_timeline': 'core-api/value',
    'core-api/states': 'core-api/motion#states',
    'core-api/timing': 'core-api/transition',
    'core-api/advanced/custom_timing_function':
        'core-api/advanced/custom-curves',
    'core-api/advanced/dynamic-animations': 'core-api/motion#reuse',
    'core-api/advanced/event-management': 'guides/migration',
    'guides/migration-v2': 'guides/migration',
    'react/use-ani-ref': 'react/use-ani',
    'react/use-ani-states': 'react/use-ani',
    'solid/create-ani': 'solid/use-ani',
    'solid/create-ani-ref': 'solid/use-ani',
    'solid/create-ani-states': 'solid/use-ani',
    'svelte/use-ani-ref': 'svelte/use-ani',
    'svelte/use-ani-states': 'svelte/use-ani',
    'vue/use-ani-ref': 'vue/use-ani',
    'vue/use-ani-states': 'vue/use-ani',
}

/** @type {import('next').NextConfig} */
const config = {
    redirects: async () =>
        Object.entries(MOVED).map(([from, to]) => ({
            source: `/:lang/docs/${from}`,
            destination: `/:lang/docs/${to}`,
            permanent: true,
        })),

    // output: 'export', // static build

    reactStrictMode: true,
    serverExternalPackages: ['typescript', 'twoslash'],
    // Development only: link the workspace libraries to `packages/*/src`, so a
    // library edit hot-reloads without rebuilding `dist`.
    ...(source && {
        transpilePackages: source.transpilePackages,
        turbopack: { resolveAlias: source.turbopackAlias },
        webpack: (webpackConfig) => {
            webpackConfig.resolve.alias = {
                ...webpackConfig.resolve.alias,
                ...source.webpackAlias,
            }
            return webpackConfig
        },
    }),
}

export default withMdx(config)
