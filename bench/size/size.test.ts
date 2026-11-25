// The size gate and its mutant (production-grade task 3.C, decision O4).
//
//   pnpm build && node --test bench/size/size.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { readBaseline, runGit } from './baseline.ts'
import { type Budget, entryFor, evaluate, ratchetProblems } from './budget.ts'
import { injected } from './check.ts'
import {
    bundleText,
    measure,
    REPO_ROOT,
    SCENARIOS,
    type Size,
} from './measure.ts'

const budget = JSON.parse(
    readFileSync(join(REPO_ROOT, 'bench/size/budget.json'), 'utf8')
) as Budget

const read = (path: string): string | null => {
    const full = join(REPO_ROOT, path)
    return existsSync(full) ? readFileSync(full, 'utf8') : null
}

async function sizes(): Promise<Record<string, Size>> {
    const out: Record<string, Size> = {}
    for (const scenario of SCENARIOS)
        out[scenario.name] = await measure(scenario)
    return out
}

test('the real-consumer entries (O4) and the gesture entries (4.A) are budgeted', () => {
    assert.deepEqual(SCENARIOS.map((s) => s.name).sort(), [
        'adapter-react',
        'core-raf-minimal',
        'everything',
        'gesture',
        'gesture-pan',
        'gesture-scroll',
        'layout',
        'react-gesture',
        'react-layout',
    ])
    assert.deepEqual(
        Object.keys(budget).sort(),
        SCENARIOS.map((s) => s.name).sort()
    )
})

test('a Pan-only consumer bundles no other recognizer (G-11.2, sideEffects: false)', async () => {
    const pan = SCENARIOS.find((s) => s.name === 'gesture-pan')
    assert.ok(pan)
    const text = await bundleText(pan)
    // option-validation text that only Tap and LongPress carry survives minification
    assert.doesNotMatch(text, /onRecognize must be a function/)
    assert.doesNotMatch(text, /native must be 'suppress' or 'keep'/)
    // only the Pinch/Rotation two-pointer helper measures an angle
    assert.doesNotMatch(text, /atan2/)
    // only ScrollModel validates a pair of bounds
    assert.doesNotMatch(text, /min must not exceed max/)
    const scroll = SCENARIOS.find((s) => s.name === 'gesture-scroll')
    assert.ok(scroll)
    assert.match(await bundleText(scroll), /min must not exceed max/)
    // the full entry does carry them, so the probes are live
    const all = SCENARIOS.find((s) => s.name === 'gesture')
    assert.ok(all)
    const full = await bundleText(all)
    assert.match(full, /native must be 'suppress' or 'keep'/)
    assert.match(full, /atan2/)
})

test('every entry fits its gzip and brotli budget', async () => {
    const failing = evaluate(await sizes(), budget).filter((v) => !v.ok)
    assert.deepEqual(
        failing,
        [],
        failing.map((v) => `${v.name}: ${v.reason}`).join('\n')
    )
})

test('the budgets are measured + 3 % and no higher than the merge base accepted, or an approved raise (ratchet)', (t) => {
    const baseline = readBaseline(process.env, runGit)
    t.diagnostic(baseline.notice)
    assert.equal(baseline.error, undefined, baseline.error)
    assert.deepEqual(ratchetProblems(budget, read, baseline.budget), [])
})

test('a budget raised by hand without an approving changeset line fails the ratchet', () => {
    // the committed entry may carry an approval of its own; this raise has none
    const { approvedBy: _approval, ...layout } = budget.layout as Budget[string]
    const raised: Budget = {
        ...budget,
        layout: {
            ...layout,
            budget: {
                gzip: layout.budget.gzip + 1000,
                brotli: layout.budget.brotli,
            },
        },
    }
    assert.match(
        ratchetProblems(raised, read).join('\n'),
        /layout: budget above/
    )
    // a hand-lowered budget is no ratchet step either
    const lowered: Budget = {
        ...budget,
        layout: entryFor({ min: 0, gzip: 1, brotli: 1 }),
    }
    assert.deepEqual(ratchetProblems(lowered, read), [])
})

// The controls judge against the budget the rule gives that very bundle (measured + 3 %,
// `entryFor`), not against the committed budget: how much headroom the committed one has
// left (a shrink of the entry widens it) must never decide whether +4 % is rejected.
test('mutant: a +4 % injected payload fails its budget; +2 % stays inside it, on opposite sides of the cap', async () => {
    const scenario = SCENARIOS.find((s) => s.name === 'adapter-react')
    assert.ok(scenario)
    const base = await measure(scenario)
    const applicable = { [scenario.name]: entryFor(base) }
    const over = await injected(scenario, base, 4)
    assert.ok(
        over.gzip >= base.gzip * 1.037,
        `payload reached +${((over.gzip / base.gzip - 1) * 100).toFixed(1)} %`
    )
    assert.ok(over.gzip > applicable[scenario.name].budget.gzip)
    assert.equal(
        evaluate({ [scenario.name]: over }, applicable)[0]?.ok,
        false,
        'the +4 % bundle is rejected'
    )
    const within = await injected(scenario, base, 2)
    assert.ok(within.gzip <= applicable[scenario.name].budget.gzip)
    assert.equal(
        evaluate({ [scenario.name]: within }, applicable)[0]?.ok,
        true,
        'the +2 % bundle is accepted'
    )
    // the unmutated bundle fits the budget the rule gives it, whatever the committed one says
    assert.equal(evaluate({ [scenario.name]: base }, applicable)[0]?.ok, true)
})

test('the committed budget of the controlled entry holds its measured size (the entry is not the inherited overage)', async () => {
    const scenario = SCENARIOS.find((s) => s.name === 'adapter-react')
    assert.ok(scenario)
    const committed = budget[scenario.name] as Budget[string]
    const verdict = evaluate(
        { [scenario.name]: await measure(scenario) },
        { [scenario.name]: committed }
    )
    assert.equal(verdict[0]?.ok, true, verdict[0]?.reason)
})
