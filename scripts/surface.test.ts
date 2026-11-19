// The surface lock's own tests (P8 phase A): the committed snapshots equal the
// sources (positive control); the walker sees a name that appears, disappears or
// changes (negative controls); the classifier demands a changeset of the right
// size, and fails without one (negative control).
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
    checkSurface,
    declarationFile,
    ENTRIES,
    type SurfaceEntry,
    surfaceOf,
    valueNames,
} from './surface.ts'
import {
    type Bump,
    type ChangesetBumps,
    classify,
    gate,
    parseChangeset,
    type SnapshotChange,
} from './surface_gate.ts'

const BUILT = ENTRIES.every((e) => existsSync(declarationFile(e)))

test('every committed snapshot is the surface of its built declarations (positive control)', {
    skip: !BUILT && 'run pnpm build first',
}, () => {
    assert.deepEqual(checkSurface(), [])
})

test('every public entry of every published package has a snapshot', () => {
    const entries = ENTRIES.map((e) => `${e.dir}${e.subpath}`).sort()
    assert.deepEqual(entries, [
        'core',
        'core/adapter',
        'core/testing',
        'core/values',
        'gesture',
        'gesture/testing',
        'layout',
        'layout/adapter',
        'react',
        'react/gesture',
        'react/layout',
        'solid',
        'svelte',
        'vue',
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

test('the gate fails a surface change that has no changeset (negative control)', () => {
    const failures = gate({
        changes: [change(layout, 'a\nb\n', 'a\n')],
        baseHasSnapshots: true,
        changesets: [],
        fixed: [],
    })
    assert.equal(failures.length, 1)
    assert.match(failures[0] ?? '', /ani-layout.*needs a major changeset/)
})

test('the gate fails a changeset that is smaller than the change (a minor for a removal)', () => {
    const failures = gate({
        changes: [change(layout, 'a\nb\n', 'a\n')],
        baseHasSnapshots: true,
        changesets: [set({ '@freestylejs/ani-layout': 'minor' })],
        fixed: [],
    })
    assert.equal(failures.length, 1)
    assert.match(failures[0] ?? '', /at most minor/)
})

test('the gate accepts a changeset of at least the classified bump', () => {
    for (const given of ['major'] as const) {
        assert.deepEqual(
            gate({
                changes: [change(layout, 'a\nb\n', 'a\n')],
                baseHasSnapshots: true,
                changesets: [set({ '@freestylejs/ani-layout': given })],
                fixed: [],
            }),
            []
        )
    }
    assert.deepEqual(
        gate({
            changes: [change(layout, 'a\n', 'a\nb\n')],
            baseHasSnapshots: true,
            changesets: [set({ '@freestylejs/ani-layout': 'minor' })],
            fixed: [],
        }),
        []
    )
})

test('a changeset of a package in the same fixed group speaks for it', () => {
    const changes = [change(layout, 'a\nb\n', 'a\n')]
    const changesets = [set({ '@freestylejs/ani-core': 'major' })]
    assert.deepEqual(
        gate({ changes, baseHasSnapshots: true, changesets, fixed: FIXED }),
        []
    )
    assert.equal(
        gate({ changes, baseHasSnapshots: true, changesets, fixed: [] }).length,
        1,
        'outside a fixed group, another package changeset does not count'
    )
})

test('an untouched surface needs nothing; the commit that introduces the lock is not classified', () => {
    assert.deepEqual(
        gate({
            changes: [change(core, 'a\n', 'a\n')],
            baseHasSnapshots: true,
            changesets: [],
            fixed: [],
        }),
        []
    )
    assert.deepEqual(
        gate({
            changes: [change(core, null, 'a\n')],
            baseHasSnapshots: false,
            changesets: [],
            fixed: [],
        }),
        []
    )
})

test('a new snapshot file after the lock exists is a minor change (a new entry)', () => {
    const failures = gate({
        changes: [change(core, null, 'a\n')],
        baseHasSnapshots: true,
        changesets: [],
        fixed: [],
    })
    assert.equal(failures.length, 1)
    assert.match(failures[0] ?? '', /minor/)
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
