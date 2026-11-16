# 5.C Final review rubric (phase-based-plans final-review-rubric) — feat/ani-pg-p5

## 1. Missing-point scan
| Area | Check | Result | Evidence |
|---|---|---|---|
| Goal alignment | Output satisfies 00_plan "최종 목표" and constraints | PASS | CP0–CP4 trial results (CP4 FAIL folded 638f609); 5.A run 3 at 4ca9052 all exit 0; 5.B drift 0 (incl. §11 delta, D11-01/02 resolved 8d1b71d) |
| Boundary discipline | No unauthorized files/modules changed (ui-kit, node_modules, history rewrite, push/publish) | PASS | `git diff --stat main...feat/ani-pg-p5 -- '*ui-kit*'` empty; no remote ref updated (G3); every phase's boundary judged at its CP |
| Correctness | Normal, edge and error paths | PASS (after the FINAL fold, §6) | FINAL-J-001 (a retention regression of R6 that run 3 did not exercise) fixed in a91c325, see §6; 5.A run 3: vitest+coverage 213 files / 2589 tests, all floors; property 500 44/44; sequence PR 76/76 and nightly 10000 76/76; browsers C 342/0, W 330/0; prod tier0 C 5/0, W 3/0 (+2 CDP-only skips); prod qualification C 10/0, W 10/0. Nightly found 41 cases at 0fe83ae: fixed 52c3cb8/4e2acc5, run-2 regressions fixed 7bfe3e9/97b04e0 |
| Test completeness | Required tests ran and passed | PASS | p5a_gate_*.log (run 3); p5a_r1/, p5a_r2/ kept with their dispositions |
| Compatibility | Engines ≥ 18 (Node 24 + floor), CJS/ESM parity, React 18.3 tier, svelte CJS Node ≥ 22.12 (documented) | PASS | p5a_gate_node_tests.log 63/63 (packed consumer Node 24 + engines floor, publint/attw, size, sentinel); react18 185 passed / 4 skipped; typecheck_full turbo 13/13 uncached |
| Reliability | Cancel/unmount/dispose idempotence, completion promises never reject, watchdogs in generated tiers | PASS (by CP rows) | §5.10 rows, sequence harness watchdog, b019cc5 |
| Security | No new trust boundary: library code has no network, eval or storage; dev-only strings stripped from production (sentinel) | PASS | dev_sentinel.test.ts; `git grep` for eval / new Function / localStorage / fetch / XMLHttpRequest / innerHTML over every package src (tests excluded): 0 hits |
| Observability | Coded dev warnings (D2), diagnostics metrics (§7.2/§7.5), errors.mdx catalogue | PASS | 3.C catalogue, 3.E observability, drift rows errors.mdx 33/33 |

## 2. Unnecessary-code scan
| Item | Finding | Action |
|---|---|---|
| Stale TODO/FIXME/HACK in `packages/{core,layout,react,gesture,vue,solid,svelte,codemod}/src` | none (one "legacy" comment in `plan_runtime.ts`: `dt` is the public `TimingFunctionContext.dt`) | comment corrected 75ce8ad |
| Stale TODO files | `packages/core/TODO.md` (P5B-16), unreferenced | deleted 75ce8ad |
| Dead code | `resolvePlanState` (core resolver): no caller, not exported publicly | removed ce6a027 (core vitest 274/274, tsc) |
| Unused locals/parameters | `tsc --noUnusedLocals --noUnusedParameters` on core, layout, react, gesture: 0 | none |
| Production code only tests call (H-high scan `p5c_code_scan.md`, class A) | `resolveStateAt`, `resolveStateToGroup`, `isEndOfAnimation`, `TimelineBase._resolveExecutionPlan`, the WAAPI timeline's private `reportAsync` copy | removed 65bfce9 (core 92 files / 1167 tests, tsc). Rejected A items: the plan runtime's start-time sort (reachable: public `compileToKeyframes` with a raw `construct()` plan; a sequence inside a parallel is unsorted) and its loop-index guard; `tauOf`'s `t < 0` branch (kept: total function); `TimingFunction.checkEnd` (protected member of an exported class; subclasses may call it) |
| Arms no public path reaches (H-mid, `p5c_tests_lrg.log`) | `presence.ts` `exitResult` non-`ended` arms (every such result also fails the handle's `current()` guard); `react/src/layout/context.ts:235` `scope.take()` with no group (callers route only to a scope holding the element) | kept: `exitResult` is a total mapping of the `RunResult` union (same ruling as `tauOf`); the context guard states an internal invariant. Their documented outcomes (`'disposed'`, `'interrupted'`, the `ownerOf === null` throw) are tested through the reachable paths |
| Doc-vs-code findings of the class B (spec) tests (H-high F1/F2) | F1: wrong-typed numeric input threw `RangeError` (contract: `TypeError`) and coercing guards accepted strings; F2: `play()` override errors carried `ANI_INVALID_NODE` | fixed by E1 (01_decisions): 9b44188 core, c195e77 layout, 098d7b6 vue/solid; root vitest+coverage 211 files / 2537 tests, all floors (`p5c_e1.log`) |
| Exports used only in their own file | 40 found, all types in public signatures or constants of a documented set (`VALUE_*`, `SPRING_SETTLE_CAP`, `EMPTY_FOOTPRINT`, `sameMotion`, `lawProgress`); no behaviour; narrowing them is cosmetic | justified, kept |
| Temporary compatibility paths (G1 hard migration) | grep fallback/shim/polyfill/deprecat/migration in src: only specified paths (scroll-anchoring fallback §6/§11.4 S2, view-transition UA fallback, presence default delay, degradation table §9.1) | none to remove |
| Duplicate validation, pass-through wrappers | the React gesture hook is a thin adapter by design (O5); no duplicate validators found in the scan | none |

## 3. Side-effect audit
| Check | Result | Evidence |
|---|---|---|
| Structural side-effects are those accepted in 00_plan §1 (D3, D4, D6, `disposed`, ani-gesture, `useLayoutTrigger`, web gesture code removal, dev MutationObserver removal, §4.5/§5.10/§7/§11.3 rewrites) | PASS | changesets (p5c_changesets.log), CP trial results |
| No hidden behaviour change outside task scope | PASS | every engine change carries a rows.json/test row (spec_check 279/279 mapped, controls 16/16); P5 engine changes (E1/E1R error classes, nightly fixes) each ruled in 01_decisions and carried by a patch changeset; Tier-0 read counts identical to CP4 (C+W) |
| Performance profile | Tier 0 counts unchanged; A/B gate (3.B) relative; size budgets ratchet-only (gesture added with budgets) | tier0 logs, bench/size/budget.json |

## 4. Changesets and release readiness
- 22 changesets after P4; each claim checked in 5.B (22/22 match). P5 adds four patch changesets: three for E1 (the errors
  contract: `core-error-classes`, `layout-error-classes`, `vue-error-classes`; 9b44188, c195e77, 098d7b6); the dead-code
  removals and docs need none; and `layout-nightly-sequence-fixes` (52c3cb8, wording 8d1b71d). 26 in total (5.B §11: no duplicate or stale). Bump levels unchanged by them (`changeset status` at 4ca9052: core minor, layout and
  react major, vue/solid/svelte/codemod patch).
- `changeset status` (current config): core 2.1.0; layout **1.0.0**; react **3.0.0**; vue/solid/svelte 2.0.1;
  codemod 1.0.1; gesture ships its manifest 0.1.0 (4.A ruling). REL-1 option (a) preview: layout 0.3.0, react still
  3.0.0 unless its layout peer range moves. **REL-1 remains the owner's decision; config unchanged.**
  (`p5c_changesets.log`)
- Release readiness: **ready for the owner's release decision, not released.** Every gate is green at 4ca9052; nothing is pushed or published (G3). Open by design: REL-1 (versions, owner), O8 device qualification (BLOCK, NATIVE_QUALITY record), CP3-J-003 Firefox evidence (BLOCK by environment; nightly `firefox-nightly` job after an owner push, or the owner's terminal).

## 5. Final summary
P5 closes the program on one commit (4ca9052, merged as FINAL): the 5.C scans removed every stale TODO, dead path and
production code only tests reached (75ce8ad, ce6a027, 65bfce9), pinned the documented spec rows that had no test
(1a1898a, a9093fb), and their findings fixed the errors contract (E1/E1R). 5.A's nightly sequence budget found 41
pre-existing layout/oracle cases; each became a permanent PR-tier row and was fixed against the normative §4/§5 text,
and the two regressions that fix caused in the full browser suites were fixed and rowed (J32B-R). The documentation
matches the code (5.B, delta included). Residual risks: the rect model's documented `transform-origin` default
`0 0` differs from CSS (`50% 50%`), so origin-sensitive rows must set the origin (kept_compose does both); wall-clock
proxies stay advisory (G4); Firefox and device evidence remain outside this host.

## 6. FINAL tribunal fold (post-tribunal addendum; `final_trial_result.md`, `final_fold_proof.md`)
| Rubric row | Change | Evidence |
|---|---|---|
| Correctness / lifecycle (§9.5) | FINAL-J-001: a strong `keyRestored` set kept a departed participant after an idle `layoutKey` change. Purged at the ownership boundaries (`releaseDeparted`, `releaseScratch`); R6 preserved | a91c325; `final_fold_proof.md` §2–§4 (base/mutant FAIL, fix PASS at both tiers) |
| Test completeness | 5.A run 4 at a91c325: every gate exit 0 (node_tests 64/64 with `retention_key`; C 343/0/5 incl. `layout_soak:KEY_RESTORE`; W 330/0/18) | `p5a_gate_*.log`, `p5a_r4/` |
| Changesets | FINAL-J-002: `layout-sequence-findings.md:16` now states the R7 size continuation (2a7ab23). No changeset for FINAL-J-001, because the defect existed only in unreleased P5 code whose changeset (`layout-nightly-sequence-fixes`) already describes R6. Still 26 | 2a7ab23; `final_fold_proof.md` §5, §7 |
| Docs | `tests/browser/README.md` lists KEY_RESTORE (384fe20) | `p5b_drift_matrix.md` §12 |
| Missing point / boundary (0.C) | FINAL-R2-J-001: the gesture migration left the dev source link incomplete. Fixed in 72466e9 (5/5); the gate list now covers `test:ci` (DV-P5-4) | `final_fold_proof_r2.md`; drift §13 |
| Release readiness | Ready for the owner's release decision at 72466e9; not released. CP3-J-003 is waived by the owner (REL-FF; targets Chromium and WebKit). O8 is BLOCK; REL-1 is the owner's | `final_judgment.md`; 01_decisions REL-FF |
