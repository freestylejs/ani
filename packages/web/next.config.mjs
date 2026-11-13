import { createMDX } from 'fumadocs-mdx/next'
import { devSourceConfig } from '../../scripts/source_link.mjs'

const withMdx = createMDX()

// Same development detection as fumadocs-mdx: `next dev` only. `next build`
// and `next start` keep consuming the packages' built `dist` (production truth).
const isDev = process.env.NODE_ENV === 'development'
const source = isDev ? devSourceConfig() : null

/** @type {import('next').NextConfig} */
const config = {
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
