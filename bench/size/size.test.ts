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
    impureParts,
    measure,
    moduleEffects,
    PURE_ENTRIES,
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
        'adapter-svelte',
        'adapter-vue',
        'everything',
        'gesture',
        'gesture-kinematics',
        'gesture-pan',
        'gesture-scroll',
        'layout',
        'motion',
        'motion-browser',
        'motion-react',
        'motion-react-all',
        'motion-react-layout',
        'motion-solid',
        'motion-solid-all',
        'motion-solid-layout',
        'motion-svelte',
        'motion-vue',
        'react-gesture',
        'react-layout',
        'solid-gesture',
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
    // option names and values that only Tap and LongPress carry survive minification
    assert.doesNotMatch(text, /"taps"/)
    assert.doesNotMatch(text, /"suppress"/)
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
    assert.match(full, /"taps"/)
    assert.match(full, /"suppress"/)
    assert.match(full, /atan2/)
})

test('importing a production entry of core, gesture or a framework binding runs nothing a bundler must keep (core C-1.4)', async () => {
    const kept: string[] = []
    for (const entry of PURE_ENTRIES) {
        const effects = await moduleEffects(
            `import '${join(REPO_ROOT, entry)}'`
        )
        for (const part of impureParts(effects)) kept.push(`${entry}: ${part}`)
    }
    assert.deepEqual(kept, [], kept.join('\n'))
})

test('control: the module-scope probe sees a frozen default and drops an annotated one', async () => {
    const effects = await moduleEffects(
        [
            'const kept = Object.freeze({ kept: 1 })',
            'const dropped = /*@__PURE__*/ Object.freeze({ dropped: 1 })',
            'const half = 1 / 2',
        ].join('\n')
    )
    assert.match(effects, /kept/)
    assert.doesNotMatch(effects, /dropped/)
    // numeric constants are allowed; the frozen object is not
    assert.deepEqual(impureParts(effects).length, 1)
    assert.match(impureParts(effects)[0] ?? '', /Object\.freeze\(\{kept:1\}\)/)
    for (const probe of [
        'var a=new Set',
        'var b=Symbol("x")',
        'for(let c of d)e[c]=1',
        'f.bind(g)',
        'var h=[1]',
        'var i="s"',
    ])
        assert.equal(impureParts(probe).length, 1, probe)
    assert.deepEqual(
        impureParts(
            'var j=1/2,k=2**-64,l=1-(1+2*Math.PI)*Math.exp(-2*Math.PI)'
        ),
        []
    )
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
    const within = await injected(scenario, base, 2, 'both')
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
