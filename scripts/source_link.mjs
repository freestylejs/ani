// Source-linked development for the docs app (packages/web).
//
// `next dev` resolves the workspace libraries to their TypeScript sources so a
// library edit is hot-reloaded without rebuilding `dist`. `next build` and
// `next start` keep consuming the built `dist` (the production truth); this
// module is applied only by the development phase of next.config.mjs.
// Published package manifests are not touched.
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

/**
 * Every workspace specifier the web app can import, and the source entry it
 * resolves to. Subpath keys mirror each package's `exports` map
 * (explicit subpaths, no `./*` pattern); `scripts/source_link.test.mjs` fails when the
 * web app imports a specifier that is missing here.
 */
export const SOURCE_ENTRIES = {
    '@freestylejs/ani-core': 'packages/core/src/index.ts',
    '@freestylejs/ani-core/values': 'packages/core/src/values/index.ts',
    '@freestylejs/ani-core/testing': 'packages/core/src/testing/index.ts',
    '@freestylejs/ani-core/adapter': 'packages/core/src/adapter.ts',
    '@freestylejs/ani-core/next': 'packages/core/src/next.ts',
    '@freestylejs/ani-core/ani': 'packages/core/src/motion/namespace.ts',
    '@freestylejs/ani-gesture': 'packages/gesture/src/index.ts',
    '@freestylejs/ani-gesture/testing': 'packages/gesture/src/testing/index.ts',
    '@freestylejs/ani-layout': 'packages/layout/src/index.ts',
    '@freestylejs/ani-layout/adapter': 'packages/layout/src/adapter.ts',
    '@freestylejs/ani-layout/next': 'packages/layout/src/next.ts',
    '@freestylejs/ani-react': 'packages/react/src/index.ts',
    '@freestylejs/ani-react/gesture': 'packages/react/src/gesture/index.ts',
    '@freestylejs/ani-react/layout': 'packages/react/src/layout/index.ts',
    '@freestylejs/ani-react/next': 'packages/react/src/next/index.ts',
    '@freestylejs/ani-react/next/layout':
        'packages/react/src/next/layout/index.ts',
}

/**
 * Core's own sources import siblings through its tsconfig alias `~/*`
 * (-> `packages/core/src/*`). Bundlers do not apply a dependency's tsconfig, so
 * it is aliased here. Only core uses `~/`; the web app uses `@/`.
 */
const CORE_SELF_ALIAS = { name: '~', dir: 'packages/core/src' }

/** Packages whose sources Next must compile in development. */
export const SOURCE_PACKAGES = [
    '@freestylejs/ani-core',
    '@freestylejs/ani-gesture',
    '@freestylejs/ani-layout',
    '@freestylejs/ani-react',
]

const relativeToWeb = (entry) => `../../${entry}`

/**
 * Next config fragment for the development server only: Turbopack and webpack
 * aliases plus `transpilePackages`.
 *
 * @param {string} [root] repository root (injected for tests)
 */
export function devSourceConfig(root = repoRoot) {
    const turbopackAlias = {}
    const webpackAlias = {}
    for (const [specifier, entry] of Object.entries(SOURCE_ENTRIES)) {
        turbopackAlias[specifier] = relativeToWeb(entry)
        // `$` makes the webpack alias an exact match, so `.../ani-core` does
        // not swallow `.../ani-core/values`.
        webpackAlias[`${specifier}$`] = `${root}${entry}`
    }
    turbopackAlias[`${CORE_SELF_ALIAS.name}/*`] = relativeToWeb(
        `${CORE_SELF_ALIAS.dir}/*`
    )
    // prefix alias (no `$`): `~/error` -> `<core>/src/error`
    webpackAlias[CORE_SELF_ALIAS.name] = `${root}${CORE_SELF_ALIAS.dir}`
    return { turbopackAlias, webpackAlias, transpilePackages: SOURCE_PACKAGES }
}
