// The packed-artifact gate's machinery (production-grade task 3.D, devcycle
// W2): pack every published package with `pnpm pack`, install the tarballs
// into a temporary consumer outside the repository, and run what a consumer
// runs against the installed files, never against `src`.
import { execFileSync, spawnSync } from 'node:child_process'
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const HERE = fileURLToPath(new URL('.', import.meta.url))

/** A public subpath of a package, and whether it ships a CommonJS build. */
export interface Entry {
    readonly subpath: string
    /** The dist file stem it is built from (`dist/<stem>.js`). */
    readonly stem: string
    readonly cjs: boolean
}

export interface PackedPackage {
    readonly dir: string
    readonly name: string
    readonly entries: readonly Entry[]
    /** Peers the consumer must install for the entries to load. */
    readonly peers: Readonly<Record<string, string>>
    /** attw rules to ignore, with the reason (an ESM-only tool). */
    readonly attwIgnore?: readonly string[]
    /** Built files that are not public entries (a `bin`). */
    readonly extraStems?: readonly string[]
    /** Ships a `dist/dev` build for the `development` condition. */
    readonly dev: boolean
    /**
     * The first Node that can `require()` it: a peer that is an ES module
     * (svelte 5) is loadable from CommonJS only where require(esm) exists.
     */
    readonly cjsFromNode?: string
    /** The first Node its framework runs on, where that is later than the floor of the others. */
    readonly fromNode?: string
}

const dual = (subpath: string, stem: string): Entry => ({
    subpath,
    stem,
    cjs: true,
})

/** Every published package (`private: false`) and its public entries. */
export const PACKAGES: readonly PackedPackage[] = [
    {
        dir: 'core',
        name: '@freestylejs/ani-core',
        entries: [
            dual('', 'index'),
            dual('/values', 'values'),
            dual('/testing', 'testing'),
            dual('/adapter', 'adapter'),
            dual('/next', 'next'),
            dual('/ani', 'ani'),
        ],
        peers: {},
        dev: true,
    },
    {
        dir: 'layout',
        name: '@freestylejs/ani-layout',
        entries: [
            dual('', 'index'),
            dual('/adapter', 'adapter'),
            dual('/next', 'next'),
        ],
        peers: {},
        dev: true,
    },
    {
        dir: 'react',
        name: '@freestylejs/ani-react',
        entries: [
            dual('', 'index'),
            dual('/layout', 'layout'),
            dual('/gesture', 'gesture'),
            dual('/next', 'next'),
            dual('/next/layout', 'next-layout'),
        ],
        peers: { react: '^19.2.1', 'react-dom': '^19.2.1' },
        dev: true,
    },
    {
        dir: 'gesture',
        name: '@freestylejs/ani-gesture',
        entries: [dual('', 'index'), dual('/testing', 'testing')],
        peers: {},
        dev: true,
    },
    {
        dir: 'vue',
        name: '@freestylejs/ani-vue',
        entries: [dual('', 'index'), dual('/next', 'next')],
        peers: { vue: '^3.5.24' },
        dev: true,
    },
    {
        dir: 'solid',
        name: '@freestylejs/ani-solid',
        entries: [
            dual('', 'index'),
            dual('/layout', 'layout'),
            dual('/gesture', 'gesture'),
        ],
        peers: { 'solid-js': '^2.0.6', '@solidjs/web': '^2.0.6' },
        dev: true,
        // solid-js 2 declares the same
        fromNode: '22.12.0',
    },
    {
        dir: 'svelte',
        name: '@freestylejs/ani-svelte',
        entries: [dual('', 'index'), dual('/next', 'next')],
        peers: { svelte: '^5.43.5' },
        dev: true,
        cjsFromNode: '22.12.0',
    },
    {
        dir: 'codemod',
        name: '@freestylejs/ani-codemod',
        entries: [{ subpath: '', stem: 'index', cjs: false }],
        peers: {},
        // an ESM-only CLI with no `require` export: attw's CJSResolvesToESM is
        // intended here, and this is the only package and rule it is ignored for
        attwIgnore: ['cjs-resolves-to-esm'],
        extraStems: ['cli'],
        dev: false,
    },
]

export const specifier = (pkg: PackedPackage, entry: Entry): string =>
    `${pkg.name}${entry.subpath}`

export function run(
    command: string,
    args: string[],
    options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
): { status: number; stdout: string; stderr: string } {
    const result = spawnSync(command, args, {
        cwd: options.cwd ?? ROOT,
        env: options.env ?? process.env,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    })
    return {
        status: result.status ?? 1,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
    }
}

/** A fresh directory under the system temp dir, never inside the repository. */
export function tempDir(label: string): string {
    return mkdtempSync(join(tmpdir(), `ani-${label}-`))
}

export function readManifest(dir: string): Record<string, unknown> {
    return JSON.parse(
        readFileSync(join(ROOT, 'packages', dir, 'package.json'), 'utf8')
    ) as Record<string, unknown>
}

/** `pnpm pack` of every package into `dest`; returns tarball paths by dir. */
export function packAll(dest: string): Record<string, string> {
    mkdirSync(dest, { recursive: true })
    const tarballs: Record<string, string> = {}
    for (const pkg of PACKAGES) {
        const result = run('pnpm', ['pack', '--pack-destination', dest], {
            cwd: join(ROOT, 'packages', pkg.dir),
        })
        if (result.status !== 0) {
            throw new Error(
                `pnpm pack ${pkg.dir} failed:\n${result.stdout}${result.stderr}`
            )
        }
        const file = result.stdout
            .trim()
            .split('\n')
            .filter((line) => line.endsWith('.tgz'))
            .pop()
        if (!file) throw new Error(`pnpm pack ${pkg.dir} printed no tarball`)
        tarballs[pkg.dir] = file
    }
    return tarballs
}

/**
 * A consumer project: the tarballs and their peers installed by npm from the
 * registry, with no workspace links. `overrides` may rewrite a manifest field
 * of a tarball's package.json first (the mutants do).
 */
export function makeConsumer(
    tarballs: Record<string, string>,
    packages: readonly PackedPackage[] = PACKAGES
): string {
    const dir = tempDir('consumer')
    const dependencies: Record<string, string> = {}
    for (const pkg of packages) {
        dependencies[pkg.name] = `file:${tarballs[pkg.dir]}`
        Object.assign(dependencies, pkg.peers)
    }
    writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify(
            { name: 'ani-artifact-consumer', private: true, dependencies },
            null,
            2
        )
    )
    const install = run(
        'npm',
        [
            'install',
            '--no-audit',
            '--no-fund',
            '--ignore-scripts',
            '--package-lock=false',
        ],
        { cwd: dir }
    )
    if (install.status !== 0) {
        throw new Error(
            `npm install in the consumer failed:\n${install.stdout}${install.stderr}`
        )
    }
    for (const file of readdirSync(join(HERE, 'consumer'))) {
        copyFileSync(join(HERE, 'consumer', file), join(dir, file))
    }
    return dir
}

/** The pinned tools, from the repository when installed, else from a cached install. */
export function tool(name: 'publint' | 'attw'): string {
    const local = join(ROOT, 'node_modules/.bin', name)
    if (existsSync(local)) return local
    const cache = join(tmpdir(), 'ani-artifact-tools')
    const cached = join(cache, 'node_modules/.bin', name)
    if (!existsSync(cached)) {
        mkdirSync(cache, { recursive: true })
        writeFileSync(join(cache, 'package.json'), '{"private":true}')
        const install = run(
            'npm',
            [
                'install',
                '--no-audit',
                '--no-fund',
                'publint@0.3.25',
                '@arethetypeswrong/cli@0.18.5',
            ],
            { cwd: cache }
        )
        if (install.status !== 0) {
            throw new Error(
                `cannot install ${name} (needs the registry):\n${install.stdout}${install.stderr}`
            )
        }
    }
    return cached
}

/**
 * Node binaries to qualify: the current one and the oldest supported, which
 * is the floor every package declares in `engines.node` (one authority).
 * CI supplies that Node as a binary in `ANI_ARTIFACT_NODE_OLD`; locally the
 * nvm install of the floor's major is used.
 */
export function nodeMatrix(): { label: string; bin: string }[] {
    const matrix = [
        { label: `node ${process.versions.node}`, bin: process.execPath },
    ]
    const floor = enginesFloor()
    const explicit = process.env.ANI_ARTIFACT_NODE_OLD
    if (explicit && existsSync(explicit)) {
        const version = nodeVersion(explicit)
        if (version.split('.')[0] !== floor) {
            throw new Error(
                `ANI_ARTIFACT_NODE_OLD is Node ${version}, but engines.node is >=${floor}`
            )
        }
        matrix.push({ label: `old (${explicit})`, bin: explicit })
        return matrix
    }
    const major = floor
    const nvm = join(homedir(), '.nvm/versions/node')
    if (existsSync(nvm)) {
        const found = readdirSync(nvm)
            .filter((name) => name.startsWith(`v${major}.`))
            .sort()
            .pop()
        if (found) {
            matrix.push({
                label: `node ${found.slice(1)}`,
                bin: join(nvm, found, 'bin/node'),
            })
        }
    }
    return matrix
}

/** The lowest `>=N` of `engines.node`, when every published package declares one, or its own (`fromNode`). */
export function enginesFloor(): string | null {
    const floors: number[] = []
    for (const pkg of PACKAGES) {
        const range = (
            readManifest(pkg.dir).engines as { node?: string } | undefined
        )?.node
        if (pkg.fromNode !== undefined) {
            if (range !== `>=${pkg.fromNode}`) return null
            continue
        }
        const m = range ? /^>=\s*(\d+)/.exec(range) : null
        if (!m) return null
        floors.push(Number(m[1]))
    }
    return String(Math.max(...floors))
}

export function nodeVersion(bin: string): string {
    return execFileSync(bin, ['-p', 'process.versions.node'], {
        encoding: 'utf8',
    }).trim()
}

/** Whether Node `version` is at least `floor` (both `major.minor.patch`). */
export function atLeast(version: string, floor: string): boolean {
    const a = version.split('.').map(Number)
    const b = floor.split('.').map(Number)
    for (let i = 0; i < 3; i++) {
        const d = (a[i] ?? 0) - (b[i] ?? 0)
        if (d !== 0) return d > 0
    }
    return true
}

export function tarList(tarball: string): string[] {
    const result = run('tar', ['-tzf', tarball])
    if (result.status !== 0)
        throw new Error(`tar -t ${tarball}: ${result.stderr}`)
    return result.stdout.split('\n').filter(Boolean)
}

export function tarRead(tarball: string, path: string): string {
    const result = run('tar', ['-xzOf', tarball, `package/${path}`])
    if (result.status !== 0)
        throw new Error(`tar -x ${path} of ${tarball}: ${result.stderr}`)
    return result.stdout
}

/**
 * Re-packs a tarball after `edit` changed its unpacked `package/` directory:
 * how the mutants break a packed package.
 */
export function mutateTarball(
    tarball: string,
    edit: (packageDir: string) => void
): string {
    const dir = tempDir('mutant')
    const unpack = run('tar', ['-xzf', tarball, '-C', dir])
    if (unpack.status !== 0) throw new Error(`tar -x: ${unpack.stderr}`)
    edit(join(dir, 'package'))
    const out = join(dir, 'mutant.tgz')
    const pack = run('tar', ['-czf', out, '-C', dir, 'package'])
    if (pack.status !== 0) throw new Error(`tar -c: ${pack.stderr}`)
    return out
}
