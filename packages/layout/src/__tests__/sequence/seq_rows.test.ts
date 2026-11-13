// @vitest-environment jsdom

// Regression rows of the sequence tier (P2 2.A): rows the shrinker printed
// (`row(ctx, ops)` is the printer's call shape), the engine findings it made
// (each an `it.fails` row: it turns red when the engine is fixed, and then
// moves to an ordinary row), and the oracle's import guard.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { runSequence } from './exec'
import { FINDINGS } from './findings'
import { createJsdomPlatform } from './jsdom'
import { normalize } from './model'
import type { ContextId, Op } from './types'

vi.mock('../../dev', async (original) =>
    (await import('./jsdom')).mockDev(original)
)

/**
 * Runs one printed row: it must keep every invariant. A finding's own row
 * runs without the model's hang guards (F5), which keep some of their shapes
 * out of the generated tiers.
 */
async function row(
    ctx: ContextId,
    ops: readonly Op[],
    guards = true
): Promise<void> {
    const platform = createJsdomPlatform()
    try {
        const result = await runSequence(
            ctx as 'K1',
            normalize(ctx, ops, guards),
            platform,
            { guards }
        )
        expect(
            result.violations.map(
                (v) => `${v.invariant} ${v.subject} @${v.at}: ${v.detail}`
            )
        ).toEqual([])
    } finally {
        platform.dispose()
    }
}

describe('sequence findings (reported, not fixed: each fails until the engine is)', () => {
    for (const finding of FINDINGS) {
        // a hang cannot run in-process: its row shows the model's guard instead
        // (remove the guard and this row when the engine is fixed)
        if (finding.invariant === 'hang')
            it(`${finding.id} hang, kept off by the model: ${finding.summary}`, () => {
                expect(
                    normalize(finding.ctx, finding.ops).some(
                        (op) => op[0] === 'c.class'
                    )
                ).toBe(false)
                const twoHolds: Op[] = [
                    ['take', 's'],
                    ['take', 'r1'],
                    ['move', 'r1'],
                    ['capture'],
                    ['flush'],
                    ['f60'],
                ]
                expect(
                    normalize('K2', twoHolds).some(
                        (op) => op[0] === 'take' && op[1] === 'r1'
                    )
                ).toBe(false)
            })
        else
            it.fails(`${finding.id} ${finding.invariant}: ${finding.summary}`, () =>
                row(finding.ctx, finding.ops, false))
    }
})

describe('sequence regression rows', () => {
    // L1 (92eb0a4): a held node's own centred resize, read into the hold
    it('SEQ-L1: take, then a bare centred resize of the held node (I8)', () =>
        row('K1', [
            ['take', 'b'],
            ['move', 'b'],
            ['f60'],
            ['c.centred', 'b'],
            ['f60'],
            ['f60'],
        ]))
    // L2 (92eb0a4): a released node handed off under presence leaves its hold
    it('SEQ-L2: release(v), then a handoff in the same task (I6, I1)', () =>
        row('K3', [
            ['take', 'L0'],
            ['move', 'L0'],
            ['f60'],
            ['release', 'L0', 2],
            ['handoff', 'L0'],
            ['f60'],
            ['f60'],
            ['f60'],
        ]))
    // L3 (92eb0a4): the nested shared rider departs with the landing's velocity
    it('SEQ-L3: a nested shared rider carries the release velocity into its handoff (I2)', () =>
        row('K3', [
            ['take', 'L0'],
            ['move', 'L0'],
            ['f60'],
            ['release', 'L0', 2],
            ['handoff', 'L0'],
            ['f60'],
            ['f60'],
            ['f60'],
        ]))
})

describe('oracle independence', () => {
    it('oracle_seq.ts imports only the independent oracle (no solver, motion, plan, geometry or scope)', () => {
        const source = readFileSync(
            join(dirname(fileURLToPath(import.meta.url)), 'oracle_seq.ts'),
            'utf8'
        )
        const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1])
        expect(
            imports.filter(
                (p) =>
                    p !== '../oracle' &&
                    p !== '@freestylejs/ani-core' &&
                    p !== './types'
            )
        ).toEqual([])
    })
})
