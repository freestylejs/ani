# Brief H-mid · P0 residuals before the CP0 freeze (main tree)

Read again: briefs/00_common.md. All edits go in the main tree. CP0 is frozen after you report, so keep every
change small and exactly scoped.

## 1. Seed 10771392: oracle defect (test-only fix)
- In `packages/core/src/__tests__/property/engine_agreement.test.ts`, replace the chord-based left- and
  right-limit bound for a bezier driver whose end tangent is vertical with the analytic bound from your
  diagnosis, plus a stated margin:
  - left limit: `p3.x == 1`;
  - right limit: `p2.x == 0`.
  Keep the existing bound for every other driver. Name the formula in a comment with its derivation in
  one line.
- Prove it: seed 10771392 passes at `ANI_PROPERTY_RUNS=500`. The default (100) still passes.
- Failing first: the bezier-end row in your seeds test must fail against the old bound and pass against
  the new one. Make it import the bound (export it from a small helper module if needed) instead of
  replicating it inline.

## 2. Seed 10764540: engine defect (park the regression tests)
- Move the 10764540 tests (the folded loop and the written-out loop) out of `packages/core` into
  `.trace/ani_production_grade/p2_inbox/engine_agreement_tie_order.test.ts`, unchanged. The director lands
  them with the P2 fix (task 2.F, "one instant": tie tolerance and a shared iteration-start formula).
  CP0 must stay green.
- Keep `engine_agreement_seeds.test.ts` in core with only the passing rows: the RAF-continuity row and the
  fixed oracle row from part 1.
- The nightly job stays red on 10764540 until 2.F. Say so in your report; do not mask it.

## 3. Gap-register doc rows (director-owned; delegated to you now)
- **D34** in `CONTRIBUTING.md`:
  - add `layout` and `codemod` to the structure list;
  - add a short "CI parity" section: `pnpm test:ci` is the gate, plus `pnpm test:browser` in Chromium and
    WebKit (outside sandboxes), Node 24, local biome via `node_modules/.bin/biome`.
  - Read package.json and test.yml for the exact commands; do not invent any.
- **D39**: the `.github/workflows/test.yml:34` comment lists the real `test:ci` chain (package.json:23).
- **Core API.md physics table**: add `SpringConstants` to the types row ("`Spring`, `SpringOptions`,
  `SettleTolerance`, `SpringConstants` | Types").

## Verify
- `npx vitest run --testTimeout=90000 packages/core/src/__tests__/property` (default runs);
- the same with `ANI_PROPERTY_RUNS=500`: only 10764540 may fail, and only in the parked file, which is not
  in the run;
- biome on the changed files.

Report per 00_common, short.
