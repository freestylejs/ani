import assert from 'node:assert'
import test from 'node:test'
import {
    checkBudget,
    createBudget,
    deriveMetrics,
    LIST_P95_HARD_MS,
    MAX_READ_STYLE_RECALCS_PER_FRAME,
    MIN_LIST_GAIN,
    parseBudget,
    stringifyBudget,
} from './budget.ts'
import { formatDerived, type ResultRow } from './report.ts'
import type { RunMetrics } from './stats.ts'

function mockMetrics(overrides: Partial<RunMetrics> = {}): RunMetrics {
    return {
        tickP50: 1,
        tickP95: 2,
        tickMax: 3,
        intervalP50: 16.7,
        intervalP95: 16.7,
        longFramesPerSecond: 0,
        layoutsPerFrame: 0,
        styleRecalcsPerFrame: 1,
        scriptMsPerFrame: 2,
        layoutMsPerFrame: 0,
        styleMsPerFrame: 1,
        setupMs: 10,
        ...overrides,
    }
}

function mockRow(
    scenario: string,
    n: number,
    overrides: Partial<RunMetrics> = {}
): ResultRow {
    return {
        scenario,
        n,
        repeats: 1,
        metrics: mockMetrics(overrides),
    }
}

test('parseBudget accepts valid budget with maxReadStyleRecalcsPerFrame', () => {
    const json = JSON.stringify({
        n: 5000,
        valuesP95Ms: 19.9,
        listP95Ms: 8.9,
        minListGain: 2.5,
        maxReadStyleRecalcsPerFrame: 1.05,
    })
    const budget = parseBudget(json)
    assert.strictEqual(budget.n, 5000)
    assert.strictEqual(budget.maxReadStyleRecalcsPerFrame, 1.05)
    assert.strictEqual(
        stringifyBudget(budget),
        `${JSON.stringify(JSON.parse(json), null, 4)}\n`
    )
})

test('parseBudget rejects legacy budget with maxReadLayoutsPerFrame', () => {
    const legacy = JSON.stringify({
        n: 5000,
        valuesP95Ms: 19.9,
        listP95Ms: 8.9,
        minListGain: 2.5,
        maxReadLayoutsPerFrame: 1.05,
    })
    assert.throws(() => parseBudget(legacy), /invalid budget JSON/)
})

test('createBudget initializes maxReadStyleRecalcsPerFrame to 1.05', () => {
    const rows: ResultRow[] = [
        mockRow('values', 5000, { tickP95: 16 }),
        mockRow('list', 5000, { tickP95: 7 }),
        mockRow('read', 5000, { styleRecalcsPerFrame: 1.0 }),
    ]
    const budget = createBudget(rows, 5000)
    assert.strictEqual(
        budget.maxReadStyleRecalcsPerFrame,
        MAX_READ_STYLE_RECALCS_PER_FRAME
    )
    assert.strictEqual(MIN_LIST_GAIN, 2.5)
    assert.strictEqual(LIST_P95_HARD_MS, 4.5)
    assert.strictEqual(budget.minListGain, MIN_LIST_GAIN)
    assert.strictEqual(budget.minListGain, 2.5)
    assert.strictEqual(budget.valuesP95Ms, 20)
    assert.strictEqual(budget.listP95Ms, 4.5)
})

test('createBudget clamps a 4.0 ms group measurement to the 4.5 ms hard budget', () => {
    const rows: ResultRow[] = [
        mockRow('values', 5000, { tickP95: 16 }),
        mockRow('list', 5000, { tickP95: 4.0 }),
        mockRow('read', 5000, { styleRecalcsPerFrame: 1.0 }),
    ]
    const budget = createBudget(rows, 5000)
    assert.strictEqual(budget.listP95Ms, 4.5)
    assert.notStrictEqual(budget.listP95Ms, 5.0)
})

test('createBudget keeps measured headroom when it is below the group hard budget', () => {
    const rows: ResultRow[] = [
        mockRow('values', 5000, { tickP95: 16 }),
        mockRow('list', 5000, { tickP95: 3.0 }),
        mockRow('read', 5000, { styleRecalcsPerFrame: 1.0 }),
    ]
    const budget = createBudget(rows, 5000)
    assert.strictEqual(budget.listP95Ms, 3.8)
})

test('deriveMetrics computes style recalcs for read and thrash and layout for read', () => {
    const rows: ResultRow[] = [
        mockRow('values', 5000, { tickP95: 18 }),
        mockRow('list', 5000, { tickP95: 6 }),
        mockRow('read', 5000, {
            styleRecalcsPerFrame: 1.01,
            layoutsPerFrame: 0.0,
        }),
        mockRow('thrash', 5000, {
            styleRecalcsPerFrame: 5000.0,
            layoutsPerFrame: 0.0,
        }),
    ]
    const [derived] = deriveMetrics(rows)
    assert.ok(derived)
    assert.strictEqual(derived.listGain, 3)
    assert.strictEqual(derived.readStyleRecalcsPerFrame, 1.01)
    assert.strictEqual(derived.thrashStyleRecalcsPerFrame, 5000.0)
    assert.strictEqual(derived.readLayoutsPerFrame, 0.0)
})

test('formatDerived renders the updated column headers', () => {
    const table = formatDerived([
        {
            n: 5000,
            listGain: 3.0,
            readStyleRecalcsPerFrame: 1.0,
            thrashStyleRecalcsPerFrame: 5000.0,
            readLayoutsPerFrame: 0.0,
        },
    ])
    assert.ok(table.includes('read sty/f'))
    assert.ok(table.includes('thrash sty/f'))
    assert.ok(table.includes('read lay/f'))
})

test('checkBudget validates read style recalcs against budget', () => {
    const budget = {
        n: 5000,
        valuesP95Ms: 20,
        listP95Ms: 10,
        minListGain: 2.5,
        maxReadStyleRecalcsPerFrame: 1.05,
    }

    const passingRows: ResultRow[] = [
        mockRow('values', 5000, { tickP95: 15 }),
        mockRow('list', 5000, { tickP95: 5 }),
        mockRow('read', 5000, { styleRecalcsPerFrame: 1.0 }),
    ]
    const passingChecks = checkBudget(passingRows, budget)
    assert.strictEqual(passingChecks.length, 4)
    assert.ok(passingChecks.every((check) => check.ok))
    const styleCheck = passingChecks.find(
        (check) => check.name === 'read style recalcs per frame'
    )
    assert.ok(styleCheck)
    assert.ok(styleCheck.ok)

    const failingRows: ResultRow[] = [
        mockRow('values', 5000, { tickP95: 15 }),
        mockRow('list', 5000, { tickP95: 5 }),
        mockRow('read', 5000, { styleRecalcsPerFrame: 1.5 }),
    ]
    const failingChecks = checkBudget(failingRows, budget)
    const failingStyleCheck = failingChecks.find(
        (check) => check.name === 'read style recalcs per frame'
    )
    assert.ok(failingStyleCheck)
    assert.strictEqual(failingStyleCheck.ok, false)
})
