# P2 — Correctness program (Phase Based Plans; opened 2026-11-14, before the CP1 freeze, design-only until then)

**Phase goal.** Every bug class the test beds found by hand is reproducible by generation: a model of a
participant's states and an op alphabet with hold ops drive seeded sequences whose invariants fail on each
reverted evaluation fix (L1–L8). The React adapter's lifecycle is one explicit phase machine proven over
ordering permutations. Every normative sentence of the engine spec maps to a row, an oracle and a mutation. The
derived quantities L1/L3 copied are single-sourced, and the S4 held re-layout residual is exact or a named bound.

**Boundary.** Allowed: `packages/layout/src/**` (2.D, 2.E), `packages/react/src/layout/**` (2.B),
`packages/layout/src/__tests__/**`, `tests/browser/**`, `scripts/**` (2.C check), `packages/layout/ARCHITECTURE.md`
(§7.3, §11.3, §5.10, §12), `.trace/**`. Blocked: core semantics (no core change is planned in P2), public API
changes except the ones named here (none planned), anything listed blocked in 00_plan.
**Non-goals.** New engine features; Vue/Solid/Svelte lifecycle work (they have no capture/flush coupling, logic W3).
**Rollback point.** The CP1 commit.

## 2.A Model-based sequence testing with hold ops (owner: H-high; design review: director) — logic W1, §11.3
**Requirement.**
- A participant model (product state: registration, motion, hold, presence, identity, ancestry; logic W1) and an
  op alphabet on the manual clock (commit kinds, capture, flush, frame(dt) at 60/120 Hz and one 120 ms frame,
  take, move, release(v), cancel, presence enter/exit, mount/unmount a `layoutId` node, StrictMode replay,
  scroll presented/unpresented, ancestor scale, reduced-motion toggle, kill switch, dispose).
- Generation: all-pairs over the alphabet in about six contexts (jsdom, logic invariants) plus seeded sequences
  of length 8–30 with delta-debugging shrink; a failing seed prints a minimized, copy-pasteable regression row.
  The same generator runs in Chromium and WebKit for the geometry invariants (jsdom never certifies geometry).
- Invariants I1–I9 (logic W1), with an independent piecewise oracle that re-plans at each op from painted boxes
  and finite-difference velocities only (no solver internals).
- Budget: `ANI_SEQUENCE_SEEDS` (PR 200, nightly 10 000), the P-RUNS model.
**Acceptance.**
1. Mutation gate: each of the eight evaluation-fix hunks L1–L8 (0.B commits 92eb0a4..a7427c9), reverted one at a
   time, makes at least one generated property fail; a table maps each mutant to its killing invariant and seed.
2. I7 (zero warnings and diagnostics for contract-obeying sequences) holds over the PR budget in jsdom and the
   browser tier; the nightly budget runs in CI's nightly job.
3. §11.3 lists the op alphabet and the pair matrix exactly as implemented.

## 2.B Adapter phase machine and ordering permutations (owner: director for the machine; H-mid for the harness) — logic W3
**Requirement.**
- `packages/react/src/layout/context.ts`: the scope's lifecycle flags become one phase enum
  `{ idle, mount-pending (capture owed), flush-queued, flushing }` with one rule enforced where runs are queued:
  "a flush is never queued without the capture it owes". No behaviour change for orderings that pass today.
- A permutation harness mounts {AnimatePresence P, participant X, participant Y, Portal(X'), Suspense(Z), nested
  AnimatePresence P2} in all sibling orders × StrictMode on/off × initial mount / later reveal, on the React versions
  the repo tests (18.3 and 19), asserting I4, I5, I7 and "capture count == flush count".
- The eight named risks of logic W3 each become a named case.
**Acceptance.** Permutation matrix green; each named risk a case that fails on a seeded mutant of the phase rule;
§7.3 documents the ordering contract.

## 2.C Spec consistency audit (owner: H-mid) — logic W6
**Requirement.** Every normative sentence (must / starts / first / exactly / never) of ARCHITECTURE §4–§10 gets a
rule id; `packages/layout/spec/rows.json` maps rule id → test row(s) → oracle → mutation (if any). A script run by
`pnpm check` fails when a rule id has no row. Contradictions, missing implementations and tolerances looser than
the spec are listed as findings with owners.
**Acceptance.** Table and script land; the check fails on a deleted mapping (negative control); every finding has
an owning task or a dated ruling.

## 2.D Single-source derived quantities (owner: director) — logic W7
**Requirement.** One `drawnVelocity(p)` (residual + ḣ, or the own track) used by plan, handoff and take; one
`adoptPresented(hold, rect)` used by the held read, take and the re-layout branches (L1 added a third copy).
Extracted as cohesive collaborators; no new god-function in scope.ts.
**Acceptance.** I2 and I8 (2.A) green; a mutant of either function fails them; scope.ts loses the duplicate code
(diff shows the copies deleted).

## 2.E S4 held re-layout exactness spike (owner: director) — O7, logic W5
**Requirement.** Spike: a parent-relative rect read for the held re-layout path, proven exact (≤ 0.01 px at
DPR 1/2/3, fractional parents, ancestors the engine owns). If proven, it replaces the two integer offset reads
(update `stats.layoutOffsets` semantics and §7.2 accordingly); otherwise `HOLD_OFFSET_QUANTUM` becomes a named
code constant cited by §5.10/§12 and L-DRIVE-GESTURE.
**Acceptance.** The spike's browser evidence at DPR 1/2/3 (C+W) and the decision recorded (O7 closed); the chosen
path implemented with I8 green.

## CP1 folds (CP1 tribunal: TRIBUNAL FAIL, `cp1_trial_result.md`; re-judged at CP2)
| Row | Sev | Task (owner) | Correction (tribunal mandate) | Re-judgment evidence |
|---|---|---|---|---|
| CP1-J-001 | S1 | 1.C fold (director) | `dev/uncaptured.ts`: a held-only mutation batch is discarded before the held participant is marked `wasHeld`, so after the hold ends a paint-only change warns `ANI_DEV_LAYOUT_UNCAPTURED` falsely. Record held history (participant and the descendants a held ancestor excludes) independently of whether other mutations need evaluation; no threshold, production-count or opt-out change. | failing-first held-only jsdom regression (baseline → hold → resize → delivery → end hold → paint-only: zero warnings; then a genuine uncaptured change: exactly one), the descendant variant, and the matching `fp_corpus` browser case green in C+W |
| CP1-J-002 | S2 | 1.A-3 fold (director) | The 1.A-3 bound (first frame after a velocity release advances `v·dt` ± 0.1 px at 60/120 Hz) was certified with a nonlinear spring scene. Add a velocity-matched linear timing scene where `v·dt` is exact; keep the spring and cross-engine rows. | the scene and its derivation, exact 60/120 Hz results within 0.1 px, a zero-first-delta mutant failing it, cp1_judgment row 1.A-3 corrected |

## Checkpoint CP2 — gate
**Inventory:** 2.A–2.E plus the CP1 folds CP1-J-001 and CP1-J-002 (re-judged against `cp1_trial_result.md`'s entry criteria).
**Gates:** every acceptance item with evidence; the mutation gate table (8/8 killed); vitest, the 500-run property
tier, the PR sequence budget, both browser suites; typecheck (`pnpm ts:typecheck`) and changed-file biome clean;
docs (§5.10, §7.3, §11.3, §12) match; cp2_judgment.md; atomic commits.
