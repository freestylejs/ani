# Brief H-high · P1 task 1.F (lab warning-free gate), the W_ORIGIN flake, CP0 fold J-007 (Mail)

Read again: briefs/00_common.md → p1_plan.md §1.F and "CP0 folds" → cp0_trial_result.md (J-007) →
01_decisions.md D7, D8 → ARCHITECTURE §10 (WAAPI start rule, edited on the P1 line).

## Why
CP1 requires every P0 known failure gone, the bed gate and the FP corpus green in Chromium and WebKit with
zero warnings under StrictMode, and no wall-clock read in a deterministic tier. The CP0 tribunal could not
inspect the Mail cascade mutation's command and output (J-007, S2), so it must be re-run with proof.

## Worktree
`/Users/june/Documents/project/freestylejs/ani-wt/p1f` (branch feat/ani-pg-p1f at 8c3260a = the integrated P1
line: P1.A, 1.B, 1.C, 1.D, 1.E, 1.G merged). Dists built, node_modules linked; unsandboxed shell. Your 1.C
work is merged; thank you, and the `layout_meas` true-positive treatment is confirmed.

## Tasks
1. **Island bed on the injected clock (carried from CP0).** `ios_dynamic_island` reads `Date.now`; read the
   bed's clock (`clock.now()` of the injected/manual clock, the default clock otherwise) so the bed is
   deterministic. Then delete the `vi.spyOn(Date, 'now')` pin in `dynamic_island.test.tsx` (830900a) and
   keep the assertion unchanged: it must pass on the manual clock alone. Grep the other beds under
   `packages/web/src/components/ios/` for `Date.now` / `performance.now` reads that drive what a test asserts,
   and report each (fix only the ones a deterministic test depends on).
2. **Lab warning-free gate (1.F).** Confirm there is no `knownFailure` entry left in `ios_beds.ts` and
   `fp_corpus.ts`. Confirm the beds run under StrictMode in the gate (read `ios_beds.ts`); if they do not, make
   the gate render them in StrictMode. Run `ios_beds:*` and `fp_corpus:*` in Chromium and WebKit; every row
   logs nothing except asserted true positives.
3. **`waapi:W_ORIGIN` flake (you saw it fail once).** Reproduce: 20 runs per engine
   (`--case 'waapi:W_ORIGIN'`), record the failures with their numbers. Diagnose the cause: test-side (how
   the case reads `timestamp`, `before`/`after`, or `currentTime` after `play()`), or engine-side
   (`realize/waapi.ts` first-frame start). If it is test-side, fix the case so it judges D8 exactly and
   deterministically and show 20/20 per engine. If it is engine-side, do NOT edit the engine: report the
   evidence and your proposed fix to the director.
4. **CP0 J-007, Mail mutation proof.** Re-run the 0.E-2 Mail cascade mutation on this line: the exact
   mutation, the exact command, the failing output, the restore, then `shasum` and `git diff --stat` showing
   the file restored, and the passing re-run. Write all of it to
   `/Users/june/Documents/project/freestylejs/ani/.trace/ani_production_grade/cp0_fix_J007_mail.log`.

## Acceptance
- Island: the deterministic test passes without the `Date.now` pin; failing-first: with the pin removed and
  the bed still reading `Date.now`, show the failure under a skewed wall clock (or explain why it cannot
  fail, with evidence).
- `ios_beds:*` and `fp_corpus:*`: Chromium and WebKit green, no known failures, warnings only where a row
  asserts a true positive.
- W_ORIGIN: diagnosis with evidence; 20/20 per engine if fixed.
- J-007 Mail log complete as above.
- Targeted vitest for web ios; `tsc` for web (`cd packages/web && npx tsc --noEmit --skipLibCheck` after
  `npx fumadocs-mdx && npx next typegen`) and `tests/browser`; biome on changed files.

Rules: no git, no sub-agents, port 3311 is not yours, only this worktree. Report per 00_common.
