# Brief H-mid · P1.A sub-task: bench oracle and scoring under R1 (D7)

Read again: briefs/00_common.md → 01_decisions.md D7 (the first-update rule) → the main tree's
`packages/layout/ARCHITECTURE.md` §4.5 and §5.10 release clause, and `bench/layout/README.md` G2 (H-high
revised both to D7; they are the authority) → p1_plan.md §1.A acceptance 5.

## The rule (D7, as implemented in the P1 worktree)
- **A track from rest:** time origin = the flush. Its first frame advances by the time since the flush,
  at most one ordinary frame. On a manual clock with the flush at a frame instant, frame k after the
  flush (k ≥ 1) shows elapsed k·step (not (k−1)·step).
- **A track planned for a node moving at the flush, and the release of a drawn hold** (a frame drew it,
  or it was taken from a node presented moving): these continue the last painted frame. The first frame
  advances one step from the presented box.
- **The release of a hold no frame has drawn:** from rest at the release instant.
- **Fades, size continuations and release origins** take their pair's origin.

## Task
Work in the worktree `/Users/june/Documents/project/freestylejs/ani-wt/p1` (branch feat/ani-pg-p1; the
engine there already implements D7). Use the unsandboxed shell. Edit ONLY `bench/layout/**` code and tests.
The director is committing other paths in that worktree, so do not touch anything outside `bench/`.

1. **`bench/layout/scoring.ts`.**
   - Every place that encodes "first frame shows elapsed 0 / dt = 0": the segment-state start frame in
     `buildExpected` (from rest versus moving), `valueAt`/`activeAt` callers, and the F8 release
     continuity, which today compares the release frame's next frame against `releaseBox`.
   - Under D7 the first release frame is the release track one step on from `releaseBox`, so G2's release
     row compares against that oracle value, not the box itself. Derive it with the bench's own
     independent oracle (`oracle.ts`): never import the engine.
   - Update the detail strings ("release dt = 0" …).
2. **Scenes in `bench/layout/page/scenes/`.** These encode the old first frame in their choreography or
   comments:
   - `s_card.ts:~938` (`elapsed - 0.016`);
   - `s_island.ts:~568` (`now - expandStart - STEP`);
   - `s_reorder.ts:~466` (comment).

   Grep for any others (`dt = 0`, `- STEP`, `- 0.016`, `first clock frame`).
3. **The unit tests of the scoring (`scoring.test.ts`, `oracle.test.ts`, …).** Update only the
   assertions that encode the old rule, derived from D7, and keep every negative control. Include a G2
   negative control showing that a release that stalls one frame (dt = 0) now FAILS G2.
4. **Verify.**
   - `npx vitest run bench/layout` (that is `test:bench-layout`).
   - A real deterministic bench run of the scenes that exercise G2 and releases (`s-reorder`, `s-sheet`,
     `s-card`, `s-island`, `s-bulk`), in Chromium and WebKit. Read `bench/layout/README.md` and `run.ts`
     for the exact command and its scene filter, and report the G1–G13 lines.

## Also (small)
Add rows for seeds 10764547 and 10771612 to `.trace/ani_production_grade/p2_inbox/engine_agreement_tie_order.test.ts`,
with minimized trees where you can do that in under 20 minutes. Otherwise add the raw generated trees.

Report per 00_common.
