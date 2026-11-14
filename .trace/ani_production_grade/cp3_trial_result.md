# Tribunal Report: CP3

## Verdict

- **Result: TRIBUNAL FAIL**
- **Target:** CP3, frozen at `61e680038a24bf469f8a7d85dc860b3bf078fa08`; implementation merge `2099786e1c5860a7bd953a092a741e6373b5b01a`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review date:** 2026-11-14, approximately 20:52 KST.
- **Defects:** two S1 and two S2; one evidence row remains BLOCK.
- **Disposition:** targeted correction and additional verification are required.

The independent unit, coverage, property, React 18, package compiler, size, sentinel and packed-artifact checks passed. CP2’s trajectory and event-ledger corrections also survived independent negative controls.

CP3 nevertheless remains incomplete. The size checker permits an unapproved budget increase when its recorded measurement is increased alongside it. The soak omits the required terminal heap and DOM-baseline assertions. The complete workspace typecheck is not demonstrated at the corrected revision, and Firefox execution and mutation sensitivity remain unproven.

**No S0 engine defect was established.**

No tracked file was modified, created or deleted. Tribunal-generated files were confined to sandbox temp directories. Final status contains only the supplied untracked `node_modules` entry.

## Authority Coverage

Repository-relative abbreviations used below:

- `T/` — `.trace/ani_production_grade/`
- `L/` — `packages/layout/src/`
- `S/` — `packages/layout/src/__tests__/sequence/`
- `B/` — `tests/browser/cases/`
- `P/` — `bench/perf/`
- `D/` — `tests/release/`
- `ARCH` — `packages/layout/ARCHITECTURE.md`

| Authority | Role and coverage |
|---|---|
| `T/strategy/final.md`, followed by `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` | Read. Applied measured geometry, explicit engines, truthful degradation, published-artifact testing and the distinction between deterministic gates and timing evidence. |
| `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md` | Read and applied: independent stance, complete matrix, severity classification, repair-ready disposition and evidence-bound verdict. |
| User-provided AGENTS instructions; `/Users/june/.codex/RTK.md` | Read and applied within this read-only tribunal. |
| [00_plan.md:72](/Users/june/Documents/project/freestylejs/ani-wt/cp3/.trace/ani_production_grade/00_plan.md:72) | Applied checkpoint freezing, prior-defect folding, atomic commits and execution protocol. |
| [01_decisions.md:7](/Users/june/Documents/project/freestylejs/ani-wt/cp3/.trace/ani_production_grade/01_decisions.md:7) | Applied G1–G4, O1–O8, D1–D10, Q-A–Q-H and P-RUNS. Applied the 3.C, 3.A-FF, 3.D and CP2-J-001 velocity rulings. |
| [p3_plan.md:19](/Users/june/Documents/project/freestylejs/ani-wt/cp3/.trace/ani_production_grade/p3_plan.md:19) | Primary CP3 authority. Covered 3.A–3.F, 3.A-FF and every checkpoint gate. |
| [cp2_trial_result.md:185](/Users/june/Documents/project/freestylejs/ani-wt/cp3/.trace/ani_production_grade/cp2_trial_result.md:185) | Applied every defect’s correction mandate and the re-judgment entry criteria at line 253. |
| `T/cp2_fold_proof.md`; `T/cp3_judgment.md` | Read as evidence, then checked against implementation, controls and underlying logs. |
| `ARCH`; `packages/layout/NATIVE_QUALITY.md`; affected READMEs and documentation | Applied G2. Reviewed changed contracts, evidence tiers, observability, retention and qualification claims. |
| `packages/layout/spec/{rows,findings,dev_warnings,dev_errors}.json`; `scripts/spec_check.ts` | Inspected mappings, dispositions and checker behavior; independently ran the checker and its controls. |
| P3 commits, diffs, reports, mutation logs, gate logs and A/B JSON | Inspected the specified P3 history and `6d0b0ae..2099786` changes. Independently reconciled A/B and CP2 browser-mutation records. |

The final trace commit changes only `.trace/` relative to `2099786`. Between the principal gate revision `b019cc5` and `2099786`, the non-trace changes are `bench/perf/inject.ts` and its README, committed as `29462d5`. The runtime and test sources exercised by the main gate logs therefore remain applicable.

DV-12 and DV-18 are adequately reconciled: copied-base runs are excluded from the five-run acceptance proof; `r3`–`r7` use worktree bases. The corrected injection’s normalized bundle-equivalence evidence is in `T/p3b_inject_fix.log:4`.

P4/P5 work was excluded. REL-1 remains an owner decision for 5.C. O8 device qualification remains an explicit, out-of-scope BLOCK.

## Judgment Matrix Summary

| Requirement group | Rows | PASS | FAIL | BLOCK |
|---|---:|---:|---:|---:|
| 3.A and 3.A-FF | 10 | 9 | 0 | 1 |
| 3.B | 7 | 7 | 0 | 0 |
| 3.C | 9 | 8 | 1 | 0 |
| 3.D | 7 | 7 | 0 | 0 |
| 3.E | 6 | 6 | 0 | 0 |
| 3.F | 5 | 4 | 1 | 0 |
| Supplemental 3.G / 3.G-R | 3 | 3 | 0 | 0 |
| CP2 folds, entry criteria and F-COV1 | 7 | 5 | 2 | 0 |
| CP3 gates | 19 | 15 | 4 | 0 |
| **Total** | **73** | **64** | **8** | **1** |

Multiple failed rows refer to the same underlying defect; they are not additional defects.

## Full Judgment Matrix

### 3.A — Tier-0 deterministic gates

Authority: `T/p3_plan.md:19`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.A-1 | Production browser module runs on every PR in Chromium and WebKit | `B/tier0.ts:39`; `.github/workflows/test.yml:101`; production gate logs identify `b019cc5` and the production build. | PASS | — |
| 3.A-2 | Commit read counts at N=30 and 300, including exact computed-style counts | `B/tier0.ts:258`, independent DOM instrumentation and `auditFloor`; `T/cp3_gate_prod_tier0_chromium.log:6`, WebKit log `:5`. | PASS | — |
| 3.A-3 | Steady frames read no layout | `B/tier0.ts:344`; both production logs report 24 steady frames with zero reads. M-A4 fails the assertion in `T/p3a_mutants.log:15`. | PASS | — |
| 3.A-4 | Frame writes change their declarations | `B/tier0.ts:357`; production logs report all writes changing; M-A5 detects duplicated writes, `T/p3a_mutants.log:18`. | PASS | — |
| 3.A-5 | React commit causes at most two layouts and two style recalculations | `B/tier0.ts:420`; Chromium production log `:10` records 2/2. M-A7 records 3/3 and fails, `T/p3a_mutants.log:35`. | PASS | — |
| 3.A-6 | Existing dt-invariance rows remain in the default unit tier | `L/__tests__/time_origin.test.ts:335`; default configuration includes them. Independent full and coverage runs passed. | PASS | — |
| 3.A-7 | Counter gates have recorded regression mutations | `T/p3a_mutants.log:3`: M-A1–M-A9, including re-expressed survivors and restoration hash. Producing assertions inspected. | PASS | — |
| 3.A-8 | Browser README identifies the tiers | `tests/browser/README.md:11`, particularly production Tier 0 at line 18. | PASS | — |

### 3.A-FF — Firefox nightly gate

Authority: `T/p3_plan.md:26`; `T/01_decisions.md:112`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.A-FF-1 | Nightly S2 rows gate; other Firefox results are advisory | `.github/workflows/test.yml:263`: exact S2 selection, Firefox/Xvfb installation and separately advisory full run. Commit `a65fabd`. | PASS | — |
| 3.A-FF-2 | Firefox gate has demonstrated execution and mutation sensitivity | `T/p3b_ff_s2_local.log:1` records launch failures; `mutants/FF1.patch` and `FF2.patch` specify intended failures but contain no execution results. No nightly Firefox baseline or mutant-kill evidence was supplied. | **BLOCK** | CP3-J-003 |

The explicit ruling permits local Firefox BLOCK and designates the nightly venue. It does not turn an unexecuted mutant into a demonstrated kill.

### 3.B — Relative A/B gate

Authority: `T/p3_plan.md:32`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.B-1 | Merge-base/head production bundles, interleaved fresh processes, warm-up and ≥200 frames | `P/ab.ts:176`, `:230`, `:295`; `P/host.ts:66`; CI merge-base checkout at `.github/workflows/test.yml:207`. | PASS | — |
| 3.B-2 | Per-process statistic, paired ratios, bootstrap and conjunctive failure rule | `P/ab.ts:129`, `:254`; `P/decide.ts:69`. Independent decision tests passed. Chromium uses thread-time medians; WebKit’s documented mean wall time is advisory. | PASS | — |
| 3.B-3 | Required list, held, presence and React scenarios | `P/ab_page.ts:27`, `:198`, `:256`, `:312`; 15 scenarios per engine are present in the recorded JSON. | PASS | — |
| 3.B-4 | Calibration CV >10% makes a run advisory, with up to three retries | `P/decide.ts:113`; `P/ab.ts:310`; independent rule tests and M-B4/M-B6 evidence in `T/p3b_ab_rule_mutants.log`. | PASS | — |
| 3.B-5 | Injected 1.3× head slowdown fails | `T/p3b_ab_inject_1p3_r3.log:4`; corresponding JSON independently parsed: 15/15 Chromium scenarios fail. Bundle-copy correction established by `T/p3b_inject_fix.log:4`. | PASS | — |
| 3.B-6 | Five consecutive unchanged-head CI-shaped runs pass | `T/p3b_ab_unchanged_ci_r{3,4,5,6,7}.log:1`; all five JSON files independently parsed: five pairs, 30 scenario records, zero failing/advisory scenarios and no retries. | PASS | — |
| 3.B-7 | Decision rule is unit-tested and mutation-sensitive | `P/decide.test.ts`; eight decision tests passed independently. M-B1–M-B6 are killed after the documented M-B2 test correction. | PASS | — |

The disclosed absence of a separate negative control for `presence-100`’s commit metric is a limit of that metric’s evidence (`P/README.md:238`). The required injected-slowdown gate acceptance is nevertheless met.

### 3.C — Development builds, sentinels and size budgets

Authority: `T/p3_plan.md:43`; O4; 3.C rulings.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.C-1 | Layout/React development-production export pairs; development messages preserved | Commit `ab3eba1`; package exports and tsup configs; guard-only message changes inspected. Independent packed tests passed under both conditions. | PASS | — |
| 3.C-2 | Registered dev strings absent from production bundles | `D/dev_sentinel.test.ts:95`; registry completeness and real warning catalogue inspected. Independent sentinel checks passed. | PASS | — |
| 3.C-3 | Five real-consumer entries, production esbuild, gzip/brotli and measured+3% budgets | `bench/size/measure.ts:35`; `budget.json`; independent five-entry size tests passed. | PASS | — |
| 3.C-4 | Budgets may rise only with an approved changeset line | `bench/size/budget.ts:85`; `size.test.ts:50`. Independent in-memory control increased both `measured` and `budget` without approval; the ratchet accepted it. | **FAIL** | CP3-J-001 |
| 3.C-5 | Before/after production sizes recorded | `.changeset/layout-react-dev-export-pair.md:7`; recorded layout gzip 65,570→59,514 bytes and React-layout 59,565→53,332 bytes. | PASS | — |
| 3.C-6 | Removed guard causes sentinel failure | `T/p3c_sentinel_mutants.log:3`: layout and React guard mutants fail; build-folding mutants also fail; restoration recorded. | PASS | — |
| 3.C-7 | +4% payload fails the size gate | `T/p3c_size_mutant.log:9`; +4% fails all entries, +2% passes. Independent size tests and an additional real-payload control reproduced budget rejection. | PASS | — |
| 3.C-8 | Existing browser bundler tests stay green | `tests/browser/bundle.test.ts`; independent **4/4** passed. | PASS | — |
| 3.C-9 | Production qualification proxies remain green | `T/p3c_accept_qual_{chromium,webkit}.log`; final `cp3_gate_prod_qualification_*` logs each record 3 passed. | PASS | — |

### 3.D — Packed-artifact gate

Authority: `T/p3_plan.md:57`; 3.D rulings.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.D-1 | Pack every published package and import/require public entries from installed tarballs | `D/artifacts/lib.ts:55`, `:149`, `:178`; `D/artifacts/gate.ts:140`; independent packed suite passed. | PASS | — |
| 3.D-2 | React layout SSR and production esbuild consumer | `D/artifacts.test.ts:110`; `artifacts/consumer/ssr.{mjs,cjs}`; independent ESM/CJS SSR and browser/node bundle checks passed. | PASS | — |
| 3.D-3 | publint and attw pass | `D/artifacts/gate.ts:225`; independent checks passed for all seven packages. Codemod exception is narrowly scoped as ruled. | PASS | — |
| 3.D-4 | Chromium qualification runs against the packed bundle | `D/artifacts_browser.test.ts:49`; `tests/browser/bundle.ts:41`; `T/p3d_accept_artifacts.log:31`. Independent packed graph check passed; browser execution relied on committed results. | PASS | — |
| 3.D-5 | Node 24 and declared oldest-supported engine | `D/artifacts/lib.ts:253`; CI floor setup `test.yml:141`; independent Node 24.19.0 and 18.16.1 tests passed. Svelte CJS’s ≥22.12 exception matches the ruling. | PASS | — |
| 3.D-6 | Broken exports mutant fails | `D/artifacts.test.ts:226`; `T/p3d_artifact_mutants.log:1`; independent broken-export, missing-dev-build, stripped-directive and tarball controls passed. | PASS | — |
| 3.D-7 | CI job exists and release contract links to it | `.github/workflows/test.yml:120`; `D/contract.test.ts:85`; independent contract check passed. | PASS | — |

### 3.E — Scale envelope and cap observability

Authority: `T/p3_plan.md:65`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.E-1 | Published visible=N curve at all required sizes, per engine, with frame/commit cost and cap status | `P/scale.ts:34`, `:179`; `P/grid.ts`; `P/curve.json`; `P/README.md:36`. Independent envelope/curve tests passed. | PASS | — |
| 3.E-2 | `lastMovers`, diagnostic metrics and ≥80% warning implemented as specified | Commit `2b8562b`; `L/scope.ts:6492`; `L/__tests__/caps.test.ts:228`; independent unit/coverage runs passed. | PASS | — |
| 3.E-3 | 300→301 cliff and participant cap have diagnostic rows | `P/envelope.test.ts:101`, `:124`; JSON rows and `P/README.md:75`, `:83`; independent assertions passed. | PASS | — |
| 3.E-4 | Default remains within the measured throttled budget | `P/envelope.ts:13`, `:48`; `envelope.test.ts:140`; current envelope 301 frames/600 commits contains default 300. M-E1–M-E3 evidence inspected. | PASS | — |
| 3.E-5 | Planned markers removed; shipped fields and scope partitioning documented; changeset | `ARCH:1451`; layout README and guide changes; `P/README.md:119`; `.changeset/layout-mover-headroom.md`. | PASS | — |
| 3.E-6 | N=2000 commit reads exactly 4N | `B/tier0.ts:387`; final production C/W logs record 2,000 rects and offset pairs in both capture and flush, no computed reads. | PASS | — |

The curve is correctly labelled a desktop proxy. DV-13’s run-to-run timing variation does not invalidate its deterministic cap/count results.

### 3.F — Allocation and retention

Authority: `T/p3_plan.md:75`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.F-1 | GC and allocation measurement at 300 movers | `tests/browser/memory_probe.ts:107`, `:139`; `B/layout_alloc.ts:26`; `T/p3f_report.md:15`. Report includes bytes/frame, scavenges/s, scavenges/frame and ms/scavenge. | PASS | — |
| 3.F-2 | Allocation measurement becomes a Tier-0 ratchet budget | `B/tier0.ts:54`, `:467`; final Chromium log records commit 1,640.1 KiB≤1,765 and frame 289.7 KiB≤316. M-A8/M-A9 fail. | PASS | — |
| 3.F-3 | Soak tests detached participants and resolves the retention hypothesis failing-first | Commit `6deb2b5`; `L/scope.ts:8511`, `:8527`, `:8542`; `B/layout_soak.ts:62`; `T/p3f_retention.log:4`. Unfixed retention and six release-step mutants fail; restored rows pass. | PASS | — |
| 3.F-4 | Heap and DOM counters return to baseline after last departure and dispose | `B/layout_soak.ts:105` checks churn; `:139` and `:164` check detached participants at terminal points. Final DOM counters are reported, and terminal heap readings/assertions are absent. React likewise reports final counts without baseline assertions. | **FAIL** | CP3-J-004 |
| 3.F-5 | Optimize only when trigger exceeded; measured fixes retain suite correctness | `T/p3f_report.md:28`: production 0.187 ms/scavenge and 0.156 scavenges/frame, below triggers. Throughput optimizations were correctly withheld. Retention improvement is measured and suites pass. | PASS | — |

### Supplemental director-found folds

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 3.G-1 | Pair time origins are pinned | Commit `765ba27`; `L/__tests__/time_origin.test.ts:418`; M-G1–M-G5 in `T/p3g_mutants.log:8`; independent unit/coverage runs passed. | PASS | — |
| 3.G-R | Re-express the size-continuation row on a reachable route | Commit/merge `9f8ca2d`; time-origin test `:510`; `T/p3g_r_mutants.log:2` records both intended kills. | PASS | — |
| 3.G-2 | Reduced-motion replanning carries the required state and time | Time-origin reduced-motion rows; M-G6–M-G8 at `T/p3g_mutants.log:13`; independent unit/coverage runs passed. | PASS | — |

### CP2 folds and re-judgment entry criteria

Authority: `T/cp2_trial_result.md:187`, `:253`.

| Fold | Required evidence and finding | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| CP2-J-001 | Moving riders, landing retargets, nested replans and handoffs; sensitivity controls; restored tiers | Commit `5936e16`; `S/exec.ts:612`, `:1762`, `:1791`; coverage record `T/cp2_fix_J001_coverage.log:2`; browser logs 32/32 each. Independently reproduced active-rider +20 px→three I8 violations and landing-retarget +2 px→three I2 violations; clean controls had zero. Analytic velocity is accepted under the dated ruling at `01_decisions.md:158`. | PASS | — |
| CP2-J-002 | Operation-scoped event expectations, cardinality, subjects and post-cause silence | Commit `49f7785`; `S/events.ts:27`, `:54`, `:101`; `S/exec.ts:478`; four engine-mutant records. Independent ledger probes reject missing, duplicate, wrong-subject and post-drain events; six unit controls pass. Planner-decided ranges match revised `ARCH:1724`. | PASS | — |
| CP2-J-003 | Full workspace typecheck at the corrected revision | `T/cp2_fix_J003_typecheck.log:1` proves the **CP2 freeze `19934b4`**, before the corrections. `T/cp3_gate_typecheck.log:1` runs selected compilers at `b019cc5`, not the required complete command. | **FAIL** | CP3-J-002 |
| CP2-J-004 | L1–L3 generated mutations and restored controls in both browsers | `T/cp2_fix_J004.py:1`; all six JSON records independently parsed: mutant exit 1, restored exit 0 and identical restoration hashes, with identifying I8/I1/I2 generated failures. | PASS | — |
| CP2-J-005 | Accurate reconciliation of the stronger sweep claim | `T/cp2_fold_proof.md:44`; `T/cp2_fix_J005_sweep1000.log:1` identifies command, revision, seed policy, 35/35 pass and exit 0. Earlier expected-failure logs are explicitly distinguished. | PASS | — |
| Common entry criteria | Atomic inspectable corrections, sensitivity proofs, restored tiers and complete corrected-revision validation | Corrections and specific controls are present. Entry criterion 5—the complete workspace typecheck at the corrected revision—remains unsatisfied. | **FAIL** | CP3-J-002 |
| F-COV1 | Reveal rebinding defect fixed and coverage floor restored | `ed4c587`, changeset `5ae9ea8`; `packages/react/src/__tests__/owned_reveal.test.tsx`; render-slot binding changes inspected. Independent coverage: `react/src/ani` 98.27% statements; all tests pass. | PASS | — |

### CP3 gates

Authority: `T/p3_plan.md:86`.

| Gate | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|
| Complete inventory | Full matrix above, including CP2 and director-found folds. Four underlying issues remain. | **FAIL** | J-001–J-004 |
| Every new gate has mutation proof | Counter, allocation, timing-rule, size-payload, sentinel, packaging and retention mutations inspected. Authorization ratchet control survives; terminal-baseline gate is absent; Firefox proof is pending. | **FAIL** | J-001, J-003, J-004 |
| Build | `T/cp3_gate_build.log:2`, `:192`: seven packages built at `b019cc5`, exit 0. Build was not rerun because it writes into the worktree. | PASS | — |
| Spec checker and controls | `T/cp3_gate_spec.log:3`; independent checker: 278 rules, 277 mapped, one finding-only; 16 controls pass. Remaining finding is assigned to P4. | PASS | — |
| Packed consumer imports/SSR | Independent packed suite: 26/26, including Node 24/18 and both conditions. | PASS | — |
| Vitest and coverage floors | Independent 200 files, 2,318 tests; coverage exit 0, 95.32% overall statements. | PASS | — |
| React 18.3 | Independent 155 passed, four React-19-only skips. | PASS | — |
| Property tier, 500 runs | Independent 10 files, 44 tests passed with `ANI_PROPERTY_RUNS=500`. | PASS | — |
| Sequence PR budget | `T/cp3_gate_sequence.log:14`: 43/43. Independent default and coverage runs execute the generated tiers successfully with no findings. | PASS | — |
| Chromium browser suite | `T/cp3_gate_browser_chromium.log:616`: 317 passed, zero failed/known, five production-only skips. Producing source and revision applicability inspected. | PASS | — |
| WebKit browser suite | `T/cp3_gate_browser_webkit.log:611`: 312 passed, zero failed/known, ten skips consistent with production-only/CDP rows. | PASS | — |
| Production Tier 0, both engines | Final logs: Chromium 5 passed; WebKit 3 passed and two CDP skips; zero failures. | PASS | — |
| Production proxies, both engines | Final logs each record 3 passed; source-proxy provenance and advisory limitations are explicit. | PASS | — |
| `pnpm ts:typecheck` | Final log omits Vue/Solid/Svelte/codemod/web and the new perf compiler context. Independent package compilers do not replace the complete workspace command. | **FAIL** | J-002 |
| Changed-file Biome | Stronger whole-tree check passed independently: 639 files, no fixes. | PASS | — |
| Node/release/size checks | Frozen log records 56/56. Independent spec/perf/size/contract/sentinel group: 52/52; artifacts 26/26; bundler 4/4; packed graph 1/1. | PASS | — |
| Required documentation matches | Observability, tiers, caps, retention implementation and packaging docs match their source. The claim that `size.test.ts` rejects an unapproved raise is false when both baseline fields are rebased. | **FAIL** | J-001 |
| Self-judgment exists | `T/cp3_judgment.md`, frozen in `61e6800`; every claimed row was re-evaluated. This report supersedes its completion verdict. | PASS | — |
| Atomic commits and unchanged freeze | Module-scoped implementation commits and approved folds inspected; final tracked and staged diffs are empty. | PASS | — |

## Defects

| ID | Severity | Authority | Finding | Required correction |
|---|---|---|---|---|
| **CP3-J-001** | **S1** | O4; `p3_plan.md:50` | Size-budget authorization is checked against a mutable measurement in the same file, allowing both values to rise without approval. | Enforce ratcheting against the previously accepted budget and require the prescribed approval line for increases. |
| **CP3-J-002** | **S2** | `p3_plan.md:89`; CP2 re-entry criterion 5 | Complete workspace typecheck evidence is from the uncorrected CP2 freeze; CP3 supplies selective checks. | Run and identify the complete workspace command at the corrected CP3 revision. |
| **CP3-J-003** | **S2** | `p3_plan.md:3`, `:26`; Firefox ruling | Firefox baseline execution and FF1/FF2 kills are not demonstrated. | Obtain the existing runner’s baseline and mutation/restoration results on a launch-capable Firefox host. |
| **CP3-J-004** | **S1** | `p3_plan.md:76` | Soak assertions establish churn plateau and detached-participant release, but omit terminal heap and DOM/listener baseline checks. | Complete those assertions in the existing soak and prove their sensitivity. |

### CP3-J-001 — The size ratchet permits an unapproved rebaseline

[budget.ts:94](/Users/june/Documents/project/freestylejs/ani-wt/cp3/bench/size/budget.ts:94) accepts an entry immediately when its budget equals its recorded measurement plus 3%. It consults `approvedBy` only when the budget exceeds that newly supplied measurement.

The independent control used the existing real layout bundle and payload injector:

| Quantity | Bytes |
|---|---:|
| Current measured gzip | 59,873 |
| Injected gzip | 62,431 |
| Accepted historical gzip budget | 61,300 |
| Rebased gzip budget | 64,304 |

The original budget rejected the payload. Replacing both `measured` and `budget` in memory produced:

```text
approval: null
ratchetProblems: []
raisedVerdict.ok: true
```

Brotli behaved similarly: the original 54,071-byte budget rejected 54,917 bytes; the unapproved rebased budget accepted it.

This is a demonstrated gate defect, not an allegation that the committed budgets were improperly raised. The `--update` command’s refusal to raise budgets is useful, but does not enforce the promised policy on a committed budget-file change.

### CP3-J-002 — Complete corrected-revision typechecking remains unproven

[cp3_gate_typecheck.log:1](/Users/june/Documents/project/freestylejs/ani-wt/cp3/.trace/ani_production_grade/cp3_gate_typecheck.log:1) runs core/layout/react, browser and layout-bench compilers. It does not run `pnpm ts:typecheck`.

The complete historical result identifies `19934b4`, the CP2 freeze. It is valid evidence for that tree, but precedes `49f7785`, `5936e16`, the production-build changes and F-COV1.

Independent compilers passed for all seven published packages, `tests/browser`, `bench/layout` and `bench/perf`. Web and the complete workspace execution remain unverified at the corrected checkpoint. No compiler defect is inferred.

### CP3-J-003 — Firefox sensitivity evidence is pending

The nightly workflow is correctly implemented. However, [p3b_ff_s2_local.log:23](/Users/june/Documents/project/freestylejs/ani-wt/cp3/.trace/ani_production_grade/p3b_ff_s2_local.log:23) explicitly records BLOCK, and the supplied FF patches describe expected failures without showing them.

The director’s ruling authorizes this environmental classification and names the evidence venue. Consequently, the implementation row passes and the execution/sensitivity row remains BLOCK. Chromium’s selection-control result cannot establish Firefox’s anchoring fallback.

### CP3-J-004 — Terminal memory-baseline assertions are missing

The existing ENGINE soak checks DOM/listener equality and heap plateau during churn at [layout_soak.ts:105](/Users/june/Documents/project/freestylejs/ani-wt/cp3/tests/browser/cases/layout_soak.ts:105). After the last departure it checks detached participant elements and merely records DOM counters at line 145. After dispose it checks detached participant elements at line 164; it takes no terminal heap measurement.

The React row similarly checks churn and detached participants, then reports final counters at line 277. It does not assert final heap/DOM/listener return.

The retention repair itself has convincing failing-first evidence. The missing requirement concerns additional heap and resource retention at the two terminal boundaries. A plateau during churn does not establish release at teardown.

`ARCH:1528` accurately describes the narrower implemented assertions. No dated ruling was supplied that replaces the primary task’s terminal-baseline acceptance requirement with those narrower checks.

## Defect Disposition

| ID | Essential defect and impact | Robust correction mandate | Re-judgment evidence |
|---|---|---|---|
| J-001 | A size regression can be accepted by rebasing both measurement and budget, without the required approval. | Compare proposed budgets with the previously accepted baseline. Require the existing changeset approval mechanism for any increase. Preserve five-entry production measurement and both compression budgets. | An unapproved simultaneous measurement/budget increase fails; unchanged/lowered budgets pass; an appropriately approved increase follows the documented exception. |
| J-002 | A mandatory complete validation result is missing at the corrected revision. | Provision the normal workspace and generated web inputs, then execute the full root command with identifiable compiler context and uncached execution. | Corrected revision, exact command, all workspace tasks and final exit 0, including browser and both bench contexts. |
| J-003 | Firefox-specific behavior and gate sensitivity remain unverified. | Use the existing S2 runner selection and FF1/FF2 patches on a capable host. Restore each mutation and verify hashes and clean controls. | Baseline passes; each mutant fails its intended Firefox assertion with nonzero exit; restored controls pass and hashes match. |
| J-004 | Terminal non-participant heap/resource retention can escape the soak. | Add terminal heap, DOM-node and listener comparisons to the existing soak. Warm unrelated module effects before baselining or explicitly account for their bounded contribution. Keep detached-participant assertions. | Last-departure and dispose checkpoints pass; terminal-only retained heap/resource controls fail the corresponding new assertions. |

## Independent Re-checks

These checks were actually executed against this worktree.

| Check | Command or method | Result |
|---|---|---|
| Freeze and provenance | Specified `git log`; commit metadata; diffs `6d0b0ae..2099786`, `b019cc5..2099786`, `2099786..61e6800`; final status/diff checks | Correct target; final records-only commit; no tracked changes. |
| Default unit suite | `node_modules/.bin/vitest run --configLoader native --no-cache --pool threads --reporter dot` | Exit 0: **200 files, 2,318 tests passed**. |
| Coverage floors | Same run with `--coverage --coverage.reportsDirectory=/private/tmp/cp3-tribunal-coverage --coverage.reporter=text` | Exit 0: **2,318 passed**; overall statements **95.32%**; React animation statements **98.27%**; floors satisfied. |
| Property tier | `ANI_PROPERTY_RUNS=500 ... vitest run packages/core/src/__tests__/property` with native config/no cache | Exit 0: **10 files, 44 tests passed**. |
| React 18.3 | Vitest with `packages/react/vitest.react18.config.mts`, native config/no cache | Exit 0: **155 passed, four skipped**. |
| Spec checker | `node scripts/spec_check.ts` | Exit 0: **278 rules, 277 mapped, one finding-only**. |
| Spec, perf, size and release controls | `node --test scripts/spec_check.test.ts bench/perf/*.test.ts bench/size/*.test.ts tests/release/contract.test.ts tests/release/dev_sentinel.test.ts` | Exit 0: **52/52 passed**, including 16 spec controls and 13 perf-rule/curve tests. |
| Packed artifacts | `node --test tests/release/artifacts.test.ts`, with npm/cache output redirected into temp | Exit 0: **26/26 passed**, including Node 24/18 imports, SSR, lint and packaging mutants. |
| Browser bundler | `node --test tests/browser/bundle.test.ts` | Exit 0: **4/4 passed**. |
| Packed browser graph | `node --test --test-name-pattern='qualification page bundle' tests/release/artifacts_browser.test.ts` | Exit 0: **1/1 passed**; Ani implementation inputs come from installed tarballs. |
| Package and harness compilers | `tsc --noEmit --incremental false -p <context>` for core/layout/react/vue/solid/svelte/codemod, browser, layout bench and perf bench | **All ten contexts exited 0.** |
| Biome | `node_modules/.bin/biome check --diagnostic-level=error .` | Exit 0: **639 files**, no fixes. |
| CP2-J-001 sensitivity | Existing supplied negative-control test loaded from a temp directory, with imports targeting current source | Clean controls: zero violations. Active-rider perturbation: **three I8 violations**. Landing-retarget perturbation: **three I2 violations**. Test passed. |
| CP2-J-002 sensitivity | Direct execution of current `EventLedger` with missing, duplicate, wrong-subject and post-drain events | Every corruption rejected. |
| Size-ratchet sensitivity | Existing `measure`, `injected`, `entryFor`, `ratchetProblems` and `evaluate`, with an in-memory rebased budget | Original budget rejects real payload; **unapproved rebased budget accepts it**, establishing J-001. |
| A/B evidence reconciliation | Parsed all five accepted unchanged-run JSON files and corrected injection JSON | Five valid five-pair runs; zero failed/advisory scenarios. Corrected injection: **15/15 fail**. |
| CP2 browser mutation reconciliation | Parsed all six `cp2_fix_J004.log` records | Every mutant exit 1; restored exit 0; identical restoration hashes and identifying generated failures. |
| Real-browser launch | Direct Playwright Chromium/WebKit launch probes | **Environment blocked:** Chromium closed during launch; WebKit aborted. Full browser, Tier-0 and A/B reruns were therefore not attempted. |
| Build/full workspace command | Source/log inspection | Not independently rerun: these generate worktree build/web outputs, contrary to the tribunal’s write restriction. Complete corrected-revision evidence is still required under J-002. |

The first temporary negative-control runner attempt failed because its loader could not resolve core’s `~/*` imports. Setting the temporary loader’s tsconfig root to the repository resolved the setup problem; the subsequent control run passed without product changes.

Wall-clock duration did not determine any ruling.

## Remediation Order

1. **Repair size-budget authorization — J-001.**  
   Return to 3.C, `bench/size/budget.ts`, its tests and CI baseline input. Make an unapproved increase fail even when `measured` is updated simultaneously. Add that specific control to the existing tests. Preserve the approved changeset exception; do not solve this by freezing all future budget changes.

2. **Complete the terminal soak checks — J-004.**  
   Return to 3.F and `tests/browser/cases/layout_soak.ts`. Assert terminal heap, DOM-node and listener bounds after the last participant leaves and after dispose. Handle measured unrelated module effects explicitly. Prove the new checks with terminal-only retention controls. Do not introduce speculative engine optimizations.

3. **Run the complete corrected workspace gate — J-002.**  
   Generate the normal web inputs in the execution worktree and run `TURBO_FORCE=true pnpm ts:typecheck` at the corrected revision. Record every workspace task and the root command’s final exit. Selective compiler successes must remain labelled selective.

4. **Supply Firefox proof — J-003.**  
   On a Firefox-capable host, run the exact nightly S2 selection. Apply FF1 and FF2 separately, require their intended failures, restore with hash confirmation and rerun clean controls. Keep the row BLOCK until that evidence exists.

5. **Reconcile the completion report and freeze atomic corrections.**  
   Update the existing self-judgment and relevant documentation to match demonstrated behavior. Rerun affected CP3 gates. Use the existing runners, tests and reports; no separate evidence framework is required.

## Fix Proof Report Requirements

The fixer must submit a proof report in the conversation or existing execution-report location before re-judgment. It must contain:

- Corrected revision, atomic commits and changed files.
- Root cause and smallest correction for J-001 and J-004.
- Exact negative controls, intended assertions and observed outcomes.
- Complete workspace typecheck command, generated-input/compiler context and exit result.
- Firefox baseline, FF1/FF2 failures, restored controls and restoration hashes.
- A mapping from each failed/BLOCK matrix row to its correction and verification.
- Affected CP3 gate results and remaining limitations.

Aggregate green-suite claims do not replace the specific controls above.

## Re-Judgment Entry Criteria

Re-judgment can begin when:

1. The authorization-ratchet correction is inspectable and rejects simultaneous unapproved measurement/budget increases.
2. Terminal soak baseline assertions exist and reject terminal-only heap/resource retention.
3. The complete workspace typecheck exits zero at the corrected revision.
4. Firefox baseline and mutation/restoration evidence is available from a capable venue.
5. The corrected self-judgment accurately identifies the implementation and validation revisions.
6. Relevant restored suites remain green and the corrections are frozen atomically.

The verdict remains **FAIL** if the ratchet can still be rebased without approval, terminal baseline checks remain absent, or selective typechecking is represented as the complete gate.

The Firefox execution row remains **BLOCK** while its required results cannot be inspected. Missing access or outputs for another required row would likewise produce BLOCK for that row.

## Final Ruling

**CP3 is rejected as complete.**

The production counters, A/B implementation and accepted five-run proof, development builds, sentinels, packed-artifact gate, scale observability, allocation measurements and detached-participant retention repair have substantial supporting evidence. CP2-J-001, J-002, J-004 and J-005 pass re-judgment.

Completion requires two targeted gate corrections and two missing validation proofs. The ruling does not establish an S0 engine defect or make a device-qualification claim.