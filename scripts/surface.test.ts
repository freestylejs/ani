// The surface lock's own tests (P8 phase A): the committed snapshots equal the
// sources (positive control); the walker sees a name that appears, disappears or
// changes (negative controls); the classifier demands a changeset of the right
// size, and fails without one (negative control).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
    checkSurface,
    declarationFile,
    ENTRIES,
    type SurfaceEntry,
    selfAliases,
    surfaceOf,
    valueNames,
} from './surface.ts'
import {
    type Bump,
    type ChangesetBumps,
    classify,
    type GateInput,
    gate,
    inputAgainst,
    parseChangeset,
    resolveBase,
    run,
    type SnapshotChange,
} from './surface_gate.ts'

const HERE = dirname(fileURLToPath(import.meta.url))

const BUILT = ENTRIES.every((e) => existsSync(declarationFile(e)))

test('every committed snapshot is the surface of its built declarations (positive control)', {
    skip: !BUILT && 'run pnpm build first',
}, () => {
    assert.deepEqual(checkSurface(), [])
})

// The CommonJS declarations a require consumer resolves carry the same surface as the ESM ones:
// the `.d.cts` files of a package's dist, read as `.d.ts` (their `.cjs` specifiers dropped).
test('the ESM and the CJS declarations of every entry project the same snapshot', {
    skip: !BUILT && 'run pnpm build first',
}, () => {
    // beside the package (not in its dist, which a pack reads), so `react` and the other
    // dependencies resolve exactly as they do for the ESM declarations
    const copies = new Set<string>()
    try {
        for (const entry of ENTRIES) {
            const dist = dirname(declarationFile(entry))
            const copy = join(dirname(dist), `.cjs-parity-${process.pid}`)
            copies.add(copy)
            mkdirSync(copy, { recursive: true })
            for (const name of readdirSync(dist)) {
                if (!name.endsWith('.d.cts')) continue
                const text = readFileSync(join(dist, name), 'utf8').replace(
                    /(['"])(\.\/[^'"]+)\.cjs\1/g,
                    '$1$2$1'
                )
                writeFileSync(
                    join(copy, name.replace(/\.d\.cts$/, '.d.ts')),
                    text
                )
            }
            const source = join(copy, `${entry.stem}.d.ts`)
            assert.ok(existsSync(source), `${entry.snapshot}: no .d.cts`)
            assert.equal(
                surfaceOf({ ...entry, source }),
                surfaceOf(entry),
                `${entry.snapshot}: the CJS declarations differ`
            )
        }
    } finally {
        for (const copy of copies)
            rmSync(copy, { recursive: true, force: true })
    }
})

test('every public entry of every published package has a snapshot', () => {
    const entries = ENTRIES.map((e) => `${e.dir}${e.subpath}`).sort()
    assert.deepEqual(entries, [
        'core',
        'core/adapter',
        'core/ani',
        'core/next',
        'core/testing',
        'core/values',
        'gesture',
        'gesture/testing',
        'layout',
        'layout/adapter',
        'layout/next',
        'react',
        'react/gesture',
        'react/layout',
        'react/next',
        'react/next/layout',
        'solid',
        'solid/gesture',
        'solid/layout',
        'svelte',
        'svelte/next',
        'vue',
        'vue/next',
    ])
})

function walk(source: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'ani-surface-'))
    const file = join(dir, 'index.ts')
    writeFileSync(file, source)
    const entry: SurfaceEntry = {
        dir: 'core',
        subpath: '',
        stem: 'index',
        source: file,
        snapshot: 'unused',
    }
    return surfaceOf(entry)
}

test('the walker lists kinds, signatures, class members, constants and type declarations', () => {
    const text = walk(
        [
            'export function f(a: number): number { return a }',
            'export const k = 3 as const',
            'export class C {\n    x = 1\n    y(): void {}\n    private z = 2\n}',
            'export interface I { a: number }',
            'export type T = string | number',
        ].join('\n')
    )
    assert.match(text, /^function f\(a: number\): number$/m)
    assert.match(text, /^const k: 3$/m)
    assert.match(text, /^class C\n {2}x = 1\n {2}y\(\): void$/m)
    assert.match(text, /^export interface I \{ a: number \}$/m)
    assert.match(text, /^export type T = string \| number$/m)
    assert.deepEqual(valueNames(text), ['C', 'f', 'k'])
})

test('a name that appears, disappears or changes shows in the walk (negative controls)', () => {
    const base =
        'export function f(a: number): number { return a }\nexport const k = 1 as const\n'
    const before = walk(base)
    assert.notEqual(walk(`${base}export const extra = 2\n`), before)
    assert.notEqual(
        walk('export function f(a: number): number { return a }\n'),
        before
    )
    assert.notEqual(
        walk(
            'export function f(a: number, b?: number): number { return a }\nexport const k = 1 as const\n'
        ),
        before
    )
})

test('classify: a removed or changed line is major, an added line minor, no change none', () => {
    assert.equal(classify('a\nb\n', 'a\nb\n'), null)
    assert.equal(classify('a\nb\n', 'a\nb\nc\n'), 'minor')
    assert.equal(classify('a\nb\n', 'a\n'), 'major')
    assert.equal(classify('a\nb\n', 'a\nB\n'), 'major')
    assert.equal(classify(null, 'a\n'), 'minor')
})

test('classify: a union that only gains members is minor; losing one (a removed code) is major', () => {
    const codes = (...names: string[]): string =>
        `type AniDevWarningCode = ${names.map((n) => `'${n}'`).join(' | ')}\nclass X\n`
    assert.equal(classify(codes('A', 'B'), codes('A', 'B', 'C')), 'minor')
    assert.equal(classify(codes('A', 'B'), codes('A')), 'major')
    assert.equal(
        classify(codes('A', 'B'), codes('A', 'C')),
        'major',
        'a rename is a removal'
    )
    assert.equal(
        classify(
            'type T = string | number\n',
            'type T = string | number | boolean\n'
        ),
        'major',
        'only literal unions are additive: any other changed type is major'
    )
    assert.equal(
        classify("type A = 'x' | 'y'\n", "type B = 'x' | 'y' | 'z'\n"),
        'major',
        'a different name is a removal'
    )
})

const layout = ENTRIES.find((e) => e.dir === 'layout') as SurfaceEntry
const core = ENTRIES.find(
    (e) => e.dir === 'core' && e.subpath === ''
) as SurfaceEntry
const change = (
    entry: SurfaceEntry,
    before: string | null,
    after: string
): SnapshotChange => ({ entry, before, after })
const set = (bumps: Record<string, Bump>): ChangesetBumps => bumps
const FIXED = [['@freestylejs/ani-core', '@freestylejs/ani-layout']]
const locked = (over: Partial<GateInput>): GateInput => ({
    baseline: { kind: 'locked' },
    changes: [],
    removed: [],
    changesets: [],
    fixed: [],
    ...over,
})

test('the gate fails a surface change that has no changeset (negative control)', () => {
    const failures = gate(
        locked({ changes: [change(layout, 'a\nb\n', 'a\n')] })
    )
    assert.equal(failures.length, 1)
    assert.match(failures[0] ?? '', /ani-layout.*needs a major changeset/)
})

test('the gate fails a changeset that is smaller than the change (a minor for a removal)', () => {
    const failures = gate(
        locked({
            changes: [change(layout, 'a\nb\n', 'a\n')],
            changesets: [set({ '@freestylejs/ani-layout': 'minor' })],
        })
    )
    assert.equal(failures.length, 1)
    assert.match(failures[0] ?? '', /at most minor/)
})

test('the gate accepts a changeset of at least the classified bump', () => {
    assert.deepEqual(
        gate(
            locked({
                changes: [change(layout, 'a\nb\n', 'a\n')],
                changesets: [set({ '@freestylejs/ani-layout': 'major' })],
            })
        ),
        []
    )
    assert.deepEqual(
        gate(
            locked({
                changes: [change(layout, 'a\n', 'a\nb\n')],
                changesets: [set({ '@freestylejs/ani-layout': 'minor' })],
            })
        ),
        []
    )
})

test('a changeset of a package in the same fixed group speaks for it', () => {
    const changes = [change(layout, 'a\nb\n', 'a\n')]
    const changesets = [set({ '@freestylejs/ani-core': 'major' })]
    assert.deepEqual(gate(locked({ changes, changesets, fixed: FIXED })), [])
    assert.equal(
        gate(locked({ changes, changesets })).length,
        1,
        'outside a fixed group, another package changeset does not count'
    )
})

test('an untouched surface needs nothing; a new snapshot file is a minor change (a new entry)', () => {
    assert.deepEqual(
        gate(locked({ changes: [change(core, 'a\n', 'a\n')] })),
        []
    )
    const failures = gate(locked({ changes: [change(core, null, 'a\n')] }))
    assert.equal(failures.length, 1)
    assert.match(failures[0] ?? '', /minor/)
})

test('a removed entry is major: no changeset fails, a minor fails, a major passes', () => {
    const removed = [
        { dir: 'core', what: 'surface/core-testing.txt (entry removed)' },
    ]
    assert.match(gate(locked({ removed }))[0] ?? '', /needs a major changeset/)
    assert.equal(
        gate(
            locked({
                removed,
                changesets: [set({ '@freestylejs/ani-core': 'minor' })],
            })
        ).length,
        1
    )
    assert.deepEqual(
        gate(
            locked({
                removed,
                changesets: [set({ '@freestylejs/ani-core': 'major' })],
            })
        ),
        []
    )
})

test('a range with no lock at all, and a baseline that changes more than tooling, both fail', () => {
    assert.match(
        gate(locked({ baseline: { kind: 'absent' } }))[0] ?? '',
        /no lock/
    )
    const failures = gate(
        locked({
            baseline: {
                kind: 'introduced',
                commit: 'a'.repeat(40),
                stray: ['packages/core/src/index.ts'],
            },
        })
    )
    assert.match(failures[0] ?? '', /no verified baseline/)
})

test('parseChangeset reads quoted package names and the bump', () => {
    assert.deepEqual(
        parseChangeset(
            '---\n"@freestylejs/ani-core": major\n\'@freestylejs/ani-layout\': minor\n---\n\ntext: not a bump\n'
        ),
        {
            '@freestylejs/ani-core': 'major',
            '@freestylejs/ani-layout': 'minor',
        }
    )
})

test('the base comes from the flag, then the environment; none is none', () => {
    assert.equal(resolveBase(['--base', 'x'], { ANI_SIZE_BASE: 'y' }), 'x')
    assert.equal(
        resolveBase([], { ANI_SURFACE_BASE: 's', ANI_SIZE_BASE: 'y' }),
        's'
    )
    assert.equal(resolveBase([], { ANI_SIZE_BASE: 'y' }), 'y')
    assert.equal(resolveBase([], {}), null)
})

test('no base is a failure, and so is a ref that does not resolve (never a silent pass)', () => {
    const h = history()
    try {
        const none = run([], {}, h.root)
        assert.equal(none.status, 1)
        assert.match(none.err, /no base ref/)
        const bad = run(['--base', 'definitely-not-a-ref-0123'], {}, h.root)
        assert.equal(bad.status, 1)
        assert.match(bad.err, /not a git ref/)
        // the same through the real command line
        const cli = spawnSync(
            process.execPath,
            [
                join(HERE, 'surface_gate.ts'),
                '--base',
                'definitely-not-a-ref-0123',
            ],
            { env: { PATH: process.env.PATH ?? '' }, encoding: 'utf8' }
        )
        assert.equal(cli.status, 1)
        // a pre-lock base and the lock range: ordinary invocations
        assert.equal(run(['--base', h.preLock], {}, h.root).status, 0)
        assert.equal(run([], { ANI_SIZE_BASE: h.a1 }, h.root).status, 0)
    } finally {
        rmSync(h.root, { recursive: true, force: true })
    }
})

// ---------------------------------------------------------------- a repository of the history

const git = (cwd: string, ...args: string[]): string => {
    const r = spawnSync(
        'git',
        ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args],
        {
            cwd,
            encoding: 'utf8',
        }
    )
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
}

/** A repository with the three phases of the program: before the lock, the lock (A1), the shrink (A2). */
function history(opts: { strayBaseline?: boolean } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'ani-gate-'))
    const put = (path: string, text: string) => {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), text)
    }
    const manifest = (keys: string[]) =>
        JSON.stringify({
            name: 'x',
            exports: Object.fromEntries(keys.map((k) => [k, {}])),
        })
    git(root, 'init', '-q', '-b', 'main')
    put('README.md', 'x\n')
    put('.changeset/config.json', JSON.stringify({ fixed: [] }))
    for (const dir of new Set(ENTRIES.map((e) => e.dir))) {
        put(`packages/${dir}/package.json`, manifest(['.', './testing']))
    }
    git(root, 'add', '-A')
    git(root, 'commit', '-qm', 'before the lock')
    const preLock = git(root, 'rev-parse', 'HEAD')
    for (const entry of ENTRIES)
        put(
            entry.snapshot,
            `function f(): void\nfunction ${entry.dir}x(): void\n`
        )
    put('scripts/surface.ts', '// lock\n')
    if (opts.strayBaseline)
        put('packages/core/src/index.ts', 'export const a = 1\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-qm', 'A1: the lock')
    const a1 = git(root, 'rev-parse', 'HEAD')
    return { root, preLock, a1, put, manifest }
}

const verdict = (root: string, base: string): string[] => {
    const input = inputAgainst(base, root)
    return typeof input === 'string' ? [input] : gate(input)
}

test('the lock range: A1 alone passes; A2 needs its changeset, from the A1 base and from the pre-lock base', () => {
    const h = history()
    try {
        assert.deepEqual(verdict(h.root, h.a1), [], 'A1 against itself')
        assert.deepEqual(
            verdict(h.root, h.preLock),
            [],
            'the range that only introduces the lock'
        )
        // A2: the core root loses a line and gains one
        h.put(core.snapshot, 'function f(): void\nfunction coreY(): void\n')
        git(h.root, 'add', '-A')
        git(h.root, 'commit', '-qm', 'A2: a change')
        for (const base of [h.a1, h.preLock]) {
            const failures = verdict(h.root, base)
            assert.equal(
                failures.length,
                1,
                `no changeset against ${base.slice(0, 7)}`
            )
            assert.match(failures[0] ?? '', /ani-core.*needs a major changeset/)
        }
        h.put(
            '.changeset/x.md',
            '---\n"@freestylejs/ani-core": minor\n---\n\nx\n'
        )
        assert.match(verdict(h.root, h.a1)[0] ?? '', /at most minor/)
        assert.match(verdict(h.root, h.preLock)[0] ?? '', /at most minor/)
        h.put(
            '.changeset/x.md',
            '---\n"@freestylejs/ani-core": major\n---\n\nx\n'
        )
        assert.deepEqual(verdict(h.root, h.a1), [])
        assert.deepEqual(verdict(h.root, h.preLock), [])
    } finally {
        rmSync(h.root, { recursive: true, force: true })
    }
})

test('a pre-lock base whose lock commit also changes sources has no verified baseline', () => {
    const h = history({ strayBaseline: true })
    try {
        assert.match(
            verdict(h.root, h.preLock)[0] ?? '',
            /no verified baseline/
        )
        assert.deepEqual(
            verdict(h.root, h.a1),
            [],
            'against the lock itself nothing is compared'
        )
    } finally {
        rmSync(h.root, { recursive: true, force: true })
    }
})

test('a range without any lock fails instead of passing', () => {
    const root = mkdtempSync(join(tmpdir(), 'ani-gate-'))
    try {
        git(root, 'init', '-q', '-b', 'main')
        writeFileSync(join(root, 'README.md'), 'x\n')
        git(root, 'add', '-A')
        git(root, 'commit', '-qm', 'one')
        writeFileSync(join(root, 'README.md'), 'y\n')
        git(root, 'commit', '-qam', 'two')
        assert.match(verdict(root, 'HEAD~1')[0] ?? '', /no lock to compare/)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('removing a subpath (its snapshot, or its manifest export) is a major change that needs its changeset', () => {
    const h = history()
    try {
        rmSync(join(h.root, 'surface/core-testing.txt'))
        git(h.root, 'add', '-A')
        git(h.root, 'commit', '-qm', 'drop the snapshot')
        assert.match(
            verdict(h.root, h.a1).join('\n'),
            /core-testing\.txt \(snapshot deleted\)/
        )
        h.put(
            '.changeset/x.md',
            '---\n"@freestylejs/ani-core": major\n---\n\nx\n'
        )
        assert.deepEqual(verdict(h.root, h.a1), [])
        rmSync(join(h.root, '.changeset/x.md'))
        // the manifest drops `./testing` while the snapshot stays
        h.put(
            'surface/core-testing.txt',
            'function f(): void\nfunction corex(): void\n'
        )
        h.put('packages/core/package.json', h.manifest(['.']))
        git(h.root, 'add', '-A')
        git(h.root, 'commit', '-qm', 'drop the export')
        assert.match(
            verdict(h.root, h.a1).join('\n'),
            /exports \.\/testing \(subpath removed\)/
        )
    } finally {
        rmSync(h.root, { recursive: true, force: true })
    }
})

// ---------------------------------------------------------------- the declaration contract

function walkDts(source: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'ani-surface-'))
    mkdirSync(join(dir, 'dist'))
    const file = join(dir, 'dist', 'index.d.ts')
    writeFileSync(file, source)
    try {
        return surfaceOf({
            dir: 'core',
            subpath: '',
            stem: 'index',
            source: file,
            snapshot: 'unused',
        })
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

const ENGINE = (wake: string, duration: string): string =>
    [
        'interface Animatable { update(dt: number): void }',
        'declare abstract class FrameEngine implements Animatable {',
        '    private slot;',
        '    protected readonly clock: number;',
        '    constructor(clock?: number);',
        `    protected wake(${wake}): void;`,
        '    update(dt: number): void;',
        '    protected abstract step(time: number): void;',
        '}',
        `interface TimingMotion { readonly duration?: ${duration}; }`,
        'interface SpringMotion { readonly bounce?: number; }',
        'type Motion = TimingMotion | SpringMotion;',
        'declare class SegmentNode$1<G> { readonly props: G; }',
        'type SegmentNode<G> = SegmentNode$1<G>;',
        'export { FrameEngine, type Motion, type SegmentNode }',
    ].join('\n')

test('a member change in one of two classes sharing a signature is major and needs a major changeset', () => {
    const declarations = (first: string, second: string): string =>
        [
            'interface Options { value: number }',
            `declare class First { run(${first}): void; }`,
            `declare class Second { run(${second}): void; }`,
            'export { First, Second }',
        ].join('\n')
    const before = walkDts(
        declarations('options?: Options', 'options?: Options')
    )
    const after = walkDts(declarations('options: Options', 'options?: Options'))
    assert.notEqual(after, before)
    assert.equal(classify(before, after), 'major')

    const movedBefore = walkDts(
        [
            'interface Options { value: number }',
            'declare class First { run(options?: Options): void; }',
            'declare class Second { stop(options?: Options): void; }',
            'export { First, Second }',
        ].join('\n')
    )
    const movedAfter = walkDts(
        [
            'interface Options { value: number }',
            'declare class First { stop(options?: Options): void; }',
            'declare class Second { run(options?: Options): void; }',
            'export { First, Second }',
        ].join('\n')
    )
    assert.equal(classify(movedBefore, movedAfter), 'major')

    assert.match(
        gate(
            locked({
                changes: [change(core, before, after)],
                changesets: [set({ '@freestylejs/ani-core': 'minor' })],
            })
        ).join('\n'),
        /needs a major changeset/
    )
    assert.deepEqual(
        gate(
            locked({
                changes: [change(core, before, after)],
                changesets: [set({ '@freestylejs/ani-core': 'major' })],
            })
        ),
        []
    )
    assert.equal(classify('A.x\nA.x\n', 'A.x\n'), 'major')
})

test('the snapshot carries class headers, protected members, reached types and alias identity; private stays out', () => {
    const text = walkDts(ENGINE('origin?: number', 'number | undefined'))
    assert.match(text, /^abstract class FrameEngine implements Animatable$/m)
    assert.match(text, /^ {2}protected wake\(origin\?: number\): void;$/m)
    assert.match(text, /^ {2}protected abstract step\(time: number\): void;$/m)
    assert.doesNotMatch(text, /slot/)
    assert.match(text, /^reached interface TimingMotion \{/m)
    assert.match(text, /^reached interface Animatable \{/m)
    assert.match(text, /^type SegmentNode<G> = SegmentNode\$1<G>;$/m)
    assert.deepEqual(selfAliases(text), [])
    assert.deepEqual(valueNames(text), ['FrameEngine'])
})

test('a self-referential alias is found', () => {
    assert.deepEqual(
        selfAliases('type SegmentNode<G extends X> = SegmentNode<G>;\n'),
        ['SegmentNode']
    )
    assert.deepEqual(selfAliases('type A<G> = B<G>;\n'), [])
})

test('J-012 controls: a protected signature change and a reached type change each change the snapshot and classify major', () => {
    const base = walkDts(ENGINE('origin?: number', 'number | undefined'))
    const wake = walkDts(ENGINE('origin: string', 'number | undefined'))
    const duration = walkDts(ENGINE('origin?: number', 'string | undefined'))
    assert.notEqual(wake, base)
    assert.equal(classify(base, wake), 'major')
    assert.notEqual(duration, base)
    assert.equal(classify(base, duration), 'major')
    // adding an optional member to the reached interface changes its line: major as well, by the conservative rule
    assert.notEqual(
        walkDts(
            ENGINE('origin?: number', 'number | undefined').replace(
                'SpringMotion { readonly bounce?: number; }',
                'SpringMotion { readonly bounce?: number; readonly delay?: number; }'
            )
        ),
        base
    )
})

// J-012 (second trial): a renamed public type, a type-only export under another name, is the
// removal of the old name and the addition of the new one, even when the runtime exports are
// identical and the declarations themselves do not change.
const EXPORTS = (list: string): string =>
    [
        'declare class Pan$1 { slop: number; begin(): void; }',
        'type Pan = Pan$1;',
        'declare class Tap { count: number; }',
        'interface PanOptions { slop?: number }',
        'declare function usePan(options?: PanOptions): Pan$1;',
        `export { ${list} }`,
    ].join('\n')

const RENAME_BASE = 'type Pan, Tap, type PanOptions, usePan'

test('J-012 rename controls: a type-only export, a type alias and a class under another name each leave the name that was removed', () => {
    const base = walkDts(EXPORTS(RENAME_BASE))
    assert.match(base, /^type Pan = Pan\$1;$/m)
    const renames: [string, RegExp, string][] = [
        [
            'type Pan as Pan2, Tap, type PanOptions, usePan',
            /^type Pan2 = Pan\$1; \/\* declared as Pan \*\/$/m,
            'a named alias',
        ],
        [
            'type Pan, Tap, type PanOptions as PanOpts, usePan',
            /^interface PanOpts \{ slop\?: number \} \/\* declared as PanOptions \*\/$/m,
            'a type-only interface export',
        ],
        [
            'type Pan, Tap as Touch, type PanOptions, usePan',
            /^class Touch \/\* declared as Tap \*\/$/m,
            'a class',
        ],
        [
            'type Pan, Tap, type PanOptions, usePan as useDrag',
            /^function useDrag\(/m,
            'a function',
        ],
    ]
    for (const [list, line, what] of renames) {
        const renamed = walkDts(EXPORTS(list))
        assert.notEqual(renamed, base, `${what}: the snapshot changes`)
        assert.match(renamed, line, `${what}: the new name leads its line`)
        assert.equal(classify(base, renamed), 'major', `${what}: major`)
    }
    // the same names, whatever the export list's order: nothing changes
    assert.equal(
        walkDts(EXPORTS('usePan, type PanOptions, Tap, type Pan')),
        base
    )
})

test('J-012 rename controls: after the snapshot is recorded, an absent or a minor approval fails and a major one passes', () => {
    const before = walkDts(EXPORTS(RENAME_BASE))
    const after = walkDts(
        EXPORTS('type Pan as Pan2, Tap, type PanOptions, usePan')
    )
    const react = ENTRIES.find(
        (e) => e.dir === 'react' && e.subpath === '/gesture'
    ) as SurfaceEntry
    const changes = [change(react, before, after)]
    assert.match(
        gate(locked({ changes }))[0] ?? '',
        /needs a major changeset.*none was added/
    )
    assert.match(
        gate(
            locked({
                changes,
                changesets: [set({ '@freestylejs/ani-react': 'minor' })],
            })
        )[0] ?? '',
        /at most minor/
    )
    assert.deepEqual(
        gate(
            locked({
                changes,
                changesets: [set({ '@freestylejs/ani-react': 'major' })],
            })
        ),
        []
    )
})

test('J-012: dollar-prefixed aliases retain the literal exported name', () => {
    const before = walkDts(
        EXPORTS('type Pan as $1, Tap, type PanOptions, usePan')
    )
    const after = walkDts(
        EXPORTS('type Pan as $01, Tap, type PanOptions, usePan')
    )
    assert.equal(classify(before, after), 'major')
    assert.match(before, /^type \$1 = Pan\$1; /m)
    assert.match(after, /^type \$01 = Pan\$1; /m)
})
