# Tribunal Report: FINAL (r2)

## Verdict

- **Result: TRIBUNAL FAIL**
- **Target:** `8ebbbd6b96e3cbc844adca33a0b529849c177426`, records above FINAL r2 merge `eb66737`.
- **Implementation tree:** identical to `5cbd4c8` outside `.trace/`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review completed:** 2026-11-16, 16:03 KST.
- **Outstanding defect:** one newly established **S1**, **FINAL-R2-J-001**.
- **FINAL-J-001 and FINAL-J-002:** **PASS on re-judgment**.
- **CP4-J-001:** **PASS maintained**.
- **CP3-J-003:** **closed by owner waiver REL-FF; no Firefox execution PASS is asserted**.

The retention correction works. Independent probes reproduced the old retention and observed zero retained elements with the correction.

A separate inherited requirement fails: the web application imports `@freestylejs/ani-gesture` and `@freestylejs/ani-react/gesture`, but its development source-link configuration contains neither entry and omits gesture from `transpilePackages`. The existing source-link suite exits **1**, with **two failed tests**. That suite is a mandatory part of `test:ci`.

This is a concrete failure of task 0.C and the final completion requirement. It predates the r2 retention correction.

No tracked file was modified, created or deleted. Tribunal-generated files were confined to the sandbox temp directory. Final status contains only the supplied untracked `node_modules` entry.

## Authority Coverage

Repository-relative abbreviations:

- **T/** — `.trace/ani_production_grade/`
- **ARCH** — `packages/layout/ARCHITECTURE.md`
- **L/** — `packages/layout/src/`
- **R/** — `packages/react/src/`
- **B/** — `tests/browser/`

| Authority/evidence | Role and included scope | Coverage result |
|---|---|---|
| `T/strategy/final.md`, read first; then `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` | Purpose, measured truth, explicit engines, numbers-only core, thin adapters, truthful degradation and evidence tiers | Read and applied |
| `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md`; supplied AGENTS instructions; `/Users/june/.codex/RTK.md` | Judicial method, severity, disposition and execution restrictions | Applied |
| `T/00_plan.md:3`, `:11`, `:30`, `:58`, `:72` | Final goal, Done means, accepted effects, inventories and folding protocol | Covered |
| `T/01_decisions.md:7–65` | G1–G4, owner decisions, supersessions and REL-1 | Applied |
| `T/01_decisions.md:166`, `:210`, `:233`, `:238` | Drift rulings, E1 including Extension, E1R and CP4 fold | Compared with implementation, documents and tests |
| `T/01_decisions.md:241–318` | Nightly sequence, GT replay, R9 supersession and run-2 regressions | Applied in final precedence order |
| `T/01_decisions.md:322–355` | FINAL corrections and REL-FF | Applied; Firefox waiver distinguished from evidence |
| `T/p0_plan.md` through `p4_plan.md` | Earlier inventories and inherited requirements | Reviewed with tribunals, corrections and current evidence |
| `T/p5_plan.md:16–52` | Primary FINAL acceptance and gates | Full matrix below |
| `T/cp0_trial_result.md` through `cp4_trial_result.md`; `cp2_fold_proof.md`, `cp3_fold_proof.md`, correction logs | Earlier defects, mandates, controls and closure chain | Read and reconciled |
| `T/final_trial_result.md:395–424`; `final_fold_proof.md` | Original FINAL repair requirements and r2 proof | Re-judged below |
| ARCH; `packages/layout/NATIVE_QUALITY.md`; affected READMEs, API references, documentation and changesets | G2 authority hierarchy | Compared with relevant code and evidence |
| `packages/layout/spec/{rows,findings}.json`; `scripts/spec_check.ts` | Contract mapping and dispositions | Independently checked: 279/279 mapped; 13 resolved findings |
| Required P5 history; `git diff 4ca9052 5cbd4c8` | Scope and provenance | Inspected, including all four FINAL folds |
| `T/p5a_gate_*.log`, `p5a_r1/` through `p5a_r4/`, diagnosis/fix logs | Execution evidence and regression dispositions | Revision headers, outcomes, controls and archive equality checked |
| `T/final_judgment.md`, `p5c_rubric.md`, drift and scan reports | Director/helper evidence | Re-evaluated; completion conclusions rejected where identified below |

The moat remains the applicable standard. Browser proxies do not certify real iOS presentation, jsdom does not certify browser geometry, and wall-clock duration does not determine this ruling.

## Judgment Matrix Summary

Counts describe matrix rows, not distinct defects. The same Firefox waiver appears in the inherited inventory and open-fold matrix.

| Requirement group | Rows | PASS | FAIL | WAIVED | BLOCK |
|---|---:|---:|---:|---:|---:|
| Earlier checkpoint inventories | 30 | 28 | 1 | 1 | 0 |
| 5.A | 18 | 18 | 0 | 0 | 0 |
| 5.B | 8 | 7 | 1 | 0 | 0 |
| 5.C | 20 | 15 | 5 | 0 | 0 |
| 5.D | 2 | 1 | 1 | 0 | 0 |
| FINAL gates and records | 8 | 5 | 3 | 0 | 0 |
| Open folds | 4 | 3 | 0 | 1 | 0 |
| Done means | 5 | 2 | 3 | 0 | 0 |
| **Total** | **95** | **79** | **14** | **2** | **0** |

O8 remains an expressly permitted **qualification BLOCK**. Passing its recording requirement does not qualify a device.

## Full Judgment Matrix

### Earlier checkpoint inventories

Earlier FAIL reports remain historical FAIL reports. Their corrections receive completion credit where supported by concrete evidence.

| Item | Requirement, evidence inspected and re-check | Result |
|---|---|---|
| 0.A | Authority revision and 57-row resolution chain; CP1 correction matrix; `T/p5b_drift_matrix.md:177–256`; current spec check | PASS |
| 0.B | L1–L8 and focus corrections; `T/cp0_revert_runs.log`; generated mutation records; current regression tests and browser logs | PASS |
| **0.C** | Every imported workspace package/subpath must be source-linked: `T/p0_plan.md:54–60`. Current aliases omit both gesture entries; dependency list omits gesture. Independent existing suite: **3 pass, 2 fail, exit 1** | **FAIL — FINAL-R2-J-001** |
| 0.D | Coded warning channel, web-inclusive guard, bidirectional catalogue and production sentinel checks | PASS |
| 0.E | CSS-loaded bed inventory, interaction probes, corpus and Mail mutation/restoration; current C/W logs | PASS |
| 0.F | Hang-detector/no-retry policy, P-RUNS amendment and five-run D8 proof in `T/cp0_fix_J007_d8.log` | PASS |
| 1.A | Time origins, dt invariance, WAAPI origin and corrected linear release-step proof; `T/cp1_fix_J002.log`; current tests/logs | PASS |
| 1.B | Deferred StrictMode disposal, synchronous replacement, reveal rebinding and getters; `R/ani/owned.ts:73`; fresh React 18 tier | PASS |
| 1.C | Measured engine checks and held-only baseline correction; `T/cp1_fix_J001.log`; current corpus and unit evidence | PASS |
| 1.D | Four drive outcomes, idempotence, release ordering and adapter types; current drive tests and compilers | PASS |
| 1.E | Single spring conversion, follower/closed-form comparison and documented RK4 distinction | PASS |
| 1.F | Known warning exceptions removed; current StrictMode bed/corpus browser evidence | PASS |
| 1.G | D9 follower origin and X-ENGINE traces; `99d103e`, `d199f0a`; preserved tests and current browser logs | PASS |
| 1.H | Named tie-order regressions and 500-run property assertions; independent results described below | PASS |
| 2.A | Generated alphabet, trajectories, event ledger, shrinking and replay; CP2 controls; current PR evidence and recorded nightly 76/76 | PASS |
| 2.B | FlushSchedule and owed-capture rule; earlier full permutation proofs and current React tiers | PASS |
| 2.C | Rule inventory, checker and negative controls; independent 279/279 and 16 controls | PASS |
| 2.D | Derived velocity/held-size collaborators; extraction and mutation proofs; current I2/I8 regressions | PASS |
| 2.E | O7 spike, named bound and DPR 1/2/3 rows; current C/W logs | PASS |
| 3.A | Production counters, changed writes, allocation and React commit checks; run-4 Tier-0 logs and prior mutation proof | PASS |
| 3.A-FF | Nightly job/fallback retained; execution obligation superseded by `T/01_decisions.md:342–355` | **WAIVED — REL-FF** |
| 3.B | Five CI-shaped A/B records and corrected injection; independently parsed JSON; current decision tests | PASS |
| 3.C | Dev/prod pairs, sentinel registry and historical-baseline ratchet; fresh artifact/size checks | PASS |
| 3.D | Eight-package packed consumer, imports/requires, SSR, declarations and lint; fresh Node checks; packed browser execution from committed logs | PASS |
| 3.E | Visible-N envelope, cap diagnostics and observability; current tests and production count logs | PASS |
| 3.F | Original terminal-retention repairs plus corrected key-restoration ownership; fresh production/source probes and recorded soaks | PASS |
| 4.A | Gesture package, thin hook, migration, velocity contract and corrected quick start; exact snippet independently typechecks | PASS |
| 4.B | A3 channel and tested recipes; current suites, sentinels and retained recipe proof | PASS |
| 4.C | Packed proxy records and truthful DQ-1–DQ-3 BLOCK table; four actual records independently validated and rendered | PASS |
| 4.D | Messages, Folder and App Store smoke/corpus/proxy rows; current C/W logs | PASS |

The earlier defect closure chain is supported by the reviewed correction records:

- CP0 J-001–J-008 → CP1 corrections and controls.
- CP1 J-001/J-002 → CP2 corrections and controls.
- CP2 J-001–J-005 → CP3/CP4 corrections, including corrected-revision workspace validation.
- CP3 J-001/J-002/J-004 → CP4 acceptance; J-003 → REL-FF waiver.
- CP4 J-001 → corrected README and executable example.

The present 0.C failure supersedes the earlier completion credit for the **current** development graph.

### 5.A — Named full-suite executions

Authority: `T/p5_plan.md:16–24`.

These rows assess the enumerated executions. They do not erase the separately demonstrated inherited source-link failure.

| Row | Acceptance item | Evidence inspected and independent re-check | Result |
|---|---|---|---|
| A-01 | Eight library builds | `T/p5a_gate_build.log:1–234`, revision `a91c325`; supplied artifacts independently consumed | PASS |
| A-02 | Vitest coverage/floors | `T/p5a_gate_vitest.log:23–32`, `:169`: 2,589 passed, floors met. Fresh execution/retry limits disclosed below | PASS |
| A-03 | React 18.3 | `T/p5a_gate_react18.log:232`; fresh **185 passed, four skipped**, exit 0 | PASS |
| A-04 | Property tier 500 | `T/p5a_gate_property500.log:22`; fresh 43 passing assertions plus isolated physics retry 14/14, covering the timed-out assertion | PASS |
| A-05 | PR sequence tier | `T/p5a_gate_sequence.log:14`; current PR sequence tests also passed within the fresh broad execution | PASS |
| A-06 | Nightly 10,000 seeds | `T/p5a_gate_sequence_nightly.log:1–19`: 76/76, exit 0; generator budget/source inspected. Fresh repeat stopped as disclosed below | PASS |
| A-07 | Full development Chromium | `T/p5a_gate_browser_chromium.log:2`, `:670`; independently counted **343 PASS, five SKIP, zero FAIL** | PASS |
| A-08 | Full development WebKit | `T/p5a_gate_browser_webkit.log:2`, `:657`; independently counted **330 PASS, 18 SKIP, zero FAIL** | PASS |
| A-09 | Production Tier 0, Chromium | Corresponding log `:3–15`: five passes; counts, allocation and 2/2 React commit budget inspected | PASS |
| A-10 | Production Tier 0, WebKit | Corresponding log `:3–13`: three passes, two CDP-only skips | PASS |
| A-11 | Production qualification, Chromium | Corresponding log `:25–26`: 10 passed, exit 0; producing source inspected | PASS |
| A-12 | Production qualification, WebKit | Corresponding log `:25–26`: 10 passed, exit 0; proxy limitations retained | PASS |
| A-13 | Packed/size/release Node tiers, Node 24/floor; bench checks | `T/p5a_gate_node_tests.log:17–24`, `:67–76`: 64/64; bench log 28/28. Fresh broad Node run: 109 pass, one browser-launch environment failure | PASS |
| A-14 | Package/browser/bench compilers | Selective/full frozen logs; fresh non-incremental compilers pass for all eight packages, browser and both benches | PASS |
| A-15 | Web inputs and full workspace typecheck | `T/p5a_gate_typecheck_full.log:1–2`, `:259–263`: 13/13 uncached, exit 0; fresh web compiler also passes | PASS |
| A-16 | Whole-tree Biome | `T/p5a_gate_biome.log:3`; fresh **672 files**, exit 0, no fixes | PASS |
| A-17 | Spec checker and controls | `T/p5a_gate_spec.log:3–28`; fresh **279/279**, zero finding-only; controls pass | PASS |
| A-18 | Truthful Firefox status and retained nightly job | REL-FF; current records explicitly say unexecuted/waived; `.github/workflows/test.yml:284`; showcase corrected by `5cbd4c8` | PASS |

All run-4 gate logs identify `a91c325`, end with exit 0, and are byte-identical to their `p5a_r4/` copies. Subsequent implementation changes are the README table (`384fe20`) and showcase string (`5cbd4c8`).

### 5.B — Documentation drift

Authority: `T/p5_plan.md:26–32`.

| Row | Acceptance item | Evidence inspected and re-check | Result |
|---|---|---|---|
| B-01 | Authority/claim/evidence/ruling inventory | `T/p5b_drift_matrix.md:42–89`, `:265–376`; scope and limitations inspected | PASS |
| B-02 | Earlier 57 drift resolutions re-verified | Matrix §8, earlier correction chain, relevant current contracts and checker | PASS |
| B-03 | P3/P4 surfaces and P5B-01–16 resolved | Resolution commits and final documents; `4770989` through `818a208`, `75ce8ad` | PASS |
| B-04 | E1/E1R docs match code | `T/p5b_e1_recheck.md`; numeric/container/count helpers, boundary validation, tests and changesets | PASS |
| B-05 | Nightly/GT/R9/run-2 delta follows final rulings | `frameJump`, kept-track regressions, threshold oracle, GT delivery checks and associated controls | PASS |
| B-06 | Changeset claims agree with final behavior | All 26 pending entries inspected; FINAL-J-002 wording now agrees with ARCH:950 and held-size assertions | PASS |
| **B-07** | Zero unresolved final drift | `CONTRIBUTING.md:102` promises every imported React subpath resolves to source. `/gesture` does not; source-link registry also lacks the new package | **FAIL — FINAL-R2-J-001** |
| B-08 | Owner questions and limitations explicit | REL-1 unchanged; O8 BLOCK; REL-FF waiver explicitly distinguished from results | PASS |

### 5.C — Rubric and changesets

Authority: `T/p5_plan.md:34–42`; evidence: `T/p5c_rubric.md`.

| Row | Acceptance item | Evidence inspected and re-check | Result |
|---|---|---|---|
| C-01 | Goal alignment | Current source graph violates inherited 0.C; mandatory CI guard fails | **FAIL — FINAL-R2-J-001** |
| C-02 | Boundary discipline | P5 history/diffs; release config unchanged; no unauthorized tribunal mutations | PASS |
| C-03 | Normal, edge and error correctness | Engine regressions supported; development source configuration fails its explicit contract | **FAIL — FINAL-R2-J-001** |
| C-04 | Required test completeness | Existing mandatory source-link tests are red and omitted from the claimed all-green final inventory | **FAIL — FINAL-R2-J-001** |
| C-05 | Compatibility | Node 24/18 packed checks, declarations and React 18.3 evidence | PASS |
| C-06 | Lifecycle reliability | FINAL-J-001 corrected; retained-group probes collect all departed elements | PASS |
| C-07 | Security/bundle hygiene | Relevant diffs, sentinel/packed checks; library-source trust-surface scan returned no matches | PASS |
| C-08 | Observability | Warning catalogue, diagnostic/cap tests and current production logs | PASS |
| C-09 | Stale TODO/dead-code removals | `75ce8ad`, `ce6a027`; removals inspected; current stale-work scan finds none in library sources | PASS |
| C-10 | Test-only production code removal | `65bfce9`; resolver/helper deletions and shared async reporter inspected; current checks support removal | PASS |
| C-11 | Retained candidates justified | `T/p5c_rubric.md:22–25`; scan classifications, total mappings and public/protected contracts | PASS |
| C-12 | Compatibility paths/wrappers/duplication | Rubric `:26–27`; specified fallbacks and thin adapter boundaries inspected | PASS |
| C-13 | Class-B additions/findings resolved | `1a1898a`, `a9093fb`, `5944853`; E1/E1R failing-first records and current tests | PASS |
| C-14 | Accepted structural effects recorded | `T/00_plan.md:30–36`; corresponding changesets and diffs | PASS |
| C-15 | No unintended integration effects | Gesture migration added development imports without extending the established source graph | **FAIL — FINAL-R2-J-001** |
| C-16 | Performance/size profile gated | Tier-0 evidence, perf/size tests and fresh historical-baseline size CLI | PASS |
| C-17 | Correct packages/bumps; no stale release claims | Pending entries and computed releases inspected; FINAL-J-002 resolved | PASS |
| C-18 | Changeset status recorded | `T/p5c_changesets.log:121`; fresh computation finds 26 changesets and matching releases | PASS |
| C-19 | REL-1 previews; config unchanged | Current/option-(a) computed in memory; config diff empty | PASS |
| C-20 | Completed rubric/release-readiness acceptance | Rubric’s all-green completion conclusion is contradicted by the source-link gate | **FAIL — FINAL-R2-J-001** |

Independent release-plan computation:

| Package | Current config | Option (a) |
|---|---|---|
| Core | 2.1.0 | 2.1.0 |
| Layout | 1.0.0 | 0.3.0 |
| React | 3.0.0 | 3.0.0 |
| Vue / Solid / Svelte | 2.0.1 | 2.0.1 |
| Codemod | 1.0.1 | 1.0.1 |
| Web | 0.3.2 | 0.3.2 |

Gesture remains at manifest version `0.1.0`. REL-1 remains the owner’s decision.

### 5.D — Final tribunal

| Row | Requirement | Evidence | Result |
|---|---|---|---|
| D-01 | Independently judge P0–P5, folds, final goal and Done means | This report’s authority review, complete matrix, source comparison and independent checks | PASS |
| D-02 | FINAL receives PASS, or failed rows are corrected and re-judged | One demonstrated inherited requirement remains incorrect | **FAIL — FINAL-R2-J-001** |

The caller’s preservation of this response supplies the tribunal artifact. No separate report file was created.

### FINAL gates and records

Authority: `T/p5_plan.md:49–52`.

| Row | Gate | Evidence | Result |
|---|---|---|---|
| G-01 | Complete 5.A–5.C and open-fold inventory | Matrices above; current 0.C integration failure remains | **FAIL — FINAL-R2-J-001** |
| G-02 | 5.A’s named command list | Run-4 logs, source equivalence and independent corroboration | PASS |
| G-03 | Drift zero | Current source graph contradicts the documented development contract | **FAIL — FINAL-R2-J-001** |
| G-04 | Rubric passes | Goal, integration and test-completeness conclusions do not hold | **FAIL — FINAL-R2-J-001** |
| G-05 | Changesets audited | 26 entries; corrected wording; matching release-plan computation | PASS |
| G-06 | `final_judgment.md` exists | `T/final_judgment.md:1`; its substantive conclusions independently reviewed | PASS |
| G-07 | Atomic frozen commits | Required P5 history; `eb66737`; records-only successor; non-trace equality with `5cbd4c8` | PASS |
| G-08 | Final progress and explicit open items | `T/03_progress.md:3–12`; O8, REL-1 and REL-FF accurately identified | PASS |

### Open-fold re-judgment

| Fold | Entry criteria and evidence inspected | Result |
|---|---|---|
| **FINAL-J-001, S1** | `a91c325`; `L/scope.ts:8741–8767`, `:8791–8800`, `:9076`; ARCH:1541–1564; base/mutant/fix records; fresh source and production retention probes; R6/held-size/current PR evidence; recorded nightly and C/W soaks | **PASS — closed** |
| **FINAL-J-002, S3** | `2a7ab23`; `.changeset/layout-sequence-findings.md:16` agrees with ARCH:950, newer release note and `drive_held.test.ts:230–265` | **PASS — closed** |
| **CP4-J-001, S1** | `638f609`; `packages/gesture/README.md:23–47`; exact snippet independently typechecks; README-executing tests included in fresh React 18 tier; `T/cp4_fix_J001.log` | **PASS — maintained** |
| **CP3-J-003, S2** | `T/01_decisions.md:342–355`; current records acknowledge baseline/FF1/FF2 were never run; showcase corrected by `5cbd4c8` | **WAIVED — owner REL-FF** |

### Done means

Authority: `T/00_plan.md:11–13`.

| Clause | Evidence | Result |
|---|---|---|
| Every task passes its checkpoint tribunal | Earlier corrections supported, but current 0.C source-link requirement fails | **FAIL — FINAL-R2-J-001** |
| Full suites green on Chromium and WebKit | Run-4 code-equivalent logs: zero failed/known cases | PASS |
| Drift re-run finds zero unresolved drift | Current development graph/document mismatch remains | **FAIL — FINAL-R2-J-001** |
| Final review rubric passes | Required integration and completeness conclusions contradicted | **FAIL — FINAL-R2-J-001** |
| Remaining BLOCKs explicit | O8/DQ-1–DQ-3 retained; REL-1 owned; Firefox closed by waiver | PASS |

## Defects

| ID | Severity | Authority | Finding | Required correction |
|---|---|---|---|---|
| **FINAL-R2-J-001** | **S1** | `T/p0_plan.md:54–60`; `T/00_plan.md:4–13`; `T/p5_plan.md:27–42` | Gesture migration added web workspace imports without extending the development source-link registry. Two existing mandatory CI tests fail | Complete the existing source mappings and transpilation inventory; preserve production resolution and tests; reconcile final records |

**No new S0 engine defect was established.** The previously charged retention and release-note defects are corrected.

### FINAL-R2-J-001 — Gesture migration leaves the development graph incomplete

The current web manifest declares gesture as a workspace dependency at [package.json:15](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/web/package.json:15). Real application imports include both new specifiers at [ios_maps_sheet.tsx:4](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/web/src/components/ios/ios_maps_sheet.tsx:4) and [ios_maps_sheet.tsx:11](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/web/src/components/ios/ios_maps_sheet.tsx:11).

However:

| Required entry | Current result |
|---|---|
| `@freestylejs/ani-gesture` source alias | Missing from `scripts/source_link.mjs:18–26` |
| `@freestylejs/ani-react/gesture` source alias | Missing from the same registry |
| Gesture in `SOURCE_PACKAGES` | Missing from `scripts/source_link.mjs:36–40` |

Independent enumeration found **seven imported workspace specifiers**, with exactly those two missing mappings, and **four workspace dependencies**, with gesture missing from the three-package transpilation list. The generated Turbopack and webpack alias maps likewise contain neither new entry.

The existing command:

```sh
node --test scripts/source_link.test.mjs
```

returned **exit 1: three passed, two failed**:

1. `every workspace specifier the web app imports has a source entry`
2. `every workspace dependency of the web app is source-linked`

The first diagnostic names `@freestylejs/ani-gesture`. The independent complete enumeration also establishes the missing React gesture subpath.

These checks are defined at `scripts/source_link.test.mjs:57–88`. Root `package.json:29` includes `pnpm test:source-link` in `test:ci`; `:36` maps it to this exact command.

The requirement is explicit: `T/p0_plan.md:54–56` includes **every other workspace package the web app imports**. `CONTRIBUTING.md:102` also promises source resolution for every imported React subpath.

Provenance supports an integration omission: migration commit **`600a513`** added gesture dependencies/imports, while the source-link registry’s latest change remains **`96ef016`**. This defect is present at r2 but is **not caused by `a91c325`**.

No browser HMR failure is invented here. The demonstrated facts are the incomplete configuration and the deterministic failure of its existing mandatory guard.

## Defect Disposition

| ID/status | Essential defect and completion impact | Correction/disposition | Re-judgment evidence |
|---|---|---|---|
| **FINAL-R2-J-001 — open, S1** | Application imports and development configuration describe different dependency graphs; inherited 0.C and mandatory CI checks fail | Extend the existing registry/transpilation inventory for the new package and subpath; reconcile documentation and completion records | Existing five-test suite passes unchanged; complete import/dependency inventory matches; dev/prod configuration checks pass |
| FINAL-J-001 — closed | Strong frame bookkeeping previously outlived participant ownership | Departure deletes/transfers marks; empty/disposed scope clears the set; no frame forced | Independent before/after probes and committed browser/unit mutation proof satisfy the mandate |
| FINAL-J-002 — closed | Pending release description contradicted R7 | Corrected wording matches held-size continuation and read counts | Small diff and contract/test reconciliation inspected |
| CP4-J-001 — closed | Quick start formerly used an invalid factory call and unregistered take | Supported factory, explicit registration and teardown retained | Exact snippet typechecks; executable example tests pass |
| CP3-J-003 — waived | Firefox execution/sensitivity remains unproduced | Owner explicitly removes this acceptance obligation through REL-FF | Waiver recorded truthfully; no execution PASS credited |
| O8 — accepted external BLOCK | Physical iOS/Safari qualification lacks instruments | Retain DQ-1–DQ-3 BLOCK and evidence-tier limits | Device evidence is required only to close qualification, not this program gate |

### FINAL-J-001 independent retention result

Each case retains the group, performs no subsequent clock frame, and uses ten elements per control/changed-key branch.

| Boundary | `4ca9052` source: control / key changed | Fixed source | Production dist |
|---|---:|---:|---:|
| Departure with scope populated | 0 / **10 retained** | 0 / **0** | 0 / **0** |
| Last departure | 0 / **10 retained** | 0 / **0** | 0 / **0** |
| Disposal with group referenced | 0 / **10 retained** | 0 / **0** | 0 / **0** |

The current source hash is `f4949122d4685d4c3a18117b0d42dbe2923ee795`, matching the fold’s restoration record.

The browser base and purge-mutant logs identify the retaining `keyRestored Set`; the fixed `KEY_RESTORE` log passes. Existing ENGINE/REACT terminal checks also pass in run 4 at `T/p5a_gate_browser_chromium.log:252–257`.

## Independent Re-checks

Temporary configurations imported repository configurations and redirected caches/coverage to:

`JTMP = /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-final-r2.K7vUFh`

Commands below abbreviate that actual expanded path.

| Check | Command or method actually run | Result |
|---|---|---|
| Freeze/provenance | Required P5 log; `git diff 4ca9052 5cbd4c8`; non-trace comparison with HEAD | Correct target and implementation equivalence |
| **Source-link gate** | `node --test scripts/source_link.test.mjs` | **Exit 1: 3 pass, 2 fail — FINAL-R2-J-001** |
| Complete source inventory | Read web imports/dependencies; compare with `SOURCE_ENTRIES`, `SOURCE_PACKAGES`, generated alias maps | Two missing specifiers; gesture missing from transpilation list |
| Production retention | `node --test tests/release/retention_key.test.ts` | **Exit 0**; all six boundary/control results zero |
| Independent retention before/after | Temporary production-mode source bundles; base scope loaded from `git show 4ca9052:packages/layout/src/scope.ts`; same retained-group probe | Base **exit 1**, changed-key cases retain 10/10; fixed **exit 0**, all zero |
| Broad unit/coverage attempt | `vitest run --config JTMP/full.mts --configLoader runner --coverage` | **2,588 passed; one 60-second Mail hang-detector timeout**. No completed fresh coverage-floor result |
| Mail isolation | Same config, `--maxWorkers 1 packages/web/src/components/ios/__tests__/notifications_mail.test.tsx` | **Exit 0: 7/7** |
| React 18.3 | Temporary import of React 18 config; `vitest run ... packages/react/` | **Exit 0: 185 passed, four skipped** |
| Property 500 | `ANI_PROPERTY_RUNS=500 vitest run ... packages/core/src/__tests__/property`; repeated with bounded workers | 43 passed; physics T2 exceeded the 60-second hang detector |
| Physics 500 isolation | `ANI_PROPERTY_RUNS=500 vitest run ... --maxWorkers 1 --testTimeout 600000 packages/core/src/__tests__/property/physics.test.ts` | **Exit 0: 14/14**; numerical assertions unchanged |
| Bounded coverage repeat | Same full config, `--maxWorkers 2 --testTimeout 600000 --coverage` | Stopped, **exit 130**, after the separate mandatory source-link failure was established |
| Nightly repeat | `ANI_SEQUENCE_SEEDS=10000 vitest run ... sequence seq_react.test.tsx`, including bounded-worker repeat | Stopped, **exit 130**; **not represented as a fresh nightly PASS** |
| Spec checker | `node scripts/spec_check.ts` | **Exit 0: 279 mapped, zero finding-only; all 13 findings resolved** |
| Node/spec/perf/size/release/bundler/report checks | `node --test scripts/spec_check.test.ts bench/perf/*.test.ts bench/size/*.test.ts tests/release/*.test.ts tests/browser/bundle.test.ts tests/browser/qualification_report.test.ts` | **109 pass, one environment failure**: packed Chromium qualification cannot launch |
| Packed imports/SSR/lint | Included in preceding Node run | Node **24.19.0 / 18.16.1**, both conditions, imports/requires, SSR, declarations, publint/attw pass |
| Compiler contexts | `tsc --noEmit --incremental false -p <context>` for eight libraries, browser, both benches; web’s own compiler for web | **All twelve exit 0** |
| Whole-tree Biome | `node_modules/.bin/biome check --diagnostic-level=error .` | **Exit 0: 672 files**, no fixes |
| Historical size gate | `ANI_SIZE_BASE=80e2bb4 node bench/size/check.ts` | **Exit 0: all seven entries fit gzip/brotli budgets** |
| Exact gesture quick start | TypeScript compiler API; exact README fenced block against built declarations | **Zero diagnostics** |
| Changeset previews | Current release-plan API; option (a) supplied in memory | 26 changesets; versions match recorded previews; config untouched |
| Actual proxy records | Current `validate` and `renderMarkdown` on `T/cp4_proxies` JSON | Four valid runs; eight beds/nine measured cases; minimum 30 samples; exact Markdown reproduction |
| A/B records | Parsed accepted `r3–r7` and corrected injection JSON | Five Chromium-deciding passes; injection fails 15/15. One r7 WebKit ratio failure remains nondeciding/advisory |
| Browser launch probes | Direct Playwright Chromium/WebKit launches | **Environment limitation:** Chromium permission failure; WebKit abort |
| Browser-log integrity | Counted result lines, checked headers/exits and run-4 archive equality | C **343/0/5 skipped**; W **330/0/18 skipped**; logs identify `a91c325` |
| Firefox truthfulness | Current records/public-document scan and showcase diff | No Firefox baseline or mutant PASS credited; waiver explicit |
| Worktree integrity | Tracked/staged diffs and porcelain status | No tracked/staged changes; supplied `node_modules` only |

The original unmodified gate configuration remains supported by the committed run-4 coverage and nightly records. The independent timeouts and interrupted repeats are disclosed rather than converted into fresh passes. No defect was charged from wall-clock duration.

Builds, generated-web-input/root workspace execution, full browser suites and completed nightly/coverage-floor results were assessed from committed records where not freshly completed.

## Remediation Order

### FINAL-R2-J-001 — Restore the complete development source graph

1. **Return to task 0.C and the gesture migration integration.**

   Extend the existing `scripts/source_link.mjs` registry with:

   | Specifier | Source entry |
   |---|---|
   | `@freestylejs/ani-gesture` | `packages/gesture/src/index.ts` |
   | `@freestylejs/ani-react/gesture` | `packages/react/src/gesture/index.ts` |

   Include `@freestylejs/ani-gesture` in `SOURCE_PACKAGES`. The existing generator should produce both Turbopack and webpack aliases.

2. **Preserve the established boundaries.**

   Keep source linking development-only and production resolution on built artifacts. Preserve automatic discovery of all web imports/dependencies and the existing production/no-source-manifest assertions.

   Removing imports/dependencies from the guard’s scope, narrowing its scan, or weakening the equality assertions does not repair the defect.

3. **Use the existing validation facility.**

   Run:

   ```sh
   node --test scripts/source_link.test.mjs
   pnpm test:source-link
   ```

   Require **5/5 passing, exit 0**, including actual Next development/production configuration loading.

   Confirm that all seven currently imported workspace specifiers have mappings and all four workspace dependencies are included. Use the existing development-loop procedure to verify an edit through a newly linked gesture path without rebuilding dist; record the result without imposing a wall-clock performance judgment.

4. **Reconcile the final records.**

   Update `CONTRIBUTING.md`’s development-loop inventory and the existing drift matrix, rubric, self-judgment and progress record. Identify the correction commit and this defect’s disposition.

   Refresh affected configuration/typecheck/lint/spec checks. Reissue the FINAL gate inventory at the corrected revision, explicitly identifying any reused records and their source equivalence. Apply the existing eight-library-build/web-typecheck scope in `T/01_decisions.md:319–320`.

No engine redesign, release-version decision, Firefox execution, push or publication is ordered.

O8 remains recorded BLOCK. Closing it requires the actual devices/instruments and identity-bearing evidence specified by `NATIVE_QUALITY.md:67–83`; it is outside this correction.

## Fix Proof Report Requirements

Submit the proof in the conversation or existing program-report location before re-judgment. Include:

- Corrected revision, atomic commit and changed files.
- Root cause: migration imports were added without updating the development registry.
- Exact mapping/transpilation changes and preservation of development/production separation.
- Before/after output from the unchanged five-test source-link suite.
- Complete imported-specifier/workspace-dependency reconciliation.
- The focused development-loop verification method and outcome.
- Affected validation commands, exit codes and results.
- Updated drift/rubric/judgment/progress references.
- Mapping to 0.C, 5.B, 5.C, FINAL gates and Done means.
- Provenance and justification for reused runtime records.
- Residual limitations, retaining REL-FF as a waiver, O8 as BLOCK and REL-1 as an owner decision.

No new standalone harness or evidence framework is required.

## Re-Judgment Entry Criteria

The original FINAL criteria at `T/final_trial_result.md:415–424` are disposed as follows:

| Original criterion | r2 disposition |
|---|---|
| 1. Ownership-boundary retention correction | Satisfied |
| 2. Retained-group regression fails before and passes after | Satisfied, independently reproduced |
| 3. R6, held-size, nightly and affected browser/soak evidence | Satisfied by current tests and corrected-revision committed records |
| 4. Reconciled release notes and final records | FINAL-J-002 satisfied; records now require the newly identified source-link correction |
| 5. Inspectable corrected-revision final gates | Available; inherited source-link failure prevents overall acceptance |
| 6. Firefox execution/sensitivity | Superseded by owner waiver REL-FF; no execution PASS substituted |

The next re-judgment requires:

1. Inspectable atomic correction for FINAL-R2-J-001.
2. The unchanged source-link suite passing **5/5**.
3. Both new entries present in development alias maps and gesture present in the transpilation inventory.
4. Production resolution and published-manifest checks still passing.
5. Accurate updated final records and affected validation proof.
6. Continued support for the closed retention, release-note and quick-start folds.

The verdict remains **FAIL** while the source-link requirement or its existing tests fail. Required correction/proof that cannot be inspected would leave the affected row **BLOCK**.

Firefox proof is not an entry condition. O8 and REL-1 may remain in their expressly authorized states.

## Final Ruling

**FINAL r2 is rejected as complete because of FINAL-R2-J-001, S1.**

The requested FINAL-J-001 and FINAL-J-002 repairs are accepted. CP4-J-001 remains accepted. CP3-J-003 is closed by the owner’s waiver, and O8 remains truthfully recorded as BLOCK.

The outstanding repair is narrow: integrate the gesture package and React gesture subpath into the existing development source graph, make its mandatory tests pass, and return accurate proof and final records for re-judgment.