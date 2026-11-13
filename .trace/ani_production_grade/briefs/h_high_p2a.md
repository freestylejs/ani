# Brief H-high · P2 task 2.A Model-based sequence testing with hold ops

Read again: briefs/00_common.md → strategy/final.md Phase 2 → strategy/logic.md W1 (the model, the op alphabet,
I1–I9, oracle independence, the mutation gate) and W3 → p2_plan.md §2.A (acceptance = definition of done) →
ARCHITECTURE §11.3 → the existing seeded fuzz (`tests/browser/cases/layout_ops.ts`, FUZZ/MUTATION), the jsdom
rect model (`packages/layout/src/__tests__/rect_model.ts`) and the independent oracle (`__tests__/oracle.ts`).

## Why
P0–P1 fixed L1–L8 one hand-written row at a time. A core library for worldwide use must find the next interaction
bug by generation: every L-fix below must be "would have been caught" by a generated property.

## Phase A: design only (now; CP1 is being frozen)
Read only; write only `.trace/ani_production_grade/p2a_design.md` (≤ 3 pages):
1. **Model.** The participant state product (registration, motion, hold, presence, identity, ancestry) as code:
   classes and interfaces, where it lives (a test-only module), how the reference model advances per op.
2. **Op alphabet → harness calls.** Each op as a concrete call on the scope/React tree in jsdom and in the
   browser harness; which ops are jsdom-only (logic) and which need the browser (geometry).
3. **Generation.** All-pairs construction (contexts, pair count, runtime estimate), seeded sequences, the
   delta-debugging shrinker, the regression-row printer, the `ANI_SEQUENCE_SEEDS` budget (PR 200, nightly 10 000).
4. **Invariants I1–I9.** Exact predicate, where it is checked (every frame / at idle), tolerance, and the oracle it
   uses; how I2 reads velocity without solver internals.
5. **Mutation gate.** For each hunk of L1–L8 (0.B commits 92eb0a4..a7427c9: list the hunks), the generated pair or
   sequence expected to kill it and the invariant; how the gate runs the mutants (reuse `cp0_revert_runs.py`'s
   approach) and records the table.
6. **Risks.** Runtime budget in CI, flakiness sources (none allowed in the deterministic tier), jsdom limits.

## Phase B: implementation (after the director sends the branch)
Implement per your design note and p2_plan §2.A in the worktree the director names; report per 00_common with the
mutation gate table and failing-first evidence. Rules: no sub-agents, no git, port 3311 is not yours.
