// Fails when a workspace package that the web app consumes through `dist` has
// sources newer than its build output ("a library change silently tests stale
// dist" must be impossible). Run as `prebuild` of @freestylejs/ani-web.
//
//   node scripts/assert_fresh_dist.mjs [packageDir ...]
//
// Default packages: every `workspace:` dependency of packages/web.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

const SOURCE_FILE = /\.(?:ts|tsx|mts|cts)$/

/** Latest mtime (ms) under `dir` for files accepted by `accept`; skips tests. */
function newestMtime(dir, accept) {
    let newest = { ms: 0, file: '' }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__' || entry.name === 'node_modules')
            continue
        const path = join(dir, entry.name)
        const found = entry.isDirectory()
            ? newestMtime(path, accept)
            : accept(entry.name)
              ? { ms: statSync(path).mtimeMs, file: path }
              : newest
        if (found.ms > newest.ms) newest = found
    }
    return newest
}

/**
 * @param {string} packageDir absolute path of a workspace package
 * @returns {string | null} a failure message, or null when dist is fresh
 */
export function staleDistReason(packageDir) {
    const name = relative(repoRoot, packageDir)
    const dist = join(packageDir, 'dist')
    let built
    try {
        built = newestMtime(dist, () => true)
    } catch {
        return `${name}: dist is missing`
    }
    if (built.ms === 0) return `${name}: dist is empty`
    const sources = newestMtime(join(packageDir, 'src'), (file) =>
        SOURCE_FILE.test(file)
    )
    const config = statSync(join(packageDir, 'tsup.config.ts')).mtimeMs
    const newest =
        config > sources.ms
            ? { ms: config, file: join(packageDir, 'tsup.config.ts') }
            : sources
    if (newest.ms > built.ms) {
        return `${name}: ${relative(repoRoot, newest.file)} is newer than dist`
    }
    return null
}

function webWorkspacePackages() {
    const manifest = JSON.parse(
        readFileSync(join(repoRoot, 'packages/web/package.json'), 'utf8')
    )
    return Object.entries(manifest.dependencies ?? {})
        .filter(([, range]) => String(range).startsWith('workspace:'))
        .map(([dep]) =>
            join(repoRoot, 'packages', dep.split('/')[1].replace(/^ani-/, ''))
        )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const targets =
        process.argv.length > 2 ? process.argv.slice(2) : webWorkspacePackages()
    const failures = targets.map(staleDistReason).filter(Boolean)
    if (failures.length > 0) {
        process.stderr.write(
            `Stale dist:\n  ${failures.join('\n  ')}\n` +
                '`next build` consumes dist. Rebuild first: ' +
                'pnpm turbo run build --filter=@freestylejs/ani-web^... (or `pnpm build`).\n'
        )
        process.exit(1)
    }
}
