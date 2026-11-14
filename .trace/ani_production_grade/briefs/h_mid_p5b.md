# Brief H-mid · P5 task 5.B Documentation drift re-run (analysis stage)

Read again: briefs/00_common.md → strategy/final.md (purpose; R1–R8) → 00_plan.md "최종 목표" and "Done means" →
p5_plan.md §5.B (acceptance = definition of done) → 01_decisions.md (G2 authority order; every ruling binds docs) →
02_doc_drift.md (the P0 drift matrix: its rows are re-verified here) →
`/Users/june/.claude/skills/analyzing-documentation-drift/SKILL.md` (follow its six stages exactly).

Worktree `../ani-wt/cp4`, branch `feat/ani-pg-cp4` at aeb0532 = CP3 + all of P4 (4.A gesture, 4.B recipes, 4.C
proxies/device record, 4.D beds). Dists built. This is the content that becomes the CP4 commit.

## Why
The program's "Done means" includes "the documentation-drift re-run finds zero unresolved drift". Docs are the
contract users read for a core library; a claim the code or tests do not back is a defect (G2: ARCHITECTURE.md >
NATIVE_QUALITY.md > READMEs / API.md / docs > comments).

## Scope (analysis only in this stage: edit NO tracked file)
- Authority set: `packages/layout/ARCHITECTURE.md`, `packages/layout/NATIVE_QUALITY.md`, every
  `packages/*/README.md` and `API.md`, `packages/web/content/**` docs (guides, errors.mdx), `CONTRIBUTING.md`,
  `tests/browser/README.md`, `bench/**/README.md`, `tests/release/` contract docs, the root README, and every
  `.changeset/*.md` claim. ARCHITECTURE §4–§10 normative rows are already machine-mapped by `scripts/spec_check.ts`
  (rows.json): do not re-inventory those sentence by sentence; sample-check that the mapping holds, and focus on
  everything outside the machine check (§1–§3, §11, examples, prose claims, other docs).
- For each document: claim inventory (concrete, checkable claims: API names/signatures/defaults, commands, file
  paths, behaviours, numbers, version/engines, links), evidence (source, tests, logs; prefer direct), result.
- Re-verify each row of 02_doc_drift.md on this line.
- Drift List Matrix (ID, severity S0–S3, document:line, claim, evidence path:line, drift type, impact, suggested
  action) and User Ask Matrix (for each drift: Code vs Doc vs Test authority, recommended default with reason).
  Rulings already in 01_decisions decide authority where they apply: cite them instead of asking.
- Commands: read-only. You may run single targeted vitest files or `node scripts/spec_check.ts` if a claim needs
  it; NO full suites, NO browser runs (a load-sensitive A/B benchmark is running on this machine until ~3 h from
  now). Never port 3311; no git writes; no ui-kit; no sub-agents.

## Report
Write `.trace/ani_production_grade/p5b_drift_matrix.md` (inventory summary per document with claim counts, the
Drift List Matrix, the User Ask Matrix, blocked/missing-evidence rows, the 02_doc_drift re-verification table).
Then report per 00_common: counts by severity, the drift rows you recommend as Doc edits (code authority), the rows
that need a code/test change, open questions. The director rules, then a second stage applies the edits.
