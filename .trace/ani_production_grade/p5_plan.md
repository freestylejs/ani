# P5 — Final review & release readiness (Phase Based Plans; opens at the CP4 freeze, drafted 2026-11-14)

**Phase goal.** The program's final goal (00_plan "최종 목표") is shown to hold on one commit: every suite green on
Chromium and WebKit, zero unresolved documentation drift across the authority set, the final review rubric
passes (no dead code, temporary paths or unapproved side-effects), the changesets describe exactly what changed,
the remaining BLOCKs and owner decisions are explicit, and the CHIEF JUSTICE judges P0–P5 as a whole.

**Boundary.** Allowed: docs (ARCHITECTURE.md, NATIVE_QUALITY.md, READMEs, API.md, `packages/web` docs content,
errors.mdx, CONTRIBUTING.md, tests/bench READMEs), `.changeset/**`, removal of dead code / stale TODOs found by the
rubric (each removal failing-first tested where behaviour could change), test-only additions for coverage gaps the
rubric finds, `.trace/**`. Blocked: new features; any behaviour change not driven by a drift or rubric finding with
a ruling in 01_decisions; release config changes that decide REL-1; push or publish (G3).
**Non-goals.** Device qualification (O8 BLOCK stays BLOCK); npm publication; REL-1's decision (owner).
**Rollback point.** The CP4 commit. **Owner decisions in force:** all of 01_decisions; REL-1 open.

## 5.A Full suites green on the final line (owner: director)
**Requirement.** On the P5 head (CP4 + CP4 tribunal folds + 5.B/5.C changes): build of all eight packages;
`vitest --coverage` (all floors); React 18.3 tier; property tier at 500 runs; sequence tier at the PR budget and one
run at the nightly seed count (`ANI_SEQUENCE_SEEDS=10000`, recorded, not a PR gate); full browser suites Chromium and
WebKit (development build); production `tier0:*` and `qualification:*` C+W; packed-artifact + size + release node
tests on Node 24 and the engines floor; typecheck of every package, tests/browser, bench/layout and web (its own
TS after `fumadocs-mdx` + `next typegen`); whole-tree biome; spec_check and its negative controls; Firefox:
local BLOCK recorded (3.A-FF), nightly job present.
**Acceptance.** Every command exits 0 (or is a recorded BLOCK with its ruling); logs `p5a_*.log`.

## 5.B Documentation drift re-run = 0 (owner: H-mid analysis; director rulings and ARCHITECTURE edits)
**Requirement.** The analyzing-documentation-drift model over the full authority set (G2 order): claim inventory →
evidence (code, tests, logs) → Drift List Matrix → rulings. Every drift is resolved by a doc edit (code is
authority, evidence cited), a code/test fix (doc is authority, ruled), or an owner question; nothing silent.
Includes 02_doc_drift.md's earlier rows re-verified on the final line, the P3/P4 surfaces (bench/tests READMEs,
gesture README/API, NATIVE_QUALITY device record, recipes), and every changeset's claims.
**Acceptance.** `p5b_drift_matrix.md`: every row match or resolved with commit; 0 open; owner questions listed.

## 5.C Final review rubric + changesets (owner: director; rubric scan may go to H-high)
**Requirement.**
- The final-review rubric (phase-based-plans): missing-point scan, unnecessary-code scan (dead code, unreachable
  branches, stale TODOs, pass-through wrappers, temporary compatibility paths — G1 hard migration means none may
  remain), side-effect audit against 00_plan's accepted side-effects, release readiness gate.
- Changesets: one per user-visible change, correct package and bump kind, no duplicates or stale entries;
  `changeset status` output recorded. REL-1: record the versions computed under the current config and under
  option (a), for the owner; the config is not changed by the director.
**Acceptance.** `p5c_rubric.md` with every scan row PASS/justified and each removal's commit; `p5c_changesets.log`.

## 5.D Final tribunal over P0–P5 (CHIEF JUSTICE)
**Requirement.** codex `gpt-6.1-sol` xhigh at the final commit judges every checkpoint's inventory and every
tribunal fold (CP0–CP4 trial results), 5.A–5.C, and the final goal's "Done means".
**Acceptance.** `final_trial_result.md` TRIBUNAL PASS, or its FAIL rows folded and re-judged.

## Checkpoint FINAL — gate
- **Inventory:** 5.A–5.C, every open CP tribunal fold (CP3, CP4).
- **Gates:** 5.A's full list; drift 0; rubric PASS; changesets audited; `final_judgment.md`; atomic commits.
- **Records:** `03_progress.md` final state; open items: O8 device BLOCK, REL-1 owner decision.
