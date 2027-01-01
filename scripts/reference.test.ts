// P8 phase E: every public name has a reference entry, and the reference cannot drift.
import assert from 'node:assert/strict'
import {
    cpSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkReference, namesOf, pagePath } from './reference.ts'
import { ENTRIES, valueNames } from './surface.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** A scratch root with the snapshots and the generated pages, to break in the controls. */
function scratch(): string {
    const root = mkdtempSync(join(tmpdir(), 'ani-reference-'))
    cpSync(join(ROOT, 'surface'), join(root, 'surface'), { recursive: true })
    cpSync(
        join(ROOT, 'packages/web/content/docs/reference'),
        join(root, 'packages/web/content/docs/reference'),
        { recursive: true }
    )
    return root
}

test('every page is what its snapshot generates (positive control)', () => {
    assert.deepEqual(checkReference(), [])
})

test('every exported name of every snapshot has an entry on its entry page', () => {
    for (const target of ENTRIES) {
        const snapshot = readFileSync(join(ROOT, target.snapshot), 'utf8')
        const page = readFileSync(join(ROOT, pagePath(target)), 'utf8')
        const headings = new Set(
            [...page.matchAll(/^## `([^`]+)`$/gm)].map((m) => m[1])
        )
        const missing = namesOf(snapshot)
            .map((n) => n.name)
            .filter((name) => !headings.has(name))
        assert.deepEqual(missing, [], `${pagePath(target)} lacks entries`)
        // the value names the packed gate pins are among the entries, by the other parser
        for (const name of valueNames(snapshot)) {
            assert.ok(
                headings.has(name.replace(/\$\d+$/, '')),
                `${target.snapshot}: ${name}`
            )
        }
        assert.ok(headings.size >= 1, `${pagePath(target)} is empty`)
    }
})

test('every ANI code a snapshot names (a union member of an error or development code) has its section in errors.mdx', () => {
    const codes = new Set<string>()
    for (const target of ENTRIES) {
        const text = readFileSync(join(ROOT, target.snapshot), 'utf8')
        for (const m of text.matchAll(/'(ANI_[A-Z0-9_]+)'/g))
            codes.add(m[1] as string)
    }
    assert.ok(
        codes.has('ANI_DEV_LAYOUT_OWNED_WRITE'),
        'the owned-write code is in the unions'
    )
    const errors = readFileSync(
        join(ROOT, 'packages/web/content/docs/errors.mdx'),
        'utf8'
    )
    const sections = new Set(
        [...errors.matchAll(/^## (ANI_[A-Z0-9_]+)$/gm)].map((m) => m[1])
    )
    assert.deepEqual([...codes].filter((c) => !sections.has(c)).sort(), [])
})

test('a name removed from its page, a name added to a snapshot and a changed signature each fail the check (negative controls)', () => {
    const root = scratch()
    try {
        const core = ENTRIES.find((e) => e.snapshot === 'surface/core.txt')!
        const page = join(root, pagePath(core))
        const original = readFileSync(page, 'utf8')
        // 1. an entry dropped from the page
        writeFileSync(
            page,
            original.replace(/^## `createClock`\n[\s\S]*?(?=^## )/m, '')
        )
        assert.match(
            checkReference(ENTRIES, root).join('\n'),
            /core\.mdx: is not what/
        )
        writeFileSync(page, original)
        assert.deepEqual(checkReference(ENTRIES, root), [])
        // 2. a name a snapshot gains that the page does not have
        const snapshot = join(root, core.snapshot)
        const text = readFileSync(snapshot, 'utf8')
        writeFileSync(snapshot, `${text}function brandNewExport(): void\n`)
        assert.match(
            checkReference(ENTRIES, root).join('\n'),
            /core\.mdx: is not what/
        )
        // 3. a changed signature
        writeFileSync(
            snapshot,
            text.replace('function createClock(', 'function createAClock(')
        )
        assert.match(
            checkReference(ENTRIES, root).join('\n'),
            /core\.mdx: is not what/
        )
        writeFileSync(snapshot, text)
        // 4. a page that does not exist
        rmSync(page)
        assert.match(
            checkReference(ENTRIES, root).join('\n'),
            /core\.mdx: missing/
        )
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
