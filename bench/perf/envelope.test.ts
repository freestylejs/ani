// node --test bench/perf/envelope.test.ts
// The throttled-budget rule (envelope.ts) and the published scale curve
// (curve.json, written by scale.ts): the cliff and the caps are rows with their
// diagnostics, and the layout default `maxNodes` stays within the throttled
// budget the curve measured. Deterministic: it reads the recorded curve and the
// engine source, and measures nothing.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
    budgetEnvelope,
    type EnvelopeRow,
    THROTTLED_BUDGET,
    withinBudget,
} from './envelope.ts'

const read = (path: string) =>
    readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

interface CurveRow extends EnvelopeRow {
    readonly variant: 'default' | 'raised'
    readonly status: string
    readonly lastMovers: number
    readonly reads: { readonly total: number; readonly styles: number }
    readonly diagnostics: Record<
        string,
        { readonly movers: number; readonly maxNodes: number }
    >
    readonly warnings: string[] | null
}

const curve = JSON.parse(read('./curve.json')) as {
    readonly envelope: { frameN: number | null; commitN: number | null }
    readonly rows: CurveRow[]
}

/** The engine's own default (packages/layout/src/scope/layout_group.ts). */
function engineDefault(name: string): number {
    const match = read('../../packages/layout/src/scope/layout_group.ts').match(
        new RegExp(`const ${name} = (\\d+)`)
    )
    assert.ok(match, `${name} not found in scope/layout_group.ts`)
    return Number(match[1])
}

const row = (engine: string, n: number, variant: 'default' | 'raised') => {
    const found = curve.rows.find(
        (r) => r.engine === engine && r.n === n && r.variant === variant
    )
    assert.ok(found, `curve.json has no ${engine} N=${n} ${variant} row`)
    return found
}

const synthetic = (
    n: number,
    frame: number | null,
    commit: number | null,
    capStatus = 'animates',
    engine = 'chromium'
): EnvelopeRow => ({
    engine,
    n,
    capStatus,
    frameThreadP95: frame,
    commitThreadMs: commit,
})

test('the envelope is the largest N up to which every animating row fits (× throttle)', () => {
    const rows = [
        synthetic(100, 0.5, 2),
        synthetic(300, 1.5, 6),
        synthetic(600, 2.5, 10), // 2.5 × 4 = 10 > 8: frames stop at 300
        synthetic(1000, 1.0, 20), // cheaper again, but past a miss
        synthetic(301, null, 3, 'mover-cap'), // capped rows draw no motion
        synthetic(2000, 0.1, 0.1, 'animates', 'webkit'), // WebKit does not decide
    ]
    assert.deepEqual(budgetEnvelope(rows), { frameN: 300, commitN: 600 })
    assert.equal(withinBudget(300, budgetEnvelope(rows)), true)
    assert.equal(withinBudget(301, budgetEnvelope(rows)), false)
    assert.deepEqual(budgetEnvelope([synthetic(100, 3, 1)]), {
        frameN: null,
        commitN: 100,
    })
    assert.equal(
        withinBudget(100, budgetEnvelope([synthetic(100, 3, 1)])),
        false
    )
    assert.equal(THROTTLED_BUDGET.frameMs / THROTTLED_BUDGET.throttle, 2)
})

test('curve.json: every size, per engine, with both variants past the default', () => {
    for (const engine of ['chromium', 'webkit']) {
        for (const n of [100, 240, 300, 301, 600, 1000, 2000, 2001]) {
            row(engine, n, 'default')
            if (n > 300) row(engine, n, 'raised')
        }
    }
})

test('curve.json: the 300 → 301 cliff snaps the whole flush, with its diagnostics', () => {
    const maxNodes = engineDefault('DEFAULT_MAX_NODES')
    for (const engine of ['chromium', 'webkit']) {
        const at = row(engine, maxNodes, 'default')
        assert.equal(at.capStatus, 'animates')
        assert.equal(at.lastMovers, maxNodes)
        assert.deepEqual(at.warnings, ['ANI_DEV_LAYOUT_MOVER_HEADROOM'])
        assert.deepEqual(row(engine, 240, 'default').warnings, [
            'ANI_DEV_LAYOUT_MOVER_HEADROOM',
        ])
        const past = row(engine, maxNodes + 1, 'default')
        assert.equal(past.status, 'capped')
        assert.equal(past.capStatus, 'mover-cap')
        assert.equal(past.lastMovers, maxNodes + 1)
        assert.equal(past.diagnostics['mover-cap']?.movers, maxNodes + 1)
        // the curve was recorded against the engine's current default
        assert.equal(past.diagnostics['mover-cap']?.maxNodes, maxNodes)
        assert.deepEqual(past.warnings, ['ANI_DEV_LAYOUT_MOVER_CAP'])
        // the cliff is the budget, not the cost: raised, 301 animates
        assert.equal(row(engine, maxNodes + 1, 'raised').capStatus, 'animates')
    }
})

test('curve.json: past maxParticipants the commit reads nothing and snaps', () => {
    const cap = engineDefault('DEFAULT_MAX_PARTICIPANTS')
    for (const engine of ['chromium', 'webkit']) {
        const at = row(engine, cap, 'default')
        assert.equal(at.capStatus, 'mover-cap')
        // N rects + N offset pairs in the capture and in the flush (§9.1, 3.A N2000)
        assert.equal(at.reads.total, 4 * cap)
        assert.equal(at.reads.styles, 0)
        const past = row(engine, cap + 1, 'default')
        assert.equal(past.status, 'capped')
        assert.equal(past.capStatus, 'participant-cap')
        assert.equal(past.reads.total, 0)
        assert.deepEqual(past.warnings, ['ANI_DEV_LAYOUT_PARTICIPANT_CAP'])
    }
})

test('the default maxNodes stays within the throttled budget the curve measured', () => {
    const maxNodes = engineDefault('DEFAULT_MAX_NODES')
    const envelope = budgetEnvelope(curve.rows)
    assert.deepEqual(curve.envelope, envelope, 'curve.json envelope is stale')
    assert.ok(
        withinBudget(maxNodes, envelope),
        `maxNodes ${maxNodes} is past the throttled envelope (frames ≤ ${THROTTLED_BUDGET.frameMs} ms up to N = ${envelope.frameN}, commit ≤ ${THROTTLED_BUDGET.commitMs} ms up to N = ${envelope.commitN}, at ${THROTTLED_BUDGET.throttle}× Chromium thread time)`
    )
})
