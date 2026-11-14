You are the CHIEF JUSTICE: the independent, top-level judge of checkpoint CP1 of the "Ani production grade"
program. Ani is an MIT open-source animation engine (`@freestylejs/ani-core`, `ani-layout`, `ani-react`) meant to be
a core library used worldwide. You judge; you do not implement. Do not modify, create or delete any tracked file in
this worktree. Write nothing to disk. Your final message IS the tribunal report (it is saved verbatim by the caller).

## Prerequisites (read before judging)
1. The program's purpose, from its strategy authority: `.trace/ani_production_grade/strategy/final.md` first, then
   `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` in the same folder. Understand why the library exists
   (measured-truth layout animation, explicit RAF/WAAPI engines, one authority per contract) and what P1 is for in that
   purpose (the time origin is one rule across engines and adapters; ownership is stable under React's lifecycle; the
   engine's development checks replace the adapter-specific ones; drive holds report how they ended; the follower and
   the layout spring agree; "one instant" is one rule in core).
2. The judging method: read `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md` and follow it
   (judicial stance, authority discovery, judgment matrix, severity S0–S3, defect disposition, report shape).
   "DO NOT OVER_JUDGE": be neutral. Missing evidence is not PASS; a stylistic preference is not a defect.

## Authority set for CP1
- `.trace/ani_production_grade/00_plan.md` (program plan, §4 execution protocol, phase table).
- `.trace/ani_production_grade/01_decisions.md` (G1–G4, O1–O8, D1–D9, D3′, P-RUNS, Q-A–Q-H, supersessions, open items
  incl. REL-1; these rulings bind the docs and code).
- `.trace/ani_production_grade/p1_plan.md`: tasks 1.A–1.H with acceptance, the section "CP0 folds" (J-001–J-008) and
  the section "Checkpoint CP1 — gate" (completion inventory and gates). This is the primary authority.
- `.trace/ani_production_grade/cp0_trial_result.md`: the CP0 tribunal (TRIBUNAL FAIL). Its rows J-001–J-008 carry
  "Robust correction mandate" and "Re-judgment evidence" columns and "Re-Judgment Entry Criteria". CP1 must re-judge
  every one of them against those criteria; CP0's own inventory is in scope only through those rows.
- `.trace/ani_production_grade/02_doc_drift.md` (drift matrix and the §9 gap register; P1-owned rows must be satisfied
  or carried with a reason).
- Program authority order (G2): `packages/layout/ARCHITECTURE.md` > `NATIVE_QUALITY.md` > READMEs / API.md / docs >
  comments.

## Execution evidence
- Commits: this worktree is detached at the CP1 commit 561e2ba. The P1 work is the merge 7ef3e34 of
  `feat/ani-pg-p1a` (its first parent is ab673c2); list it with `git log --oneline ab673c2..7ef3e34^2` and inspect
  diffs with `git show` / `git diff ab673c2 7ef3e34`. ab673c2 and 561e2ba commit program records under `.trace/`.
- The director's self-judgment `.trace/ani_production_grade/cp1_judgment.md`, including its "CP0 fix proof report",
  deviations DV-1..DV-4 and "Pre-freeze findings". It is EVIDENCE, not truth: re-check every row it claims.
- The documentation re-check `.trace/ani_production_grade/cp1_drift_recheck.md` (a helper's; evidence, not truth).
- Logs in `.trace/ani_production_grade/`: `cp1_gate_*.log` (typecheck, vitest, property500, selftests, static,
  browser_chromium, browser_webkit), `p1*_failing_first.log`, `p1h_property_500.log`, `cp0_fix_J007_d8.log`,
  `cp0_fix_J007_mail.log`, `p1a_pre_cp1_*.log` (an earlier full run whose failures the judgment explains).
- Files `p2_plan.md`, `p2a_design.md` and `briefs/h_*_p2*` describe the NEXT phase; they are not in CP1's scope.
- REL-1 (the release versions changesets compute) is recorded as an owner decision for task 5.C; judge whether
  recording it rather than deciding it is permitted by the authority set, not which option is right.

## Environment facts for independent re-checks
- Dists are built in this worktree; `node_modules` is linked. Vitest: `npx vitest run` from the repo root (config
  `vitest.config.ts`; property tiers print their seeds; `ANI_PROPERTY_RUNS=500` sets the nightly tier). Targeted runs
  are fine, e.g. `npx vitest run packages/layout/src/__tests__/drive.test.ts`.
- Typecheck per package: `npx tsc --noEmit -p packages/<pkg>` and `tests/browser`. The web package needs
  `cd packages/web && npx fumadocs-mdx && npx next typegen` first and uses its own TypeScript (J-008).
- Bench self-tests: `pnpm test:bench-layout`, `pnpm test:bench`.
- Real-browser suites (Playwright) may not launch inside your sandbox. If they cannot, say so in the re-check table
  and judge from the committed browser logs and the test source that produced them.
- Machine load is high; wall-clock timing is advisory only (G4). Do not judge a row by wall time.

## What to produce (final message, English, Markdown)
Use the report shape in the skill ("Tribunal Report: CP1"): Verdict; Authority Coverage; a full Judgment Matrix (one
row per acceptance item of 1.A–1.H, per CP0 fold J-001–J-008 judged against cp0_trial_result.md's re-judgment
criteria, and per CP1 gate; every row has a result and the evidence you inspected); Defects with severity; Defect
Disposition; Independent Re-checks (commands you actually ran and their results); Remediation Order and Fix Proof
Report Requirements for any FAIL/BLOCK row, written as a FIX guide the implementer can execute; Re-Judgment Entry
Criteria; Final Ruling. Cite file:line and commit hashes.
