# Tribunal Report: FINAL (r3)

## Verdict

- **Result: TRIBUNAL PASS**
- **Target:** `3a048f5bbc2c0ed875259d519b56587ee928e0ea`, records above FINAL r3 merge **`76122e3`**.
- **Implementation:** equivalent to **`72466e9`** outside `.trace/`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review completed:** 2026-11-16, 16:38 KST.
- **Findings:** no outstanding S0, S1 or S2 defect; one accepted, nonblocking S3 comment note.
- **Remediation required:** none for checkpoint acceptance.

**FINAL-R2-J-001 passes re-judgment.** Both gesture specifiers are source-linked, gesture is included in transpilation, and the unchanged source-link suite independently passes **5/5**. Production configuration and published-manifest guards also pass.

**FINAL-J-001, FINAL-J-002 and CP4-J-001 remain accepted.** CP3-J-003 is **closed by owner waiver REL-FF**, without crediting a Firefox execution result. O8 remains a recorded **device-qualification BLOCK**. REL-1 remains the owner’s release-version decision.

No tracked file was modified, created or deleted. Tribunal-generated files were confined to temporary storage. Final Git status contains only the supplied untracked `node_modules` entry.

## Authority Coverage

Repository-relative abbreviations:

- **T/** — `.trace/ani_production_grade/`
- **ARCH** — `packages/layout/ARCHITECTURE.md`
- **C/** — `packages/core/src/`
- **L/** — `packages/layout/src/`
- **R/** — `packages/react/src/`
- **B/** — `tests/browser/`

| Authority/evidence | Role and included scope | Coverage result |
|---|---|---|
| `T/strategy/final.md:1`, followed by `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` | Purpose, measured truth, explicit engines, numbers-only core, thin adapters, truthful degradation and evidence tiers | Read and applied |
| `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md:1`; supplied AGENTS instructions; `/Users/june/.codex/RTK.md:1` | Judicial method, severity, disposition and execution restrictions | Applied |
| `T/00_plan.md:3`, `:11`, `:30`, `:58`, `:72` | Final goal, Done means, accepted effects, phase inventory and folding protocol | Covered |
| `T/p0_plan.md:9` through `p4_plan.md:81` | Earlier task inventories and checkpoint dependencies | Reviewed against tribunals, corrections and current evidence |
| `T/p5_plan.md:16`, `:26`, `:34`, `:44`, `:49` | Primary FINAL requirements, acceptance and gates | Full matrix below |
| `T/01_decisions.md:7`, `:49`, `:65` | G1–G4, owner decisions, supersessions and REL-1 | Applied |
| `T/01_decisions.md:166`, `:210`, `:227`, `:233`, `:238` | Drift rulings, E1, Extension, E1R and CP4 fold | Compared with implementation, documentation and tests |
| `T/01_decisions.md:241`, `:245`, `:250`, `:274`, `:282`, `:307` | Nightly sequence, GT replay, fix rulings, R9 supersession and run-2 regressions | Applied in final precedence order |
| `T/01_decisions.md:322`, `:342`, `:357` | FINAL repairs, REL-FF and source-link ruling | Individually re-judged |
| `T/cp0_trial_result.md:1` through `cp4_trial_result.md:1`; `cp1_judgment.md:37`; `cp2_fold_proof.md:1`; `cp3_fold_proof.md:1`; `cp4_fix_J001.log:1` | Earlier mandates, controls and closure chain | Read and reconciled with underlying correction evidence |
| `T/final_trial_result.md:395`; `final_fold_proof.md:19` | Original FINAL repair and proof obligations | Continued satisfaction confirmed |
| `T/final_trial_result_r2.md:365`, `:403`, `:421`; `final_fold_proof_r2.md:1` | r2 correction mandate and six re-entry criteria | All satisfied |
| ARCH; `packages/layout/NATIVE_QUALITY.md:1`; affected READMEs, API references, docs and changesets | G2 contract hierarchy | Applied; qualification limits preserved |
| `packages/layout/spec/rows.json:1`, `findings.json:1`; `scripts/spec_check.ts:1` | Contract mapping and finding dispositions | Independently checked: 279/279 mapped; all 13 findings resolved |
| P5 history; `git diff 4ca9052 72466e9`; corrected-revision comparisons | Scope, atomicity and provenance | Inspected |
| `T/p5a_gate_*.log:1`, run archives, diagnosis/fix logs and `final_r2_j001/` | Execution evidence | Headers, outcomes, controls and applicability checked |
| `T/final_judgment.md:1`, `p5c_rubric.md:1`, drift/scan/change reports | Director/helper evidence | Re-evaluated; conclusions were not assumed |

The tribunal applied the revised contracts, including R9’s supersession. It did not reinstate withdrawn oracle rules, require waived Firefox evidence, equate jsdom with browser geometry, or treat desktop proxies as physical-device qualification.

## Judgment Matrix Summary

Counts describe matrix rows, not distinct defects. The Firefox waiver appears in both the inherited inventory and fold matrix.

| Requirement group | Rows | PASS | FAIL | WAIVED | BLOCK |
|---|---:|---:|---:|---:|---:|
| Earlier inventories, including supplemental timing rows | 32 | 31 | 0 | 1 | 0 |
| 5.A | 19 | 19 | 0 | 0 | 0 |
| 5.B | 8 | 8 | 0 | 0 | 0 |
| 5.C | 20 | 20 | 0 | 0 | 0 |
| 5.D | 2 | 2 | 0 | 0 | 0 |
| FINAL gates and records | 8 | 8 | 0 | 0 | 0 |
| Fold re-judgment | 5 | 4 | 0 | 1 | 0 |
| Done means | 5 | 5 | 0 | 0 | 0 |
| **Total** | **99** | **97** | **0** | **2** | **0** |

O8 remains an expressly permitted **qualification BLOCK**. Its recording requirement passes; the devices are not qualified.

## Full Judgment Matrix

### Earlier checkpoint inventories

Historical FAIL reports remain historical FAIL reports. Completion credit below comes from their corrections, controls and applicable current verification.

| Item | Requirement and evidence inspected | Independent re-check / assessment | Result |
|---|---|---|---|
| 0.A | Authority revision and 57-row resolution chain; `T/cp1_judgment.md:37`; `T/p5b_drift_matrix.md:186` | Resolution chain, final rulings and current 279-rule checker reconciled | PASS |
| 0.B | L1–L8 and focus corrections; `T/cp0_revert_runs.log:1`; `T/p2a_mutation_gate.json:1` | All original reversion outcomes inspected; generated kills and current regressions retained | PASS |
| 0.C | Complete development source graph and dist boundary; `T/p0_plan.md:54`; `scripts/source_link.mjs:18` | Seven imported specifiers, four dependencies, both alias maps and unchanged five-test suite pass | **PASS — FINAL-R2-J-001 closed** |
| 0.D | Coded warnings and web-inclusive guard; `T/cp1_judgment.md:42`; warning catalogue tests | Fresh full unit and production sentinel checks pass | PASS |
| 0.E | CSS-loaded bed inventory, interaction probes and Mail mutation; `T/cp0_fix_J007_mail.log:15` | Mutant/restoration proof inspected; current C/W bed and corpus records pass | PASS |
| 0.F | Hang-detector/no-retry policy, P-RUNS and D8 stability; `T/p0_plan.md:110`; `T/cp0_fix_J007_d8.log:1` | Adopted counts, ten consecutive browser runs and fresh property tiers verified | PASS |
| 1.A | Time origins, dt invariance, WAAPI origin and release step; `T/cp1_fix_J002.log:1` | Exact linear-step proof and zero-delta control retained; fresh unit suite passes | PASS |
| 1.B | StrictMode ownership, replacement, disposal and getters; `T/cp1_trial_result.md:87` | Fresh React 19/full suite and React 18.3 tier pass | PASS |
| 1.C | Measured engine checks and held-only baseline repair; `T/cp1_fix_J001.log:1` | Failing-first variants, later true-positive control and C/W corpus proof inspected; current tests pass | PASS |
| 1.D | Drive outcomes, idempotence, ordering warning and adapter types; `T/p1_plan.md:93` | Current drive tests, declarations and compiler contexts pass | PASS |
| 1.E | Single spring conversion and closed-form comparison; `C/physics/__tests__/spring_constants.test.ts:1` | Fresh unit/property results and documented numerical distinction support the contract | PASS |
| 1.F | Known warning exceptions removed; `T/cp1_judgment.md:33` | Current full C/W records contain zero known failures | PASS |
| 1.G | D9 follower origin and X-ENGINE; `T/p1_plan.md:117` | Current unit rows pass; C/W X_ENGINE records at `T/p5a_gate_browser_chromium.log:242` and WebKit `:240` pass | PASS |
| 1.H | Named tie-order regressions and 500-run tier; `T/p1_plan.md:141` | Fresh complete property tier: 44/44, exit 0 | PASS |
| 2.A | Generated alphabet, trajectories, event multiset, replay and shrinking; `T/cp2_fold_proof.md:16`, `:76` | Correction controls inspected; fresh PR/default and nightly tiers pass | PASS |
| 2.B | FlushSchedule, owed capture and ordering permutations; `T/cp2_trial_result.md:87` | Earlier full permutation/mutant proof reconciled with current adapter tests and both React tiers | PASS |
| 2.C | Rule inventory, checker and controls; `T/p2_plan.md:48` | Fresh 279/279 mappings and 16 negative controls pass; 13 findings resolved | PASS |
| 2.D | Single sources for velocity and held-size adoption; `T/cp2_fold_proof.md:76` | Extraction/mutation chain inspected; current I2/I8 regressions pass | PASS |
| 2.E | O7 spike, decision and named bound; `T/01_decisions.md:24` | DPR 1/2/3 C/W rows retained and passing in current browser records | PASS |
| 3.A | Production counters, writes, allocation and React commit gate; `T/p5a_gate_prod_tier0_chromium.log:3` | Exact count/budget records and prior gate mutations inspected | PASS |
| 3.A-FF | Firefox execution obligation | `T/01_decisions.md:342` explicitly removes it from program acceptance; job remains present | **WAIVED — REL-FF** |
| 3.B | Relative A/B protocol and sensitivity; `T/p3b_results/ab_unchanged_ci_r3.json:1` through r7 | Five deciding runs independently parsed: 15/15 Chromium scenarios pass each; injected slowdown fails 15/15 | PASS |
| 3.C | Dev/prod pairs, sentinels and historical size authorization; `T/cp3_fold_proof.md:6` | Fresh packed/sentinel/ratchet checks pass; actual historical-baseline size CLI passes | PASS |
| 3.D | Eight-package packed consumer, entries, SSR, declarations and lint; `T/p5a_gate_node_tests.log:13` | Fresh Node 24/18 artifact checks pass; packed-browser execution assessed from applicable committed proof | PASS |
| 3.E | Visible-N envelope and cap observability; `T/p3_plan.md:65` | Fresh envelope tests pass; N2000 and cliff count records agree | PASS |
| 3.F | Terminal resource release and key-restore retention; ARCH `:1541` | Terminal mutants inspected; fresh production retention test collects all six control/scenario branches | PASS |
| 3.G | Supplemental pair origins and reduced-motion replanning; `T/cp3_trial_result.md:172` | Preserved time-origin tests pass in fresh full suite; prior mutation disposition remains applicable | PASS |
| 3.G-R | Reachable size-continuation regression; `T/cp3_trial_result.md:178` | Current time-origin coverage and recorded sensitivity remain supported | PASS |
| 4.A | Gesture package, migration, thin hook and usable quick start; `packages/gesture/README.md:23` | Exact snippet has zero compiler diagnostics; executable README tests pass on both React tiers | PASS |
| 4.B | A3 channel and tested recipes; `T/cp4_trial_result.md:87` | Current recipe, warning and production-silence checks pass | PASS |
| 4.C | Packed production proxies and truthful device record; `packages/layout/NATIVE_QUALITY.md:67` | Four actual records validate; eight beds, minimum 30 samples; Markdown reproduced exactly | PASS |
| 4.D | Messages, Folder and App Store scenes; `T/cp4_trial_result.md:122` | Current C/W smoke/corpus records and packed proxy records support completion | PASS |

The closure chain remains supported:

- CP0 J-001–J-008 → CP1 corrections and controls.
- CP1 J-001/J-002 → CP2 corrections and controls.
- CP2 J-001–J-005 → CP3/CP4 corrections, including corrected-revision workspace validation.
- CP3 J-001/J-002/J-004 → accepted corrections; J-003 → owner waiver.
- CP4 J-001 → corrected and executable README.
- Original FINAL and r2 defects → individually disposed below.

### 5.A — Full suites and mandatory CI components

Authority: `T/p5_plan.md:16`.

| Row | Acceptance item | Evidence inspected and independent re-check | Result |
|---|---|---|---|
| A-01 | Build all eight library packages | `T/p5a_gate_build.log:1`, `:234`, revision `a91c325`; supplied dists independently consumed by packed/declaration tests | PASS |
| A-02 | Vitest coverage and all floors | `T/p5a_gate_vitest.log:23`; fresh **213 files, 2,589 tests**, exit 0; overall **96.92/88.88/98.30/98.04** | PASS |
| A-03 | React 18.3 tier | `T/p5a_gate_react18.log:232`; fresh **185 passed, four skipped**, exit 0 | PASS |
| A-04 | Property tier at 500 | `T/p5a_gate_property500.log:1`; fresh **44/44**, exit 0 | PASS |
| A-05 | PR sequence tier | `T/p5a_gate_sequence.log:14`; current generated PR assertions also pass in fresh full suite | PASS |
| A-06 | Nightly 10,000-seed tier | `T/p5a_gate_sequence_nightly.log:1`; fresh `ANI_SEQUENCE_SEEDS=10000`: **76/76**, exit 0 | PASS |
| A-07 | Full development Chromium | `T/p5a_gate_browser_chromium.log:2`, `:670`: independently counted **343 PASS, five SKIP, zero FAIL/KNOWN** | PASS |
| A-08 | Full development WebKit | `T/p5a_gate_browser_webkit.log:2`, `:657`: independently counted **330 PASS, 18 SKIP, zero FAIL/KNOWN** | PASS |
| A-09 | Production Tier 0, Chromium | `T/p5a_gate_prod_tier0_chromium.log:3`: five passes; allocation within 1765/316 KiB, exact reads/writes, React 2/2 counts | PASS |
| A-10 | Production Tier 0, WebKit | Corresponding log `:3`: three passes, two explicitly CDP-only skips; engine-specific computed-style counts inspected | PASS |
| A-11 | Production qualification, Chromium | `T/p5a_gate_prod_qualification_chromium.log:3`, `:25`: 10 passes; source-proxy provenance and advisory labels explicit | PASS |
| A-12 | Production qualification, WebKit | Corresponding log `:3`, `:25`: 10 passes; timestamp and presentation limitations retained | PASS |
| A-13 | Packed-artifact, release and size Node tiers on Node 24/floor | `T/p5a_gate_node_tests.log:17`, `:21`, `:41`, `:67`: 64/64; fresh broad run has 109 passes and one browser-launch environment failure. Node 24.19.0/18.16.1 artifact checks pass; Svelte CJS exception remains documented | PASS |
| A-14 | Every package, browser and bench compiler | `T/p5a_gate_typecheck.log:1`; full frozen log; fresh non-incremental compilers pass for eight libraries, browser and both benches | PASS |
| A-15 | Generated web inputs, web compiler and full workspace command | `T/p5a_gate_typecheck_full.log:1`, `:259`: 13/13 uncached tasks, exit 0; corrected-revision web check at `final_r2_j001/affected.log:39`; fresh web compiler passes | PASS |
| A-16 | Whole-tree Biome | `T/p5a_gate_biome.log:3`; fresh **672 files**, exit 0, no fixes | PASS |
| A-17 | Spec checker and negative controls | `T/p5a_gate_spec.log:3`; fresh **279/279**, zero finding-only, 13 resolved findings; **16/16** controls | PASS |
| A-18 | Every Node step of `test:ci` covered | `T/cp_gates.sh:30`; `final_r2_j001/affected.log:14`; `ci_test:bench-layout.log:170`; fresh source-link, broad Node and bench checks cover all six steps | PASS |
| A-19 | Truthful Firefox status and retained nightly job | `T/01_decisions.md:342`; `.github/workflows/test.yml:284`; current records say waived/unexecuted, without claiming a pass | PASS |

**Evidence applicability:** every `p5a_gate_*.log` identifies `a91c325`, ends with exit 0, and is byte-identical to its `p5a_r4/` copy. After that revision, the non-trace changes are four files: a README table, one showcase label, `scripts/source_link.mjs` and CONTRIBUTING. No library runtime, oracle, test case or eight-library build configuration changed.

Relative to the r2 records commit `8ebbbd6`, the only non-trace changes are the source-link registry and CONTRIBUTING. The engine hash remains:

```text
packages/layout/src/scope.ts
f4949122d4685d4c3a18117b0d42dbe2923ee795
```

This supports reuse of the runtime/browser records while requiring—and obtaining—fresh affected development-configuration checks.

### 5.B — Documentation drift

Authority: `T/p5_plan.md:26`.

| Row | Acceptance item | Evidence inspected and re-check | Result |
|---|---|---|---|
| B-01 | Authority → claim → evidence → drift → ruling inventory | `T/p5b_drift_matrix.md:42`, `:79`, `:91`, `:290`; method and stated limits inspected | PASS |
| B-02 | Earlier 57 rows re-verified | Matrix `:186`; resolution chain and corresponding final contracts reconciled | PASS |
| B-03 | P3/P4 surfaces and P5B-01–16 resolved | Matrix `:265`, `:357`; resolution commits `4770989` through `818a208`, plus `75ce8ad`, inspected | PASS |
| B-04 | E1/Extension/E1R docs agree with implementation | `T/p5b_e1_recheck.md:22`, `:143`; numeric/container/count helpers, boundary validation, changesets and current tests | PASS |
| B-05 | Nightly, GT, R9 and run-2 delta follows final rulings | `T/p5a_nightly_fix.log:183`, `:267`; `p5a_gt_flake.log:1`; current `frameJump`, kept-track and delivered-event predicates inspected. S3 note below is nonblocking | PASS |
| B-06 | Changeset claims match final behavior | All 26 pending entries inspected; `layout-sequence-findings.md:16` now agrees with ARCH `:950` and held-size tests | PASS |
| B-07 | Zero unresolved authority drift, including FINAL/r2 delta | Matrix `:365`, `:378`; ownership clauses, README row, showcase claim and development graph reconciled | PASS |
| B-08 | Owner questions and evidence limits explicit | REL-1 unchanged; O8 BLOCK; REL-FF distinctly recorded as waiver | PASS |

The drift report’s own sampling limitations were not converted into proof of every possible behavior. Acceptance rests on the inventory, resolved findings, relevant source/diffs, contract mappings, sensitivity records and applicable suite evidence.

### 5.C — Final rubric and changesets

Authority: `T/p5_plan.md:34`; rubric: `T/p5c_rubric.md:3`.

| Row | Acceptance/rubric item | Evidence inspected and re-check | Result |
|---|---|---|---|
| C-01 | Goal alignment | Corrected source graph, retention contract and complete gate mapping | PASS |
| C-02 | Boundary discipline | P5 history/diffs; release config unchanged; tribunal tracked tree unchanged | PASS |
| C-03 | Normal, edge and error correctness | Fresh full/property/sequence suites; E1/E1R boundary tests; corrected retention probe | PASS |
| C-04 | Required test completeness | Original source-link guards retained; `test:release` includes retention; every mandatory CI Node component covered | PASS |
| C-05 | Compatibility | Fresh Node 24/18 packed checks, strict declarations, 12 compiler contexts and React 18.3 | PASS |
| C-06 | Lifecycle reliability | Production retention test passes with groups retained and no subsequent clock frame; existing outcome/disposal tests pass | PASS |
| C-07 | Runtime trust surface and bundle hygiene | Library-source network/eval/storage scan finds no matches; production sentinels and packed checks pass | PASS |
| C-08 | Observability | Warning catalogue, diagnostic/cap tests and production count records | PASS |
| C-09 | Stale TODO/dead-code removals | `75ce8ad`, `ce6a027`; current library stale-work-marker scan finds none | PASS |
| C-10 | Test-only production code removal | `65bfce9` diff inspected: resolver/helper deletions and shared async reporter; current suite/compiler results support removal | PASS |
| C-11 | Retained candidates justified | `T/p5c_rubric.md:22`; public/protected contracts, total mappings and raw-plan sort justification retained | PASS |
| C-12 | Compatibility paths, wrappers and duplication | Rubric `:26`; specified degradation/fallback paths and thin adapter boundaries remain justified | PASS |
| C-13 | Class-B additions and resulting findings resolved | `1a1898a`, `a9093fb`, `5944853`; E1/E1R failing-first records and current tests | PASS |
| C-14 | Accepted structural effects recorded | `T/00_plan.md:30`; changesets and associated implementation diffs | PASS |
| C-15 | No unintended integration effect remains | r2 source-graph omission corrected; prior retention regression closed; affected validation passes | PASS |
| C-16 | Performance and size profile gated | Tier-0 records, fresh perf/size tests and historical-baseline size CLI pass | PASS |
| C-17 | Correct packages/bumps, no stale release claims | All pending entries inspected; FINAL-J-002 wording corrected; ruled patch classifications preserved | PASS |
| C-18 | Changeset status recorded | `T/p5c_changesets.log:121`; fresh release-plan computation finds **26 changesets**, matching recorded releases | PASS |
| C-19 | REL-1 previews recorded; config unchanged | Current and option-(a) plans computed in memory; `.changeset/config.json` diff from CP4 is empty | PASS |
| C-20 | Completed rubric and release-readiness acceptance | Rubric’s fold addendum `:57`, current source-link correction and verified final inventory support acceptance | PASS |

Independent release-plan computation:

| Package | Current config | Option (a) |
|---|---|---|
| Core | 2.1.0 | 2.1.0 |
| Layout | 1.0.0 | 0.3.0 |
| React | 3.0.0 | 3.0.0 |
| Vue / Solid / Svelte | 2.0.1 | 2.0.1 |
| Codemod | 1.0.1 | 1.0.1 |
| Web | 0.3.2 | 0.3.2 |

Gesture remains at manifest version **0.1.0** under the recorded initial-release ruling. No REL-1 option was selected.

### 5.D — Final tribunal

| Row | Requirement | Evidence | Result |
|---|---|---|---|
| D-01 | Independently judge P0–P5, every fold, final goal and Done means | This report’s authority reconstruction, matrices, source/log inspection and fresh checks | PASS |
| D-02 | FINAL receives PASS, or prior failures are folded and re-judged | All r2 re-entry criteria satisfied; earlier folds remain supported; this ruling accepts FINAL r3 | PASS |

The caller’s preservation of this response supplies the tribunal artifact. No separate report file was created.

### FINAL gates and records

Authority: `T/p5_plan.md:49`.

| Row | Gate | Evidence inspected | Result |
|---|---|---|---|
| G-01 | Complete 5.A–5.C and fold inventory | Full matrices above | PASS |
| G-02 | Complete 5.A command list | Run-4 records, corrected-revision affected checks and fresh corroboration | PASS |
| G-03 | Drift zero | Resolved P5B/E1R/final deltas; current source/configuration reconciliation | PASS |
| G-04 | Rubric passes | All 20 rubric/acceptance rows above supported | PASS |
| G-05 | Changesets audited | 26 entries, matching release computation and corrected held-size wording | PASS |
| G-06 | `final_judgment.md` exists and identifies current line | `T/final_judgment.md:5`, `:8`, `:86` | PASS |
| G-07 | Atomic frozen commits | P5 history; focused `72466e9`; merge `76122e3`; records-only successor; tree comparisons | PASS |
| G-08 | Final progress and explicit open items | `T/03_progress.md:301`; O8, REL-1 and REL-FF accurately distinguished | PASS |

### Fold re-judgment

| Fold | Entry criteria and inspected proof | Result |
|---|---|---|
| **FINAL-R2-J-001, S1** | `72466e9`; both entries at `scripts/source_link.mjs:23`, `:26`, gesture transpilation at `:40`; unchanged suite passes 5/5; actual Next development/production loading, manifest guard, complete inventory, dev-loop propagation and affected checks inspected | **PASS — closed** |
| **FINAL-J-001, S1** | `a91c325`; `L/scope.ts:8741`, `:8758`, `:8791`; production regression passes all departure/last/dispose control branches. Base and purge-mutant failures, restored hashes, R6/held-size and C/W suite proof inspected | **PASS — maintained** |
| **FINAL-J-002, S3** | `2a7ab23`; `.changeset/layout-sequence-findings.md:16` agrees with ARCH `:950` and final R7 behavior | **PASS — maintained** |
| **CP4-J-001, S1** | `638f609`; supported factory, explicit registration and teardown at `packages/gesture/README.md:23`; exact snippet independently typechecks; README-executing tests pass on React 19/18 | **PASS — maintained** |
| **CP3-J-003, S2** | `T/01_decisions.md:342`; baseline and FF1/FF2 remain unproduced, explicitly disclosed. Owner removes Firefox from acceptance; nightly job retained | **WAIVED — REL-FF** |

The retention correction releases bookkeeping ownership at departure/empty/dispose boundaries without forcing a frame. Registered descendants inherit a departed ancestor’s restore mark; live holds retain their separately set `keyRebase` behavior. The current engine hash matches the accepted restoration hash.

The development-loop proof establishes source resolution and edit propagation into served chunks without rebuilding dist or restarting the server. It does **not** claim observation of a browser-side hot-reload event: `T/final_fold_proof_r2.md:124` states that limitation.

### Done means

Authority: `T/00_plan.md:11`.

| Clause | Evidence | Result |
|---|---|---|
| Every task passes its checkpoint tribunal | Proven correction chain, current inventory and closed FINAL/r2 folds; Firefox obligation explicitly waived | PASS |
| Full suites green on Chromium and WebKit | Applicable run-4 full-browser records; zero failed/known cases; fresh unit/coverage/property/nightly corroboration | PASS |
| Documentation-drift re-run finds zero unresolved authority drift | P5B/E1R resolution chain and final deltas, including source linking | PASS |
| Final review rubric passes | All rubric rows assessed above | PASS |
| Remaining BLOCKs are explicit | O8/DQ-1–DQ-3 remain BLOCK; REL-1 owner decision and REL-FF waiver are separately recorded | PASS |

## Defects

No outstanding S0, S1 or S2 defect was established.

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| **FINAL-R3-N-001** | **S3, accepted** | `tests/browser/cases/gesture.ts:277` still summarizes timed replay as the trace’s “closed form.” The detailed explanation at `:89` and executable checks at `:243`, `:255` correctly implement the delivered-event contract and GT ruling | Nonblocking internal test-comment clarity note. Optional wording alignment; no code or gate correction required |

This note is not a contradictory public API or engine contract. The operative test, detailed explanation and output labels are accurate; it does not reopen 5.B’s authority-drift gate.

## Defect Disposition

| Item | Essential issue | Current disposition | Supporting evidence |
|---|---|---|---|
| FINAL-R2-J-001 | Development imports and source-link registry differed | **Closed** by extending the existing registry and transpilation inventory, preserving production dist resolution | Fresh unchanged suite 5/5; inventory and alias-map reconciliation; `72466e9` |
| FINAL-J-001 | Frame bookkeeping outlived participant ownership | **Closed, acceptance maintained** | Ownership-boundary purge, production retention pass, recorded base/mutant failures and current engine identity |
| FINAL-J-002 | Pending release wording contradicted R7 | **Closed, acceptance maintained** | Corrected changeset, ARCH and held-size test agreement |
| CP4-J-001 | Quick start used an invalid factory call and unregistered take | **Closed, acceptance maintained** | Exact snippet compiles and executable gesture-to-drive tests pass |
| CP3-J-003 | Firefox execution/sensitivity absent | **Closed by owner waiver**, without an execution PASS | REL-FF explicitly records absent evidence and revised target set |
| FINAL-R3-N-001 | Short internal test comment lags the revised predicate | **Accepted S3 note** | Detailed explanation and actual assertions are correct |
| O8 | Physical iOS/Safari qualification lacks devices/instruments | **External BLOCK retained by design** | `NATIVE_QUALITY.md:67–83`; no fabricated device result |
| REL-1 | Release versions require owner selection | **Open owner decision retained** | Both previews recorded; release configuration unchanged |

## Independent Re-checks

Temporary configuration and output root:

```text
JTMP = /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-final-r3.D2i5jt
```

Temporary Vitest configurations import repository configurations and redirect cache/coverage output into `JTMP`. Assertions, budgets and coverage thresholds were retained.

| Check | Command or method actually run | Result |
|---|---|---|
| Freeze and provenance | Required P5 `git log`; specified fold diff; commit metadata; non-trace comparisons against `72466e9`, `a91c325` and `8ebbbd6` | Correct target, focused correction and applicable runtime records |
| Source-link gate | **`pnpm test:source-link`** | **Exit 0: 5/5** |
| Complete source inventory | Scan web imports/dependencies; inspect `SOURCE_ENTRIES`, `SOURCE_PACKAGES` and both generated alias maps | Seven imported specifiers and four workspace dependencies covered; both gesture mappings correct |
| Full unit coverage | `node_modules/.bin/vitest run --config JTMP/full.mts --configLoader runner --no-cache --maxWorkers 2 --coverage` | **Exit 0: 213 files, 2,589 tests; all configured floors met** |
| React 18.3 | Vitest with `JTMP/react18.mts`, same loader/cache/worker flags, `packages/react/` | **Exit 0: 185 passed, four skipped** |
| Property 500 | `ANI_PROPERTY_RUNS=500` with temporary full config, targeting `packages/core/src/__tests__/property` | **Exit 0: 44/44** |
| Sequence nightly | `ANI_SEQUENCE_SEEDS=10000 ANI_SEQUENCE_GATE_OUT=JTMP/nightly-findings.jsonl` with temporary full config, targeting vanilla sequence and React sequence files | **Exit 0: seven files, 76/76** |
| Spec checker | `node scripts/spec_check.ts` | **Exit 0: 279 mapped, zero finding-only; all 13 findings resolved** |
| Broad Node checks | `node --test scripts/spec_check.test.ts bench/perf/*.test.ts bench/size/*.test.ts tests/release/*.test.ts tests/browser/bundle.test.ts tests/browser/qualification_report.test.ts`, with npm cache redirected into temp | **109 pass; one environment failure:** packed Chromium qualification cannot launch |
| Initial Node attempt | Same broad group before npm-cache redirection | Consumer setup encountered inaccessible default npm cache; corrected invocation above completed the artifact checks |
| Production retention | `tests/release/retention_key.test.ts`, included in broad Node run | **Pass:** all six retained-group/control branches collect their departed elements |
| Packed imports/SSR/lint/declarations | Included in broad Node group | Node **24.19.0 and 18.16.1**, both conditions, public entries, SSR, strict declarations, publint/attw and packaging controls pass |
| Bench-layout self-tests | **`pnpm test:bench-layout`** with temp npm cache | **Exit 0: 169/169** |
| Compiler contexts | `tsc --noEmit --incremental false -p <context>` for eight libraries, browser, layout bench, perf bench and web; web uses its own compiler | **All 12 exit 0** |
| Whole-tree Biome | `node_modules/.bin/biome check --diagnostic-level=error .` | **Exit 0: 672 files**, no fixes |
| Historical size gate | **`ANI_SIZE_BASE=80e2bb4 node bench/size/check.ts`** | **Exit 0:** all seven entries fit gzip/brotli budgets |
| Exact quick start | Extract README TypeScript block to temp; resolve imports to supplied built declarations; TypeScript compiler API, strict/no emit | **Zero diagnostics** |
| Proxy reconciliation | Current `validate` on all four committed packed runs; `renderMarkdown` comparison | Zero problems; eight beds; minimum 30 samples; exact Markdown reproduction |
| A/B reconciliation | Parse accepted r3–r7 JSON and corrected injection JSON | Five five-process/200-frame runs pass deciding Chromium scenarios; injection fails 15/15 |
| Browser-record integrity | Parse all case lines, revision/exit headers and archive equality | C **343/0/5**; W **330/0/18**; all run-4 gate archives match |
| Chromium/WebKit launch | Direct Playwright `launch({headless:true, timeout:5000})` probes | **Unavailable in sandbox:** Chromium closes at launch; WebKit aborts |
| Source scans | Library sources excluding tests: stale-work markers and runtime network/eval/storage patterns | No matches in scoped scans |
| Changeset previews | Current `@changesets/get-release-plan`; option (a) supplied in memory | 26 changesets; versions match recorded previews |
| Final worktree integrity | `git diff --exit-code HEAD --`; staged diff; porcelain status; HEAD identity | No tracked/staged changes; supplied `node_modules` only |

Builds, full browser suites, production browser suites and the complete generating workspace command were assessed from committed, applicable execution records. They are **not represented as fresh independent executions**.

The packed-browser failure in the fresh Node command is a launch limitation, not a passing browser run. Its acceptance evidence is the inspected corrected-engine record at `T/p5a_gate_node_tests.log:40–42`, together with the unchanged relevant runtime/test sources and passing packed dependency-graph check.

No ruling depends on wall-clock duration.

## Remediation Order

**No mandatory remediation is ordered for FINAL r3.**

FINAL-R3-N-001 may be addressed by aligning the short GT comment with the delivered-event predicate. It requires no engine change, additional harness or re-judgment cycle.

O8 remains outside this checkpoint’s required correction work. Closing qualification later requires the actual devices, instruments, identity fields and measurement methods specified in `packages/layout/NATIVE_QUALITY.md:67–83`.

## Fix Proof Report Requirements

No further fix proof report is required for checkpoint acceptance.

The submitted r2 proof contains the required revision, root cause, registry changes, unchanged-suite before/after results, import/dependency reconciliation, development-loop method, affected checks, authority mapping, reuse rationale and residual limitations: `T/final_fold_proof_r2.md:7–125`.

## Re-Judgment Entry Criteria

All six criteria from `T/final_trial_result_r2.md:434–441` are satisfied:

| Criterion | r3 finding |
|---|---|
| 1. Inspectable atomic correction | `72466e9`, limited to source-link registry and CONTRIBUTING |
| 2. Unchanged suite passes 5/5 | Independently reproduced |
| 3. Both alias entries and gesture transpilation present | Independently reconciled in both alias maps and dependency inventory |
| 4. Production and published-manifest checks pass | Included in actual Next configuration loading and existing five-test suite |
| 5. Accurate records and affected proof | Updated proof, drift §13, rubric addendum, self-judgment, progress and affected logs inspected |
| 6. Earlier accepted folds remain supported | Retention, release-note and quick-start corrections independently corroborated |

Firefox proof is not an entry condition under REL-FF. O8 and REL-1 remain in their expressly authorized states.

No further re-judgment is required for this frozen revision.

## Final Ruling

**FINAL (r3) is accepted: TRIBUNAL PASS.**

The source-link defect is corrected and its original guards pass unchanged. Earlier accepted folds remain valid. The complete FINAL inventory has applicable evidence, supported by fresh coverage, React 18.3, property, nightly sequence, compiler, specification, packaging, retention and size checks.

This accepts the production-grade program checkpoint at **`3a048f5` / FINAL merge `76122e3`**. Firefox remains waived, physical iOS/Safari qualification remains **O8 BLOCK**, and release-version selection remains **REL-1, owner decision**.