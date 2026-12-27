// The checks of the packed-artifact gate, each returning its failures (empty
// when it passes) so a mutant can be asserted to fail the same check.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENTRIES as SURFACE, valueNames } from '../../../scripts/surface.ts'
import {
    atLeast,
    type Entry,
    PACKAGES,
    type PackedPackage,
    ROOT,
    readManifest,
    run,
    specifier,
    tarList,
    tarRead,
    tool,
} from './lib.ts'

const nodeOf = (bin: string): string =>
    run(bin, ['-p', 'process.versions.node']).stdout.trim()

/** The published files and manifest of every tarball. */
export function checkTarballs(
    tarballs: Record<string, string>,
    packages: readonly PackedPackage[] = PACKAGES
): string[] {
    const failures: string[] = []
    for (const pkg of packages) {
        const tarball = tarballs[pkg.dir]
        if (!tarball) {
            failures.push(`${pkg.name}: not packed`)
            continue
        }
        const files = tarList(tarball)
        const inside = (path: string): boolean =>
            files.includes(`package/${path}`)
        const manifest = JSON.parse(tarRead(tarball, 'package.json')) as {
            name: string
            exports?: unknown
            main?: string
            module?: string
            types?: string
            bin?: Record<string, string> | string
            dependencies?: Record<string, string>
            peerDependencies?: Record<string, string>
        }
        if (manifest.name !== pkg.name) {
            failures.push(`${pkg.name}: the tarball is ${manifest.name}`)
        }
        for (const [field, ranges] of [
            ['dependencies', manifest.dependencies],
            ['peerDependencies', manifest.peerDependencies],
        ] as const) {
            for (const [dep, range] of Object.entries(ranges ?? {})) {
                if (/^(workspace|file|link):/.test(range)) {
                    failures.push(
                        `${pkg.name}: ${field}.${dep} is "${range}" in the tarball`
                    )
                }
            }
        }
        for (const file of files) {
            if (file === 'package/') continue
            if (
                !/^package\/(dist\/|package\.json$|README|LICENSE|CHANGELOG|NATIVE_QUALITY)/i.test(
                    file
                )
            ) {
                failures.push(
                    `${pkg.name}: unexpected file in the tarball: ${file}`
                )
            }
        }
        // every target of `exports` (and main, module, types) is a shipped file
        const targets = [
            ...exportTargets(manifest.exports),
            ...(typeof manifest.bin === 'string'
                ? [manifest.bin]
                : Object.values(manifest.bin ?? {})),
            ...[manifest.main, manifest.module, manifest.types].filter(
                (t): t is string => typeof t === 'string'
            ),
        ]
        for (const target of targets) {
            const concrete = target.includes('*')
                ? pkg.entries.map((e) => target.replace('*', e.stem))
                : [target]
            for (const path of concrete) {
                if (!inside(path.replace(/^\.\//, ''))) {
                    failures.push(
                        `${pkg.name}: exports target ${path} is not in the tarball`
                    )
                }
            }
        }
        const stems = new Set<string>(pkg.extraStems ?? [])
        for (const entry of pkg.entries) {
            stems.add(entry.stem)
            for (const base of pkg.dev ? ['dist', 'dist/dev'] : ['dist']) {
                const wanted = [`${base}/${entry.stem}.js`]
                if (entry.cjs) wanted.push(`${base}/${entry.stem}.cjs`)
                if (base === 'dist') {
                    wanted.push(`dist/${entry.stem}.d.ts`)
                    if (entry.cjs) wanted.push(`dist/${entry.stem}.d.cts`)
                }
                for (const path of wanted) {
                    if (!inside(path))
                        failures.push(
                            `${pkg.name}: ${path} is not in the tarball`
                        )
                }
            }
        }
        // every public entry is listed: a new built entry fails until it is
        for (const file of files) {
            const m = /^package\/dist\/([^/]+)\.(js|cjs)$/.exec(file)
            if (m && !m[1]?.startsWith('chunk-') && !stems.has(m[1] ?? '')) {
                failures.push(
                    `${pkg.name}: dist/${m[1]} is built but is no listed entry`
                )
            }
        }
    }
    return failures
}

/** The string leaves of an `exports` map. */
function exportTargets(value: unknown): string[] {
    if (typeof value === 'string') return [value]
    if (value && typeof value === 'object') {
        return Object.values(value).flatMap(exportTargets)
    }
    return []
}

interface ExportsEntry {
    specifier: string
    cjs: boolean
    /** The value names the committed surface snapshot lists for this entry. */
    values: string[] | null
}

/** The value names of an entry's committed surface snapshot (surface/*.txt), or null. */
function snapshotValues(pkg: PackedPackage, entry: Entry): string[] | null {
    const known = SURFACE.find(
        (e) => e.dir === pkg.dir && e.subpath === entry.subpath
    )
    if (!known) return null
    const path = join(ROOT, known.snapshot)
    return existsSync(path) ? valueNames(readFileSync(path, 'utf8')) : null
}

/** import() and require() of every entry, under `bin`, with/without `development`. */
export function checkExports(
    consumer: string,
    bin: string,
    development: boolean,
    packages: readonly PackedPackage[] = PACKAGES
): string[] {
    const version = nodeOf(bin)
    const entries: ExportsEntry[] = []
    for (const pkg of packages) {
        if (development && !pkg.dev) continue
        if (pkg.fromNode !== undefined && !atLeast(version, pkg.fromNode))
            continue
        for (const entry of pkg.entries) {
            entries.push({
                values: snapshotValues(pkg, entry),
                specifier: specifier(pkg, entry),
                cjs:
                    entry.cjs &&
                    (pkg.cjsFromNode === undefined ||
                        atLeast(version, pkg.cjsFromNode)),
            })
        }
    }
    const result = run(
        bin,
        [
            ...(development ? ['--conditions=development'] : []),
            'check_exports.mjs',
            JSON.stringify(entries),
        ],
        { cwd: consumer }
    )
    return result.status === 0
        ? []
        : result.stderr.trim().split('\n').filter(Boolean).slice(0, 12)
}

/** The server render of a React layout scope, through import and require. */
export function checkSsr(
    consumer: string,
    bin: string,
    development: boolean
): string[] {
    const failures: string[] = []
    for (const script of ['ssr.mjs', 'ssr.cjs']) {
        const result = run(
            bin,
            [...(development ? ['--conditions=development'] : []), script],
            { cwd: consumer }
        )
        if (result.status !== 0) {
            failures.push(
                `${script}: ${result.stderr.trim().split('\n').slice(0, 4).join(' | ')}`
            )
        }
    }
    return failures
}

/** F-09 (ARCHITECTURE §7.3): the 'use client' directive heads the layout entry, in every build. */
export function checkUseClient(consumer: string): string[] {
    const failures: string[] = []
    // the hook entries are client modules
    for (const file of ['layout', 'gesture', 'next', 'next-layout'].flatMap(
        (stem) => [
            `${stem}.js`,
            `${stem}.cjs`,
            `dev/${stem}.js`,
            `dev/${stem}.cjs`,
        ]
    )) {
        const path = join(
            consumer,
            'node_modules/@freestylejs/ani-react/dist',
            file
        )
        if (!existsSync(path)) {
            failures.push(`ani-react/dist/${file} is missing`)
            continue
        }
        const head = readFileSync(path, 'utf8').trimStart()
        if (!/^(['"])use client\1;?/.test(head)) {
            failures.push(
                `ani-react/dist/${file} does not start with 'use client': ${head.slice(0, 40)}`
            )
        }
    }
    return failures
}

/** publint (warnings and errors) and attw (every problem) on one tarball. */
export function lint(pkg: PackedPackage, tarball: string): string[] {
    const failures: string[] = []
    const publint = run(tool('publint'), [
        tarball,
        '--level',
        'warning',
        '--strict',
    ])
    if (publint.status !== 0) {
        failures.push(
            `publint ${pkg.name}: ${publint.stdout.trim().split('\n').slice(-6).join(' | ')}`
        )
    }
    const ignore = pkg.attwIgnore ? ['--ignore-rules', ...pkg.attwIgnore] : []
    // Subpath entries (`/layout`, `/values`, `/adapter`) are declared in `exports`
    // only, so they need `moduleResolution` node16, nodenext or bundler; attw's
    // node10 resolution cannot see them, and the package says so (README). The
    // single-entry packages are checked under every resolution.
    const profile = pkg.entries.length > 1 ? ['--profile', 'node16'] : []
    const attw = run(tool('attw'), [
        tarball,
        '--format',
        'ascii',
        ...profile,
        ...ignore,
    ])
    if (attw.status !== 0) {
        failures.push(
            `attw ${pkg.name}: ${attw.stdout.trim().split('\n').slice(0, 8).join(' | ')}`
        )
    }
    return failures
}

/** The repository manifest each package was packed from (for sanity checks). */
export const manifestOf = (pkg: PackedPackage): Record<string, unknown> =>
    readManifest(pkg.dir)
export { ROOT }
