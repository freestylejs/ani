// The changeset classifier of the surface lock (P8 phase A, strategy §3.5).
//
//   node scripts/surface_gate.ts [--base <git ref>]
//
// A change to a public-surface snapshot (scripts/surface.ts) needs a changeset
// that names the package with a bump at least as large as the change:
//
//   a snapshot line removed or changed  -> major
//   a snapshot line only added          -> minor (a new snapshot file too)
//
// "Needs a changeset" means one added or modified since the base ref, naming
// the package or a package of its `fixed` group (a fixed group is released as
// one, so its changeset speaks for every member). Without a base ref the gate
// has nothing to compare and says so; CI passes the pull request's base. When
// the base carries no snapshot at all, this is the commit that introduces the
// lock and there is no earlier surface to classify.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENTRIES, type SurfaceEntry, surfaceOf } from './surface.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export type Bump = 'patch' | 'minor' | 'major'
const RANK: Record<Bump, number> = { patch: 0, minor: 1, major: 2 }

/** One snapshot before (the base ref; null when absent there) and after. */
export interface SnapshotChange {
    readonly entry: SurfaceEntry
    readonly before: string | null
    readonly after: string
}

/** What a pending changeset says: package name to bump. */
export type ChangesetBumps = Readonly<Record<string, Bump>>

export interface GateInput {
    readonly changes: readonly SnapshotChange[]
    /** `false` when the base ref has no snapshot at all (the lock is being introduced). */
    readonly baseHasSnapshots: boolean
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
        .split('|')
        .map((member) => member.trim())
        .filter((member) => member !== '')
    if (members.length === 0) return null
    if (!members.every((member) => /^'[^']*'$/.test(member))) return null
    return { head: match[1], members: new Set(members) }
}

/**
 * A changed line is only an addition when it is the same string-literal union with
 * every old member kept (a reason or a code that joins: minor); a union that loses
 * a member (a removed development or error code) is a removal.
 */
function onlyGrew(was: string, is: Set<string>): boolean {
    const old = stringUnion(was)
    if (old === null) return false
    for (const line of is) {
        const now = stringUnion(line)
        if (now === null || now.head !== old.head) continue
        return [...old.members].every((member) => now.members.has(member))
    }
    return false
}

/** The bump a snapshot change calls for, or null when nothing changed. */
export function classify(before: string | null, after: string): Bump | null {
    if (before === after) return null
    if (before === null) return 'minor'
    const was = new Set(before.split('\n'))
    const is = new Set(after.split('\n'))
    for (const line of was) {
        if (!is.has(line) && !onlyGrew(line, is)) return 'major'
    }
    return 'minor'
}

export const packageName = (dir: string): string => `@freestylejs/ani-${dir}`

/** One line per package whose surface changed without a sufficient changeset. */
export function gate(input: GateInput): string[] {
    if (!input.baseHasSnapshots) return []
    const needed = new Map<string, { bump: Bump; entries: string[] }>()
    for (const change of input.changes) {
        const bump = classify(change.before, change.after)
        if (bump === null) continue
        const name = packageName(change.entry.dir)
        const found = needed.get(name) ?? { bump, entries: [] }
        if (RANK[bump] > RANK[found.bump]) found.bump = bump
        found.entries.push(change.entry.snapshot)
        needed.set(name, found)
    }
    const failures: string[] = []
    for (const [name, { bump, entries }] of needed) {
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
                `${name}: its public surface changed (${entries.join(', ')}) and needs a ${bump} changeset naming ${name}${group.length > 1 ? ' or a package of its fixed group' : ''}${best >= 0 ? ` (the changesets added since the base say at most ${Object.keys(RANK).find((k) => RANK[k as Bump] === best)})` : ' (none was added since the base)'}`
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

function git(args: string[]): string | null {
    try {
        return execFileSync('git', args, {
            cwd: ROOT,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            maxBuffer: 64 * 1024 * 1024,
        })
    } catch {
        return null
    }
}

/** The gate input of the working tree against `base`, or null when `base` is no ref. */
export function inputAgainst(base: string): GateInput | null {
    if (git(['rev-parse', '--verify', `${base}^{commit}`]) === null) return null
    const changes: SnapshotChange[] = []
    let baseHasSnapshots = false
    for (const entry of ENTRIES) {
        const before = git(['show', `${base}:${entry.snapshot}`])
        if (before !== null) baseHasSnapshots = true
        changes.push({
            entry,
            before,
            after: surfaceOf(entry),
        })
    }
    const listed =
        git([
            'diff',
            '--name-only',
            '--diff-filter=AM',
            base,
            '--',
            '.changeset',
        ]) ?? ''
    const untracked =
        git(['ls-files', '--others', '--exclude-standard', '.changeset']) ?? ''
    const files = [...listed.split('\n'), ...untracked.split('\n')].filter(
        (f) => f.endsWith('.md') && !f.endsWith('README.md')
    )
    const config = JSON.parse(
        readFileSync(join(ROOT, '.changeset/config.json'), 'utf8')
    ) as { fixed?: string[][] }
    return {
        changes,
        baseHasSnapshots,
        changesets: files
            .filter((file) => existsSync(join(ROOT, file)))
            .map((file) =>
                parseChangeset(readFileSync(join(ROOT, file), 'utf8'))
            ),
        fixed: config.fixed ?? [],
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const at = process.argv.indexOf('--base')
    const base =
        (at >= 0 ? process.argv[at + 1] : undefined) ??
        process.env.ANI_SURFACE_BASE ??
        process.env.ANI_SIZE_BASE
    if (base) {
        const input = inputAgainst(base)
        if (input === null) {
            process.stderr.write(`surface gate: ${base} is not a git ref\n`)
            process.exit(1)
        }
        const failures = gate(input)
        for (const line of failures) process.stderr.write(`${line}\n`)
        if (failures.length > 0) process.exit(1)
        process.stdout.write(
            input.baseHasSnapshots
                ? `surface gate: every surface change since ${base} has its changeset\n`
                : `surface gate: ${base} has no snapshots yet; this introduces the lock\n`
        )
    } else {
        process.stdout.write(
            'surface gate: no base ref (pass --base <ref>, or set ANI_SURFACE_BASE or ANI_SIZE_BASE); nothing to compare\n'
        )
    }
}
