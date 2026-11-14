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

/** Runs one printed row: it must keep every invariant. */
async function row(ctx: ContextId, ops: readonly Op[]): Promise<void> {
    const platform = createJsdomPlatform()
    try {
        const result = await runSequence(
            ctx as 'K1',
            normalize(ctx, ops),
            platform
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

// declared only while a finding is open (vitest rejects an empty suite)
if (FINDINGS.length > 0)
    describe('sequence findings (open: each fails until the engine is fixed)', () => {
        for (const finding of FINDINGS)
            it.fails(`${finding.id} ${finding.invariant}: ${finding.summary}`, () =>
                row(finding.ctx, finding.ops))
    })

describe('engine findings fixed in P2 (2.A rows, feat/ani-pg-p2f)', () => {
    // pruneFrame: a prune kept parent indices pointing past dropped ancestors
    it("F5: a rider's flushed layout change beside a hold returns from the next frame (hang)", () =>
        row('K2', [
            ['take', 's'],
            ['capture'],
            ['c.class', 'r1'],
            ['flush'],
            ['f60'],
        ]))
    it('F5: a moved rider held beside another hold through a flush (hang)', () =>
        row('K2', [
            ['take', 's'],
            ['take', 'r1'],
            ['move', 'r1'],
            ['capture'],
            ['flush'],
            ['f60'],
        ]))
    it("F5: a rider's landing, a key and two parent commits (hang)", () =>
        row('K2', [
            ['take', 'r1'],
            ['move', 'r1'],
            ['f120'],
            ['cancel', 'r1'],
            ['key', 'r2'],
            ['capture'],
            ['c.move', 'P'],
            ['flush'],
            ['jank'],
            ['capture'],
            ['c.centred', 'P'],
            ['flush'],
            ['jank'],
        ]))
    it('F5: a key and a resize of the shared lead, then a take (hang)', () =>
        row('K3', [
            ['key', 'L0'],
            ['c.resize', 'L0'],
            ['take', 's'],
        ]))
    it('F4: a take after a key change during a crossfade solves (no stack overflow)', () =>
        row('K3', [
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
            ['key', 's'],
            ['capture'],
            ['flush'],
            ['take', 's'],
            ['f60'],
        ]))
    // a hold ends under the §4.5 settle rule, the owner first
    it("F12: a rider cancelled during its parent's re-plan stays counter-projected", () =>
        row('K2', [
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['take', 'r1'],
            ['f60'],
            ['cancel', 'r1'],
        ]))
    it('SEQ-K2:seed=77: a hold owner settles before its riders decide (I5)', () =>
        row('K2', [
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['take', 'P'],
            ['take', 's'],
            ['reduced'],
        ]))
    // take adopts its read geometry into the frame node
    it("F11: a rider taken after its parent's resize and key leaves no hold behind", () =>
        row('K2', [
            ['take', 'P'],
            ['c.centred', 'P'],
            ['key', 'P'],
            ['take', 'r1'],
            ['move', 'r1'],
            ['f60'],
        ]))
    // lastDrawn is a copy, not the reused override box
    it('F1: a take of a second element does not delay a held move', () =>
        row('K1', [
            ['take', 'b'],
            ['f60'],
            ['move', 'b'],
            ['take', 'a'],
            ['f60'],
        ]))
    it('F3: a held resize in place in the frame of a move does not delay it', () =>
        row('K1', [
            ['take', 'a'],
            ['f60'],
            ['move', 'a'],
            ['c.resize', 'a'],
            ['f60'],
            ['f60'],
        ]))
    // a release starts at the last painted origin
    it('F7: a release in the task of its own resize lands from the held point', () =>
        row('K1', [
            ['take', 'a'],
            ['f60'],
            ['c.resize', 'a'],
            ['release', 'a', 0],
            ['f60'],
        ]))
    it('F14: two resizes in place that keep the size but move the layout, then a cancel, land from the held point', () =>
        row('K1', [
            ['f60'],
            ['take', 'a'],
            ['c.resize', 'a'],
            ['c.centred', 'a'],
            ['cancel', 'a'],
            ['f60'],
        ]))
    it("F9: an unpainted move and an empty flush do not move the landing's start", () =>
        row('K1', [
            ['f60'],
            ['take', 'a'],
            ['move', 'a'],
            ['capture'],
            ['flush'],
            ['cancel', 'a'],
        ]))
    // the held read: camera by origin points, the box's current origin,
    // a resize in place before a commit taken in
    it('F10: a take during a size re-plan, then a resize in place, keeps the origin at H', () =>
        row('K1', [
            ['capture'],
            ['c.centred', 'c'],
            ['flush'],
            ['take', 'c'],
            ['c.resize', 'c'],
            ['f60'],
        ]))
    it('F6: a resize in place, a commit, then another resize keeps the origin at H', () =>
        row('K1', [
            ['take', 'a'],
            ['c.resize', 'a'],
            ['capture'],
            ['flush'],
            ['c.resize', 'a'],
            ['f60'],
        ]))
    it('F6: a resize in place, a commit, a frame, then a centred re-layout', () =>
        row('K1', [
            ['take', 'a'],
            ['c.resize', 'a'],
            ['capture'],
            ['flush'],
            ['f60'],
            ['c.centred', 'a'],
            ['f60'],
        ]))
    it("F6: a held lead's resize in place before a commit is taken in once (K3)", () =>
        row('K3', [
            ['take', 'L0'],
            ['c.resize', 'L0'],
            ['capture'],
            ['flush'],
            ['f60'],
        ]))
    it('a resize committed after the capture animates the held size (control)', () =>
        row('K1', [
            ['take', 'a'],
            ['capture'],
            ['c.resize', 'a'],
            ['flush'],
            ['f60'],
            ['f60'],
        ]))
    // CP1-J-001
    it('F8: a resize in place and a cancel in one task warn nothing later', () =>
        row('K1', [
            ['take', 'c'],
            ['c.resize', 'c'],
            ['cancel', 'c'],
            ['c.style', 'b'],
        ]))
    // a hold taken right after an author's uncaptured change leaves stats.holds (I6)
    it('F17: a take after a c.bare of a running node, then a flush, ends with no hold counted', () =>
        row('K1', [
            ['capture'],
            ['c.class', 'a'],
            ['flush'],
            ['c.bare', 'b'],
            ['take', 'b'],
            ['capture'],
            ['flush'],
        ]))
    // a nested pair takes its enclosing pair's fade clock (§5.8)
    it('F16: a handoff whose nested rider re-plans keeps pair coverage through a long first frame', () =>
        row('K3', [
            ['capture'],
            ['c.centred', 'L0p'],
            ['flush'],
            ['f60'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
            ['jank'],
        ]))
    // an ended presence exit still leaves until unmounted (§6)
    it("F2: a reduced-motion handoff flushed after the old lead's exit ended pairs it as the follower", () =>
        row('K3', [
            ['reduced'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
            ['f60'],
        ]))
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
    // F18 (a harness defect): a cancel with nothing to land ends at once
    // and restores in its task, so the handoff takes the restored box as B
    it('SEQ-F18: a resize in place, a cancel that lands at once, then a handoff takes the node at rest', () =>
        row('K3', [
            ['take', 'L0'],
            ['f60'],
            ['c.resize', 'L0'],
            ['cancel', 'L0'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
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
