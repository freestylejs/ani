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
    it('a follower held mid-flight by reduced motion stays hidden when motion is back (K3 3598)', () =>
        row('K3', [
            ['capture'],
            ['c.resize', 'L0'],
            ['flush'],
            ['reduced'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
            ['reduced'],
            ['capture'],
            ['c.centred', 's'],
            ['flush'],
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

// The 5.A nightly (ANI_SEQUENCE_SEEDS=10000) rows, one per root cause of
// p5a_nightly_diagnosis.md and its distinct variants, ruled in 01_decisions
// "5.A nightly rulings". R1, R6, R7, R8, R11, R12 were engine defects; R2–R5,
// R9, R10 the oracle's (R9, R10: the engine is the contract).
describe('5.A nightly rows', () => {
    // R1 (engine): a size continuation that does not end at the hold's size
    // target is re-planned toward it, so the landing settles (I6, I5)
    it('N-R1: an uncaptured resize of a moving leaf, then a take, lands and leaves no hold (K1 1820)', () =>
        row('K1', [
            ['capture'],
            ['c.move', 'a'],
            ['flush'],
            ['c.bare', 'c'],
            ['take', 'c'],
        ]))
    it('N-R1: the same under a parent (K2 7677)', () =>
        row('K2', [
            ['capture'],
            ['c.move', 'P'],
            ['flush'],
            ['c.bare', 'r2'],
            ['take', 'r2'],
        ]))
    it('N-R1: the same, cancelled in the take task (K2 8557)', () =>
        row('K2', [
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['c.bare', 's'],
            ['take', 's'],
            ['cancel', 's'],
        ]))
    // R2 (oracle): an undrawn hold is released from the take point, not the unpainted move
    it('N-R2: take, move and release before any frame start from the take point (K1 2768)', () =>
        row('K1', [
            ['take', 'b'],
            ['move', 'b'],
            ['release', 'b', 2],
        ]))
    it('N-R2: the same after a flush that moved nothing on screen (K1 4228)', () =>
        row('K1', [
            ['capture'],
            ['c.class', 'a'],
            ['flush'],
            ['take', 'b'],
            ['move', 'b'],
            ['release', 'b', 0],
        ]))
    it('N-R2: the same for a rider (K2 8125)', () =>
        row('K2', [
            ['take', 'r1'],
            ['move', 'r1'],
            ['release', 'r1', 2],
        ]))
    // R3 (oracle): at a flush while held or landing every riding descendant re-plans from (B − h, v − ḣ)
    it("N-R3: a held parent's own commit keeps its riders on its drawn edge (K2 1589)", () =>
        row('K2', [
            ['take', 'P'],
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['f60'],
        ]))
    it('N-R3: the same, cancelled in the flush task (K2 3053)', () =>
        row('K2', [
            ['take', 'P'],
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['cancel', 'P'],
        ]))
    it("N-R3: an empty flush while the held parent's size runs (K2 5309)", () =>
        row('K2', [
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['take', 'P'],
            ['capture'],
            ['flush'],
            ['f60'],
        ]))
    it("N-R3: a landing parent's resize re-plans its riders (K2 1725)", () =>
        row('K2', [
            ['take', 'P'],
            ['release', 'P', 1],
            ['capture'],
            ['c.resize', 'P'],
            ['flush'],
        ]))
    // R4 (oracle): a reduced 'jump' landing is presented restored in its task
    it('N-R4: a reduced cancel lands at once, then a new take and release land at once (K3 7366)', () =>
        row('K3', [
            ['f60'],
            ['reduced'],
            ['take', 's'],
            ['c.centred', 's'],
            ['cancel', 's'],
            ['reduced'],
            ['take', 's'],
            ['release', 's', 0],
        ]))
    // R5 (oracle): a reduced flush leaves a held node at the held point
    it('N-R5: a reduced flush while held, then a release from the held point (K4 7039)', () =>
        row('K4', [
            ['take', 'x0'],
            ['reduced'],
            ['capture'],
            ['c.move', 'a'],
            ['flush'],
            ['reduced'],
            ['release', 'x0', 0],
        ]))
    // R6 (engine): a layoutKey restore is not camera motion; H stays fixed (I8)
    it("N-R6: a rider's key change, then its take under a scaled parent (K2 4181)", () =>
        row('K2', [
            ['capture'],
            ['c.resize', 'P'],
            ['flush'],
            ['key', 'r2'],
            ['take', 'r2'],
            ['f60'],
        ]))
    it("N-R6: the parent's key change, then a rider's take (K2 3545)", () =>
        row('K2', [
            ['capture'],
            ['c.resize', 'P'],
            ['flush'],
            ['key', 'P'],
            ['take', 'r2'],
            ['f60'],
        ]))
    it("N-R6: a rider's take, then the parent's key change (K2 9445)", () =>
        row('K2', [
            ['capture'],
            ['c.resize', 'P'],
            ['flush'],
            ['take', 'r2'],
            ['key', 'P'],
            ['f60'],
        ]))
    it('N-R6: the same after a centred parent re-layout (K2 9701)', () =>
        row('K2', [
            ['capture'],
            ['c.centred', 'P'],
            ['flush'],
            ['take', 'r2'],
            ['key', 'P'],
            ['f60'],
        ]))
    it("N-R6: a moving rider's key change, then its take (K2 8509)", () =>
        row('K2', [
            ['capture'],
            ['c.move', 'P'],
            ['flush'],
            ['key', 'r1'],
            ['take', 'r1'],
            ['f60'],
        ]))
    // R7 (engine): a kept pose timeline's size continues toward A after a take (I8)
    it('N-R7: a take of a node on a kept timeline continues its size (K2 3849)', () =>
        row('K2', [
            ['capture'],
            ['c.centred', 'r2'],
            ['flush'],
            ['f60'],
            ['jank'],
            ['capture'],
            ['flush'],
            ['jank'],
            ['take', 'r2'],
            ['f60'],
            ['jank'],
            ['f60'],
        ]))
    // R8 (engine): a flush retargets an undrawn landing from its own start
    it('N-R8: an empty flush while held, then an undrawn landing retargeted (K2 2049)', () =>
        row('K2', [
            ['f60'],
            ['take', 's'],
            ['move', 's'],
            ['capture'],
            ['flush'],
            ['release', 's', 1],
            ['capture'],
            ['c.move', 'P'],
            ['flush'],
        ]))
    it('N-R8: a held centred resize, a cancel, then a parent commit (K2 4617)', () =>
        row('K2', [
            ['take', 'r1'],
            ['c.centred', 'r1'],
            ['cancel', 'r1'],
            ['capture'],
            ['c.centred', 'P'],
            ['flush'],
        ]))
    it('N-R8: a moved hold, a commit, a cancel, then a second commit (K2 3189)', () =>
        row('K2', [
            ['capture'],
            ['c.centred', 'r1'],
            ['flush'],
            ['take', 'r1'],
            ['f60'],
            ['move', 'r1'],
            ['capture'],
            ['c.move', 's'],
            ['flush'],
            ['cancel', 'r1'],
            ['capture'],
            ['c.move', 'r1'],
            ['flush'],
        ]))
    // R9 (oracle; the engine is the contract): a kept nested track follows its re-planned ancestor
    it("N-R9: a nested node's kept track under its parent's re-plan, through a long frame (K2 2673)", () =>
        row('K2', [
            ['capture'],
            ['c.centred', 'P'],
            ['flush'],
            ['f60'],
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['jank'],
        ]))
    // R10 (oracle; the engine is the contract): an adopted held CSS size is presented
    it('N-R10: a held resize in place, a cancel, then a handoff from the adopted size (K3 2146)', () =>
        row('K3', [
            ['take', 'L0'],
            ['c.centred', 'L0'],
            ['f60'],
            ['c.resize', 'L0'],
            ['cancel', 'L0'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
        ]))
    // R11 (engine): a held child of a scaled parent keeps its size and origin through a flush
    it('N-R11: a held resize in place under a scaling parent, then a flush (K2 5113)', () =>
        row('K2', [
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['take', 'r2'],
            ['c.centred', 'r2'],
            ['capture'],
            ['flush'],
            ['f60'],
        ]))
    // R12: a residual re-planned with no frame drawn keeps its time origin
    it("N-R12: a rider's undrawn residual re-planned after its parent landed at once (K2 1265)", () =>
        row('K2', [
            ['take', 'P'],
            ['capture'],
            ['c.class', 'r2'],
            ['flush'],
            ['release', 'P', 0],
            ['capture'],
            ['c.resize', 'r2'],
            ['flush'],
        ]))
    it("N-R12: a rider's undrawn residual re-planned while its parent is held (K2 5421)", () =>
        row('K2', [
            ['take', 'P'],
            ['capture'],
            ['c.move', 'r1'],
            ['flush'],
            ['move', 'P'],
            ['capture'],
            ['c.class', 'r1'],
            ['flush'],
            ['f60'],
        ]))
    it("N-R12: an empty flush over a landing parent's riders (K2 3177)", () =>
        row('K2', [
            ['capture'],
            ['c.resize', 'P'],
            ['flush'],
            ['take', 'P'],
            ['release', 'P', 0],
            ['capture'],
            ['flush'],
        ]))
    // The 10,000-seed re-run after the first fix pass: each row pins a refinement
    it('N-R3: an empty flush keeps a running residual whose own A is unchanged (K2 405)', () =>
        row('K2', [
            ['take', 'P'],
            ['capture'],
            ['c.centred', 'r1'],
            ['flush'],
            ['f60'],
            ['f60'],
            ['capture'],
            ['flush'],
            ['f60'],
            ['f60'],
            ['f60'],
        ]))
    it("N-R6: a held node's own re-layout, then its parent's key change, is taken in (K2 6369)", () =>
        row('K2', [['take', 'r1'], ['c.centred', 'r1'], ['key', 'P'], ['f60']]))
    it("N-R12: a retake re-plans a rider's moving residual with its velocity (K3 4202)", () =>
        row('K3', [
            ['capture'],
            ['c.resize', 'L0p'],
            ['flush'],
            ['f60'],
            ['take', 'L0'],
            ['release', 'L0', 0],
            ['take', 'L0'],
            ['f60'],
        ]))
    it('N-R12: a rider at rest under a painted landing re-plans with its drawn velocity (K2 3177)', () =>
        row('K2', [
            ['capture'],
            ['c.resize', 'P'],
            ['flush'],
            ['f60'],
            ['take', 'P'],
            ['release', 'P', 0],
            ['capture'],
            ['flush'],
        ]))
    it('N-R10: the same handoff after a frame drew the landing at the adopted size (K3 2146)', () =>
        row('K3', [
            ['take', 'L0'],
            ['c.centred', 'L0'],
            ['f60'],
            ['c.resize', 'L0'],
            ['cancel', 'L0'],
            ['f60'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
        ]))
})

/**
 * Every failing seed of the first 40 000, shrunk: no suite had run that far.
 * What was wrong:
 * - a residual took the velocity the solver's spring had at that time, and not
 *   the one it was last drawn with (§5.5);
 * - a landing's residual was planned from the time of the flush, and not of the
 *   frame that is on the screen;
 * - a hold whose box had been measured again was given back at the box before;
 * - a follower that had been held kept the hold's model.
 */
describe('the failing seeds of 40 000, shrunk', () => {
    const SEEDS: readonly (readonly [
        ctx: ContextId,
        seeds: string,
        ops: readonly Op[],
    ])[] = [
        [
            'K1',
            '11968',
            [
                ['hidden'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['take', 'b'],
                ['hidden'],
                ['cancel', 'b'],
            ],
        ],
        [
            'K1',
            '14972',
            [
                ['capture'],
                ['c.move', 'b'],
                ['flush'],
                ['c.bare', 'c'],
                ['take', 'c'],
                ['capture'],
                ['flush'],
                ['cancel', 'c'],
            ],
        ],
        [
            'K1',
            '17500',
            [
                ['capture'],
                ['scale'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['take', 'b'],
                ['release', 'b', 0],
            ],
        ],
        [
            'K1',
            '28552',
            [
                ['key', 'c'],
                ['take', 'c'],
                ['release', 'c', 2],
                ['capture'],
                ['scale'],
                ['flush'],
            ],
        ],
        [
            'K1',
            '28776',
            [
                ['capture'],
                ['scale'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['take', 'b'],
                ['cancel', 'b'],
            ],
        ],
        [
            'K1',
            '31372',
            [
                ['capture'],
                ['scale'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['take', 'a'],
                ['cancel', 'a'],
            ],
        ],
        [
            'K1',
            '32304',
            [
                ['key', 'b'],
                ['take', 'b'],
                ['c.centred', 'b'],
                ['release', 'b', 0],
                ['capture'],
                ['scale'],
                ['flush'],
            ],
        ],
        [
            'K1',
            '39588',
            [
                ['c.bare', 'a'],
                ['c.bare', 'a'],
                ['capture'],
                ['c.move', 'b'],
                ['flush'],
                ['take', 'a'],
                ['release', 'a', 0],
            ],
        ],
        [
            'K2',
            '12981',
            [
                ['take', 'P'],
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['cancel', 'P'],
                ['take', 'P'],
                ['cancel', 'P'],
            ],
        ],
        [
            'K2',
            '14317',
            [
                ['take', 'P'],
                ['c.centred', 'P'],
                ['cancel', 'P'],
                ['f60'],
                ['jank'],
                ['jank'],
                ['capture'],
                ['c.resize', 'r2'],
                ['flush'],
                ['jank'],
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '14717',
            [
                ['take', 'P'],
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['release', 'P', 1],
                ['capture'],
                ['c.resize', 'r1'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '16081',
            [
                ['capture'],
                ['c.class', 'r1'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.move', 'P'],
                ['flush'],
                ['take', 'P'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '17105',
            [
                ['take', 'P'],
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['f60'],
                ['cancel', 'P'],
                ['capture'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '17569',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['take', 'P'],
                ['f60'],
                ['release', 'P', 0],
                ['capture'],
                ['c.resize', 'r2'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '22469, 33681',
            [
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.centred', 'r1'],
                ['flush'],
                ['take', 'P'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '24213',
            [
                ['take', 'P'],
                ['move', 'P'],
                ['f60'],
                ['cancel', 'P'],
                ['jank'],
                ['jank'],
                ['jank'],
                ['capture'],
                ['c.centred', 'r1'],
                ['flush'],
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '24689',
            [
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.move', 'r1'],
                ['flush'],
                ['take', 'P'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '26529',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['take', 'r2'],
                ['release', 'r2', 0],
                ['f60'],
                ['f60'],
                ['f60'],
                ['jank'],
                ['f60'],
                ['f60'],
                ['jank'],
                ['capture'],
                ['c.class', 'r1'],
                ['flush'],
                ['capture'],
                ['c.move', 'r1'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '26949',
            [
                ['capture'],
                ['c.move', 'r1'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.centred', 'P'],
                ['flush'],
                ['take', 'P'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '28517',
            [
                ['capture'],
                ['c.centred', 'r2'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['take', 'P'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '29181',
            [
                ['capture'],
                ['c.move', 'r1'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['take', 'P'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '31353',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['f60'],
                ['f60'],
                ['capture'],
                ['c.move', 'P'],
                ['flush'],
                ['take', 'P'],
                ['release', 'P', 0],
            ],
        ],
        [
            'K2',
            '31801, 38669',
            [
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['c.bare', 'r2'],
                ['take', 'r2'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '34973',
            [
                ['capture'],
                ['c.class', 'r2'],
                ['flush'],
                ['f60'],
                ['f60'],
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['jank'],
                ['capture'],
                ['flush'],
                ['jank'],
                ['f60'],
                ['f60'],
                ['f60'],
                ['capture'],
                ['c.centred', 'r2'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '35437',
            [
                ['take', 'P'],
                ['move', 'P'],
                ['f60'],
                ['cancel', 'P'],
                ['f60'],
                ['f60'],
                ['jank'],
                ['f60'],
                ['f60'],
                ['f60'],
                ['capture'],
                ['c.centred', 'r1'],
                ['flush'],
                ['jank'],
                ['capture'],
                ['c.centred', 'P'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '36217',
            [
                ['capture'],
                ['c.centred', 'P'],
                ['flush'],
                ['take', 'r2'],
                ['key', 'P'],
                ['release', 'r2', 0],
            ],
        ],
        [
            'K2',
            '37385',
            [
                ['capture'],
                ['c.move', 'r1'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.class', 'P'],
                ['flush'],
                ['take', 'P'],
                ['cancel', 'P'],
            ],
        ],
        [
            'K3',
            '10022',
            [
                ['take', 's'],
                ['move', 's'],
                ['f60'],
                ['kill'],
                ['kill'],
                ['take', 's'],
                ['release', 's', 0],
            ],
        ],
        [
            'K3',
            '10610',
            [
                ['take', 's'],
                ['key', 's'],
                ['capture'],
                ['c.centred', 's'],
                ['flush'],
                ['take', 's'],
                ['cancel', 's'],
            ],
        ],
        [
            'K3',
            '11722',
            [
                ['take', 's'],
                ['key', 's'],
                ['capture'],
                ['c.centred', 's'],
                ['flush'],
                ['take', 's'],
                ['release', 's', 0],
            ],
        ],
        [
            'K3',
            '19086',
            [
                ['reduced'],
                ['take', 'L0'],
                ['release', 'L0', 2],
                ['reduced'],
                ['capture'],
                ['handoff', 'L0'],
                ['flush'],
            ],
        ],
        [
            'K3',
            '27382',
            [
                ['f60'],
                ['capture'],
                ['c.centred', 'L0'],
                ['flush'],
                ['capture'],
                ['handoff', 'L0'],
                ['flush'],
                ['jank'],
            ],
        ],
        [
            'K3',
            '28018, 30898',
            [
                ['take', 'L0'],
                ['move', 'L0'],
                ['cancel', 'L0'],
                ['capture'],
                ['handoff', 'L0'],
                ['flush'],
            ],
        ],
        [
            'K3',
            '31554',
            [
                ['capture'],
                ['c.resize', 's'],
                ['flush'],
                ['take', 's'],
                ['f60'],
                ['f60'],
                ['c.resize', 's'],
                ['cancel', 's'],
            ],
        ],
        [
            'K3',
            '33170',
            [
                ['capture'],
                ['c.centred', 's'],
                ['flush'],
                ['take', 's'],
                ['f60'],
                ['cancel', 's'],
                ['take', 's'],
                ['cancel', 's'],
                ['jank'],
            ],
        ],
    ]
    it.each(SEEDS)('%s %s', (ctx, _seeds, ops) => row(ctx, ops))
})

/**
 * What `ANI_SEQUENCE_SEEDS=400000` found, each shrunk. The engine drew all of
 * them right: the oracle did not know where a hold, a landing, a new identity
 * or a page that was hidden had left a node. A row keeps the two agreed.
 */
describe('the failing seeds of 400 000, shrunk', () => {
    const SEEDS: readonly (readonly [
        ctx: ContextId,
        seeds: string,
        ops: readonly Op[],
    ])[] = [
        [
            'K1',
            'shrunk',
            [
                ['capture'],
                ['c.centred', 'b'],
                ['flush'],
                ['f60'],
                ['c.bare', 'c'],
                ['take', 'c'],
                ['capture'],
                ['flush'],
                ['release', 'c', 0],
            ],
        ],
        [
            'K1',
            '1440',
            [
                ['hidden'],
                ['f60'],
                ['capture'],
                ['flush'],
                ['kill'],
                ['f120'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['kill'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['take', 'c'],
                ['hidden'],
                ['capture'],
                ['c.move', 'a'],
                ['flush'],
                ['cancel', 'c'],
                ['f60'],
                ['f60'],
            ],
        ],
        [
            'K1',
            '3036',
            [
                ['f120'],
                ['hidden'],
                ['take', 'b'],
                ['hidden'],
                ['release', 'b', 2],
                ['f60'],
            ],
        ],
        [
            'K1',
            '3148',
            [
                ['hidden'],
                ['take', 'c'],
                ['jank'],
                ['hidden'],
                ['release', 'c', 1],
                ['jank'],
            ],
        ],
        [
            'K1',
            '4456',
            [
                ['f120'],
                ['hidden'],
                ['hidden'],
                ['take', 'b'],
                ['release', 'b', 1],
                ['f60'],
            ],
        ],
        [
            'K1',
            '213384',
            [
                ['take', 'a'],
                ['hidden'],
                ['f60'],
                ['f120'],
                ['take', 'b'],
                ['hidden'],
                ['release', 'b', 1],
                ['jank'],
            ],
        ],
        [
            'K1',
            '242704',
            [
                ['capture'],
                ['scale'],
                ['flush'],
                ['f120'],
                ['capture'],
                ['flush'],
                ['hidden'],
                ['hidden'],
                ['capture'],
                ['scale'],
                ['flush'],
                ['take', 'c'],
                ['release', 'c', 1],
                ['f60'],
            ],
        ],
        [
            'K1',
            '299296',
            [
                ['reduced'],
                ['take', 'c'],
                ['f120'],
                ['hidden'],
                ['hidden'],
                ['reduced'],
                ['release', 'c', 1],
                ['f60'],
            ],
        ],
        [
            'K2',
            'shrunk',
            [
                ['capture'],
                ['c.resize', 's'],
                ['flush'],
                ['f60'],
                ['c.bare', 's'],
                ['take', 's'],
                ['capture'],
                ['flush'],
                ['release', 's', 0],
            ],
        ],
        [
            'K2',
            'shrunk',
            [
                ['capture'],
                ['c.centred', 'P'],
                ['flush'],
                ['key', 'r2'],
                ['capture'],
                ['flush'],
                ['take', 'r2'],
                ['release', 'r2', 0],
            ],
        ],
        [
            'K2',
            'shrunk',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['c.bare', 'r1'],
                ['take', 'r1'],
                ['cancel', 'r1'],
            ],
        ],
        [
            'K2',
            '50785',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['f120'],
                ['jank'],
                ['c.bare', 'r1'],
                ['jank'],
                ['capture'],
                ['flush'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '97693',
            [
                ['capture'],
                ['c.centred', 'P'],
                ['flush'],
                ['key', 'P'],
                ['capture'],
                ['flush'],
                ['take', 'r1'],
                ['release', 'r1', 2],
            ],
        ],
        [
            'K2',
            '111489',
            [
                ['capture'],
                ['c.centred', 'P'],
                ['c.move', 'P'],
                ['flush'],
                ['f60'],
                ['f120'],
                ['capture'],
                ['c.move', 's'],
                ['c.move', 'r1'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.centred', 'r1'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '164617',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['c.bare', 'r1'],
                ['capture'],
                ['flush'],
                ['f120'],
                ['capture'],
                ['c.resize', 'r1'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '171461',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['c.bare', 'r1'],
                ['capture'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.move', 'P'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '219401',
            [
                ['capture'],
                ['c.centred', 'P'],
                ['flush'],
                ['f60'],
                ['capture'],
                ['c.class', 'P'],
                ['c.resize', 'P'],
                ['flush'],
                ['jank'],
            ],
        ],
        [
            'K2',
            '240853',
            [
                ['take', 'r1'],
                ['f60'],
                ['release', 'r1', 2],
                ['f120'],
                ['capture'],
                ['c.resize', 'r1'],
                ['flush'],
                ['jank'],
                ['jank'],
                ['jank'],
                ['f120'],
                ['take', 'r1'],
                ['f60'],
                ['f60'],
            ],
        ],
        [
            'K2',
            '341305',
            [
                ['take', 's'],
                ['release', 's', 2],
                ['jank'],
                ['capture'],
                ['c.centred', 's'],
                ['flush'],
                ['jank'],
                ['f60'],
                ['f60'],
                ['f60'],
                ['f60'],
                ['jank'],
                ['capture'],
                ['c.centred', 's'],
                ['flush'],
                ['f60'],
            ],
        ],
        [
            'K3',
            'shrunk',
            [
                ['f60'],
                ['take', 's'],
                ['c.resize', 's'],
                ['cancel', 's'],
                ['capture'],
                ['flush'],
                ['take', 's'],
                ['release', 's', 0],
            ],
        ],
        [
            'K3',
            '105878',
            [
                ['key', 's'],
                ['take', 's'],
                ['release', 's', 2],
                ['capture'],
                ['handoff', 'L0'],
                ['flush'],
                ['take', 's'],
                ['release', 's', 2],
            ],
        ],
        [
            'K3',
            '136766',
            [
                ['capture'],
                ['c.centred', 'L0p'],
                ['flush'],
                ['take', 'L0'],
                ['release', 'L0', 0],
                ['capture'],
                ['c.resize', 'L0'],
                ['flush'],
                ['jank'],
                ['capture'],
                ['c.centred', 'L0'],
                ['flush'],
            ],
        ],
        [
            'K3',
            '155866',
            [
                ['key', 's'],
                ['take', 's'],
                ['release', 's', 1],
                ['capture'],
                ['exit', 'L0'],
                ['flush'],
                ['take', 's'],
                ['cancel', 's'],
            ],
        ],
        [
            'K3',
            '164874',
            [
                ['key', 's'],
                ['take', 's'],
                ['cancel', 's'],
                ['capture'],
                ['c.resize', 's'],
                ['flush'],
                ['take', 's'],
                ['release', 's', 0],
            ],
        ],
        [
            'K3',
            '217330',
            [
                ['capture'],
                ['c.resize', 'L0p'],
                ['flush'],
                ['take', 'L0'],
                ['f60'],
                ['move', 'L0'],
                ['capture'],
                ['flush'],
                ['cancel', 'L0'],
                ['capture'],
                ['handoff', 'L0'],
                ['flush'],
                ['f60'],
            ],
        ],
        [
            'K3',
            '270470',
            [
                ['take', 'L0'],
                ['capture'],
                ['c.centred', 'L0p'],
                ['flush'],
                ['cancel', 'L0'],
                ['jank'],
            ],
        ],
        [
            'K3',
            '273078',
            [
                ['take', 'L0'],
                ['f60'],
                ['c.centred', 'L0'],
                ['capture'],
                ['flush'],
                ['release', 'L0', 2],
                ['capture'],
                ['handoff', 'L0'],
                ['flush'],
                ['f60'],
            ],
        ],
        [
            'K3',
            '275022',
            [
                ['jank'],
                ['take', 's'],
                ['c.resize', 's'],
                ['capture'],
                ['flush'],
                ['release', 's', 1],
                ['take', 's'],
                ['release', 's', 1],
                ['f60'],
            ],
        ],
        [
            'K3',
            '396354',
            [
                ['take', 'L0'],
                ['f60'],
                ['move', 'L0'],
                ['capture'],
                ['flush'],
                ['release', 'L0', 1],
                ['take', 'L0'],
                ['release', 'L0', 2],
                ['f60'],
            ],
        ],
        [
            'K2',
            '439825',
            [
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['c.bare', 'r1'],
                ['jank'],
                ['capture'],
                ['flush'],
                ['c.bare', 'r1'],
                ['capture'],
                ['c.resize', 'r1'],
                ['flush'],
            ],
        ],
        [
            'K3',
            '559326',
            [
                ['take', 's'],
                ['f60'],
                ['release', 's', 2],
                ['key', 's'],
                ['take', 's'],
                ['c.centred', 's'],
                ['cancel', 's'],
                ['jank'],
            ],
        ],
        [
            'K3',
            '592306',
            [
                ['take', 'L0'],
                ['release', 'L0', 2],
                ['reduced'],
                ['capture'],
                ['flush'],
                ['reduced'],
                ['capture'],
                ['handoff', 'L0'],
                ['flush'],
            ],
        ],
        [
            'K3',
            '559326, with no frame before',
            [['take', 's'], ['c.centred', 's'], ['cancel', 's'], ['jank']],
        ],
        [
            'K1',
            '631256',
            [
                ['reduced'],
                ['take', 'c'],
                ['reduced'],
                ['release', 'c', 2],
                ['jank'],
                ['hidden'],
                ['jank'],
            ],
        ],
        [
            'K1',
            '662932',
            [
                ['capture'],
                ['c.move', 'b'],
                ['flush'],
                ['hidden'],
                ['key', 'b'],
                ['capture'],
                ['c.centred', 'c'],
                ['flush'],
                ['take', 'b'],
                ['hidden'],
                ['cancel', 'b'],
            ],
        ],
        [
            'K1',
            '757388',
            [
                ['capture'],
                ['c.resize', 'c'],
                ['flush'],
                ['f120'],
                ['take', 'c'],
                ['hidden'],
                ['hidden'],
                ['release', 'c', 1],
            ],
        ],
        [
            'K2',
            '607433',
            [
                ['capture'],
                ['c.resize', 'r1'],
                ['flush'],
                ['jank'],
                ['jank'],
                ['jank'],
                ['capture'],
                ['flush'],
                ['f60'],
                ['f60'],
                ['take', 'r1'],
                ['jank'],
            ],
        ],
        [
            'K2',
            '663193',
            [
                ['take', 'r1'],
                ['move', 'r1'],
                ['capture'],
                ['c.resize', 'P'],
                ['flush'],
                ['cancel', 'r1'],
                ['take', 'r1'],
                ['f120'],
                ['f60'],
            ],
        ],
        [
            'K3',
            '690978',
            [
                ['capture'],
                ['c.resize', 'L0'],
                ['flush'],
                ['take', 'L0'],
                ['cancel', 'L0'],
                ['f60'],
                ['capture'],
                ['c.centred', 'L0'],
                ['flush'],
            ],
        ],
        [
            'K2',
            '842181',
            [
                ['take', 'P'],
                ['capture'],
                ['c.centred', 'r1'],
                ['flush'],
                ['cancel', 'P'],
                ['f60'],
                ['take', 'P'],
                ['release', 'P', 2],
                ['jank'],
            ],
        ],
    ]
    it.each(SEEDS)('%s %s', (ctx, _seeds, ops) => row(ctx, ops))
})

describe('a held size', () => {
    it('stays home where the author resized it with no capture (K2 8006569)', () =>
        row('K2', [
            ['capture'],
            ['c.move', 'r1'],
            ['flush'],
            ['f60'],
            ['c.bare', 'r1'],
            ['f60'],
            ['take', 'r1'],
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
                    p !== '@freestylejs/ani-core/adapter' &&
                    p !== './types'
            )
        ).toEqual([])
    })
})
