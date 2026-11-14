# Tribunal Report: CP2

## Verdict

- **Result: TRIBUNAL FAIL**
- **Target:** CP2, frozen at `19934b4b59cdda0582e7d840978c0029023e4792`; implementation merge `6d0b0ae4`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review completed:** 2026-11-14, approximately 12:21 KST.
- **Defects:** two S1, two S2, one S3.
- **Disposition:** corrective work and re-judgment required.

Both CP1 folds pass re-judgment. The independent unit, property, and full React ordering runs pass. CP2 nevertheless remains incomplete: the generated invariants leave required motion unchecked, I7 does not enforce its promised event multiset, and two required validation obligations lack adequate evidence.

No implementation files were changed. The tracked worktree remains unchanged; the supplied `node_modules` entry remains untracked.

## Authority Coverage

Paths below are relative to the repository. For compact citations:

- `T/` = `.trace/ani_production_grade/`
- `L/` = `packages/layout/src/`
- `S/` = `packages/layout/src/__tests__/sequence/`
- `R/` = `packages/react/src/layout/`
- `B/` = `tests/browser/cases/`
- `ARCH` = `packages/layout/ARCHITECTURE.md`

| Authority | Role and coverage |
|---|---|
| `T/strategy/final.md`, then `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` | Read. Established measured geometry, explicit engines, truthful degradation, and generated interaction coverage as the program’s purpose. |
| [00_plan.md](/Users/june/Documents/project/freestylejs/ani-wt/cp2/.trace/ani_production_grade/00_plan.md:72) | Read. Applied execution protocol, folding rule, helper reassignment, checkpoint freezing, and scope boundaries. |
| [01_decisions.md](/Users/june/Documents/project/freestylejs/ani-wt/cp2/.trace/ani_production_grade/01_decisions.md:7) | Read. Applied G1–G4, owner decisions, supersessions, integration and close-out rulings. REL-1 remains outside CP2. |
| [p2_plan.md](/Users/june/Documents/project/freestylejs/ani-wt/cp2/.trace/ani_production_grade/p2_plan.md:16) | Read completely. Primary task, acceptance, fold, and gate authority. |
| [p2a_design.md](/Users/june/Documents/project/freestylejs/ani-wt/cp2/.trace/ani_production_grade/p2a_design.md:96) | Read completely. Applied invariant definitions and mutation-validation requirements. Approval is recorded at `T/03_progress.md:101`. |
| [cp1_trial_result.md](/Users/june/Documents/project/freestylejs/ani-wt/cp2/.trace/ani_production_grade/cp1_trial_result.md:178) | Read. Applied both repair mandates and re-judgment entry criteria, including later true-positive detection. |
| `ARCH`, `NATIVE_QUALITY.md`, affected documentation | Applied G2 authority order. Compared changed contracts with implementation, tests, and the spec inventory. |
| `packages/layout/spec/rows.json`, `findings.json`, `scripts/spec_check.ts` | Inspected inventory, findings dispositions, checker implementation, script wiring, and controls. |
| `T/cp2_judgment.md`, CP2 logs, mutation artifacts, commits and diffs | Treated as evidence. Reconciled claims with source and independent checks. |
| Specified judging skill and `/Users/june/.codex/RTK.md` | Read and followed. Report delivered here; nothing saved by the tribunal. |

`git log --oneline 561e2ba..6d0b0ae^2` confirms the stated integration history. Independent comparison found **no difference between `f099b5b` and `6d0b0ae`**. All 84 paths changed afterward through `19934b4` are under `.trace/`, so the final browser logs apply to the frozen implementation.

P3/P4 implementation and results were excluded. Recording their isolated work as deviations is permitted by the pipelined protocol. The helper transfers and DV-5 through DV-11 do not independently invalidate CP2.

## Judgment Matrix Summary

| Requirement group | Rows | PASS | FAIL | BLOCK |
|---|---:|---:|---:|---:|
| 2.A | 8 | 5 | 3 | 0 |
| 2.B | 4 | 4 | 0 | 0 |
| 2.C | 3 | 3 | 0 | 0 |
| 2.D | 3 | 2 | 1 | 0 |
| 2.E | 3 | 3 | 0 | 0 |
| CP1 folds and entry criteria | 5 | 5 | 0 | 0 |
| CP2 gates | 11 | 7 | 4 | 0 |
| **Total** | **37** | **29** | **8** | **0** |

A passing test command establishes that the implemented assertions passed. It does not discharge an invariant that those assertions omit.

## Full Judgment Matrix

### Tasks 2.A–2.E

| Row / authority | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 2.A-R1 — `p2_plan.md:18` | Model, operation generation, ordered pairs, seeded sequences, shrinking and replay | `S/model.ts:29`, `generate.ts:134`, `:205`, `:266`, `suite.ts:125`; React and browser executors. Independent default run exercised all vanilla contexts and K5 with zero reported findings. | PASS | — |
| 2.A-R2 — `p2_plan.md:25`; design I2/I8 | Required independent trajectory and rider invariants over generated operations | `S/exec.ts:568`, `:587`, `:1374`, `:1428`, `:1431`; `oracle_seq.ts:116`. An active-rider observation error of **20 px survived** the generated K2 case. | **FAIL** | CP2-J-001 |
| 2.A-1 — `p2_plan.md:29` | All eight evaluation defect classes killed by generated properties | `T/p2a_mutation_gate.json`, runner and patches. L1→I8; L2→I1; L3→I2; L5 variants→I7; L6→I2; L7a→I7b; L7b→I7; L8→I7. L4 is covered through L7b, which fails its original corpus row, as permitted by R-B and `ARCH:1724`. | PASS | — |
| 2.A-1 browser validation — design `:132` | L1–L3 mutants also exercised through `layout_seq:*` in Chromium and WebKit, with restored controls | Runner `T/p2a_mutation_gate.py:18`, `:24`, `:67` runs their jsdom tiers only. JSON records only K1/K3 attempts. `p2d_drawn_velocity_mutants.log:1` supplies Chromium hand-written drive rows, rather than the required two-browser generated tier. | **FAIL** | CP2-J-004 |
| 2.A-2a — `p2_plan.md:31`; design I7 | Events equal the model’s predicted multiset over the PR budget | `S/exec.ts:446` uses permissive flags; `:1259` makes geometry permission persist. Independent execution of the actual event predicate accepted both extra permitted-code diagnostics and absent diagnostics. | **FAIL** | CP2-J-002 |
| 2.A-2b — `p2_plan.md:32` | Nightly sequence budget wired into CI | `.github/workflows/test.yml:116`, `:145`: `ANI_SEQUENCE_SEEDS=10000` and sequence suites in the scheduled job. | PASS | — |
| 2.A-3 — `p2_plan.md:33` | §11.3 alphabet and pair matrix match implementation | `ARCH:1660`, `:1672`; `S/model.ts:112`, `generate.ts:135`; browser filters and K6 executor. R-D and L4 substitute are documented. | PASS | — |
| 2.A findings ruling — `01_decisions.md:74` | Engine findings fixed in P2; regression rows retained; no open engine-finding suppression | Fix commits through `f099b5b`; `S/findings.ts:23` is empty; `seq_rows.test.ts:48`, `:156`, `:241`, `:300`; `p2f_engine_findings.log:3`, `:27`. Current regression suite passed independently. Stronger sweep claims receive the qualification below. | PASS | — |
| 2.B-R — `p2_plan.md:37` | One phase machine and owed-capture rule | `1d9a9b4`; `R/flush_schedule.ts:14`, `:109`; `context.ts:136`. Schedule and adapter phase tests passed independently. | PASS | — |
| 2.B-A1 — `p2_plan.md:40` | All 720 sibling orders, StrictMode, mount/reveal, React 18.3 and 19 | `ordering_matrix.test.tsx:43`, `:77`; harness and tally source. Independent full runs passed on both versions, including the additional toggle scenario. | PASS | — |
| 2.B-A2 — `p2_plan.md:43` | Eight named risks, each killed by a phase-rule mutant | `ordering_cases.test.tsx`; `T/p2b_mutants_p2d_final.log:1`, `:11`, `:15`, `:17`. S1/S10 cover the named risks; targeted mutants cover recreation, emptying, and capture behavior. S4’s survival is consistent with the redundant run guard. | PASS | — |
| 2.B-A3 — `p2_plan.md:45` | §7.3 documents ordering | `ARCH:1236`; schedule implementation and D10 at `01_decisions.md:57` agree. | PASS | — |
| 2.C-A1 — `p2_plan.md:48` | Rule table and script integrated into `pnpm check` | `bb0ded9`, `574126f`, `7177d71`; root scripts; checker source. Independent result: **277 rules, 271 mapped, six finding-only**. | PASS | — |
| 2.C-A2 — `p2_plan.md:52` | Deleted mapping makes checker fail | `scripts/spec_check.test.ts`; all **16 controls passed**. Independently removed §4-01’s mapping through an in-memory filesystem override; actual CLI exited **1**, naming §4-01. | PASS | — |
| 2.C-A3 — `p2_plan.md:53` | Every finding has an owner or dated ruling | All 13 `findings.json` entries inspected: six resolved, seven open with task owners and dated rulings. Explicitly owned P3/P4 gaps are permitted findings under the audit’s approved design. | PASS | — |
| 2.D-R — `p2_plan.md:56` | Single sources and duplicate deletion | `8dfb1c3`, `8e1a8ba`; `L/held_size.ts:39`, `drawn_velocity.ts:16`, `:46`; `scope.ts:2375`, `:3149`, `:6075`. Diff removes duplicated adoption/reset and origin-velocity code. DV-5’s decomposition is acceptable. | PASS | — |
| 2.D-A1 — `p2_plan.md:59` | Complete I2/I8 proof remains green | Existing assertions pass, but moving riders and specified replans escape the required generated checks. | **FAIL** | CP2-J-001 |
| 2.D-A2 — `p2_plan.md:59` | Mutants of the extracted knowledge fail I2/I8 | Mutation JSON’s L1/L3/MORIGIN kills; patches; `p2d_drawn_velocity_mutants.log:9`, `:12`. Concrete kills support the extraction, subject to the separate coverage defect. | PASS | — |
| 2.E-A1 — `p2_plan.md:63` | Browser spike at DPR 1/2/3 in both engines | `5d0e06c`; `B/layout_s4.ts:17`, `:40`, `:104`; final Chromium log `:243` and WebKit log `:241`. All six rows pass. | PASS | — |
| 2.E-A2 — `p2_plan.md:67` | O7 closed with evidence-based choice | `01_decisions.md:24`; candidate’s inner-scroll misread supplies a concrete reason to retain the integer fallback. | PASS | — |
| 2.E-A3 — `p2_plan.md:68` | Chosen path implemented; bound named; held-origin invariant green | `L/dom.ts:34`; `ARCH:999`, `:1902`; L-DRIVE-GESTURE and S4 rows. Recorded worst drawn error is approximately **0.2656 px**, within the named 1 CSS px bound. | PASS | — |

### CP1 Folds

These rows apply `cp1_trial_result.md:182`, `:183`, and its entry criteria at `:248`.

| Row | Required re-judgment evidence | Evidence and re-check | Result |
|---|---|---|---|
| CP1-J-001 implementation | Atomic correction; held-only and descendant variants; later genuine miss still detected | `c04a99a`; `L/dev/uncaptured.ts:150`; `dev_checks.test.ts:237`, `:263`. Current tests pass. Independently loading the CP1 module in memory makes both regressions fail with the original false warnings. | PASS |
| CP1-J-001 browser proof | Equivalent corpus case green in Chromium/WebKit, including true-positive control | `B/fp_corpus.ts:224`, `:256`; `cp1_fix_J001.log:10`, `:18`; final browser logs `:425` Chromium and `:423` WebKit. | PASS |
| CP1-J-002 numerical proof | Valid exact 60/120 Hz scene and zero-first-delta failure | `3978a16`; `B/layout_drive.ts:4335`; `cp1_fix_J002.log:3`, `:12`. Velocity-matched linear law gives **−6.6667 / −3.3333 px**; mutant fails the 0.1 px bound in both browsers. | PASS |
| CP1-J-002 retained coverage | Nonlinear spring and cross-engine evidence retained | Existing time-origin suite passed independently; final browser X_ENGINE results at Chromium `:241`, WebKit `:239`. | PASS |
| Common entry criteria | Frozen corrections, proof report, corrected acceptance interpretation and relevant results available | `T/cp2_judgment.md:29`, `:35`; commits above; final gate evidence. The correction explicitly withdraws the unsupported “first order” explanation. | PASS |

### CP2 Gates

Authority: `p2_plan.md:76`.

| Gate | Evidence and re-check | Result | Defect |
|---|---|---|---|
| Every acceptance item supported | Full matrix above. Required generated coverage and browser mutation validation remain incomplete. | **FAIL** | J-001, J-002, J-004 |
| Mutation table: eight defect classes killed | JSON, patches, R-B equivalence evidence; L4 correctly counted through L7b. | PASS | — |
| Vitest | Committed: 195 files / 2,270 tests. Independent non-writing run: **194 files / 2,262 tests**; eight disk-producing codemod CLI tests excluded. | PASS | — |
| Property tier 500 | Independently **10 files / 44 tests passed**, with scaled counts printed. | PASS | — |
| Required PR sequence gate | Budget executes successfully; independent vanilla pair counts were 706/570/432/386, plus K5’s 504. The predicate gaps prevent certification of the intended invariants. | **FAIL** | J-001, J-002 |
| Chromium and WebKit suites | Final logs: **314 passed**; **312 passed + two CDP-only skips**; zero failures/known failures. Source and tree equivalence inspected. | PASS | — |
| `pnpm ts:typecheck` | `cp2_gate_typecheck.log:1` runs only core/layout/react, browser, and bench compilers. Full workspace command is absent. | **FAIL** | J-003 |
| Changed-file Biome | Independent check: **56 candidates, 55 checked, exit 0**, no fixes. | PASS | — |
| Required documentation matches | §7.3 and S4 agree. §11.3’s invariant claims exceed the checks actually performed. | **FAIL** | J-001, J-002 |
| Self-judgment exists | `T/cp2_judgment.md`, frozen in `19934b4`; its conclusions independently evaluated. | PASS | J-005 note |
| Atomic commits / freeze protocol | Module-scoped history inspected; final implementation matches browser evidence; no tracked changes. P3 work remains isolated. | PASS | — |

## Defects

| ID | Severity | Finding | Required correction |
|---|---|---|---|
| **CP2-J-001** | **S1** | Required generated motion coverage is absent for moving riders and selected replans. | Complete the independent trajectory checks and remove coverage exclusions once the corresponding oracle exists. |
| **CP2-J-002** | **S1** | I7 implements event allowances rather than the promised predicted multiset; geometry permission persists after scale operations. | Compare operation-scoped expected and observed events, including subject and cardinality. |
| **CP2-J-003** | **S2** | The required CP2 workspace typecheck has not been demonstrated. | Provide successful full `pnpm ts:typecheck` evidence at the corrected checkpoint. |
| **CP2-J-004** | **S2** | Approved L1–L3 generated browser mutation validation is missing. | Run each semantic mutant and restored control through `layout_seq:*` in Chromium and WebKit. |
| **CP2-J-005** | **S3** | The self-report overstates the supplied 1000-seed sweep evidence. | Correct the claims or supply evidence that actually establishes them. |

### CP2-J-001 — Moving trajectories escape the generated checks

The approved design requires I2 at operation boundaries and I8’s moving-rider equation, `own(t) + h(t)` (`p2a_design.md:101`, `:108`). The implementation:

- Skips rider checks while their own motion is marked busy: `S/exec.ts:587`.
- Skips held descendants and ordinary nested participants when creating replan predictions: `:1428`, `:1429`.
- Forgets a landing retarget instead of predicting it: `:1431`.
- Skips further nested handoff cases when an own residual or size continuation may run: `:1374`, `:1383`.
- Derives subsequent velocity from an oracle segment rather than the approved painted-frame finite difference: `oracle_seq.ts:116`.

The decisive independent negative control selected generated case **`K2:take×c.class@mid`** and altered only its in-memory painted observations:

> While rider `r1` had a nonidentity size scale, add 20 px to its observed x coordinate.

The case reported **one case, zero failing**, and exited **0**. Seventeen perturbed observations were delivered. A broader control that also perturbed the resting rider was caught by I8, demonstrating that the active-motion exclusion is material.

This establishes a checker coverage defect. It does not establish a 20 px defect in the engine itself.

### CP2-J-002 — I7 cannot establish its exact-event claim

Design I7 requires equality with the model’s predicted multiset (`p2a_design.md:106`); `ARCH:1705` repeats that claim.

`S/exec.ts:453` accepts any matching geometry warning while `allowed.geometry` is true. Lines `:464`–`:466` similarly accept diagnostics without checking subject or count. The scale operation sets geometry permission true at `:1259`; it is never cleared.

Independent in-memory execution of the actual `drainEvents` function accepted:

1. Two extra `unsupported-geometry` diagnostics for an arbitrary subject.
2. No diagnostics at all under the same allowance.

Both produced an empty violation list. Thus missing, repeated, or later spurious permitted-code events can evade I7.

### CP2-J-003 — Selective typechecks do not prove the workspace gate

`p2_plan.md:79` requires **`pnpm ts:typecheck`**. The recorded command at `cp2_gate_typecheck.log:1` omits Vue, Solid, Svelte, codemod, and web. No CP2 ruling waives the full command.

The CP1 full-script success at `cp1_gate_typecheck.log:45` remains valid historical evidence. It does not establish execution of the CP2 gate.

Independent core/layout/react/codemod and browser/bench compilers passed. Raw Vue/Solid/Svelte checks encountered missing workspace-core resolution in this linked review environment. Web lacks generated Next/Fumadocs inputs, whose generation would violate this tribunal’s write-nothing instruction. Those environmental limits are not classified as implementation defects.

### CP2-J-004 — Browser mutation validation was omitted

The approved design explicitly requires L1–L3 mutants to run:

`run.ts --browser chromium|webkit --case 'layout_seq:*'`

See `p2a_design.md:134`.

The submitted runner and table contain jsdom kills for these mutants. The available drawn-velocity browser log exercises Chromium’s hand-written `layout_drive:*` rows. Neither that log nor the green unmutated browser suites supplies the required two-browser generated mutation results.

### CP2-J-005 — Stronger sweep claims are unsupported

`cp2_judgment.md:16` and `:43` describe the later sweep as 35/35 green with no open finding. The supplied files instead contain:

- `p2f_merge_sweep1000.log:13`: **32 passed, three expected failures**.
- `p2f_f18_sweep1000.log:1`: **34 passed, one expected failure**.

The latter contains no command, seed count, revision, or exit result. These files were not used to certify a final all-green 1000-seed sweep. The current PR gate and empty finding list have separate supporting evidence, so this discrepancy is S3.

## Defect Disposition

| ID | Essential defect and impact | Robust correction mandate | Re-judgment evidence |
|---|---|---|---|
| J-001 | Generated success can coexist with substantial active-rider trajectory error; required I2/I8 coverage is incomplete. | Extend the existing independent oracle to the required rider and retarget cases. Preserve painted-state independence and approved tolerances. Do not resolve the defect by disabling operations, extending busy exclusions, or substituting only hand-written examples. | Active-rider perturbation fails I2/I8; representative landing-retarget corruption fails; restored generated tiers pass in jsdom and both browsers. |
| J-002 | Event whitelisting cannot prove exact warnings/diagnostics or later silence. | Model expected events by operation, code and subject, with required multiplicity and warning deduplication. End allowances when their causal condition ends. | Missing, duplicate, wrong-subject and post-recovery spurious events fail; valid degradation sequences pass. |
| J-003 | A mandatory validation result is missing. | Provision the workspace and run the complete checkpoint command, including web generation with its own compiler context. | Revision, exact command, compiler context and successful full output. |
| J-004 | Required geometry-tier mutation sensitivity is unproven. | Extend the existing runner/evidence procedure to L1–L3 in both browsers; retain semantic mutations and restored controls. | Per mutant and browser: failing generated property, identifying sequence, nonzero mutant exit, restored successful exit and restoration confirmation. |
| J-005 | Optional stronger evidence is inaccurately summarized. | Correct the existing report, or replace the claim with adequately identified results. | Accurate reconciliation. No additional 1000-seed run is required merely to retain the PR acceptance claim. |

## Independent Re-checks

These checks were actually executed.

| Check | Command or method | Result |
|---|---|---|
| Freeze and provenance | `git rev-parse HEAD`; specified P2 log; diffs `561e2ba..6d0b0ae`, `f099b5b..6d0b0ae`, `6d0b0ae..19934b4`; status and tracked diff | Correct freeze; browser implementation tree identical; later changes are records only; tracked tree unchanged. |
| Default unit suite | `node_modules/.bin/vitest run --configLoader native --no-cache --pool threads --exclude '**/codemod/src/__tests__/cli.test.ts' --reporter dot` | **Exit 0: 194 files, 2,262 tests passed.** |
| Property nightly tier | `ANI_PROPERTY_RUNS=500 ... vitest run packages/core/src/__tests__/property --configLoader native --no-cache --pool threads --reporter dot --silent` | **Exit 0: 10 files, 44 tests passed.** |
| Full React 19 ordering and phase suites | `ANI_ORDERING_FULL=1` with ordering matrix, named cases, phase and schedule files; native config, no cache | **Exit 0: four files, 106 tests passed.** |
| Full React 18 package with 720 orders | `ANI_ORDERING_FULL=1 ... vitest run --config packages/react/vitest.react18.config.mts packages/react/ --configLoader native --no-cache --pool threads --reporter dot --silent` | **Exit 0: 14 files, 218 tests passed.** |
| Spec checker | `node scripts/spec_check.ts` | **Exit 0: 277 rules, 271 mapped, six finding-only.** |
| Spec controls | `node --test scripts/spec_check.test.ts` | **Exit 0: 16 passed.** |
| Actual CLI deleted-mapping probe | In-memory `readFileSync` override removed §4-01’s mapping before importing the CLI entry | **Expected exit 1**, naming §4-01. No scratch file created. |
| Changed-file Biome | Git-derived changed-file list; `biome check --no-errors-on-unmatched --diagnostic-level=error` | **Exit 0: 55 files checked**, no fixes. |
| Package compilers | `tsc --noEmit --incremental false -p packages/<pkg>` | Core, layout, React, codemod passed. Vue/Solid/Svelte encountered workspace resolution limitations. |
| Browser and bench compilers | Same flags with `-p tests/browser` and `-p bench/layout` | Both passed. |
| CP1-J-001 failing-first control | Programmatic Vitest; in-memory loader substituted `561e2ba`’s `uncaptured.ts` | **Expected exit 1: both regression variants failed.** Current versions passed in the default suite. |
| Rider invariant negative controls | Programmatic Vitest; filtered existing generated K2 pair; in-memory painted-observation perturbations | Resting-rider error caught; **20 px active-rider error survived**, establishing J-001. |
| I7 negative controls | Extracted and transpiled actual `drainEvents`; supplied missing and extra permitted-code events | Both accepted without violations, establishing J-002. |
| Real browsers | **Not independently launched:** profiles and artifacts conflict with the write-nothing constraint. Inspected producing source and final logs instead. | Recorded Chromium **314 passed**; WebKit **312 passed, two skips**; tree applicability independently verified. |
| Builds and release/node tests | Inspected `cp2_gate_build.log` and `cp2_gate_node_tests.log`; did not rerun disk-producing work | Recorded build exit 0 and eight node tests passed. |

Wall-clock duration did not determine any ruling.

## Remediation Order

1. **Repair generated motion coverage — J-001.**  
   Return to 2.A and the existing sequence oracle/executor. Model the moving rider’s residual plus held-parent displacement and the required retarget transitions. Make the active-rider 20 px negative control fail. Keep the corresponding unmodified generated case green.

2. **Implement exact event expectations — J-002.**  
   Replace persistent event allowances with operation-scoped expectations. Add negative controls for missing, duplicate, wrong-subject and post-recovery events. Preserve valid warning deduplication and documented degradation.

3. **Complete the browser mutation validation — J-004.**  
   Run L1–L3 independently through the generated browser tier in Chromium and WebKit. If a mutant survives, repair the generated property before claiming the gate complete. Verify restored controls.

4. **Complete the workspace gate — J-003.**  
   Provision package resolution and generated web inputs in the execution worktree, respecting the web compiler requirement from J-008. Run the full `pnpm ts:typecheck`.

5. **Reconcile documentation and evidence.**  
   Update §11.3 and the self-judgment to describe the completed predicates accurately. Correct J-005’s sweep claims. Re-run the affected CP2 gates and freeze atomic corrections.

Use the existing suites and mutation runner. No separate harness or evidence framework is required.

## Fix Proof Report Requirements

Submit the proof report in the conversation or existing execution-report location before re-judgment. Include:

- Corrected revision, commits and changed files.
- Root cause and correction rationale for J-001 and J-002.
- Exact negative-control sequences, assertions and before/after outcomes.
- L1–L3 generated mutation results for **both browsers**, plus restored controls.
- Full workspace typecheck command, compiler context and exit result.
- Final CP2 gate results and a mapping to each failed matrix row.
- Accurate sweep-claim reconciliation and residual limitations.

Aggregate green-suite statements do not replace the specific sensitivity proofs.

## Re-Judgment Entry Criteria

Re-judgment can begin when:

1. J-001 and J-002 corrections are inspectable in atomic commits.
2. The active-rider perturbation and event-multiset negative controls fail for the intended invariant.
3. Restored PR sequence tiers pass in jsdom, Chromium and WebKit.
4. L1–L3 have the required generated mutation and restored-control evidence in both browsers.
5. The full workspace typecheck exits zero at the corrected revision.
6. The self-judgment, documentation and gate evidence accurately identify that revision.

The verdict remains **FAIL** if required trajectories remain skipped, persistent event allowances remain, or selective validation is again represented as completion of the full gate.

Affected rows become **BLOCK** if the required corrected outputs or validation evidence cannot be inspected.

## Final Ruling

**CP2 is rejected as complete.**

The CP1 repairs are accepted. The phase machine and full ordering matrix, spec-check workflow, structural extractions, S4 decision, and recorded browser baselines have substantial supporting evidence.

Completion requires closing two demonstrated holes in generated verification and supplying two missing validation proofs. No S0 engine defect was established by this tribunal.