# Brief H-mid · CP1 gate: drift re-check of the P1 rows (read-only) + changed-file biome

Read again: briefs/00_common.md → 01_decisions.md (D1–D9, D3′, P-RUNS, Q-A..Q-H) → p1_plan.md (1.A–1.H, CP0 folds,
CP1 gate) → 02_doc_drift.md (the drift matrix and §9 gap register) → the analyzing-documentation-drift method
(`/Users/june/.claude/skills/analyzing-documentation-drift/SKILL.md`).

## Why
CP1's gate requires that ARCHITECTURE §4.5/§5.10/§7/§10/§11, core API.md, the READMEs and the docs site match the
implementation of P1, with a drift re-check of the P1 rows. The CP0 tribunal failed CP0 partly on contradictory
target documents (J-001), so this re-check must be exact: every claim tied to code or test evidence.

## Scope (read-only; write only your report)
The integrated P1 line: `/Users/june/Documents/project/freestylejs/ani-wt/p1a` at `cc2b2cf` (do not edit it; the
director commits there). Read the code and the docs there.

1. **P1 claims.** For each P1 task, list the doc claims it touches and check each against code and tests:
   - 1.A time origin (D7, D8): ARCH §4.5, §5.10 release row, §10 WAAPI start, §11.2 rows; bench README G2; clock
     docs (`startDelta`, `now`).
   - 1.B stable ownership: React API/README/docs on `useOwned` lifecycle; `disposed` on each disposable (not on
     the clock, per the director's amendment in p1_plan).
   - 1.C engine dev checks: ARCH §7.5 (and §4.2, §4.6), errors.mdx headings for the codes, React remedy naming
     `useLayoutTrigger()`, react API/README for the hook.
   - 1.D drive promises: ARCH §5.10 completion table and state table, layout README, layout.mdx, errors.mdx
     `ANI_DEV_DRIVE_RELEASE_ORDER`, React drive types.
   - 1.E `physics.springConstants`: core API.md physics.
   - 1.G follower origin (D9): core API.md `follow`, clock docs, follow.mdx, clock.mdx.
   - 1.H one instant: core API.md "Same-property overlap", loop docs.
   - Changesets: one per user-visible change; bump levels sensible; no changeset contradicts the docs.
2. **The §9 gap register.** Every row owned by a P1 task is now either satisfied (cite the commit) or still open
   with a reason.
3. **Changed-file biome.** `node_modules/.bin/biome check --diagnostic-level=error` over
   `git diff --name-only --diff-filter=ACM 92eb0a4^ HEAD` (ts/tsx/js/mjs/json/css) in p1a. Report the result; do
   not fix (report each error with file:line).

## Report
Write `/Users/june/Documents/project/freestylejs/ani/.trace/ani_production_grade/cp1_drift_recheck.md`:
a Drift List Matrix (ID, severity, document:line, claim, evidence file:line, drift type, suggested action) for
every mismatch you find, a list of claims checked and matching (compact: claim → evidence), the §9 register status,
and the biome result. Then report per 00_common, short. No git writes, no sub-agents, port 3311 is not yours.
