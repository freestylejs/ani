# Tribunal Report: CP1

## Verdict

- **Result: TRIBUNAL FAIL**
- **Target:** `561e2ba2d3d2ca17eb81a86358c9c1c1342e0b55`; implementation merged as `7ef3e34`, first parent `ab673c2`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review date:** 2026-11-14, KST.
- **Defects:** one S1 implementation defect and one S2 acceptance-evidence defect.
- **Disposition:** targeted correction and proof are required.

The recorded CP1 suites are green, and substantial independent verification passed. All eight CP0 folds satisfy their re-judgment criteria.

CP1 nevertheless remains incomplete. The engine’s development check can issue a false warning after a legitimate held resize, contrary to its explicit contract. Separately, the director’s evidence does not establish acceptance item 1.A-3’s stated displacement bound.

The tribunal made no worktree edits and created no report or fixture files. Probes used memory; disk-producing generators and browser launches were not run.

## Authority Coverage

Citations below use:

- **TRACE:** `.trace/ani_production_grade/`
- **P1:** `TRACE/p1_plan.md`
- **DEC:** `TRACE/01_decisions.md`
- **ARCH:** `packages/layout/ARCHITECTURE.md`
- **C / L / R / B:** `packages/core/src/`, `packages/layout/src/`, `packages/react/src/`, `tests/browser/cases/`

| File or evidence | Role and included scope | Coverage result |
|---|---|---|
| `TRACE/strategy/final.md` | Read first; program purpose, moat and final strategic rulings | Applied |
| `TRACE/strategy/{devcycle,api,perf,logic,findings}.md` | Original problems and proposals, subordinate to final rulings | Read |
| `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md` | Judicial method, severity, disposition and report requirements | Applied |
| `TRACE/00_plan.md:58`, `:72` | Phase boundaries, gates, failing-first work and pipelined remediation | Checked |
| `DEC:7`, `:49`, `:58` | G1–G4, O1–O8, D1–D9/D3′, Q-A–Q-H, P-RUNS and open items | Checked, including supersessions |
| `P1:9`, `:151`, `:168` | Tasks 1.A–1.H, clock amendment, CP0 folds and CP1 gates | Full matrix below |
| `TRACE/cp0_trial_result.md:221`, `:293` | J-001–J-008 correction mandates, proof requirements and entry criteria | Every fold re-judged |
| `TRACE/02_doc_drift.md:98`, `:336` | Drift resolutions and implementation-gap ownership | P1 rows checked; later ownership respected |
| ARCH; `packages/layout/NATIVE_QUALITY.md`; affected READMEs, API references and docs pages | Contract authority under G2 | Relevant contracts compared with source and tests |
| `ab673c2..7ef3e34^2`; `git diff ab673c2 7ef3e34` | P1 implementation history and changes | Inspected |
| `TRACE/cp1_judgment.md`, `cp1_drift_recheck.md` | Director/helper claims | Independently evaluated |
| Gate, failing-first, CP0 correction and pre-freeze logs named in the request | Execution evidence | Inspected and reconciled with test source |
| `p2_plan.md`, `p2a_design.md`, P2 briefs | Next phase | Excluded from CP1 completion credit |

Ani’s purpose supports this scope: measured layout truth, explicit engines, stable ownership, truthful drive outcomes and one contract authority. Green scenario tests provide evidence for those contracts; they do not override an independently demonstrated violation.

## Judgment Matrix Summary

The task count includes all 22 acceptance entries, including the moved 1.A-2 cross-reference, plus five requirement-only rows.

| Requirement group | Rows checked | PASS | FAIL | BLOCK |
|---|---:|---:|---:|---:|
| 1.A–1.H acceptance and supporting requirements | 27 | 25 | 2 | 0 |
| CP0 folds J-001–J-008 | 8 | 8 | 0 | 0 |
| CP1 gates | 6 | 4 | 2 | 0 |
| **Total** | **41** | **37** | **4** | **0** |

### Full Judgment Matrix — P1

| Authority item | Requirement | Evidence inspected | Independent re-check | Result | Defect |
|---|---|---|---|---|---|
| 1.A-1, `P1:29` | Failing-first dt-invariance oracle: required scenarios, rates, hiccup and 0.05 px bound | `L/__tests__/time_origin.test.ts:223`; six scenarios and five schedules; `TRACE/p1a_oracle_failing_first.log:1`; `49dbfd0` | Source review; default suite passed | **PASS** | — |
| 1.A-2, `P1:33` | X-ENGINE moved to 1.G | `P1:128`; `B/layout_drive.ts:4337` | Evaluated under 1.G-1/2 below | **PASS** | — |
| 1.A-3, `P1:34` | First release-frame displacement `v·dt ±0.1 px` at 60/120 Hz | `TRACE/cp1_judgment.md:18` cites `L/__tests__/time_origin.test.ts:334` and L-DRIVE-1 | Cited spring scene differs from `v·dt` by 12.6646 px / 3.3620 px; tests instead establish the closed-form trajectory | **FAIL** | CP1-J-002 |
| 1.A-4, `P1:35` | Inverted zero-first-delta mutation fails a named row | `B/layout_ops.ts:3387`; M7 checker; Chromium/WebKit logs at lines 215/213 | Inspected real observation, stalled mutant observation and rejection predicate | **PASS** | — |
| 1.A-5, `P1:37` | Frame helpers, L-DRIVE-1 and bench expectations follow R1 without weakened bounds | `7fc8d57`, `57d75e7`; `B/layout_kit.ts:82`, `layout_frames.ts:93`, `layout_meas.ts:83`, `layout.ts:211`, `react_layout.ts:168`; `B/layout_drive.ts:201` | Inspected derivations; bench scoring and stall negative control passed independently | **PASS** | — |
| 1.A-6, `P1:40` | Full Vitest and browser suites green | `TRACE/cp1_gate_vitest.log:21`; final browser logs: 277 Chromium passes, 275 WebKit passes and two CDP-only skips | Independent non-writing default subset: 181 files / 2,156 tests passed; browser source/log review | **PASS** | — |
| 1.A clock requirement, `P1:11` | `now()`/`startDelta()` domain, clamp, scale and coded invalid-origin error | `C/loop/clock.ts:730`; `C/loop/__tests__/clock.test.ts:386`; `dfee9a6` | Source and tests reviewed; default suite passed | **PASS** | — |
| 1.A WAAPI requirement, `P1:23`; D8 | First rAF starts at clamped elapsed time from flush origin | `L/realize/waapi.ts:101`; `L/scope.ts:3670`; `B/waapi.ts:231`; `1bc5414`, `82605d8` | Final logs show 7.40 ms in Chromium and 16.67 ms in WebKit; exact formula inspected | **PASS** | — |
| 1.B-1, `P1:53` | StrictMode preserves follower identity, mount jump and live use; failing first | `R/__tests__/owned_lifecycle.test.tsx:38`; `R/ani/owned.ts:77`; `b73daa7` | In-memory substitution of pre-`b73daa7` ownership source produced three failures; current tests passed | **PASS** | — |
| 1.B-2, `P1:58` | Synchronous replacement disposal; microtask unmount disposal; long-hide replacement | `R/__tests__/owned_lifecycle.test.tsx:95`, `:113`, `:138` | Source review and independent current execution | **PASS** | — |
| 1.B-3, `P1:59`, amended at `:163` | Tested `disposed` on listed disposables, excluding reusable clock | `C/__tests__/disposed.test.ts:35`; `L/__tests__/disposed.test.ts:9`; `d835a50` | Getter implementations and lifecycle tests inspected; default suite passed | **PASS** | — |
| 1.B-4, `P1:60` | No private `_disposed` access outside owning classes | Folder migration; `TRACE/cp1_gate_static.log:11` | Independent scan: 43 occurrences, only owning-class declarations/accesses | **PASS** | — |
| 1.C-1, `P1:84` | Enumerated false-positive corpus passes in both browsers | `B/fp_corpus.ts:132`, `:181`, `:222`, `:352`, `:412`, `:466`; final browser corpus results | Inspected assertions and positive controls; twelve corpus rows passed in each log | **PASS** | — |
| 1.C-2, `P1:86` | Uncaptured class/text changes warn exactly once in vanilla and React | `B/fp_corpus.ts`; final Chromium log lines 431–438 and WebKit lines 429–436 | Source/log consistency review | **PASS** | — |
| 1.C-3, `P1:88` | DEV-false scope constructs no development observer | `L/__tests__/dev_prod.test.ts:73`; `L/scope.ts:8306` | Independent default suite passed; production/control assertions inspected | **PASS** | — |
| 1.C-4, `P1:89` | Development reads do not change counted `stats` | `L/dev/io.ts:42`; scope read-phase hooks; exact existing count tests | Source review; default and recorded browser suites passed | **PASS** | — |
| 1.C-5, `P1:90` | P0 S3/Mail/Swipe exceptions removed | `ae990b6`; `B/ios_beds.ts`; final logs report zero known failures | Exact log expectations and removed exceptions inspected | **PASS** | — |
| 1.C geometry requirement, `P1:77`; Q-C | Engine ancestor-transform and fixed-descendant checks | `L/dev/geometry.ts:42`; `L/__tests__/dev_checks.test.ts:270`; warning catalog | Read-phase scheduling and warning subjects inspected; tests passed | **PASS** | — |
| 1.C adapter/hook requirement, `P1:79` | Delete adapter heuristic; export/document `useLayoutTrigger()` | `0f967cf`; `R/layout/use_layout.ts:135`; adapter exports and docs | Independent scan found no retired observer/allowlist identifiers in adapter implementation | **PASS** | — |
| 1.C held-exclusion requirement, `P1:73`; `ARCH:1362` | Held re-layout must not cause a warning after the hold ends | `L/dev/uncaptured.ts:150`, `:205`; `L/__tests__/dev_checks.test.ts:212` | Actual module with injected boxes reproduced a false warning after held-only resize and subsequent paint change | **FAIL** | CP1-J-001 |
| 1.D acceptance, `P1:105` | Four outcomes, idempotence, release-order warning, Maps consumption and types | `L/__tests__/drive.test.ts:581`; `drive_outcome.test.ts:4`; `drive_outcome.ts:11`; `B/layout_drive.ts:4218`; Maps `ios_maps_sheet.tsx:606`; `49c8c1c`, `e916634` | Runtime tests passed; in-memory TypeScript equality/adapter/structural-port checks passed with zero diagnostics | **PASS** | — |
| 1.E acceptance, `P1:113` | Spring bridge oracle ≤0.05 px; docs name RK4 and tolerance units; demo copy removed | `C/physics/__tests__/spring_constants.test.ts:19`; `C/physics/spring.ts:385`; `C/API.md:1192`; `76f895e`, `109dfc4`, `eca5bad` | Grid, formula, exports, callers and documentation inspected; default suite passed | **PASS** | — |
| 1.F, `P1:138` | P0 known failures removed; StrictMode beds/corpus warning-free in both browsers | `4985f45`, `1bc5414`; `B/ios_beds.ts:677`; final browser bed/corpus logs | CSS-loading, StrictMode mounting, interaction probes and exact zero-log checks inspected | **PASS** | — |
| 1.G-1, `P1:129` | Same gesture/spring agrees ≤0.5 px every frame, mid-interval and frame-aligned | `B/layout_drive.ts:4337`; final X-ENGINE logs at Chromium:239 and WebKit:237 | Four traces inspected; recorded worst error 0.0834 px in both engines | **PASS** | — |
| 1.G-2, `P1:132` | Follower/X-ENGINE fail before D9 | `TRACE/p1g_follower_failing_first.log:1`; `p1g_xengine_failing_first.log:1`; `99d103e`, `d199f0a` | Failure magnitudes, test cases and implementation delta reconciled | **PASS** | — |
| 1.G-3, `P1:133` | Required idle/running/value-origin/bare-clock unit rows | `C/ani/raf/__tests__/follow.test.ts:18`; `C/ani/raf/follow.ts:358` | All seven cases inspected; independent default execution passed | **PASS** | — |
| 1.H acceptance, `P1:147` | Named seeds executable, failing first; 500, 5, 100/default tiers green without weakened oracle | `9cdf1ed`; `C/__tests__/property/engine_agreement_tie_order.test.ts:65`, `:108`, `:155`; failing-first and nightly logs; normalized plan/runtime/compiler path | Independent 500 tier: 10 files / 44 tests passed; 5 tier and default passed; tolerances/retry policy inspected | **PASS** | — |

### Full Judgment Matrix — CP0 Folds

These results apply the mandates and entry criteria in `TRACE/cp0_trial_result.md:223` and `:293`.

| Fold | Required re-judgment evidence | Evidence inspected | Independent re-check | Result | Defect |
|---|---|---|---|---|---|
| J-001 | Coherent moving-at-take, WAAPI-origin/snap exception and participant warning contracts | `ARCH:492`, `:898`, `:1480`, `:1568`; `errors.mdx:168`; `80327f8`, `0bde766`, `9399c65`, `82605d8`; gap ownership | Decision-to-sentence and code comparison | **PASS** | — |
| J-002 | Firefox task ID and pointer to populated gap register | `TRACE/00_plan.md:64`; `TRACE/02_doc_drift.md:361`; `TRACE/p0_plan.md:142` | Verified concrete task **3.A-FF**, phase and register pointer | **PASS** | — |
| J-003 | Guard includes web, fails injected raw web console, passes restored | `C/__tests__/dev_warning_channel.test.ts:33`; `563c079` | Corrected in-memory web-source mutation failed at the actual web path; unmodified guard passed | **PASS** | — |
| J-004 | Formatting-only correction; changed-file Biome exits zero | `83acd63`; relevant browser formatting diff; `TRACE/cp1_gate_static.log:1` | Independent check of 115 candidate files: 112 checked, exit 0 | **PASS** | — |
| J-005 | All three nightly regressions executable; complete 500 tier and 5/100/default green | Task 1.H; `9cdf1ed`; named regression source and logs | Independent nightly/default/5 runs passed, with no reduced seed sweep | **PASS** | — |
| J-006 | Primary plan and dated decision agree with 100/100/500 configuration | `DEC:56`; `TRACE/p0_plan.md:112`; property helper and CI configuration | Counts and printed seed tiers independently checked | **PASS** | — |
| J-007 | Mail mutant failure/restored pass; five consecutive D8 runs per engine | `TRACE/cp0_fix_J007_mail.log:15`, `:46`, `:55`; `cp0_fix_J007_d8.log:4`, `:10`, `:45` | Commands, engine versions, ten runs and restoration hashes inspected; final suite results corroborate baseline | **PASS** | — |
| J-008 | Actual provisioned full typecheck, revision/compiler context and successful result | `TRACE/cp1_gate_typecheck.log:1`, `:34`, `:41`, `:45`; frozen revision and web TS 5.9.3 | Read-only package/compiler checks performed; local provisioning limitations distinguished from recorded full-script success | **PASS** | — |

### Full Judgment Matrix — CP1 Gates

| Gate, `P1:171` | Requirement | Evidence inspected | Independent re-check | Result | Defect |
|---|---|---|---|---|---|
| Gate 1, `:172` | Every acceptance item supported | Full task matrix above | 1.A-3 remains unproven; held-baseline contract fails | **FAIL** | CP1-J-001, CP1-J-002 |
| Gate 2, `:173` | Vitest and both browser suites green; no P0 known failures | Final default/nightly/browser logs | Independent non-writing unit runs passed; browser logs/source inspected | **PASS** | — |
| Gate 3, `:174` | Typecheck and lint clean | Full typecheck log; static log | Biome independently passed; compiler results and environmental limits below | **PASS** | — |
| Gate 4, `:175` | P1 documentation matches implementation; drift re-check | Affected authority/docs and `cp1_drift_recheck.md` | `ARCH:1362` promises post-hold re-baselining that the implementation misses | **FAIL** | CP1-J-001 |
| Gate 5, `:177` | Self-judgment exists | `TRACE/cp1_judgment.md`, committed at `561e2ba` | Existence verified; conclusions independently judged | **PASS** | — |
| Gate 6, `:178` | Atomic commits | P1 commit history; merge `7ef3e34`; records `ab673c2`, `561e2ba` | Module-scoped changes inspected; no tracked worktree differences | **PASS** | — |

## Director-Claim Reconciliation

| Claim group | Tribunal disposition |
|---|---|
| DV-1: `startDelta` replaces draft `deltaSince` | Permitted by D7 and the amended primary plan. |
| DV-2: reusable clock has no `disposed` flag | Permitted by the explicit amendment at `P1:163`; other listed disposables are covered. |
| DV-3: 1.H moved from P2 | Required by CP0 J-005 and the folding protocol. |
| DV-4 / REL-1 | **Permitted deferral.** `DEC:64` assigns the owner decision to 5.C; G3 prohibits publishing here. Recording it does not block CP1. No version option is selected by this tribunal. |
| Pre-freeze ownership failures | `ad60561` awaits the newly contractual disposal microtask and retains the subscription/disposal assertions. Final browser logs pass. |
| Pre-freeze showcase release failure | `f1d807e` changes release scheduling and strengthens the accepted-slot announcement check. Final browser logs pass. |
| W_ORIGIN pre-freeze failure | Final source checks D8’s clamped formula against flush time reads; final Chromium/WebKit logs show nonzero starts. |
| Drift CP1-D2–D9 | Changesets, planned headroom wording, module inventory, release comment/browser row, one-instant docs, RK4 wording and README references were corrected by `818baa9`, `1da3304`, `fa334de`, `eca5bad`, `bb7b4b6`. |
| “Open P1-owned rows: none” | Rejected to the extent it certifies the held-baseline contract: CP1-J-001 remains. The source of the gap is independently reproducible. |

Later tasks—drive generation, adapter phase machine, fractional-offset qualification, Firefox nightly wiring, production artifact/size gates and gesture packaging—remain outside CP1 under their recorded owners.

## Defects

| ID | Severity | Authority | Finding | Required correction |
|---|---|---|---|---|
| **CP1-J-001** | **S1** | `P1:73`; `ARCH:1362`; Gate 4 | Held-only mutation batches are discarded before held history is recorded. A subsequent paint-only change can trigger a false uncaptured-layout warning. | Preserve held-baseline invalidation independently of whether other mutations require evaluation; add regression coverage. |
| **CP1-J-002** | **S2** | `P1:34`; `TRACE/cp1_judgment.md:18`; Gate 1 | The cited nonlinear spring oracle does not prove the stated `v·dt ±0.1 px` acceptance condition. | Supply a valid controlled scene for that bound, or explicitly reconcile the acceptance authority with the intended physical-law assertion. |

### CP1-J-001 — Held history is lost before re-baselining

The decisive implementation sequence is:

1. `L/dev/uncaptured.ts:205` discards records targeting held elements or their subtrees.
2. `:153` returns when no authored or owned roots remain.
3. Held participants are marked in `wasHeld` only later, at `:158`.
4. Consequently, `:165` cannot recognize a participant whose hold changed its box when the only delivered mutations were held mutations.

An independent in-memory execution of the actual module reproduced:

| Step | Box width | Observation |
|---|---:|---|
| Establish baseline | 100 px | No warning |
| Hold element; resize it; deliver observer batch | 200 px | Correctly silent |
| End hold; change only `color`; deliver batch | Still 200 px | **Incorrect `ANI_DEV_LAYOUT_UNCAPTURED`: “resized 100 × 0 px”** |

This contradicts the explicit promise that the first measurement after a hold ends establishes a baseline without warning, and that a paint-only change never warns. See [ARCHITECTURE.md:1362](/Users/june/Documents/project/freestylejs/ani-wt/cp1/packages/layout/ARCHITECTURE.md:1362).

The existing test at `L/__tests__/dev_checks.test.ts:212` includes an unheld sibling mutation while the hold is live. That mutation causes evaluation to reach the held-history marking branch, concealing the held-only case.

This is an observer/lifecycle bookkeeping reproduction using injected boxes, not a claim that jsdom certifies browser geometry. The false warning can also consume the element’s deduplicated warning key.

### CP1-J-002 — The release-frame proof substitutes a different assertion

The cited test uses a critically damped spring with duration 0.5 s, release position approximately 333.333 px and velocity 2,000 px/s.

Independent evaluation of that scene’s spring gives:

| Rate | Spring displacement on first frame | `v·dt` | Difference |
|---|---:|---:|---:|
| 60 Hz | 20.6687 px | 33.3333 px | **12.6646 px** |
| 120 Hz | 13.3046 px | 16.6667 px | **3.3620 px** |

`L/__tests__/time_origin.test.ts:353` checks the closed-form spring trajectory; `:357` checks displacement greater than 1 px. L-DRIVE-1 likewise compares against the authored track at one full step.

Those are useful and passing checks. They establish full-step advancement under the physical law. They do **not** establish the primary plan’s literal finite-frame `v·dt ±0.1 px` condition. The self-judgment’s “to first order” explanation does not satisfy that numerical bound.

This finding does not direct the engine to replace spring motion with constant-velocity motion.

## Defect Disposition

| ID | Essential defect | Why it breaks completion | Robust correction mandate | Re-judgment evidence |
|---|---|---|---|---|
| CP1-J-001 | Held status is recorded only after mutation classification has already discarded held-only batches | Legitimate drive-owned re-layout can later be reported as an uncaptured author change, violating the measured-warning contract | Correct held-history/baseline handling for participants and participant descendants. Preserve future true-positive detection and production read counts. Do not add paint allowlists or permanently suppress post-hold warnings. | Failing-first held-only regression; corrected unit result; equivalent browser corpus case in Chromium/WebKit; subsequent real uncaptured change warns exactly once |
| CP1-J-002 | Acceptance evidence and the stated numerical criterion are different | A required acceptance row is claimed PASS without evidence for its bound | Prefer a controlled velocity-matched timing scene at exact 60/120 Hz, where expected displacement is legitimately `v·dt`. Retain nonlinear spring-oracle coverage. If the intended criterion differs, record an explicit authority amendment and exact replacement assertion. | Exact scene, derivation, tolerances, zero-first-delta negative result, corrected PASS output and accurate acceptance mapping |

## Independent Re-checks

These were actually executed.

| Check | Command or method | Result |
|---|---|---|
| Default unit suite | `node_modules/.bin/vitest run --configLoader native --no-cache --pool threads --exclude '**/codemod/src/__tests__/cli.test.ts' --reporter dot` | **Exit 0: 181 files, 2,156 tests passed.** Eight disk-producing codemod CLI tests excluded; committed unrestricted log records 182 files / 2,164 tests. |
| Nightly property tier | `ANI_PROPERTY_RUNS=500 node_modules/.bin/vitest run packages/core/src/__tests__/property --configLoader native --no-cache --pool threads --reporter dot` | **Exit 0: 10 files, 44 tests passed.** Seeds and scaled counts printed. |
| Small property tier/current ownership/channel | `ANI_PROPERTY_RUNS=5 node_modules/.bin/vitest run packages/core/src/__tests__/property packages/core/src/__tests__/dev_warning_channel.test.ts packages/react/src/__tests__/owned_lifecycle.test.tsx --configLoader native --no-cache --pool threads --reporter dot --silent` | **Exit 0: 12 files, 53 tests passed.** |
| Ownership failing-first control | Programmatic `startVitest`, native config/no cache; substituted `git show b73daa7^:packages/react/src/ani/owned.ts` through an in-memory Vite loader | **Expected exit 1: three failed, two passed.** Current ownership suite passes. |
| Raw-web-console negative control | Existing guard executed with a raw warning appended only to the in-memory read of the actual `[lang]/(home)/components/heart_beating_demo.tsx` | **Expected exit 1**, identifying that web source. Unmodified guard passes. |
| Changed-file Biome | Python collected changed TS/TSX/JS/MJS/JSON/CSS files from `git diff --name-only --diff-filter=ACM 92eb0a4^ 561e2ba`; invoked `biome check --no-errors-on-unmatched --diagnostic-level=error` | **Exit 0:** 115 candidates, 112 checked, no fixes. |
| Package typechecks | `node_modules/.bin/tsc --noEmit --incremental false -p packages/<pkg>` | Core, layout, React and codemod **passed**. Vue/Solid/Svelte encountered missing workspace core resolution in this linked review setup. |
| Browser/bench typechecks | Same compiler flags with `-p tests/browser` and `-p bench/layout` | **Both passed.** |
| Web compiler inspection | TypeScript 5.9.3 API, web config, `noEmit: true`, `incremental: false` | Local review setup lacks generated Next/Fumadocs types; 33 diagnostics. No generation was run. The provisioned full-script success is recorded at `TRACE/cp1_gate_typecheck.log:45`. |
| Drive types | TypeScript virtual source: exact result union, release/cancel promise types, React handle return and structural gesture-port assignability | **PASS: zero diagnostics.** No file emitted. |
| Bench/release self-tests | `node --test` over ten layout self-test files excluding `fingerprint.test.ts`, plus `bench/browser/budget.test.ts` and `tests/release/contract.test.ts` | **Exit 0: 162 tests passed.** Disk-producing fingerprint and browser-bundle fixtures were not run. |
| Held-baseline reproduction | esbuild `write:false`; actual `createLayoutDevChecks`, MutationObserver and injected box reader | **Reproduced CP1-J-001** exactly as described above. |
| Release-frame calculation | Same in-memory source bundle; `physics.spring({duration: 0.5, bounce: 0}).at(...)` for the cited scene | **Confirmed CP1-J-002’s numerical mismatch.** |
| Static retirement/private-access scans | Read tracked package/test source; checked retired React heuristic identifiers and `_disposed` accesses | No retired adapter heuristic remains; no external `_disposed` access. |
| Browser suites | No launch attempted: browser profiles would conflict with the write-nothing instruction. Inspected final logs and producing source | Recorded **277 Chromium passes; 275 WebKit passes plus two CDP-only skips; zero known failures**. This is recorded evidence, not an independent browser execution. |
| Freeze integrity | `git rev-parse HEAD`; `git diff --exit-code HEAD --`; `git status --porcelain=v1`; post-merge path comparison | Correct target; **no tracked changes**; only supplied `node_modules` link untracked. Post-merge changes are program records. |

Wall-clock durations were not used to judge correctness.

## Remediation Order

1. **Repair held-only baseline handling — CP1-J-001.**
   - Return to task 1.C and `L/dev/uncaptured.ts`.
   - Add a regression with one participant and no unrelated unheld mutation: baseline → hold → resize → observer delivery → end hold → paint-only change.
   - Assert zero warnings through that sequence.
   - Then make a genuine uncaptured layout change and assert exactly one warning.
   - Cover participant descendants excluded by a held ancestor.
   - Correct lifecycle bookkeeping without changing warning thresholds, production counts or introducing opt-outs.
   - Add the corresponding case to the existing real-browser corpus.

2. **Complete or reconcile the release-frame acceptance proof — CP1-J-002.**
   - Return to 1.A-3.
   - A small velocity-matched linear timing scene can legitimately make displacement equal `v·dt`; test it at exact 60/120 Hz with the specified 0.1 px bound.
   - Show that forcing the first delta to zero fails.
   - Keep the existing nonlinear spring and cross-engine tests.
   - Correct the self-judgment’s explanation. An explicit authority amendment is required if a different acceptance condition is intended.

3. **Re-run the corrected CP1 gates and freeze the repair atomically.**
   - Preserve the passing CP0 fold evidence.
   - Update the existing judgment/drift mapping to distinguish repaired requirements from merely green existing tests.
   - No separate harness or evidence framework is required.

## Fix Proof Report Requirements

Submit the proof report in the conversation or existing execution-report location, containing:

- Corrected revision and changed files.
- Root cause and correction rationale for each defect.
- Failing-first and corrected results for the held-only sequence.
- Chromium/WebKit results for the added corpus case, including the later true-positive control.
- Exact 1.A-3 scenario, mathematical expectation, bound and negative-control result—or the explicit authority amendment.
- Verification commands, exit results and full CP1 gate outcomes.
- Mapping to task 1.C, task 1.A-3 and Gates 1/4.
- Residual limitations, with environmental and later-phase items identified separately.

Aggregate “all green” claims do not replace these specific proofs.

## Re-Judgment Entry Criteria

Re-judgment can begin when:

1. CP1-J-001’s correction is inspectable in an atomic commit.
2. The held-only regression fails before correction and passes afterward, including the subsequent genuine-miss control.
3. The equivalent browser corpus case passes in Chromium and WebKit.
4. CP1-J-002 has valid evidence for the stated acceptance bound or an explicit, coherent authority amendment.
5. The corrected self-judgment and relevant gates are available at the new frozen revision.

The verdict remains **FAIL** if the false post-hold warning persists, warning suppression hides later real misses, or 1.A-3 is again certified using the same unsupported first-order argument.

Affected rows become **BLOCK** if the required correction or validation evidence cannot be inspected.

## Final Ruling

**CP1 is rejected as complete.**

The time-origin, ownership, drive-promise, spring-bridge and nightly-engine work has substantial passing evidence. The CP0 correction mandates are satisfied, and REL-1 is properly deferred.

Completion requires one focused development-check repair and one corrected acceptance proof. Existing green suites do not discharge those two obligations.