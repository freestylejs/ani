You are the CHIEF JUSTICE: the independent, top-level judge of checkpoint CP4 of the "Ani production grade"
program. Ani is an MIT open-source animation engine (`@freestylejs/ani-core`, `ani-layout`, `ani-react`, the new
`ani-gesture`, bindings for vue/solid/svelte, a codemod) meant to be a core library used worldwide. You judge; you do
not implement. Do not modify, create or delete any tracked file in this worktree. Write nothing to disk outside your
sandbox's temp directory. Your final message IS the tribunal report (it is saved verbatim by the caller).

## Prerequisites (read before judging)
1. The program's purpose, from its strategy authority: `.trace/ani_production_grade/strategy/final.md` first, then
   `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` in the same folder. Understand why the library exists
   (measured-truth layout animation, explicit RAF/WAAPI engines, one authority per contract) and what P4 is for in
   that purpose: direct manipulation becomes an installable product with a fixed velocity contract (R7: gesture is
   not inside layout or core), the layout engine's remaining ergonomic traps are documented or warned about, and every
   native-quality claim is backed by its proper evidence tier: production proxies where a proxy is evidence, an
   explicit BLOCK record where only a device is (p4_plan "Phase goal").
2. The judging method: read `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md` and follow it
   (judicial stance, authority discovery, judgment matrix, severity S0–S3, defect disposition, report shape).
   "DO NOT OVER_JUDGE": be neutral. Missing evidence is not PASS; a stylistic preference is not a defect.

## Authority set for CP4
- `.trace/ani_production_grade/00_plan.md` (program plan, execution protocol, helper rules, phase table).
- `.trace/ani_production_grade/01_decisions.md` (G1–G4, O1–O8, D1–D10, Q-A–Q-H; the P4 rulings: "4.A rulings",
  "CP2-J-001 velocity ruling", "4.B A3 ruling", "4.C rulings", "4.D rulings", "Gesture responsibility", and the
  CP3-fold rulings "CP3-J-001 fold design", "CP3-J-004 fold design", "3.B-4 counting"; these bind docs and code). The 5.B drift rulings
  P5B-01/02/03 were folded into this line and are in scope; other P5 entries are not.
- `.trace/ani_production_grade/p4_plan.md`: tasks 4.A–4.D with acceptance and "Checkpoint CP4 — gate" (inventory
  and gates). This is the primary authority.
- `.trace/ani_production_grade/cp3_trial_result.md`: the CP3 tribunal (TRIBUNAL FAIL; J-001 S1, J-002 S2, J-003 S2,
  J-004 S1). CP4 must re-judge every row against its "Defect Disposition" re-judgment evidence and the report's
  "Re-Judgment Entry Criteria". The fixer's proof report is `.trace/ani_production_grade/cp3_fold_proof.md`.
- Program authority order (G2): `packages/layout/ARCHITECTURE.md` > `NATIVE_QUALITY.md` > READMEs / API.md / docs >
  comments. `packages/layout/spec/rows.json` / `findings.json` are checked against ARCHITECTURE by
  `scripts/spec_check.ts`.

## Execution evidence
- Commits: this worktree is detached at ac1b6c5, the CP4 trace-records commit on top of the CP4 commit 80e2bb4 (the
  merge of `feat/ani-pg-cp4` onto the CP3 line; CP3 commit 2099786, its records 61e6800). List the CP4 line with
  `git log --oneline 61e6800..80e2bb4^2` and inspect with `git show` / `git diff 2099786 80e2bb4`. The line: merges of
  p4b (4.B) and p4d (4.A, 4.C, 4.D), aeb0532 (F-09 spec mapping), 4770989 (proxy report bed count, DV-16),
  02df68a / a465849 (gesture responsibility docs, DV-17), 8ac9e3b (merge of the p3 fold DV-18: injected A/B trees
  carry their package.json), 7e59506 (CP3-J-001 fold), ff94dae (CP3-J-004 fold), 3e6685f (ARCHITECTURE §9.5 +
  rows.json for the soak end points).
- The director's self-judgment `.trace/ani_production_grade/cp4_judgment.md` (matrix, CP3 fold table, gate table,
  DV-15..DV-17, OBS-2/OBS-3). It is EVIDENCE, not truth: re-check every row it claims.
- Logs in `.trace/ani_production_grade/`: `cp4_gate_*.log` at the line head 3e6685f (build, spec, vitest with
  coverage floors, react18, property500, sequence, typecheck, typecheck_full, biome, node_tests, node_bench, tree,
  browser_chromium, browser_webkit, prod_tier0_*, prod_qualification_*); `cp4_r1/` holds the first run at
  8b96132/a465849 incl. the proxies report `cp4_r1/cp4_gate_proxies.log` and `cp4_proxies/`. P4 task logs: `p4a_*`
  (mutants, beds, gesture browser cases), `p4b_*`, `p4c_*` (proxy report), `p4d_*`. CP3 fold logs: `cp3_fix_*`,
  `p3f_terminal_mutants.{log,py}`. Mutants are hand-written patches restored by shasum.
- Out of CP4's scope: `p5_plan.md`, `p5*` files and branch `feat/ani-pg-p5` (P5 work done during CP4's wait; judged
  at the final checkpoint). REL-1 (release versions) stays an owner decision for task 5.C. Device qualification is
  O8 BLOCK (recorded, not faked). CP3-J-003 (Firefox) is BLOCK by environment: Playwright Firefox cannot launch on
  this host (`cp3_fix_J003_firefox_probe.log`); its venue is the nightly job after an owner push.

## Environment facts for independent re-checks
- Dists are built in this worktree; `node_modules` is linked. Vitest: `npx vitest run` from the repo root
  (`--coverage` applies the floors in `vitest.config.ts`); targeted runs are fine. React 18.3: `pnpm test:react18`.
- Node tests: `node --test bench/perf/*.test.ts bench/size/*.test.ts tests/release/*.test.ts` (some need built
  dists; the packed-artifact test packs into a temp dir and may need network-free pnpm, report if it cannot run).
- Spec check: `node scripts/spec_check.ts` (exit 0) and `node --test scripts/spec_check.test.ts`.
- Typecheck per package: `npx tsc --noEmit -p packages/<pkg>` (core, layout, gesture, react), `tests/browser`,
  `bench/layout`.
- Real-browser suites (Playwright) may not launch inside your sandbox. If they cannot, say so in the re-check table
  and judge from the committed logs and the source that produced them.
- Machine load is high; wall-clock timing is advisory only (G4). Do not judge a row by wall time.

## What to produce (final message, English, Markdown)
Use the report shape in the skill ("Tribunal Report: CP4"): Verdict; Authority Coverage; a full Judgment Matrix (one
row per acceptance item of 4.A–4.D, per CP3 fold judged against cp3_trial_result.md's re-judgment evidence, and per
CP4 gate; every row has a result and the evidence you inspected); Defects with severity; Defect Disposition;
Independent Re-checks (commands you actually ran and their results); Remediation Order and Fix Proof Report
Requirements for any FAIL/BLOCK row, written as a FIX guide the implementer can execute; Re-Judgment Entry
Criteria; Final Ruling. Cite file:line and commit hashes.
