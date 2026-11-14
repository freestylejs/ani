// The size ratchet against the accepted baseline (CP3-J-001, decision O4):
// no build needed. The decision (`budget.ts`) is pure; the git read
// (`baseline.ts`) is injected here.
//
//   node --test bench/size/ratchet.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { readBaseline, resolveBaseRef } from './baseline.ts'
import {
    type Budget,
    type BudgetEntry,
    entryFor,
    ratchetProblems,
} from './budget.ts'

/** The accepted layout budget the tribunal's control started from (budget.json at CP3). */
const LAYOUT: BudgetEntry = {
    measured: { gzip: 59514, brotli: 52496 },
    budget: { gzip: 61300, brotli: 54071 },
}
const baseline: Budget = {
    layout: LAYOUT,
    gesture: entryFor({ min: 0, gzip: 1781, brotli: 1611 }),
}
const none = (): string | null => null
const size = (gzip: number, brotli: number) =>
    entryFor({ min: 0, gzip, brotli })

test('CP3-J-001: raising measured and budget together, unapproved, fails against the baseline', () => {
    // the tribunal's control: 62,431 B gzip over the accepted 61,300, rebased to 64,304
    const rebased = size(62431, 54917)
    assert.equal(rebased.budget.gzip, 64304)
    // consistent with its own measured + 3 %, as the old ratchet required, and still rejected
    assert.deepEqual(ratchetProblems({ layout: rebased }, none), [])
    const problems = ratchetProblems({ layout: rebased }, none, baseline)
    assert.equal(problems.length, 1)
    assert.match(
        problems[0] ?? '',
        /layout: budget raised over the accepted baseline \(gzip 61300 -> 64304, brotli 54071 -> 56565\)/
    )
})

test('unchanged and lowered budgets pass', () => {
    assert.deepEqual(ratchetProblems(baseline, none, baseline), [])
    const lowered: Budget = { ...baseline, layout: size(50000, 45000) }
    assert.deepEqual(ratchetProblems(lowered, none, baseline), [])
})

test('an approved raise (a changeset with the size budget line) passes; a missing file or line fails', () => {
    const entry: BudgetEntry = {
        ...size(62431, 54917),
        approvedBy: '.changeset/layout-grows.md',
    }
    const text =
        '---\n"@freestylejs/ani-layout": minor\n---\n\nsize budget: layout the new handoff path adds 2.5 KB\n'
    assert.deepEqual(
        ratchetProblems(
            { layout: entry },
            (p) => (p === '.changeset/layout-grows.md' ? text : null),
            baseline
        ),
        []
    )
    assert.match(
        ratchetProblems({ layout: entry }, none, baseline).join('\n'),
        /layout: .*needs an approving changeset line/
    )
    assert.match(
        ratchetProblems(
            { layout: entry },
            () => 'size budget: gesture something else\n',
            baseline
        ).join('\n'),
        /layout: budget raised over the accepted baseline/
    )
    // a raise with no approvedBy at all
    assert.match(
        ratchetProblems(
            { layout: size(62431, 54917) },
            () => text,
            baseline
        ).join('\n'),
        /layout: budget raised/
    )
})

test('a new entry passes at measured + 3 %; with no baseline every entry is new', () => {
    const next: Budget = { ...baseline, extra: size(4000, 3500) }
    assert.deepEqual(ratchetProblems(next, none, baseline), [])
    assert.deepEqual(
        ratchetProblems({ layout: size(62431, 54917) }, none, null),
        []
    )
    // a new entry still has to be measured + 3 %
    assert.match(
        ratchetProblems(
            {
                extra: {
                    ...size(4000, 3500),
                    budget: { gzip: 9999, brotli: 9999 },
                },
            },
            none,
            baseline
        ).join('\n'),
        /extra: budget above measured \+ 3 %/
    )
})

test('a brotli-only raise fails, and so does a gzip-only raise', () => {
    const brotli: Budget = {
        ...baseline,
        layout: {
            measured: { gzip: 59514, brotli: 55000 },
            budget: { gzip: 61300, brotli: Math.ceil(55000 * 1.03) },
        },
    }
    const b = ratchetProblems(brotli, none, baseline).join('\n')
    assert.match(
        b,
        /layout: budget raised over the accepted baseline \(brotli 54071 -> 56650\)/
    )
    assert.doesNotMatch(b, /gzip \d+ ->/)
    const gzip: Budget = {
        ...baseline,
        layout: {
            measured: { gzip: 62000, brotli: 52496 },
            budget: { gzip: Math.ceil(62000 * 1.03), brotli: 54071 },
        },
    }
    assert.match(
        ratchetProblems(gzip, none, baseline).join('\n'),
        /\(gzip 61300 -> 63860\)/
    )
})

test('a removed entry is no ratchet problem here (the measured-set check fails it)', () => {
    assert.deepEqual(ratchetProblems({ layout: LAYOUT }, none, baseline), [])
})

/** A fake git over a table of `show` results and the commits that exist. */
function fakeGit(
    commits: readonly string[],
    files: Record<string, string>,
    mergeBase?: string
) {
    return (args: readonly string[]): string | null => {
        if (args[0] === 'rev-parse')
            return commits.includes(String(args[2]).replace('^{commit}', ''))
                ? 'sha\n'
                : null
        if (args[0] === 'merge-base') return mergeBase ? `${mergeBase}\n` : null
        if (args[0] === 'show') return files[String(args[1])] ?? null
        return null
    }
}
const FILE = JSON.stringify(baseline)

test('the baseline is read at ANI_SIZE_BASE; an unresolvable ref is an error, never a pass', () => {
    const git = fakeGit(['abc'], { 'abc:bench/size/budget.json': FILE })
    const read = readBaseline({ ANI_SIZE_BASE: 'abc' }, git)
    assert.deepEqual(read.budget, baseline)
    assert.equal(read.error, undefined)
    assert.match(read.notice, /at abc/)
    const lost = readBaseline({ ANI_SIZE_BASE: 'ffff' }, git)
    assert.equal(lost.budget, null)
    assert.match(lost.error ?? '', /ANI_SIZE_BASE=ffff is not a commit/)
})

test('a baseline file missing at the ref makes every entry new, with a notice', () => {
    const read = readBaseline({ ANI_SIZE_BASE: 'abc' }, fakeGit(['abc'], {}))
    assert.equal(read.budget, null)
    assert.equal(read.error, undefined)
    assert.match(read.notice, /does not exist at abc; every entry is new/)
})

test('CI without ANI_SIZE_BASE is an error; locally the default is the merge base with origin/main, else HEAD', () => {
    const git = fakeGit(
        ['mb', 'HEAD'],
        {
            'mb:bench/size/budget.json': FILE,
            'HEAD:bench/size/budget.json': '{}',
        },
        'mb'
    )
    assert.match(
        resolveBaseRef({ CI: 'true' }, git).error ?? '',
        /not set in CI/
    )
    assert.match(
        resolveBaseRef({ GITHUB_ACTIONS: 'true' }, git).error ?? '',
        /not set in CI/
    )
    assert.equal(resolveBaseRef({}, git).ref, 'mb')
    assert.equal(resolveBaseRef({}, fakeGit(['HEAD'], {})).ref, 'HEAD')
    assert.equal(
        resolveBaseRef({ CI: 'true', ANI_SIZE_BASE: 'mb' }, git).ref,
        'mb'
    )
})

test('an unparseable baseline is an error', () => {
    const read = readBaseline(
        { ANI_SIZE_BASE: 'abc' },
        fakeGit(['abc'], { 'abc:bench/size/budget.json': '{' })
    )
    assert.match(read.error ?? '', /not valid JSON/)
})
