# Tribunal Report: FINAL

## Verdict

- **Result: TRIBUNAL FAIL**
- **Target:** `7bbf0072120fed270b2c7701201d64259d77c6e8`, the records commit above FINAL merge `136a551`.
- **Implementation tree:** identical to `4ca9052` outside `.trace/`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review date:** 2026-11-15, approximately 01:13 KST.
- **Findings:** one new **S1 implementation defect**, one **S3 release-note defect**, and carried **CP3-J-003, S2 — BLOCK**.
- **CP4-J-001:** **PASS on re-judgment**.

The independent coverage run passed **2,589 tests** and its configured floors. React 18.3, the 500-run property tier, the 10,000-seed sequence tier, 12 compiler contexts, 106 Node checks, and the historical-baseline size gate passed.

However, the final source and production artifact retain detached elements after a `layoutKey` change, including after `dispose()`. This directly violates ARCHITECTURE §9.5. Existing green suites do not discharge that demonstrated violation.

No tracked file was modified, created, or deleted. Tribunal output was confined to the sandbox temp directory. The supplied `node_modules` entry remains the only untracked entry.

## Authority Coverage

Repository-relative abbreviations:

- **T/** = `.trace/ani_production_grade/`
- **L/** = `packages/layout/src/`
- **C/** = `packages/core/src/`
- **R/** = `packages/react/src/`
- **B/** = `tests/browser/`
- **ARCH** = `packages/layout/ARCHITECTURE.md`

| Authority or evidence | Role and included scope | Coverage result |
|---|---|---|
| `T/strategy/final.md`, read first; then `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` | Purpose, measured truth, explicit engines, thin adapters, truthful degradation and evidence tiers | Read and applied |
| `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md`; supplied AGENTS instructions; `/Users/june/.codex/RTK.md` | Judicial method, severity, disposition and read-only execution | Applied |
| `T/00_plan.md:3`, `:11`, `:30`, `:58`, `:72` | Final goal, Done means, accepted side effects, inventories and execution protocol | Covered |
| `T/01_decisions.md:7`, `:49` | G1–G4, O1–O8, supersessions, property policy and REL-1 | Applied |
| `T/01_decisions.md:166`, `:210`, `:233`, `:238` | 5.B rulings, E1 including Extension, E1R and CP4 fold | Compared with final docs, code and tests |
| `T/01_decisions.md:241`, `:245`, `:250`, `:274`, `:282`, `:307` | Nightly sequence, GT replay, fix rulings, R9 supersession and run-2 regressions | Applied in final precedence order |
| `T/p0_plan.md` through `p4_plan.md` | Every earlier checkpoint inventory | Reviewed with the corresponding tribunals and fold chain |
| `T/p5_plan.md:16`, `:26`, `:34`, `:44`, `:49` | Primary FINAL requirements and acceptance | Full matrix below |
| `T/cp0_trial_result.md` through `cp4_trial_result.md`; `cp2_fold_proof.md`, `cp3_fold_proof.md`, `cp4_fix_J001.log` | Earlier defects, correction mandates and re-entry criteria | Read; closed-fold evidence traced; open folds re-judged |
| ARCH; `NATIVE_QUALITY.md`; affected READMEs, API references, docs and changesets | G2 contract authority | Compared with relevant final implementation and evidence |
| `packages/layout/spec/{rows,findings}.json`; `scripts/spec_check.ts` | Normative-rule mapping | Independently checked: 279/279 mapped; all 13 recorded findings resolved |
| P5 history and `git diff 80e2bb4 136a551` | Implementation provenance and scope | Inspected, including removals, E1/E1R, `638f609`, `f826dce`, `52c3cb8`, `7bfe3e9`, `97b04e0` |
| `T/p5a_gate_*.log`, earlier-run dispositions, nightly diagnosis/fix logs, GT controls | Final execution evidence and regression history | Reconciled with revisions and producing source |
| `T/final_judgment.md`, `p5c_rubric.md`, drift matrix and scan reports | Director/helper evidence | Re-checked; completion conclusions superseded where identified below |

The strategy’s guardrails remain applicable. This ruling does not substitute jsdom geometry for browser evidence, wall-clock observations for deterministic gates, or desktop proxies for device qualification.

## Judgment Matrix Summary

Failed rows can refer to the same underlying defect.

| Requirement group | Rows | PASS | FAIL | BLOCK |
|---|---:|---:|---:|---:|
| Earlier checkpoint inventories | 30 | 28 | 1 | 1 |
| 5.A | 18 | 18 | 0 | 0 |
| 5.B | 8 | 6 | 2 | 0 |
| 5.C | 20 | 13 | 7 | 0 |
| 5.D | 2 | 1 | 1 | 0 |
| FINAL gates and records | 8 | 4 | 4 | 0 |
| Open folds | 2 | 1 | 0 | 1 |
| Done means | 5 | 2 | 3 | 0 |
| **Total** | **93** | **73** | **18** | **2** |

### Earlier checkpoint inventories

Historical acceptance remains supported unless a final-tree dependency fails below. This does not convert the earlier FAIL reports into historical PASS reports; it accepts their proven corrections.

| Item | Requirement and evidence inspected | Result | Defect |
|---|---|---|---|
| 0.A | Original authority revision and 57-row resolution chain: `T/cp0_trial_result.md:112`, CP1 fold matrix, `T/p5b_drift_matrix.md:177` onward | PASS | — |
| 0.B | L1–L8 and focus fixes, atomic evaluation commits, reversion evidence and current regression suites | PASS | — |
| 0.C | Development source aliases and dist guard: `scripts/source_link.mjs`, `assert_fresh_dist.mjs`, CP1 J-008 proof; current compiler checks | PASS | — |
| 0.D | Coded warning channel, web-inclusive guard and bidirectional catalog; current unit and sentinel checks | PASS | — |
| 0.E | CSS-loaded bed inventory, interaction probes, corpus and Mail control; final C/W logs | PASS | — |
| 0.F | Global hang policy, no retries, P-RUNS amendment and D8 repeated-run proof accepted at CP1 | PASS | — |
| 1.A | Time origins, WAAPI origin, dt invariance and corrected linear release-step proof; current tests and C/W logs | PASS | — |
| 1.B | Deferred StrictMode disposal, dependency replacement, getters and reveal rebinding; current React 19/18 tests | PASS | — |
| 1.C | Measured engine check and held-only baseline correction `c04a99a`; corpus and current unit results | PASS | — |
| 1.D | Four drive outcomes, idempotence, ordering warning and adapter types; current drive tests and compilers | PASS | — |
| 1.E | Single spring-constants conversion, closed-form comparison and documented RK4 distinction | PASS | — |
| 1.F | Warning-free StrictMode beds and corpus; final browser logs report zero known failures | PASS | — |
| 1.G | D9 follower origin and X-ENGINE traces; `99d103e`, `d199f0a`; current tests and final browser evidence | PASS | — |
| 1.H | Named tie-order regressions and complete 500-run property tier; independent 44/44 | PASS | — |
| 2.A | Generated alphabet, independent trajectories, operation-scoped events, mutation records and shrinking; independent nightly 76/76 | PASS | — |
| 2.B | FlushSchedule and owed-capture rule; earlier complete ordering proofs and current React tiers | PASS | — |
| 2.C | Rule inventory/checker/controls; independent 279/279 and 16 negative controls | PASS | — |
| 2.D | Derived velocity and held-size collaborators; extraction diffs, mutation proof and current I2/I8 tests | PASS | — |
| 2.E | O7 spike and named fractional bound; preserved DPR rows in final C/W suites | PASS | — |
| 3.A | Production counters, changed writes, allocation and React commit gate; final Tier-0 logs and prior mutant proof | PASS | — |
| 3.A-FF | Workflow exists, but required Firefox execution and FF1/FF2 sensitivity remain unavailable | **BLOCK** | CP3-J-003 |
| 3.B | Accepted CI-shaped A/B runs, corrected injection and decision rules; current perf-rule tests | PASS | — |
| 3.C | Production/dev pairs, sentinel registry and historical-baseline size authorization; independent artifact, sentinel and size checks | PASS | — |
| 3.D | Eight-package packed consumer, public entries, SSR, declarations, publint/attw and packaging controls; independent 27/27 | PASS | — |
| 3.E | Visible-N curve, caps and observability; current envelope tests and final counter logs | PASS | — |
| 3.F | Earlier retention repairs remain present, but P5 introduces a new participant-retaining collection violating §9.5 | **FAIL** | FINAL-J-001 |
| 4.A | Gesture package, migration, velocity rules, thin hook and corrected README; exact example independently verified | PASS | — |
| 4.B | A3 channel and tested recipes; current suites, sentinel and preserved recipe evidence | PASS | — |
| 4.C | Packed production proxy records and explicit DQ-1–DQ-3 BLOCK table; record/validator tests pass | PASS | — |
| 4.D | Messages, Folder and App Store smoke/corpus/proxy rows; final C/W logs | PASS | — |

The fold chain inspected is:

- **CP0 J-001–J-008:** corrections accepted by CP1.
- **CP1 J-001/J-002:** corrections accepted by CP2.
- **CP2 J-001–J-005:** corrections accepted through CP3/CP4, including corrected-revision workspace validation.
- **CP3 J-001/J-002/J-004:** accepted by CP4; J-003 remains BLOCK.
- **CP4 J-001:** accepted below.

FINAL-J-001 is a regression introduced by P5, not a finding that the earlier retention correction never worked.

### 5.A — Full suites

Authority: `T/p5_plan.md:16`. These rows judge the specified executions; passing executions do not establish an omitted contract assertion.

| Row | Acceptance item | Evidence inspected and independent re-check | Result |
|---|---|---|---|
| A-01 | Build all eight packages | `T/p5a_gate_build.log:1`, `:234`, revision `4ca9052`; supplied artifacts independently consumed | PASS |
| A-02 | Vitest coverage and floors | Frozen log `:23`, `:32`; independent 213 files, 2,589 tests, all floors | PASS |
| A-03 | React 18.3 | `p5a_gate_react18.log:232`; independently 185 passed, four skipped | PASS |
| A-04 | Property tier at 500 | `p5a_gate_property500.log:22`; independently 44/44 | PASS |
| A-05 | Sequence PR budget | `p5a_gate_sequence.log:14`; default independent run includes these tests | PASS |
| A-06 | Sequence nightly at 10,000 seeds | `p5a_gate_sequence_nightly.log:1`, `:14`; independently 76/76, no findings | PASS |
| A-07 | Full development Chromium | `p5a_gate_browser_chromium.log:2`, `:668`; independently counted 342 PASS, five SKIP, zero FAIL | PASS |
| A-08 | Full development WebKit | `p5a_gate_browser_webkit.log:2`, `:656`; independently counted 330 PASS, 17 SKIP, zero FAIL | PASS |
| A-09 | Production Tier 0, Chromium | `p5a_gate_prod_tier0_chromium.log:3–15`: five passes; counts and budgets inspected | PASS |
| A-10 | Production Tier 0, WebKit | Corresponding log `:3–13`: three passes, two CDP-only skips | PASS |
| A-11 | Production qualification, Chromium | Corresponding log `:25`: 10 passed; producing measurement source inspected | PASS |
| A-12 | Production qualification, WebKit | Corresponding log `:25`: 10 passed; proxy limitations explicit | PASS |
| A-13 | Packed-artifact, size and release Node tiers, Node 24/floor | `p5a_gate_node_tests.log:17`, `:21`, `:67`; bench log 28/28; independent Node checks and Node 24.19.0/18.16.1 artifacts pass | PASS |
| A-14 | Package/browser/bench typechecks | Frozen selective/full logs; independent 11 non-web contexts exit zero | PASS |
| A-15 | Generated web inputs and full workspace typecheck | `p5a_gate_typecheck_full.log:1`, `:260–264`: 13/13 uncached; independent web compiler also exits zero | PASS |
| A-16 | Whole-tree Biome | Frozen log `:3`; independently 671 files, exit zero | PASS |
| A-17 | Spec checker and negative controls | Frozen log `:3`, `:20`; independently 279/279 and 16/16 | PASS |
| A-18 | Record local Firefox BLOCK and retain nightly job | `T/cp3_fix_J003_firefox_probe.log:20`; `.github/workflows/test.yml:284`, `:314` | PASS |

A-18 passes the expressly permitted **recording/workflow requirement**. It does not discharge CP3-J-003’s separate execution requirement.

### 5.B — Documentation drift

Authority: `T/p5_plan.md:26`.

| Row | Acceptance item | Evidence inspected and re-check | Result | Defect |
|---|---|---|---|---|
| B-01 | Authority inventory, claims, evidence and rulings recorded | `T/p5b_drift_matrix.md:42`, `:79`, `:91`, `:265`; stated scope and limitations inspected | PASS | — |
| B-02 | Earlier 57 drift rows re-verified | Matrix §8 and earlier fold chain; final rule checker and relevant current source | PASS | — |
| B-03 | P3/P4 surfaces and P5B-01–16 resolved | `4770989`, `02df68a`, `a465849`, `84af95b`, `1d7b2b9`, `33b56cc`, `053b6b4`, `7729880`, `818a208`, `75ce8ad`; final diffs inspected | PASS | — |
| B-04 | E1/E1R docs and implementation agree | `T/p5b_e1_recheck.md`; E1/E1R rulings; numeric/container/count changes and current tests | PASS | — |
| B-05 | Nightly/GT/R9/run-2 delta follows final rulings | `frameJump`, residual oracle, `kept_compose.test.ts:138`, GT delivery checks; `8d1b71d`, `7bfe3e9`, `97b04e0`; independent nightly passes | PASS | — |
| B-06 | Every changeset claim matches final behavior | Older kept-size clause at `.changeset/layout-sequence-findings.md:16` conflicts with final R7 behavior and the newer changeset | **FAIL** | FINAL-J-002 |
| B-07 | Final unresolved drift count is zero | §9.5’s no-retention contract is violated; the stale release clause also remains | **FAIL** | FINAL-J-001/002 |
| B-08 | Owner questions and accepted limitations explicit | REL-1, O8 and Firefox recorded; no release-version option silently adopted | PASS | — |

### 5.C — Final rubric and changesets

Authority: `T/p5_plan.md:34`; rubric evidence at `T/p5c_rubric.md`.

| Row | Rubric/acceptance item | Evidence inspected and re-check | Result | Defect |
|---|---|---|---|---|
| C-01 | Goal alignment | Final contract comparison and retention reproduction | **FAIL** | FINAL-J-001 |
| C-02 | Boundary discipline | P5 diff/history; unchanged release config; tracked tree unchanged | PASS | — |
| C-03 | Normal, edge and error correctness | Existing suites pass, but idle key-change teardown violates retention | **FAIL** | FINAL-J-001 |
| C-04 | Test completeness | Current soak never exercises the new key-restoration ownership path; corrupt retention escapes the green gates | **FAIL** | FINAL-J-001 |
| C-05 | Compatibility | Node 24/18 packed checks, strict declaration consumers and React 18.3 | PASS | — |
| C-06 | Lifecycle reliability | A referenced disposed group retains key-changed participant elements | **FAIL** | FINAL-J-001 |
| C-07 | Security/bundle hygiene | Relevant source diff and registered development-string checks | PASS | — |
| C-08 | Observability | Warning catalog, diagnostic/cap tests and current suites | PASS | — |
| C-09 | Stale TODO/dead-code removals | `75ce8ad`, `ce6a027`; removals and surviving references inspected | PASS | — |
| C-10 | Test-only production code removal and unused checks | `65bfce9`; resolver/helper deletions, shared async reporter and compiler results | PASS | — |
| C-11 | Rejected unreachable/export candidates justified | Rubric `:22–25`, scan classifications and surviving public/type contracts | PASS | — |
| C-12 | Compatibility paths, wrappers and duplication review | Rubric `:26–27`; specified fallbacks and thin adapter boundaries | PASS | — |
| C-13 | Class-B spec additions and findings resolved | `1a1898a`, `a9093fb`, `5944853`; E1/E1R changes and current tests | PASS | — |
| C-14 | Accepted structural side effects recorded | `00_plan.md:30`, changesets and corresponding implementation diffs | PASS | — |
| C-15 | No hidden behavior change outside intended effects | New strong retention is an unintended effect of R6 bookkeeping | **FAIL** | FINAL-J-001 |
| C-16 | Performance/size profile remains gated | Tier-0 logs, independent size/perf tests and historical-baseline size CLI | PASS | — |
| C-17 | Correct packages/bump kinds; no duplicate or stale release claims | Package/bump computation agrees, but one obsolete behavior clause remains | **FAIL** | FINAL-J-002 |
| C-18 | Changeset status recorded | `T/p5c_changesets.log:121`; independently computed 26 changesets and the same releases | PASS | — |
| C-19 | REL-1 current/option-(a) previews; config unchanged | Independent in-memory release-plan previews; config diff empty | PASS | — |
| C-20 | Completed rubric/release-readiness acceptance | `p5c_rubric.md` exists, but its correctness, lifecycle and readiness conclusions are contradicted | **FAIL** | FINAL-J-001/002 |

Independent REL-1 computation:

| Package | Current configuration | Option (a) |
|---|---|---|
| Core | 2.1.0 | 2.1.0 |
| Layout | 1.0.0 | 0.3.0 |
| React | 3.0.0 | 3.0.0 |
| Vue / Solid / Svelte | 2.0.1 | 2.0.1 |
| Codemod | 1.0.1 | 1.0.1 |
| Web | 0.3.2 | 0.3.2 |

Gesture remains at its initial manifest version 0.1.0 under the recorded 4.A ruling. REL-1 remains an owner decision.

### 5.D — Final tribunal

| Row | Requirement | Evidence | Result | Defect |
|---|---|---|---|---|
| D-01 | Independently judge P0–P5, folds, final goal and Done means | This report’s authority review, matrices and independent checks | PASS | — |
| D-02 | FINAL receives TRIBUNAL PASS, or failures are corrected and re-judged | Current implementation fails §9.5; Firefox proof remains blocked | **FAIL** | FINAL-J-001; CP3-J-003 |

The caller’s preservation of this report supplies the requested tribunal artifact. No separate missing-file defect is charged.

### FINAL gates and records

Authority: `T/p5_plan.md:49`.

| Row | Gate | Evidence | Result | Defect |
|---|---|---|---|---|
| G-01 | Complete 5.A–5.C and open-fold inventory | Matrices above | **FAIL** | FINAL-J-001/002; CP3-J-003 |
| G-02 | 5.A full command list | Final-run logs and independent corroboration; permitted Firefox recording clause satisfied | PASS | — |
| G-03 | Drift zero | Retention mismatch and stale release clause | **FAIL** | FINAL-J-001/002 |
| G-04 | Rubric passes | Required correctness/lifecycle conclusions do not hold | **FAIL** | FINAL-J-001 |
| G-05 | Audited changesets satisfy 5.C | Status/bump audit passes; stale claim remains | **FAIL** | FINAL-J-002 |
| G-06 | `final_judgment.md` exists | `T/final_judgment.md:1`; conclusions independently reviewed | PASS | — |
| G-07 | Atomic frozen commits | Required P5 history; FINAL merge and records-only successor; implementation-tree equality | PASS | — |
| G-08 | Final progress and explicit open items | `T/03_progress.md:272–278`; O8, REL-1 and Firefox identified | PASS | — |

### Open-fold re-judgment

| Fold | Entry criteria and inspected proof | Result | Defect |
|---|---|---|---|
| **CP4-J-001** | Supported factory and registration at `packages/gesture/README.md:23`; teardown at `:45`; exact snippet independently compiles against built declarations with zero diagnostics; README-executing tests pass on both React tiers; `638f609` and `T/cp4_fix_J001.log:10–26` identify correction and controls | **PASS** | — |
| **CP3-J-003** | Workflow and FF patches exist, but no capable-host baseline, FF1/FF2 intended failures, restoration hashes and restored passing controls are available; independent launch also fails | **BLOCK** | CP3-J-003 |

This applies CP4’s explicit entry condition at `T/cp4_trial_result.md:289–297`: fixing the README does not turn missing Firefox proof into PASS.

### Done means

Authority: `T/00_plan.md:11`.

| Clause | Evidence | Result | Defect |
|---|---|---|---|
| Every task passes its checkpoint tribunal | Earlier correction chain is supported, but current 3.F retention fails and Firefox remains open | **FAIL** | FINAL-J-001; CP3-J-003 |
| Full suites green on Chromium and WebKit | Final-run logs at the code-equivalent revision; zero failed/known cases | PASS | — |
| Drift re-run has zero unresolved drift | Current code violates §9.5; release note retains obsolete size wording | **FAIL** | FINAL-J-001/002 |
| Final review rubric passes | Correctness and lifecycle assertions contradicted by independent reproduction | **FAIL** | FINAL-J-001 |
| Remaining BLOCKs explicit | O8/DQ-1–DQ-3, Firefox and REL-1 consistently recorded | PASS | — |

## Defects

| ID | Severity | Authority | Finding | Required correction |
|---|---|---|---|---|
| **FINAL-J-001** | **S1** | ARCH `:1541–1547`; 3.F; 5.B/5.C; final goal | `keyRestored` strongly retains departed/disposed participants until a future layout clock step, which need never occur | Release the bookkeeping’s ownership at the required lifecycle boundaries while preserving R6 |
| **FINAL-J-002** | **S3** | `T/p5_plan.md:31`, `:39` | A pending release note still describes the kept-timeline size freeze replaced by R7 | Reconcile the obsolete clause with final behavior |
| **CP3-J-003** | **S2 — BLOCK, carried** | CP3/CP4 re-entry criteria; Q-F | Firefox baseline and FF1/FF2 sensitivity/restoration remain unproven | Execute existing selection and controls at a capable venue |

No S0 defect was established.

### FINAL-J-001 — New key-restoration bookkeeping retains elements

The ownership chain is:

```text
referenced LayoutGroup
  → method closures
  → keyRestored Set
  → Participant
  → element
```

The final source:

- Creates a strong participant set at [scope.ts:1270](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/layout/src/scope.ts:1270).
- Adds every key-restored participant at [scope.ts:8717](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/layout/src/scope.ts:8717).
- Clears it only during `step(dt !== null)` at `L/scope.ts:4083`.
- Does not remove its entries in `releaseDeparted`/`releaseScratch` at `:8741`/`:8772`, or clear it during disposal at `:9012`.

An idle scope has no guaranteed subsequent animation step. Disposal stops the scope rather than guaranteeing such a step.

The public-operation reproduction was:

1. Create a group on a manual clock.
2. Register an element with `layoutKey: 0`.
3. Call `set` with `layoutKey: 1`.
4. Either unregister the last participant or dispose the group.
5. Remove the DOM element, retain the group, and collect after yielding between tasks.

Independent Node 24 `WeakRef`/forced-GC results:

| Implementation | Key changed? | Retained after last departure | Retained after disposal |
|---|---:|---:|---:|
| Pre-`52c3cb8` scope, loaded in memory | No | 0/10 | 0/10 |
| Pre-`52c3cb8` scope, loaded in memory | Yes | 0/10 | 0/10 |
| Final source | No | 0/10 | 0/10 |
| **Final source** | **Yes** | **10/10** | **10/10** |
| **Built production artifact** | **Yes** | **10/10** | **10/10** |

All participant elements had left the document. The contract assertion independently exited **1**, observing `[0, 10, 0, 10]` where `[0, 0, 0, 0]` was required.

This is an ownership/retention observation, not a jsdom geometry claim. It contradicts ARCH `:1547`, which explicitly covers a disposed group still referenced by the application.

Commit **`52c3cb8`** introduced the set for R6. The existing soak does not perform this key-change sequence, explaining why its final recorded runs pass.

### FINAL-J-002 — Obsolete kept-size release wording

`.changeset/layout-sequence-findings.md:16` says the taken nested element “holds its presented size, which the release then continues to the layout.”

The final contract instead continues that size **while held**:

- ARCH `:950`.
- `.changeset/layout-nightly-sequence-fixes.md:8`.
- `L/__tests__/drive_held.test.ts:230`, with per-held-frame changing-size assertions at `:254–262`.

The older release clause should be reconciled. Its one-rect-per-frame statement remains supported. This is a release-record defect; the R7 implementation itself passes.

## Defect Disposition

| ID | Essential defect | Why completion is broken | Robust correction mandate | Re-judgment evidence |
|---|---|---|---|---|
| FINAL-J-001 | Frame-scoped bookkeeping becomes a strong owner beyond participant lifetime | Violates explicit §9.5 removal/disposal guarantees and invalidates the final correctness/lifecycle rubric | Make the bookkeeping non-owning or purge ownership at the specified departure/empty/dispose boundaries. Preserve key-restore/take and live-hold behavior | Failing-first key-change retention regression; corrected zero-retention results; R6 tests and existing terminal soak pass |
| FINAL-J-002 | Pending release descriptions disagree about held-size behavior | 5.B includes changeset claims; 5.C prohibits stale entries | Correct the obsolete size clause without changing the final R7 engine contract or the valid read-count statement | Small release-note diff and final claim-to-contract reconciliation |
| CP3-J-003 | Firefox fallback behavior and sensitivity lack executed proof | Required re-entry criterion remains unsatisfied | Run the existing Firefox selection and FF1/FF2 separately on a capable host, with restoration | Passing baseline, intended mutant failures, matching restoration hashes and passing restored controls |

## Independent Re-checks

Temporary paths below abbreviate:

`JTMP = /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-final-judge.JBGzNl`

Temporary Vitest configurations imported the repository configurations and redirected caches/coverage output to `JTMP`; test behavior and thresholds were retained.

| Check | Command or method actually run | Result |
|---|---|---|
| Freeze and source equivalence | Required Git history/diffs; `git diff --name-only 4ca9052 HEAD -- . ':!.trace'` | Correct target; no non-trace difference |
| Full unit coverage | `node_modules/.bin/vitest run --config JTMP/full.mts --configLoader runner --coverage` | **Exit 0:** 213 files, 2,589 tests; all floors |
| Coverage values | Read fresh coverage output | Overall **96.92 / 88.88 / 98.30 / 98.04**: statements/branches/functions/lines |
| React 18.3 | Vitest with temporary import of `packages/react/vitest.react18.config.mts`, targeting `packages/react/` | **Exit 0:** 185 passed, four skipped |
| Property tier | `ANI_PROPERTY_RUNS=500` with Vitest targeting `packages/core/src/__tests__/property` | **Exit 0:** 44/44 |
| Nightly sequence | `ANI_SEQUENCE_SEEDS=10000`, targeting vanilla sequence and `seq_react.test.tsx`; findings output redirected to temp | **Exit 0:** 76/76 |
| Spec checker | `node scripts/spec_check.ts` | **Exit 0:** 279 rules, 279 mapped, zero finding-only |
| Spec/perf/size/release checks | `node --test scripts/spec_check.test.ts bench/perf/*.test.ts bench/size/*.test.ts tests/release/contract.test.ts tests/release/dev_sentinel.test.ts tests/release/native_quality.test.ts` | **Exit 0:** 68/68 |
| Packed artifacts | `node --test tests/release/artifacts.test.ts`, npm/cache output directed to temp | **Exit 0:** 27/27; Node 24.19.0 and 18.16.1, both conditions, SSR, declarations, lint and mutants |
| Browser bundler/report controls | `node --test tests/browser/bundle.test.ts tests/browser/qualification_report.test.ts` | **Exit 0:** 11/11 |
| Compiler contexts | `tsc --noEmit --incremental false -p <context>` for eight library packages, browser, layout bench, perf bench and web; web uses its own compiler | **All 12 exit 0** |
| Whole-tree Biome | `node_modules/.bin/biome check --diagnostic-level=error .` | **Exit 0:** 671 files, no fixes |
| Historical-baseline size gate | `ANI_SIZE_BASE=80e2bb4 node bench/size/check.ts` | **Exit 0:** all seven entries fit gzip/brotli budgets |
| Exact gesture quick start | Extracted README TypeScript block to temp; TypeScript API against current built declarations | **Zero diagnostics** |
| Quick-start execution | README-reading tests included in both fresh React runs | Start/move/release, cancel and unregister teardown pass |
| Changeset previews | Current `@changesets/get-release-plan`; option (a) supplied in memory | 26 changesets; computed versions match recorded previews |
| Retention isolation | `node --expose-gc` public-operation probe against final production artifact and in-memory source bundles; pre-`52c3cb8` source control | **Confirmed FINAL-J-001:** changed-key final cases retain 10/10; unchanged and historical controls retain zero |
| Retention contract assertion | `node --expose-gc JTMP/retention-contract.mjs` | **Expected defect result: exit 1**, actual `[0,10,0,10]` |
| Browser launches | Direct Playwright Chromium, WebKit and Firefox launch probes | **Environment BLOCK:** Chromium permission failure; WebKit abort; Firefox closes at launch |
| Final browser-log integrity | Parsed result lines and revision/exit headers | C: **342 pass/5 skip**; W: **330 pass/17 skip**; zero failures; both identify `4ca9052` |
| Worktree integrity | `git diff --exit-code HEAD --`; staged diff; porcelain status | No tracked/staged changes; supplied `node_modules` only |

Builds, full browser execution, packed-browser execution and the full root workspace command were assessed from the frozen, code-equivalent logs. They were not represented as fresh independent executions.

No ruling depended on wall-clock duration.

## Remediation Order

1. **Repair FINAL-J-001 at the ownership boundary.**

   Return to 3.F/§9.5 and the R6 bookkeeping introduced by `52c3cb8`.

   Use the existing retention facilities to cover an idle `layoutKey` change followed by:

   - Departure while a scope remains live.
   - The last participant departing.
   - Disposal while the application retains the group.

   Require detached participants to become collectible at §9.5’s stated boundaries. Include an unchanged-key control.

   Preserve the R6 regressions: a key restore must still avoid a false camera shift for a subsequent take and for live holds. Do not satisfy retention by forcing an unrelated animation frame or weakening the zero-detached-element contract.

2. **Correct FINAL-J-002.**

   Update `.changeset/layout-sequence-findings.md:16` to agree with final R7 behavior. Retain its supported one-rect-per-frame claim. This requires a documentation reconciliation, not an engine change.

3. **Re-run affected validation and update the existing records.**

   At the corrected revision, run the retention regression, existing terminal soaks, R6/nightly rows and kept-size tests. Apply the recorded post-regression rule: full `layout:*`, `layout_seq:*` and `layout_drive:*` in Chromium and WebKit before freezing the engine correction.

   Complete the FINAL gate list, and update the drift matrix, rubric, self-judgment and progress record with accurate results.

4. **Obtain CP3-J-003 evidence at a capable venue.**

   Run:

   ```sh
   node tests/browser/run.ts --browser firefox \
     --case layout_meas:L_MEAS_14 \
     --case layout_meas:L_MEAS_14_CLASSIC
   ```

   Apply these existing patches separately:

   - `T/mutants/FF1.patch`: the classic-scrollbar row must detect loss of `scrollbar-width:none`.
   - `T/mutants/FF2.patch`: the S2 row must detect the anchoring probe falsely answering no.

   Record each intended failure, restore the source with hash confirmation, and rerun the clean selection. Use a capable terminal or owner-controlled nightly venue consistent with G3.

No new standalone evidence framework is required.

## Fix Proof Report Requirements

Submit the proof report in the conversation or existing execution-report location before re-judgment. Include:

- Corrected revision, atomic commits and changed files.
- FINAL-J-001’s ownership root cause and correction rationale.
- Before/after retention results with retained group references, lifecycle boundaries and unchanged-key controls.
- Confirmation that R6 key-restoration behavior remains correct.
- Corrected release-note wording and its mapping to ARCH `:950`.
- Exact validation commands, exit codes and results.
- Mapping to 3.F, 5.B, 5.C, FINAL gates and Done means.
- Firefox environment, baseline, FF1/FF2 intended failures, restoration hashes and restored controls—or an explicit continuing BLOCK.
- Residual risks and accurate source/log provenance.

Aggregate green-suite counts do not replace the retention or Firefox-specific proof.

## Re-Judgment Entry Criteria

Re-judgment requires:

1. An inspectable correction eliminating key-change retention at §9.5’s lifecycle boundaries.
2. A regression that fails on this freeze and passes on the correction, while retaining the group.
3. Passing R6, held-size, nightly sequence and affected browser/soak results.
4. Reconciled release notes and updated final records.
5. Inspectable final gate results at the corrected revision.
6. Firefox baseline and FF1/FF2 mutation/restoration proof for unconditional acceptance.

The verdict remains **FAIL** while the retention defect persists. After corrective work passes, missing Firefox evidence leaves the verdict **BLOCK**, not PASS.

DQ-1–DQ-3 may remain BLOCK under O8. REL-1 may remain the owner’s recorded decision; neither requires fabricated qualification or an unauthorized release action.

## Final Ruling

**FINAL is rejected as complete.**

CP4-J-001 is repaired and accepted. The program has substantial passing evidence across correctness, adapters, generated sequences, production counters, packaging and size gates. Nevertheless, the final tree introduces a reproducible retention regression that contradicts its highest engine authority. One release-note clause also needs reconciliation, and Firefox’s required proof remains environmentally blocked.

Return the identified repairs and proof for re-judgment.