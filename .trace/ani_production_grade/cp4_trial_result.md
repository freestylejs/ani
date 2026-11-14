# Tribunal Report: CP4

## Verdict

- **Result: TRIBUNAL FAIL**
- **Target:** CP4, implementation merge `80e2bb4`, frozen with trace records at `ac1b6c5b1699810c3514d5b823a40e191a3cf94b`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review date:** 2026-11-14, approximately 22:00 KST.
- **Findings:** one new **S1** documentation defect; carried **CP3-J-003, S2**, remains **BLOCK**.
- **Disposition:** correct the gesture quick start and supply the outstanding Firefox execution/sensitivity evidence before unconditional acceptance.

The independent coverage run passed **2,410 tests** and its coverage floors. React 18.3 passed **176 tests**, the 500-run property tier passed **44 tests**, and the combined Node/spec/performance/size/release checks passed **106 tests**.

**CP3-J-001, J-002 and J-004 pass re-judgment.** No S0 engine defect was established. Device qualification remains correctly recorded as **O8 BLOCK**; obtaining device evidence is outside CP4’s required implementation scope.

No tracked file was modified, created or deleted. Temporary verification output was confined to sandbox temp directories. Final tracked and staged diffs are empty; the supplied untracked `node_modules` entry remains.

## Authority Coverage

References below are repository-relative `file:line` citations. Abbreviations:

- `T/` = `.trace/ani_production_grade/`
- `G/` = `packages/gesture/`
- `R/` = `packages/react/`
- `B/` = `tests/browser/`
- `ARCH` = `packages/layout/ARCHITECTURE.md`

| Authority | Role and included scope | Coverage result |
|---|---|---|
| `T/strategy/final.md`, followed by `devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` | Purpose, measured geometry, explicit engines, gesture separation, truthful qualification tiers | Read and applied |
| `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md`; supplied AGENTS instructions; `/Users/june/.codex/RTK.md` | Independent judicial method, severity, disposition, read-only execution | Applied |
| `T/00_plan.md:58`, `:72` | Phase inventory, checkpoint freezing, earlier-defect folding, execution protocol | Covered |
| `T/01_decisions.md:7` | G1–G4, O1–O8, D1–D10, Q-A–Q-H and relevant supersessions | Applied |
| `T/01_decisions.md:123`, `:131`, `:158`, `:180`, `:187`, `:190` | A3 deduplication ruling; gesture shape, versions and evidence; velocity ruling; qualification and responsibility rulings | Applied |
| `T/01_decisions.md:194`, `:199`, `:207` | CP3 size-ratchet and soak folds; accepted A/B counting and DV-18 | Checked against implementation and records |
| [p4_plan.md:19](/Users/june/Documents/project/freestylejs/ani-wt/cp3/.trace/ani_production_grade/p4_plan.md:19) | Primary authority: 4.A–4.D, acceptance criteria, CP4 gates and records | Full matrix below |
| `T/cp3_trial_result.md:276`, `:315`, `:346`; `T/cp3_fold_proof.md:6` | All four CP3 dispositions and re-entry requirements | Individually re-judged |
| `ARCH`; `packages/layout/NATIVE_QUALITY.md`; affected READMEs, API and guide sections | G2 contract hierarchy | Applied; one new README defect |
| `packages/layout/spec/{rows,findings}.json`; `scripts/spec_check.ts` | Contract-to-test mapping | Independent checker and controls passed |
| `T/cp4_judgment.md:18`, `:36`, `:46` | Director’s matrix, fold table and gate claims | Re-evaluated as evidence |
| Specified commit line, diffs, task logs, gate logs, mutation records and proxy JSON/Markdown | Execution provenance | Inspected and reconciled |

The required history command was inspected, including merges `1915c07`, `8b96132` and `8ac9e3b`, followed by `7e59506`, `ff94dae` and `3e6685f`. The final `ac1b6c5` changes relative to `80e2bb4` are trace records.

The packed proxy report identifies `8ac9e3b`. The subsequent diff to `3e6685f` changes size tooling, soak tests and contract mappings, while leaving the qualification cases, report implementation and package runtime sources unchanged. Its evidence remains applicable.

Only P5B-01/02/03 folds were included from the P5 drift rulings. Other P5 work and REL-1 were excluded.

## Judgment Matrix Summary

| Requirement group | Rows | PASS | FAIL | BLOCK |
|---|---:|---:|---:|---:|
| 4.A | 11 | 10 | 1 | 0 |
| 4.B | 8 | 8 | 0 | 0 |
| 4.C | 9 | 9 | 0 | 0 |
| 4.D | 5 | 5 | 0 | 0 |
| CP3 folds and common entry criteria | 6 | 4 | 0 | 2 |
| CP4 gates and records | 20 | 18 | 2 | 0 |
| **Total** | **59** | **54** | **3** | **2** |

Repeated failed or blocked rows refer to the same underlying findings, not additional defects.

## Full Judgment Matrix

Browser evidence marked PASS below was assessed from committed execution records and producing source. Independent Chromium/WebKit launch probes failed in this sandbox; those suites were not independently replayed.

### 4.A — Gesture package and migration

Authority: `T/p4_plan.md:19`; gesture rulings at `T/01_decisions.md:131`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| A-1 | Framework-agnostic, peer-free package outside core/layout | `G/package.json:1`; `G/src/index.ts:1`; `gesture.ts:1`; commit `ee2f15c`. Manifest has no runtime/peer dependency on core or layout; dependency direction inspected. | PASS | — |
| A-2 | Session owns capture, pointer identity, axis/slop, cancellation and keyboard hook | `G/src/gesture.ts:162`, `:213`, `:229`, `:255`, `:321`; `session.ts:43`, `:94`; session/controller unit tests included in independent coverage run. | PASS | — |
| A-3 | Fixed velocity contract: timestamps, window, units, coalesced/final-up sampling, release-compatible output | `G/src/velocity.ts:32`, `:49`, `:75`; `gesture.ts:274`; `G/README.md:88`; trace and edge tests inspected and independently passed. | PASS | — |
| A-4 | Generic math moves; iOS policy stays in web | `G/src/math.ts:11`, `:36`; `packages/web/src/components/ios/interaction_math.ts:1`; commit `600a513`. Search confirms generic helpers are imported rather than duplicated. | PASS | — |
| A-5 | Thin React hook at `@freestylejs/ani-react/gesture` | `R/src/gesture/use_pointer_drag.ts:25`, `:55`; `R/src/gesture/index.ts:1`; `R/tsup.config.ts:3`, `:35`; commit `76c9cc1`. Delegation and lifecycle tests passed on React 19 and 18.3. | PASS | — |
| A-6 | Hard migration; correct placement of moved tests | Commit `600a513`; private web hook deletion; package/hook/bed imports inspected. Package math/velocity tests moved; bed tests remain in web under the explicit ruling at `T/01_decisions.md:146`. | PASS | — |
| A-7 | Usable README/API documentation, initial version/change record and package hygiene | Version 0.1.0, initial CHANGELOG, React minor changeset and exports are present. However, `G/README.md:21` constructs the layout group incorrectly and omits card registration before `take` at line 26. Extracted example fails compilation; unregistered take throws. | **FAIL** | CP4-J-001 |
| A-8 | Session and estimator unit coverage, including recorded traces and edge cases | `G/src/__tests__/{gesture,session,velocity,math}.test.ts`; trace assertions at `gesture.test.ts:260`; independent coverage: gesture **99.5% statements, 99.15% branches**. `T/p4a_mutants.log:2` records four unit kills and restoration. | PASS | — |
| A-9 | Browser replay asserts release velocity within stated tolerance | `B/cases/gesture.ts:45`, `:94`, `:199`, `:238`; commit `0023d6a`; final Chromium log `:376`, WebKit `:371`. Delivered-event contract tolerance is `1e-6` px/s; timed Chromium replay uses 1% + 1 px/s. | PASS | — |
| A-10 | Every iOS bed remains green | `T/cp4_gate_browser_chromium.log:454`; WebKit `:442`; 13 bed cases plus inventory case pass in each engine, with no warnings/errors reported. Smoke source loads lab CSS. | PASS | — |
| A-11 | Packed-artifact and size gates cover both gesture entries | `tests/release/artifacts/lib.ts:76`, `:86`; `bench/size/measure.ts:54`, `:63`; commit `485ea1a`; `T/cp4_gate_node_tests.log:17`, `:25`, `:31`. Independent packed tests, declaration checks, linting and seven-entry size CLI passed. | PASS | — |

The coalesced-input browser limitation is accurately disclosed: scripted replay supplies no coalesced samples; M-A2 is killed by unit tests and survives browser replay. This is the accepted evidence division at `T/01_decisions.md:156`, not missing browser proof disguised as PASS.

### 4.B — Warning and tested recipes

Authority: `T/p4_plan.md:41`; A3 supersession at `T/01_decisions.md:123`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| B-1 | Typed, coded A3 warning with correct subject and remedy | `packages/layout/src/plan.ts:710`; `scope.ts:6424`; `packages/web/content/docs/errors.mdx:214`; catalogue row `dev_catalogue.test.ts:315`. Per-element deduplication follows D2’s explicit supersession of “once per scope.” | PASS | — |
| B-2 | Warning test fails when warning is removed; deduplication is verified | Independent in-memory removal of the A3 warning made the existing catalogue test fail: expected one warning, received zero. Unmodified targeted control passed. Catalogue key/second-subject checks inspected at `packages/core/src/__tests__/dev_catalogue_kit.ts:109`. | PASS | — |
| B-3 | Warning is silent in production | DEV channel and folded message inspected; independent sentinel/packed production checks passed. `T/cp4_gate_node_tests.log:26`, `:57`, `:62`. | PASS | — |
| B-4 | A4 resizing/counter-scale recipe, inner presence layer and read-cost note | Guide `packages/web/content/docs/guides/layout.mdx:268`; `R/src/__tests__/recipes/resizing_cards.test.tsx:84`, `:118`, `:224`; commit `aad51e9`. Recipe tests passed on both React tiers. | PASS | — |
| B-5 | A5 focus rule and diagnostic remedy | Guide `layout.mdx:296`; recipe `focus_rule.test.tsx:111`, `:138`; focus-left and author-moved cases independently passed. | PASS | — |
| B-6 | A8 `custom` is current exit data, never an exit-variant resolver | Guide `layout.mdx:491`; `R/src/API.md:156`; `presence_custom.test.tsx:87`, `:113`, `:155`. Frozen props, current custom, fixed mounted motion and function identity cases passed. | PASS | — |
| B-7 | A10 two-flush or presence-enter recipe; no `layoutEnter` API | Guide `layout.mdx:448`; `mount_then_raise.test.tsx:50`, `:71`, `:92`, `:139`, `:184`. Positive and omitted-trigger controls passed. | PASS | — |
| B-8 | Guide-section drift pass has zero open rows | `T/p4b_drift_matrix.log:7` covers 20 claims; source, options, recipe tests, API and guide statements were compared. Its stated guide scope is satisfied. The separate new-package README defect is recorded under A-7. | PASS | — |

These recipe tests establish adapter behavior using the supplied rect model. They are not treated as physical glyph-rendering or device-presentation certification.

### 4.C — Production proxies and device record

Authority: `T/p4_plan.md:58`; `T/01_decisions.md:180`; harness-side measurement permission in `T/briefs/h_mid_p4c.md:19`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| C-1 | Production packed-artifact proxies, both engines, ≥30 samples per metric | `B/qualification_report.ts:46`, `:64`; packed resolver `B/bundle.ts:50`; frozen proxy JSON at `T/cp4_proxies/qualification-2026-11-14T12-00-19-134Z.json`. Independent reconciliation found four runs, eight beds, nine measured cases and 24 metrics per run; minimum samples = 30. | PASS | — |
| C-2 | Simulated 120 Hz is implemented and labelled | `B/run.ts:308`; report renderer `qualification_report_lib.ts:193`; frozen report `:11`. Both simulated runs identify timer-driven replacement and exclude presentation/device claims. | PASS | — |
| C-3 | Event-to-first-write and release-to-first-moving-frame measurements | `B/cases/qualification.ts:270`, `:576`, `:751`; record creation `:158`. Layout-drive release is measured on DragFixture; follower and Messages handoff rows are distinguished. WebKit listener-time fallback and moving-frame upper bound are disclosed. | PASS | — |
| C-4 | Report reproducible with one command, samples, p50/p95 and tier | `B/qualification_report.ts:1`; `T/cp4_r1/cp4_gate_proxies.log:1`; report `:5`. Current validator accepted all four frozen runs, and rendering their JSON reproduced the committed Markdown exactly. | PASS | — |
| C-5 | ProMotion qualification row remains BLOCK and names missing instrument | `packages/layout/NATIVE_QUALITY.md:78`, DQ-1; independent native-quality record test passed. | PASS | — |
| C-6 | 60 Hz iPhone row remains BLOCK and names missing instrument | `NATIVE_QUALITY.md:79`, DQ-2; record and negative controls inspected and passed. | PASS | — |
| C-7 | 240 fps camera row remains BLOCK and names missing instrument | `NATIVE_QUALITY.md:80`, DQ-3; record and negative controls inspected and passed. | PASS | — |
| C-8 | Native-quality claims direct readers to the BLOCK record | `packages/layout/README.md:474`; `R/README.md:215`; `tests/release/native_quality.test.ts:67`. Layout README has the actual anchor; React README identifies the record and instruments. | PASS | — |
| C-9 | Claims retain proper evidence tiers; unsupported device claims are not introduced | `NATIVE_QUALITY.md:42`, `:61`, `:85`; frozen report `:7`, `:9`, `:11`; commits `4770989`, `02df68a`, `a465849`. Bed count and responsibility statements match inspected implementation. | PASS | — |

PASS for C-5–C-7 means **the required BLOCK record is correctly delivered**. It does not mean those devices are qualified.

### 4.D — Remaining beds

Authority: `T/p4_plan.md:73`; `T/01_decisions.md:187`.

| Row | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| D-1 | Messages context menu exists and uses the gesture package | `packages/web/src/components/ios/ios_messages_menu.tsx:375`, `:492`; commit `83a1f84`; state-machine tests included in independent suite. Long press, highlight, choice, cancellation and keyboard paths inspected. | PASS | — |
| D-2 | Folder is warning-free, smoke-covered and has a proxy row | `B/cases/qualification.ts:511`; Chromium smoke log `:454`, WebKit `:442`; packed report includes `ios-app-folder`. No drag is required under the ruling. | PASS | — |
| D-3 | App Store is warning-free, smoke-covered and has a proxy row | `B/cases/qualification.ts:787`; Chromium smoke log `:456`, WebKit `:444`; packed report includes `app-store`; commit `8e555ed`. | PASS | — |
| D-4 | Remaining beds pass smoke and FP corpus | Messages smoke source `B/cases/ios_beds.ts:520`; FP row `B/cases/fp_corpus.ts:646`; final logs include Messages smoke and paint-only highlighting in both engines. | PASS | — |
| D-5 | No new known failure is added | Both final browser summaries report zero failed and zero known failures; `T/cp4_gate_browser_chromium.log:667`, WebKit `:655`. OBS-2/OBS-3 were reconciled separately below. | PASS | — |

### CP3 folds and re-judgment entry criteria

Authority: `T/cp3_trial_result.md:278`, `:346`.

| Row | Required re-judgment evidence | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| F-1 | J-001: simultaneous unapproved measurement/budget increase fails; unchanged/lowered and approved cases work | Commit `7e59506`; `bench/size/budget.ts:97`, `:137`; `baseline.ts:65`; tests `ratchet.test.ts:29`, `:43`, `:49`. Independently reproduced rejection using the actual CP3 historical budget and original tribunal numbers; unchanged/lowered/approved controls passed. CLI passed against `ANI_SIZE_BASE=61e6800`. | PASS | — |
| F-2 | J-002: complete uncached workspace typecheck at corrected revision, including browser and both benches | `T/cp3_fix_J002_typecheck.log:1`, `:209`; CP4 repetition `T/cp4_gate_typecheck_full.log:1`, `:7`, `:10`, `:260`, `:264`: 13/13 tasks, zero cached, exit 0. Eleven package/harness contexts also passed independent non-incremental compilers. | PASS | — |
| F-3 | J-003: Firefox baseline, FF1/FF2 intended failures and restored controls | `T/cp3_fix_J003_firefox_probe.log:1`; existing FF patches; `.github/workflows/test.yml:280`, `:313`. Launch failure is documented, but no capable-host baseline or mutation/restoration results exist. | **BLOCK** | CP3-J-003 |
| F-4 | J-004: terminal heap/node/listener assertions and terminal-only sensitivity | Commits `ff94dae`, `3e6685f`; `B/cases/layout_soak.ts:171`, `:340`, `:365`, `:519`; `ARCH:1534`. Six mutants fail intended terminal assertions in both rows, controls pass and hashes restore: `T/p3f_terminal_mutants.log:1`. Final Chromium endpoints pass at gate log `:251`. | PASS | — |
| F-5 | Inspectable proof, atomic corrections, restored affected tiers and accurate implementation provenance | `T/cp3_fold_proof.md:6`; correction commits; mutation logs; final gate revisions and source equivalence inspected. Current `scope.ts` SHA-1 matches terminal-mutant restoration hash `f410b8d8364b03eead9fb6c9e50aec2975945990`. | PASS | — |
| F-6 | All six common CP3 re-entry criteria are satisfied | Ratchet, terminal assertions, complete typecheck, metadata and restored suites are supported. Criterion 4 at `T/cp3_trial_result.md:353` still requires Firefox execution and sensitivity proof. | **BLOCK** | CP3-J-003 |

### CP4 gates and records

Authority: `T/p4_plan.md:81`.

| Gate | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|
| G-01 Complete 4.A–4.D and CP3-fold inventory | Full matrix above. Required README correction remains; Firefox proof remains blocked. | **FAIL** | CP4-J-001; CP3-J-003 |
| G-02 Package tests | Independent coverage run: 210 files, 2,410 tests; gesture and hook cases included. Frozen result `T/cp4_gate_vitest.log:23`. | PASS | — |
| G-03 Packed consumer imports gesture and React gesture entries | `tests/release/artifacts/lib.ts:76`, `:86`; independent packed suite passed Node 24/18 imports/requires, both conditions, declarations and package linting. | PASS | — |
| G-04 Tier 0 unchanged | Diff confirms unchanged Tier-0 case and core/layout runtime source. `T/cp4_gate_prod_tier0_chromium.log:2`: 5 pass; WebKit `:2`: 3 pass, two CDP skips. Read/write, allocation and React commit results inspected. | PASS | — |
| G-05 Bed smoke | Final Chromium `:454`, WebKit `:442`; all bed rows and inventory pass, lab CSS loaded, console capture active at `B/run.ts:367`. | PASS | — |
| G-06 Proxies report | Four packed production configurations validate; exact Markdown reproduction; source-equivalence audit from `8ac9e3b`. | PASS | — |
| G-07 Vitest React 19 and coverage floors | Independent 2,410/2,410; overall statements **95.47%**; thresholds satisfied, exit 0. | PASS | — |
| G-08 React 18.3 | Independent **176 passed, four skipped**; frozen `T/cp4_gate_react18.log:232`. | PASS | — |
| G-09 Property tier | Independent `ANI_PROPERTY_RUNS=500`: **44/44**; frozen `T/cp4_gate_property500.log:22`. | PASS | — |
| G-10 Chromium browser suite | `T/cp4_gate_browser_chromium.log:2`, `:667`: **342 pass, zero failed/known, five production-only skips**. Producing source and provenance inspected. | PASS | — |
| G-11 WebKit browser suite | `T/cp4_gate_browser_webkit.log:2`, `:655`: **330 pass, zero failed/known, 17 skips** consistent with CDP and production-only selection. | PASS | — |
| G-12 Complete `pnpm ts:typecheck` | Corrected-head full uncached log `T/cp4_gate_typecheck_full.log:7`, `:10`, `:260`, `:264`; independent selective compilers corroborate it. | PASS | — |
| G-13 Changed-file Biome | Stronger independent whole-tree check: **668 files**, no fixes, exit 0. | PASS | — |
| G-14 `pnpm check` components / spec controls | Independent Biome plus `node scripts/spec_check.ts`: **279/279 mapped, zero finding-only**; all 16 spec controls passed. | PASS | — |
| G-15 Zero unresolved drift in touched sections | Guide drift rows and gesture-responsibility folds match. New package quick start contradicts the existing layout factory and registration contract. | **FAIL** | CP4-J-001 |
| G-16 `cp4_judgment.md` exists and is inspectable | Frozen report at `T/cp4_judgment.md:1`; all substantive rows re-evaluated. Its PASS conclusion is superseded by this tribunal. | PASS | — |
| G-17 Atomic commits and frozen target | Required history and commit scopes inspected; merge `80e2bb4` has parents `61e6800` and `3e6685f`; `ac1b6c5` adds trace records. Final tracked/staged diffs empty. | PASS | — |
| G-18 Build evidence | `T/cp4_gate_build.log:2`, `:234`: eight published packages built at `3e6685f`, exit 0. Independent packed/declaration tests consumed supplied dists successfully. | PASS | — |
| G-19 Sequence tier | `T/cp4_gate_sequence.log:1`, `:14`: **43/43** at `3e6685f`; generated tests also execute successfully in the independent full run. | PASS | — |
| G-20 Supplemental Node/performance/size/release checks | Frozen Node log `:67`: 63/63; bench log `:31`: 28/28. Independent broader combined run: **106/106**; separate packed browser graph check: **1/1**. | PASS | — |

## Defects

| ID | Severity | Authority | Finding | Required correction |
|---|---|---|---|---|
| **CP4-J-001** | **S1** | `T/p4_plan.md:32`, `:91`; G2 | New gesture quick start uses an invalid layout-group construction and takes an unregistered card. The advertised installation path cannot work as written. | Correct the example to the existing factory/registration contract and verify the corrected example. |
| **CP3-J-003** | **S2 — BLOCK, carried** | `T/cp3_trial_result.md:282`, `:353`; Q-F | Firefox-specific baseline and FF1/FF2 sensitivity/restoration evidence remain unavailable. | Execute the existing selection and controls on a Firefox-capable host. |

### CP4-J-001 — The new quick start cannot acquire its layout drive

The new [gesture README:21](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/gesture/README.md:21), introduced by `ee2f15c`, contains:

```ts
const group = createLayoutGroup(list)
```

Its start callback subsequently calls `group.take(card)` without registering `card`.

The actual factory accepts `LayoutGroupOptions`, not a list element: [scope.ts:1041](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/layout/src/scope.ts:1041). Participants must be explicitly registered through `add`: `packages/layout/src/types.ts:143`. An unregistered take throws before acquiring a hold: [scope.ts:2956](/Users/june/Documents/project/freestylejs/ani-wt/cp3/packages/layout/src/scope.ts:2956).

Independent checks established both problems:

- Extracting the exact fenced example, declaring `list` and `card` as `HTMLElement`, and compiling against the built declarations produces **TS2559**: `HTMLElement` has no properties in common with `LayoutGroupOptions`.
- Calling `take` on an unregistered element produces **TypeError `[ANI_INVALID_OPTIONS]`**.

The absent registration prevents success regardless of how the unexplained `list` variable is supplied. This is an actionable onboarding failure, not a stylistic preference.

## Defect Disposition

| ID | Essential defect and impact | Why completion is broken | Smallest robust correction | Re-judgment evidence |
|---|---|---|---|---|
| CP4-J-001 | The public gesture example does not establish the layout participant required by its callbacks. | 4.A requires package documentation; CP4 requires zero unresolved drift in touched sections. Copying the example cannot begin the advertised interaction. | Use the existing options-only factory; explicitly register the card before binding its gesture; show appropriate teardown. Preserve the package boundary and explicit registration contract. | Corrected exact snippet typechecks against current declarations; its start/move/end path operates on a registered participant; relevant existing checks remain green. |
| CP3-J-003 | Firefox fallback behavior and gate sensitivity remain unverified. | CP3’s specific re-entry criterion requires executed baseline and mutation/restoration proof. A workflow and patches alone cannot satisfy it. | Use the existing Firefox S2 selection and FF1/FF2 patches on a capable host. Keep the row BLOCK until results exist. | Baseline passes; each mutant fails its intended assertion; source hashes restore; clean controls pass after restoration, with revision and environment identified. |

## Independent Re-checks

These commands or methods were actually executed against this freeze.

| Check | Command or method | Result |
|---|---|---|
| Freeze, history and scope | Required `git log --oneline 61e6800..80e2bb4^2`; commit inspection; `git diff 2099786 80e2bb4`; final status and staged/unstaged diff checks | Correct freeze; no tracked changes |
| Full unit suite and coverage | `node_modules/.bin/vitest run --configLoader native --no-cache --pool threads --reporter dot --coverage --coverage.reportsDirectory=/private/tmp/ani-cp4-tribunal-coverage --coverage.reporter=text` | Exit 0; **210 files, 2,410 tests**, coverage floors satisfied |
| React 18.3 | Vitest with `--config packages/react/vitest.react18.config.mts --configLoader native --no-cache --pool threads --reporter dot packages/react/` | Exit 0; **176 passed, four skipped** |
| Property tier | `ANI_PROPERTY_RUNS=500` with native-config, no-cache Vitest targeting `packages/core/src/__tests__/property` | Exit 0; **44/44** |
| Spec checker | `node scripts/spec_check.ts` | Exit 0; **279 rules, 279 mapped, zero finding-only** |
| Combined Node checks | `node --test scripts/spec_check.test.ts bench/perf/*.test.ts bench/size/*.test.ts tests/release/artifacts.test.ts tests/release/contract.test.ts tests/release/dev_sentinel.test.ts tests/release/native_quality.test.ts tests/browser/bundle.test.ts tests/browser/qualification_report.test.ts` | Exit 0; **106/106** |
| Packed browser dependency graph | `node --test --test-name-pattern='qualification page bundle' tests/release/artifacts_browser.test.ts` | Exit 0; **1/1** |
| Compiler contexts | `tsc --noEmit --incremental false -p <context>` for core/layout/gesture/react/vue/solid/svelte/codemod, `tests/browser`, `bench/layout`, `bench/perf` | All **11 contexts exited 0** |
| Whole-tree lint/format validation | `node_modules/.bin/biome check --diagnostic-level=error .` | Exit 0; **668 files**, no fixes |
| Historical-baseline size gate | `ANI_SIZE_BASE=61e6800 node bench/size/check.ts` | Exit 0; all seven entries fit gzip/brotli budgets |
| Ratchet sensitivity | Current `ratchetProblems` with actual historical budget and tribunal rebase values; unchanged/lowered/approved controls | Unapproved simultaneous increase rejected; other controls accepted |
| A3 sensitivity | Temporary Vite transform suppressing only the A3 warning in memory; existing catalogue test selected by name | Intended failure: expected one warning, got zero |
| A3 clean control | Same existing test without transform | Exit 0; **1 passed** |
| Gesture README example | Exact fenced snippet extracted to temp and checked with TypeScript compiler API against built declarations; direct unregistered-take probe | **TS2559** and **`ANI_INVALID_OPTIONS`**, establishing CP4-J-001 |
| Proxy evidence | Current `validate` on all four frozen JSON runs; `renderMarkdown` comparison | Zero validation problems; ≥30 samples; Markdown reproduced exactly |
| A/B counting reconciliation | Parsed accepted `r3`–`r7` JSON and corrected injection JSON; inspected `bench/perf/inject.ts:53` | Five five-process/≥200-frame accepted runs; all deciding Chromium outcomes pass; corrected injection fails 15/15 |
| Browser launch | Direct Playwright Chromium/WebKit launch probes | **Environment BLOCK:** Chromium closed at launch; WebKit aborted |

The A/B reconciliation preserves one nondeciding WebKit ratio failure in `r7` (`reorder-30`) as advisory. It does not invalidate the five accepted Chromium-deciding runs. Copied-base runs were not counted toward that five-run requirement.

Build and the full root workspace command were assessed from corrected-revision logs. They were not independently rerun because they generate worktree outputs. Selective compiler checks are reported as selective, rather than represented as a fresh root-command execution.

No ruling depended on wall-clock duration.

## Reconciliation of Other Self-Judgment Claims

- **DV-15:** F-09’s widened test name is mapped; `aeb0532` and the independent spec check resolve it.
- **DV-16 / P5B-01:** `4770989` correctly counts eight distinct beds over nine measured cases. The actual four-run report validates under the corrected code.
- **DV-17 / P5B-02/03:** `02df68a` and `a465849` align responsibility statements with the package’s actual keyboard hook, pointer and velocity contract. Component-owned CSS/key bindings/announcements are correctly distinguished.
- **OBS-2:** The React 18 web notification failure concerns the unchanged boolean-`inert` path. The relevant source and test are unchanged across CP4; it is outside the published-package React 18 gate. It is not a new CP4 failure.
- **OBS-3:** `T/p4d_stale_probe.log:53` isolates the stale capture to a manual frame forced before the microtask flush. Yielding removes it; the testing guide documents the ordering at `packages/web/content/docs/guides/testing.mdx:93`.
- **Clerical count:** The self-judgment says 278 mapped rules; its actual final log and the independent checker report **279/279** after the soak mapping. The executed gate is sound.

## Remediation Order

1. **Repair CP4-J-001 in the gesture README.**  
   Return to 4.A’s documentation requirement and CP4’s touched-document drift record. Use the existing `createLayoutGroup(options?)` API and explicitly register the card before `take(card)`. Include teardown appropriate to that registration and session.

   Do not add a factory overload, implicit descendant registration or a compatibility API to make the erroneous example valid.

2. **Verify the corrected example itself.**  
   Typecheck the exact corrected snippet against current built or packed declarations. Exercise its registered gesture-to-drive path using existing gesture/layout test facilities or a temporary verification invocation. Show that start, move, release and cancellation follow the existing contract.

   No new standalone harness or evidence framework is required.

3. **Obtain CP3-J-003 proof at a capable venue.**  
   Run:

   ```sh
   node tests/browser/run.ts --browser firefox \
     --case layout_meas:L_MEAS_14 \
     --case layout_meas:L_MEAS_14_CLASSIC
   ```

   Apply FF1 and FF2 separately in the execution environment. Require their intended Firefox failures, restore the source, verify restoration hashes and rerun clean controls. The venue may be a capable terminal or the owner-controlled nightly workflow. Until then, retain BLOCK.

4. **Update the existing proof and judgment records.**  
   Identify the corrected revision and atomic commit, map the repaired rows, and distinguish executed evidence from environment limitations. Reuse unaffected frozen evidence where source equivalence is demonstrated; rerun affected validation paths.

## Fix Proof Report Requirements

Submit the proof report in the conversation or the existing execution-report location before re-judgment. Include:

- Corrected revision, commit and changed files.
- The quick-start root cause and exact corrected example.
- Typechecking and execution methods, commands and observed results.
- Mapping to A-7, G-01 and G-15.
- Firefox environment identity, baseline results, each mutant’s intended failure, restoration hashes and clean controls—or an explicit continuing BLOCK.
- Relevant restored checks and residual limitations.

Aggregate green-suite counts do not replace example-specific or Firefox-specific proof.

## Re-Judgment Entry Criteria

Re-judgment requires:

1. The quick start uses the supported factory and registers its card before taking it.
2. The exact corrected example typechecks and its gesture-to-drive path executes successfully.
3. The existing judgment/proof records identify the corrected revision and disposition accurately.
4. Firefox baseline and FF1/FF2 mutation/restoration evidence is inspectable for unconditional acceptance.
5. Relevant affected checks remain green and corrections are frozen atomically.

The verdict remains **FAIL** while the quick-start defect persists. Once that correction is proven, missing Firefox evidence leaves the completion judgment **BLOCK**, not PASS.

DQ-1–DQ-3 may remain BLOCK under O8; CP4 requires their truthful record, which already passes.

## Final Ruling

**CP4 is rejected as complete.**

The gesture implementation and migration, warning/recipe work, packed production proxies, remaining beds, and three repaired CP3 folds have substantial supporting evidence. One targeted documentation repair remains necessary, and CP3’s Firefox proof remains environmentally blocked.

No broader engine redesign, device-certification claim, release-version decision or P5 remediation is ordered.