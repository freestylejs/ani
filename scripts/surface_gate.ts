// The changeset classifier of the surface lock (P8 phase A, strategy §3.5; the rule
// is core ARCHITECTURE C-10.1, restated nowhere else).
//
//   node scripts/surface_gate.ts [--base <git ref>]
//
// A change to a public-surface snapshot (scripts/surface.ts) needs a changeset
// that names the package, or a package of its `fixed` group, with a bump at least as
// large as the change, added or modified since the base ref:
//
//   a snapshot line removed or changed                     -> major
//   a snapshot line only added (or a string union that only
//     gains members; a new snapshot file)                   -> minor
//   an entry removed (its snapshot, or an `exports` subpath
//     of its package manifest)                              -> major
//
// There is always a base. The ref comes from `--base`, `ANI_SURFACE_BASE` or
// `ANI_SIZE_BASE` (CI sets the last: the pull request's merge base, or a push's
// previous tip); without one, or with a ref that does not resolve, the gate fails,
// as the size gate does. It never passes for want of something to compare.
//
// The snapshots compared are the committed files, before (at the baseline) and after
// (the working tree). That they equal what the build declares is `surface.ts`'s check,
// run before this gate in `test:ci`.
//
// The baseline is the base itself when it already carries `surface/*.txt`. When it does
// not (a range that introduces the lock), the baseline is the commit of the range that
// first adds `surface/`: it is accepted only if it changes nothing but lock tooling
// (see BASELINE_PATHS), so that it is a no-behavior introduction; every later edit of
// the range is classified against it. A range with no such commit has no lock and fails.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENTRIES, type SurfaceEntry } from './surface.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export type Bump = 'patch' | 'minor' | 'major'
const RANK: Record<Bump, number> = { patch: 0, minor: 1, major: 2 }

/** The paths a lock-introducing commit may change: tooling, snapshots and contributor text. */
export const BASELINE_PATHS: readonly RegExp[] = [
    /^scripts\//,
    /^surface\//,
    /^package\.json$/,
    /^CONTRIBUTING\.md$/,
    /^\.github\/workflows\//,
    /^\.changeset\//,
]

/** One snapshot at the baseline (null when absent there) and now. */
export interface SnapshotChange {
    readonly entry: SurfaceEntry
    readonly before: string | null
    readonly after: string
}

/** An entry the baseline had and the tree no longer has. */
export interface RemovedEntry {
    readonly dir: string
    readonly what: string
}

/** What a pending changeset says: package name to bump. */
export type ChangesetBumps = Readonly<Record<string, Bump>>

/** How the comparison base relates to the lock. */
export type Baseline =
    | { readonly kind: 'locked' }
    | {
          readonly kind: 'introduced'
          readonly commit: string
          readonly stray: readonly string[]
      }
    | { readonly kind: 'absent' }

export interface GateInput {
    readonly baseline: Baseline
    readonly changes: readonly SnapshotChange[]
    readonly removed: readonly RemovedEntry[]
    /** The changesets added or modified since the base ref. */
    readonly changesets: readonly ChangesetBumps[]
    /** `fixed` groups of `.changeset/config.json`. */
    readonly fixed: readonly (readonly string[])[]
}

/** `type Name = 'a' | 'b'` as its name and literal members; null for any other line. */
function stringUnion(
    line: string
): { readonly head: string; readonly members: ReadonlySet<string> } | null {
    const match = /^((?:export )?type [A-Za-z0-9_$]+(?:<[^>]*>)? =) (.*)$/.exec(
        line
    )
    if (!match?.[1] || match[2] === undefined) return null
    const members = match[2]
        .replace(/;\s*$/, '')
        .split('|')
        .map((member) => member.trim())
        .filter((member) => member !== '')
    if (members.length === 0) return null
    if (!members.every((member) => /^'[^']*'$/.test(member))) return null
    return { head: match[1], members: new Set(members) }
}

interface SurfaceRecord {
    readonly key: string
    readonly line: string
}

/**
 * Class members are already grouped beneath their class header in the snapshot.
 * Keep that ownership in the comparison key rather than flattening every member
 * to its signature; otherwise a move between classes is invisible.
 */
function surfaceRecords(text: string): SurfaceRecord[] {
    let owner: string | null = null
    return text.split('\n').map((line) => {
        if (/^(?:reached )?(?:abstract )?class\b/.test(line)) {
            owner = line
            return { key: 'class:' + line, line }
        }
        if (owner !== null && line.startsWith('  ')) {
            const member = line.trim()
            return { key: 'member:' + owner + '\u0000' + member, line: member }
        }
        owner = null
        return { key: 'line:' + line, line }
    })
}

interface RecordCount {
    readonly line: string
    readonly count: number
}

function recordCounts(
    records: readonly SurfaceRecord[]
): Map<string, RecordCount> {
    const counts = new Map<string, RecordCount>()
    for (const record of records) {
        const current = counts.get(record.key)
        counts.set(record.key, {
            line: record.line,
            count: (current?.count ?? 0) + 1,
        })
    }
    return counts
}

/**
 * A changed line is only an addition when it is the same string-literal union with
 * every old member kept (a reason or a code that joins: minor); a union that loses
 * a member (a removed development or error code) is a removal. Each grown union
 * record can replace only one removed record, preserving multiplicity.
 */
function unionGrowthReplacement(
    was: string,
    additions: ReadonlyMap<string, RecordCount>
): string | null {
    const old = stringUnion(was)
    if (old === null) return null
    for (const [key, record] of additions) {
        if (record.count < 1) continue
        const now = stringUnion(record.line)
        if (now === null || now.head !== old.head) continue
        if ([...old.members].every((member) => now.members.has(member))) {
            return key
        }
    }
    return null
}

/** The bump a snapshot change calls for, or null when nothing changed. */
export function classify(before: string | null, after: string): Bump | null {
    if (before === after) return null
    if (before === null) return 'minor'
    const was = recordCounts(surfaceRecords(before))
    const is = recordCounts(surfaceRecords(after))
    const additions = new Map<string, RecordCount>()
    for (const [key, record] of is) {
        const added = record.count - (was.get(key)?.count ?? 0)
        if (added > 0) additions.set(key, { line: record.line, count: added })
    }
    for (const [key, record] of was) {
        const removed = record.count - (is.get(key)?.count ?? 0)
        for (let i = 0; i < removed; i++) {
            const replacement = unionGrowthReplacement(record.line, additions)
            if (replacement === null) return 'major'
            const remaining = (additions.get(replacement)?.count ?? 0) - 1
            if (remaining === 0) additions.delete(replacement)
            else {
                const addition = additions.get(replacement)
                if (addition !== undefined) {
                    additions.set(replacement, {
                        ...addition,
                        count: remaining,
                    })
                }
            }
        }
    }
    return 'minor'
}

export const packageName = (dir: string): string => `@freestylejs/ani-${dir}`

/** One line per reason the surface lock fails; empty when it holds. */
export function gate(input: GateInput): string[] {
    const { baseline } = input
    if (baseline.kind === 'absent') {
        return [
            'surface gate: neither the base ref nor any commit of its range introduces surface/*.txt, so there is no lock to compare against',
        ]
    }
    if (baseline.kind === 'introduced' && baseline.stray.length > 0) {
        return [
            `surface gate: the base predates the lock and its introducing commit ${baseline.commit.slice(0, 12)} changes more than lock tooling (${baseline.stray.slice(0, 6).join(', ')}): it is no verified baseline, so the surface changes of the range cannot be classified`,
        ]
    }
    const needed = new Map<string, { bump: Bump; what: string[] }>()
    const need = (dir: string, bump: Bump, what: string): void => {
        const name = packageName(dir)
        const found = needed.get(name) ?? { bump, what: [] }
        if (RANK[bump] > RANK[found.bump]) found.bump = bump
        found.what.push(what)
        needed.set(name, found)
    }
    for (const change of input.changes) {
        const bump = classify(change.before, change.after)
        if (bump !== null) need(change.entry.dir, bump, change.entry.snapshot)
    }
    for (const gone of input.removed) need(gone.dir, 'major', gone.what)
    const failures: string[] = []
    for (const [name, { bump, what }] of needed) {
        const group = input.fixed.find((g) => g.includes(name)) ?? [name]
        let best = -1
        for (const changeset of input.changesets) {
            for (const member of group) {
                const given = changeset[member]
                if (given !== undefined) best = Math.max(best, RANK[given])
            }
        }
        if (best < RANK[bump]) {
            failures.push(
                `${name}: its public surface changed (${what.join(', ')}) and needs a ${bump} changeset naming ${name}${group.length > 1 ? ' or a package of its fixed group' : ''}${best >= 0 ? ` (the changesets added since the base say at most ${Object.keys(RANK).find((k) => RANK[k as Bump] === best)})` : ' (none was added since the base)'}`
            )
        }
    }
    return failures
}

/** `"@scope/pkg": minor` lines of a changeset's front matter. */
export function parseChangeset(text: string): ChangesetBumps {
    const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
    const out: Record<string, Bump> = {}
    for (const line of front.split('\n')) {
        const match =
            /^\s*["']?([^"':]+)["']?\s*:\s*(patch|minor|major)\s*$/.exec(line)
        if (match?.[1] && match[2]) out[match[1]] = match[2] as Bump
    }
    return out
}

/** The base ref: the flag, else the environment; null when neither names one. */
export function resolveBase(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>
): string | null {
    const at = argv.indexOf('--base')
    const flag = at >= 0 ? argv[at + 1] : undefined
    return flag || env.ANI_SURFACE_BASE || env.ANI_SIZE_BASE || null
}

function git(root: string, args: string[]): string | null {
    try {
        return execFileSync('git', args, {
            cwd: root,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            maxBuffer: 64 * 1024 * 1024,
        })
    } catch {
        return null
    }
}

/** The names of the `exports` subpaths a manifest declares. */
function exportKeys(manifest: string | null): string[] {
    if (manifest === null) return []
    try {
        const exports = (JSON.parse(manifest) as { exports?: object }).exports
        return exports ? Object.keys(exports) : []
    } catch {
        return []
    }
}

/**
 * The gate input of the tree at `root` against `base`, or an error line when `base`
 * is no ref. `entries` is the inventory the tree declares (default: scripts/surface.ts).
 */
export function inputAgainst(
    base: string,
    root: string = ROOT,
    entries: readonly SurfaceEntry[] = ENTRIES
): GateInput | string {
    if (git(root, ['rev-parse', '--verify', `${base}^{commit}`]) === null) {
        return `surface gate: ${base} is not a git ref that resolves`
    }
    const snapshotsAt = (ref: string): string[] =>
        (
            git(root, ['ls-tree', '-r', '--name-only', ref, '--', 'surface']) ??
            ''
        )
            .split('\n')
            .filter((file) => file.endsWith('.txt'))
    let reference = base
    let baseline: Baseline = { kind: 'locked' }
    if (snapshotsAt(base).length === 0) {
        const first = (
            git(root, [
                'log',
                '--diff-filter=A',
                '--reverse',
                '--format=%H',
                `${base}..HEAD`,
                '--',
                'surface/',
            ]) ?? ''
        )
            .split('\n')
            .find((line) => line !== '')
        if (first === undefined) {
            baseline = { kind: 'absent' }
        } else {
            const changed = (
                git(root, [
                    'diff-tree',
                    '--no-commit-id',
                    '--name-only',
                    '-r',
                    first,
                ]) ?? ''
            )
                .split('\n')
                .filter((file) => file !== '')
            baseline = {
                kind: 'introduced',
                commit: first,
                stray: changed.filter(
                    (file) =>
                        !BASELINE_PATHS.some((allowed) => allowed.test(file))
                ),
            }
            reference = first
        }
    }
    const atReference = new Set(snapshotsAt(reference))
    const changes: SnapshotChange[] = []
    for (const entry of entries) {
        const path = join(root, entry.snapshot)
        changes.push({
            entry,
            before: git(root, ['show', `${reference}:${entry.snapshot}`]),
            after: existsSync(path) ? readFileSync(path, 'utf8') : '',
        })
    }
    // entries the baseline had that the inventory or the files no longer have
    const removed: RemovedEntry[] = []
    const declared = new Set(entries.map((entry) => entry.snapshot))
    const dirOfSnapshot = (file: string): string => {
        const stem = file.replace(/^surface\//, '').replace(/\.txt$/, '')
        return stem.split('-')[0] ?? stem
    }
    for (const file of atReference) {
        if (!declared.has(file)) {
            removed.push({
                dir: dirOfSnapshot(file),
                what: `${file} (entry removed)`,
            })
        } else if (!existsSync(join(root, file))) {
            removed.push({
                dir: dirOfSnapshot(file),
                what: `${file} (snapshot deleted)`,
            })
        }
    }
    for (const dir of new Set(entries.map((entry) => entry.dir))) {
        const manifest = `packages/${dir}/package.json`
        const was = exportKeys(git(root, ['show', `${reference}:${manifest}`]))
        const now = exportKeys(
            existsSync(join(root, manifest))
                ? readFileSync(join(root, manifest), 'utf8')
                : null
        )
        for (const key of was) {
            if (!now.includes(key)) {
                removed.push({
                    dir,
                    what: `${manifest} exports ${key} (subpath removed)`,
                })
            }
        }
    }
    const listed =
        git(root, [
            'diff',
            '--name-only',
            '--diff-filter=AM',
            base,
            '--',
            '.changeset',
        ]) ?? ''
    const untracked =
        git(root, [
            'ls-files',
            '--others',
            '--exclude-standard',
            '.changeset',
        ]) ?? ''
    const files = [...listed.split('\n'), ...untracked.split('\n')].filter(
        (file) => file.endsWith('.md') && !file.endsWith('README.md')
    )
    const configPath = join(root, '.changeset/config.json')
    const config = existsSync(configPath)
        ? (JSON.parse(readFileSync(configPath, 'utf8')) as {
              fixed?: string[][]
          })
        : {}
    return {
        baseline,
        changes,
        removed,
        changesets: files
            .filter((file) => existsSync(join(root, file)))
            .map((file) =>
                parseChangeset(readFileSync(join(root, file), 'utf8'))
            ),
        fixed: config.fixed ?? [],
    }
}

/** The merge base with `origin/main`, the local default (CI sets `ANI_SIZE_BASE`); null when there is none. */
export function defaultBase(root: string = ROOT): string | null {
    return git(root, ['merge-base', 'origin/main', 'HEAD'])?.trim() || null
}

export interface RunResult {
    readonly status: number
    readonly out: string
    readonly err: string
}

/** The command: a base from the flag, the environment or the merge base; no base is a failure. */
export function run(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
    root: string = ROOT
): RunResult {
    const base = resolveBase(argv, env) ?? defaultBase(root)
    if (!base) {
        return {
            status: 1,
            out: '',
            err: 'surface gate: no base ref. Pass --base <ref> or set ANI_SURFACE_BASE or ANI_SIZE_BASE (CI sets the pull request merge base), or have origin/main to merge-base with; the gate never passes without a base\n',
        }
    }
    const input = inputAgainst(base, root)
    if (typeof input === 'string')
        return { status: 1, out: '', err: `${input}\n` }
    const failures = gate(input)
    if (failures.length > 0) {
        return { status: 1, out: '', err: `${failures.join('\n')}\n` }
    }
    return {
        status: 0,
        err: '',
        out:
            input.baseline.kind === 'introduced'
                ? `surface gate: the lock is introduced at ${input.baseline.commit.slice(0, 12)} in ${base.slice(0, 12)}..HEAD; every surface change after it has its changeset\n`
                : `surface gate: every surface change since ${base.slice(0, 12)} has its changeset\n`,
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const result = run(process.argv, process.env)
    process.stdout.write(result.out)
    process.stderr.write(result.err)
    process.exit(result.status)
}
