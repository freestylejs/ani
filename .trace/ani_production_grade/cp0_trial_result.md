# Tribunal Report: CP0

## Verdict

- **Result: TRIBUNAL FAIL**
- **Target:** CP0, frozen code through `830900a`; program records at `836f35a90556b2cb7ade3752fd7a28fff2581cd9`.
- **Plan directory:** `.trace/ani_production_grade/`
- **Review time:** 2026-11-14, 02:21 KST.
- **Findings:** six S1 defects and two S2 evidence defects.
- **Disposition:** corrective work and further verification are required.

The evaluation fixes have credible regression evidence. The committed default Vitest run and Chromium/WebKit suites are green. However, CP0 does not yet establish one consistent contract authority, its warning guard excludes an explicitly required source category, and its changed-file Biome gate fails independently. The required nightly property configuration also reproduces genuine engine failures.

This tribunal made no implementation edits or report files. The tracked tree remains unchanged. The existing untracked `node_modules` link is the supplied review setup.

## Authority Coverage

Paths below are relative to the repository root. For compact citations:

- **ARCH:** `packages/layout/ARCHITECTURE.md`
- **DRIFT:** `.trace/ani_production_grade/02_doc_drift.md`
- **DECISIONS:** `.trace/ani_production_grade/01_decisions.md`
- **SELF:** `.trace/ani_production_grade/cp0_judgment.md`

| Authority/evidence | Role and included scope | Coverage result |
|---|---|---|
| `strategy/final.md`, read first | Purpose, moat, final strategy and P0 foundation | Read |
| `strategy/devcycle.md`, `api.md`, `perf.md`, `logic.md`, `findings.md` | Strategy inputs and original findings; subordinate to final rulings | Read |
| `/Users/june/.claude/skills/judging-checkpoint-completion/SKILL.md` | Judicial method, severity and disposition | Applied |
| `00_plan.md:58`, `00_plan.md:72` | Phase boundaries and execution protocol | Checked |
| `01_decisions.md:10` | G1–G4, O1–O8, D1–D8, Q-A–Q-H and supersessions | Checked; future implementation work was not treated as completed CP0 work |
| `p0_plan.md:9` | All requirements and acceptance items of 0.A–0.F | Complete matrix below |
| `p0_plan.md:126` | Inventory and all six CP0 gates | Complete matrix below |
| `02_doc_drift.md:98`, `:336` | All 57 drift resolutions and implementation gaps | Every row checked; findings below |
| ARCH; `packages/layout/NATIVE_QUALITY.md`; affected READMEs, API references and docs | Revised target contracts under G2 | Checked against decisions and diffs |
| Commits `92eb0a4..a7427c9` | Evaluation fixes, tests and beds | Inspected |
| Commits `f925917..830900a` | CP0 documentation, channel, development loop and gates | Inspected |
| `cp0_judgment.md` | Director’s claims and deviations | Treated as evidence; not adopted as the verdict |
| `cp0_revert_runs.py`, `cp0_revert_runs.log` | Fix-reversion method and results | Inspected; not executed because it mutates files |
| Both Vitest logs and both browser logs | Recorded suite results | Inspected and reconciled with source |
| Relevant P0 briefs and `03_progress.md` | Validation instructions, ownership and execution context | Inspected |
| P1 material | Next phase | Excluded from completion credit |

The review preserves Ani’s intended distinction: CP0 may establish target contracts before their expressly assigned implementation phases. That does **not** permit contradictory target documents, an unassigned implementation gap, or an unfulfilled CP0 gate.

## Judgment Matrix Summary

The matrix contains the 21 numbered acceptance items, six checkpoint gates, and three additional task provisions necessary to cover requirements not exhausted by the numbered acceptance items.

| Requirement group | Rows | PASS | FAIL | BLOCK |
|---|---:|---:|---:|---:|
| 0.A | 5 | 2 | 3 | 0 |
| 0.B | 3 | 2 | 1 | 0 |
| 0.C | 4 | 3 | 0 | 1 |
| 0.D | 4 | 3 | 1 | 0 |
| 0.E | 3 | 2 | 0 | 1 |
| 0.F | 5 | 2 | 2 | 1 |
| CP0 gates | 6 | 4 | 2 | 0 |
| **Total** | **30** | **18** | **9** | **3** |

### Full Judgment Matrix

| Authority item | Requirement | Evidence inspected and independent re-check | Result | Defect |
|---|---|---|---|---|
| 0.A acceptance 1, `p0_plan.md:24` | Every drift row has a resolution | DRIFT §4 contains exactly 57 unique D01–D57 rows, each with a nonempty resolution. Independently counted. | **PASS** | — |
| 0.A acceptance 2, `:25` | Every outstanding Doc-authority gap has an owning task ID | DRIFT §9 contains substantial coverage, but the Firefox nightly requirement has only “director (workflow)” at `DRIFT:361`, not a task ID. `p0_plan.md:141` remains a placeholder; SELF’s assertion that it points to §9 is inaccurate. | **FAIL** | J-002 |
| 0.A acceptance 3, `:27` | Revised text does not contradict decisions | Compared D3′/D7/D8/D1 with ARCH §4.5, §5.10, §10, L-DRIVE-1 and `errors.mdx`. Material contradictions remain, detailed below. | **FAIL** | J-001 |
| 0.A acceptance 4, `:28` | Removed/legacy paths are not presented as current | Inspected `f925917`, `e0d1840`, `1f73bbe`, `a0633de`; re-grepped deleted evidence paths, obsolete size numbers and migration language. Historical references are identified as historical. | **PASS** | — |
| 0.A requirement, `:21` | Fix every pure doc-stale row | D45’s required WAAPI kill-switch exception was added to the drive state table but remains absent from ARCH §10. Code checks snap mode before rejecting WAAPI take. | **FAIL** | J-001 |
| 0.B acceptance 1, `:46` | Every evaluation fix fails when reverted and passes restored | `cp0_revert_runs.log:1` covers L1/L2/L3, focus, L4/L5/L6/L7/L8, each with failing and restored passing results. Inspected mutant selection script and corresponding source/test diffs. | **PASS** | — |
| 0.B acceptance 2, `:48` | Full suites pass, with temporary D8 exception until 0.F | Default suite evidence is green, but required nightly configuration is deterministically red. Independent 500-run engine-agreement execution reproduced two failures. This is not an environmental D8 exception. | **FAIL** | J-005 |
| 0.B acceptance 3, `:50` | Commits atomic by module | Engine `92eb0a4`, focus `24d5e30`, adapter `df53338`/`8d28303`/`98ba56d`, beds `a7427c9`; inspected commit scopes. | **PASS** | — |
| 0.C acceptance 1, `:63` | Source edit reflected without restart/rebuild; timing recorded | SELF:21 and `CONTRIBUTING.md:107` record Turbopack and webpack measurements. Source aliases and Next’s development-only application agree with that report. Accepted as recorded advisory measurement; HMR was not independently repeated. | **PASS** | — |
| 0.C acceptance 2, `:66` | Stale dist causes failure or prerequisite rebuild | Web `prebuild` at `packages/web/package.json:6`; Turbo dependency ordering; guard and existing tests inspected. Exact guard functions independently passed fresh/stale/config-newer/missing cases using an in-memory filesystem. | **PASS** | — |
| 0.C acceptance 3, `:67` | `pnpm ts:typecheck` passes | Direct checks passed for core/layout/react/codemod and browser/bench configs. Other adapter checks lacked dependency links; web failed TS5101, then missing generated types/content after a diagnostic override. No inspectable successful full-script output resolves these limitations. | **BLOCK** | J-008 |
| 0.C acceptance 4, `:68` | Published manifests do not point at source | Independently scanned manifests and source-entry paths. Published manifests were not changed by `96ef016`; web’s private manifest adds `prebuild`. | **PASS** | — |
| 0.D acceptance 1, `:80` | Guard covers any raw warning/error under `packages/*/src/**`, with stated exclusions | `dev_warning_channel.test.ts:15` explicitly excludes the entire web package. The acceptance item permits exclusions for tests and core’s channel, not web. Existing negative controls do not cover this omission. | **FAIL** | J-003 |
| 0.D acceptance 2, `:82` | Warning codes and documentation headings correspond both ways | Inspected union extraction and bidirectional checks at `dev_warning_channel.test.ts:87`; independent test execution passed. Catalog has 20 warning codes. | **PASS** | — |
| 0.D acceptance 3, `:84` | Warning assertions updated without weakening tests | Inspected `6930115`: coded stale string and strengthened WAAPI per-element assertion; original regression assertions remain meaningful. | **PASS** | — |
| 0.D acceptance 4, `:85` | Core/layout/react Vitest green | Committed full result plus independent 100-run execution covering these packages passed. | **PASS** | — |
| 0.E acceptance 1, `:104` | Every non-known-failure bed passes in Chromium/WebKit | Both logs contain 13 bed cases and five corpus cases. Inspected all 12 probes, app CSS injection, visibility checks, interaction assertions, exact warning allowlists and positive controls. | **PASS** | — |
| 0.E acceptance 2, `:105` | Mail cascade mutant fails; command/output available | SELF:30 quotes a plausible failure fragment; CSS and the clipped-render assertion corroborate the mechanism. The specified helper report containing the executed mutation command and output is not available in the supplied records. | **BLOCK** | J-007 |
| 0.E acceptance 3, `:107` | Runtime reported | SELF:31 reports both targeted module runtimes; full browser logs independently contain case timings and total runtime. Timing is advisory. | **PASS** | — |
| 0.F acceptance 1, `:120` | D8 cases pass five consecutive runs per engine, or are properly relocated | `1372b8f` removes event-spacing dependence and separates presence completion from React commit delay. Both full logs show the cases passing. SELF:32 claims repeated runs, but supplied logs do not demonstrate the required five consecutive runs per engine. | **BLOCK** | J-007 |
| 0.F acceptance 2, `:122` | Runs 5 and 100 work and print seeds | Independent 5-run property/channel execution: 10 files, 40 tests passed, seeds printed. Independent 100-run broader execution passed; committed final log also records all property seed lines. | **PASS** | — |
| 0.F acceptance 3, `:123` | No compute-bound property-specific wall-clock timeout remains | Inspected property changes and re-grepped timeout declarations. Global hang detector replaces the former local timeout. | **PASS** | — |
| 0.F requirement, `:111` | Global hang policy, no retries, specified default/PR/nightly configuration | Global 60-second timeout and retry zero comply. Default/PR counts are 100/100, whereas the primary plan specifies 50/25. SELF D-3 acknowledges but does not amend that authority. | **FAIL** | J-006 |
| 0.F requirement, `:112`; G4 | Required nightly deterministic property tier | Workflow runs 500 cases at `.github/workflows/test.yml:105`. Independent execution fails on real numeric disagreements. Ownership by 2.F is not a waiver of this deterministic tier. | **FAIL** | J-005 |
| CP0 gate 1, `:130` | Every task acceptance supported | Failed and blocked rows remain. | **FAIL** | J-001–J-008 |
| CP0 gate 2, `:131` | `npx vitest run` green | `cp0_vitest_final.log:20` records 173 files / 2,073 tests passed at 100 runs. Independent non-writing subset also exited zero. This PASS concerns the named default command, not the red nightly configuration. | **PASS** | — |
| CP0 gate 3, `:132` | Browser suites green except documented P1-owned failures | Independently counted 267 Chromium passes; 265 WebKit passes plus the two CDP-only skips. Exact S2/S3 expectations have P1 owners and reject unexpected logs. | **PASS** | — |
| CP0 gate 4, `:134` | Typecheck and changed-file Biome clean | Biome independently exits 1 with two formatting errors in changed files. Full typecheck additionally remains unverified in this setup. | **FAIL** | J-004, J-008 |
| CP0 gate 5, `:135` | Self-judgment exists | SELF exists at `836f35a`. Its existence passes; its conclusions do not control this tribunal. | **PASS** | — |
| CP0 gate 6, `:136` | Atomic commits and clean tree | Commit scopes inspected; `git diff HEAD --` is empty. Only the supplied untracked `node_modules` link appears. | **PASS** | — |

### Complete Drift Resolution Review

Every resolution cell exists. The following table judges its disposition against the revised text and gap ownership. A future implementation gap can PASS this table when target documentation is coherent and ownership is explicit.

| Drift row | Resolution/disposition inspected | Revised evidence | Result |
|---|---|---|---|
| D01 | O1 → 1.A | ARCH:481–495; D7’s moving-at-take exception is missing | **FAIL — J-001** |
| D02 | O1 → 1.A | ARCH:481; layout guide:22; gap DRIFT:343 | PASS |
| D03 | Test/O1 → 1.A | ARCH:1526 repeats the incomplete undrawn-hold rule | **FAIL — J-001** |
| D04 | Test/O1 → 1.A | ARCH:1564–1569; gap DRIFT:345 | PASS |
| D05 | Test/O1 → 1.A | Bench README G2 and origin wording; DRIFT:345 | PASS |
| D06 | Q-A → 1.A | Core API:277, :1129; clock/follow docs; DRIFT:346 | PASS |
| D07 | Test/O1 → 1.A | Five helper updates explicitly assigned at DRIFT:345 | PASS |
| D08 | Doc → 2.A | ARCH:1553–1569; DRIFT:347 | PASS |
| D09 | D2 → 0.D | Warning union, catalog headings and bidirectional tests | PASS |
| D10 | Q-H → 0.D | DEV guards in presence/View Transition paths, `6930115` | PASS |
| D11 | D1 → 1.C | ARCH measured/per-participant target conflicts with new catalog’s per-group description | **FAIL — J-001** |
| D12 | D2/Q-B → 0.D | ARCH:1394; reduced-no-fit code and catalog:210 | PASS |
| D13 | D2 → 0.D | Nested group keyed by its owned ref, `6930115` | PASS |
| D14 | D2 → 0.D | ARCH:1360; focus warning catalog:206 | PASS |
| D15 | O2 → 1.C | ARCH:1116, §7.5; DRIFT:350 | PASS |
| D16 | Q-C/Doc → 1.C | ARCH:386; DRIFT:349 | PASS |
| D17 | Q-C/Doc → 1.C | ARCH:533; DRIFT:349 | PASS |
| D18 | O3/R3 → 1.B | React API:5, :31, :136; DRIFT:351 | PASS |
| D19 | O3/R3 → 1.B | Ownership docs consistently explain synchronous replay and long-hide replacement | PASS |
| D20 | D3′ → 1.D | ARCH:865 onward; result vocabulary and DRIFT:353 | PASS |
| D21 | O4 → 3.C | Unsupported size numbers removed from docs index:82 | PASS |
| D22 | Q-D | Gate amendment deleted; live group gate moved to bench README | PASS |
| D23 | Doc | Bench README:156 explicitly calls it a manual release-machine gate | PASS |
| D24 | O4 → 3.C | Root tagline gap expressly assigned at DRIFT:357 | PASS |
| D25 | O4 → 3.C | Target dev-pair documentation; implementation gap DRIFT:357 | PASS |
| D26 | G4/O4 → 3.D | NATIVE_QUALITY:47; browser README:18; bench source-proxy label | PASS |
| D27 | O5 → 4.A | Gesture package’s target ownership; DRIFT:360 | PASS |
| D28 | Q-E | Earned/device qualification claims withdrawn in affected public docs | PASS |
| D29 | Code | ARCH:10 points to current program | PASS |
| D30 | Q-E | Historical disclaimer in `ITERATIONS.md:8`; current evidence requires rerun | PASS |
| D31 | O8 → 3.B | Bench/ARCH distinguish advisory cost evidence and unavailable instrument | PASS |
| D32 | Q-F | Revised Firefox policy exists, but no owning task ID for missing nightly job | **FAIL — J-002** |
| D33 | Code | Browser README scope, flags, variants and tiers rewritten | PASS |
| D34 | Code/director | CONTRIBUTING structure and CI parity, `50e7106` | PASS |
| D35 | Code | Root README layout package row and LICENSE link | PASS |
| D36 | G4 | Testing guide:91 excludes jsdom geometry/CSS certification | PASS |
| D37 | Code | Bench README states eleven self-tests, CI inclusion and corrected formula reference | PASS |
| D38 | Code | Bench README distinguishes scripts that build from direct dist-consuming invocation | PASS |
| D39 | Code/director | Workflow:43 lists the actual `test:ci` chain | PASS |
| D40 | Q-D | Competing amendment removed; group gate has one owner | PASS |
| D41 | O7 → 2.E | ARCH:978 names provisional `HOLD_OFFSET_QUANTUM`; DRIFT:362 | PASS |
| D42 | O7 | README/guide state the fractional held-relayout bound | PASS |
| D43 | Code | ARCH:35, :951; README:199; guide:586 state additional offset/support reads | PASS |
| D44 | Code | ARCH:1162, :1170–1171 adds/reserves the required diagnostic rows | PASS |
| D45 | Code | Drive table corrected, but ARCH:1446 still omits snap-mode exception | **FAIL — J-001** |
| D46 | Code | README:85 and guide:113 state spring duration 0.55 and bounce zero | PASS |
| D47 | Code; dev module → 1.C | ARCH:1261–1264 includes measure/fault/dev-check ownership | PASS |
| D48 | Code | ARCH:58 expanded import inventory; internal warning exports inspected | PASS |
| D49 | Code | ARCH:1472 replaces the self-referential package-version claim | PASS |
| D50 | Doc → 2.C | ARCH:1536 names the case; DRIFT:363 records missing implementation | PASS |
| D51 | Code | ARCH:114 distinguishes peer-admitted and exercised React versions | PASS |
| D52 | Code | Obsolete P4-C identifiers removed from README | PASS |
| D53 | Q-G | All three changelogs hash-identical to `56828f4`; later notes in changesets | PASS |
| D54 | Code | React use-follow options table includes reduced motion | PASS |
| D55 | D4 → 1.E | Core API:1189–1201; DRIFT:354 | PASS |
| D56 | Doc/D6 | React API:145–162 covers layout/custom; hook ownership at DRIFT:355 | PASS |
| D57 | Code | Layout guide:628 explicitly states `take` throws | PASS |

D8 is an additional binding decision beyond the original drift inventory. Its contradiction is included in J-001.

## Defects

| ID | Severity | Authority | Finding |
|---|---|---|---|
| **J-001** | **S1** | 0.A; D1/D7/D8; D45 | Target contract documents remain inconsistent. |
| **J-002** | **S1** | 0.A acceptance 2 | An outstanding normative Firefox requirement lacks an owning task ID; the primary plan’s register remains an unlinked placeholder. |
| **J-003** | **S1** | 0.D acceptance 1 | The raw-console guard excludes web source despite the acceptance item’s explicit package-wide scope. |
| **J-004** | **S1** | CP0 gate 4 | Changed-file Biome is red on two newly added/changed test areas. |
| **J-005** | **S1** | 0.B acceptance 2; 0.F nightly tier; G4 | The required 500-run deterministic tier is red on genuine engine disagreements. |
| **J-006** | **S1** | 0.F requirement | Default/PR property settings differ from the primary plan without an authority amendment. |
| **J-007** | **S2** | 0.E acceptance 2; 0.F acceptance 1 | Required mutation-command and repeated-run proof cannot be inspected beyond aggregate self-report claims. |
| **J-008** | **S2** | 0.C acceptance 3; gate 4 | Full typecheck completion is not independently established; the supplied setup and compiler diagnostics prevent accepting the substitute checks as equivalent. |

### J-001: Contract contradictions

1. **Moving at take versus an undrawn hold.** D7 explicitly treats a hold presented moving at take as painted, even before a held clock frame (`DECISIONS:53`). ARCH:491–495 instead puts every hold with no drawn held frame on the release-instant rule. L-DRIVE-1 repeats that distinction at ARCH:1526. These prescribe different first updates for take-and-release between frames.

2. **WAAPI origin.** D8 requires first-rAF `currentTime = min(max(0, ts − origin), 1000/60)` (`DECISIONS:54`). ARCH:1451–1456 still requires first painted time zero. This is a documentation failure now; implementing D8 remains P1 work.

3. **Uncaptured-warning subject.** D1 and ARCH:1306 specify a measured warning per participant. The newly revised catalog says “printed once per group” at `packages/web/content/docs/errors.mdx:169`. Retaining the current heuristic in code as a registered 1.C gap does not justify contradictory target documentation.

4. **WAAPI snap-mode take.** ARCH:1446–1449 says `take` throws, without the runtime-snap exception required by D45. The corrected drive table already states that exception; implementation returns an invalidated handle before the WAAPI rejection at `packages/layout/src/scope.ts:2806`.

### J-004: Actual Biome failures

The repository’s required formatter reports errors at:

- `packages/layout/src/__tests__/accessibility.test.ts:594`, introduced by `24d5e30`.
- `tests/browser/cases/layout_drive.ts:3763` and subsequent new regression code, introduced by `92eb0a4`.

This is an objective failure of the specified gate, not a tribunal formatting preference. SELF:41’s “0 errors” claim is not reproduced.

### J-005: Actual nightly failures

Independent execution at `ANI_PROPERTY_RUNS=500` produced:

| Property branch | Seed | Observed disagreement | Required tolerance |
|---|---:|---:|---:|
| Record-tree keyframes | 10764540 | 0.9959263379950585 | 0.000001 |
| Folded-loop keyframes | 10771612 | 508.981 | 0.000001 |

Both failures occur at `packages/core/src/__tests__/property/engine_agreement.test.ts:370`, reached from lines 539 and 557 respectively.

The third reported seed, `10764547`, was not independently reached because the first failing assertion stops that branch. Its status remains supported only by the director’s report.

## Disposition of Carried Failures and Deviations

| Carried item | CP0 disposition | Reason |
|---|---|---|
| S2 in Notifications, Mail, Swipe, Slider, Exposure and Maps → 1.B | **Permitted** | `p0_plan.md:100` and gate 3 permit documented P1-owned browser failures. Source asserts exact warning text/count and rejects other logs. Additional beds reproduce the same owned S2 class. |
| S3 in Mail and the corpus → 1.C | **Permitted** | Expressly allowed at `p0_plan.md:97`; exact expectations are present. |
| Nightly engine seeds → 2.F | **Not a CP0 passing exception** | The allowed browser exception does not waive deterministic unit failures. 2.F ownership identifies repair responsibility; it does not supersede G4 or the full-suite requirement. The named default-command gate can pass while this separate required configuration fails. |
| Dynamic Island component still reads `Date.now` → 1.F | **Permitted for this checkpoint** | `830900a` pins the tested wall-clock value at `dynamic_island.test.tsx:74`. The inspected CP0 assertion is deterministic; the broader component-clock cleanup is later work. |
| Gap register relocated to DRIFT §9 | **Location alone is nonblocking** | A single linked register would satisfy the purpose. The missing pointer and actual task-ID omission must nevertheless be corrected. |
| Direct compiler checks instead of full `pnpm ts:typecheck` | **Not yet proven equivalent** | The real script includes dependency work and Next type generation; the supplied direct runs do not establish the full result. |
| Default/PR counts raised to 100/100 | **Not inherently a weaker test policy** | Nevertheless, an acknowledged deviation does not amend the primary authority’s exact settings. Reconcile the documents explicitly. |
| Two pre-existing Biome warnings | **Nonblocking** | Warnings alone do not explain or excuse the two independently reproduced formatter errors. |
| 0.A performed by a helper | **Nonblocking** | Delegation does not invalidate the resulting work or transfer authority away from the director. |

## Defect Disposition

| ID | Essential defect and impact | Robust correction mandate | Re-judgment evidence |
|---|---|---|---|
| J-001 | Readers cannot derive one first-frame/admission/warning contract from the authorities. | Reconcile ARCH §4.5/§5.10/L-DRIVE-1 with D7, §10 with D8 and the snap exception, and the warning catalog with D1. Register any newly exposed implementation/test gap under its existing owning phase. Do not implement P1 merely to repair CP0 documentation. | Small documentation diff, exact decision-to-sentence mapping, updated gap mapping and consistency review. |
| J-002 | An outstanding normative requirement has a person but no executable task assignment. | Give the Firefox nightly fallback gate a concrete task ID and phase. Link the primary plan to the single populated register or populate its intended register without creating competing copies. | Updated task/gap references showing a task ID for every outstanding Doc-authority gap. |
| J-003 | A raw warning/error can be added to an expressly scoped source tree without this gate detecting it. | Remove the unapproved web exclusion or obtain and record an explicit scope amendment. Retain the channel/test exclusions and bidirectional catalog checks. | Existing guard passes clean source and fails on a temporary raw web warning/error, then passes after restoration. No new harness is required. |
| J-004 | Required changed-file check exits nonzero. | Apply only the repository formatter’s required changes to the two affected test files. Do not change assertions or tolerances. | Changed-file `biome check` exits zero; diff shows formatting only. |
| J-005 | Required deterministic nightly work exposes incorrect engine agreement; moving tests outside discovery does not correct it. | Return the tie-order defect to execution, using the existing 2.F responsibility. Correct the underlying shared timing/order behavior across affected engine paths; restore executable regressions for the reported seeds. Preserve oracle independence and tolerances. | Named regressions for all three reported seeds; full property tier at 500 green; 5/100 and default suite green. No skipped seeds, reduced sweep, retries or tolerance relaxation. |
| J-006 | Executable policy and primary plan disagree. | Explicitly reconcile 50/25/500 versus 100/100/500 in the primary authority and dated decision record. Preserve the stronger existing coverage if adopting 100/100; do not reduce runs to hide J-005. | Authority/configuration mapping and corresponding seed/count output. |
| J-007 | Specific mandatory validation outcomes cannot be independently reconstructed. | Supply the original command/output proof if available; otherwise repeat the Mail mutant and five consecutive executions of the three D8 cases in each engine. Restore the mutant and show clean source afterward. | Commands, per-run outcomes, engine identity and restored baseline result, submitted in the conversation or existing execution report. |
| J-008 | Full typecheck success is presently unverifiable. | Recheck the frozen/corrected revision in a properly provisioned workspace, including dependency links, generated Next types and Fumadocs content. Run the actual typecheck script. If TS5101 persists, correct the compiler configuration rather than silently overriding it in the claimed gate. | Exact revision/tool versions, actual `pnpm ts:typecheck` command and successful output; explain any remaining environmental limitation explicitly. |

## Independent Re-checks

These are commands or methods actually executed. No browser launch, build, source mutation or disk-producing fixture test was performed.

| Check | Actual command/method | Result |
|---|---|---|
| Broad unit re-check, 100 runs | `ANI_PROPERTY_RUNS=100 node_modules/.bin/vitest run --configLoader native --no-cache --pool threads --exclude '**/codemod/src/__tests__/cli.test.ts' --reporter dot` | **Exit 0.** Codemod CLI tests were excluded because they create temporary files; committed full-suite evidence covers the unrestricted run. |
| Property scaling and warning catalog | `ANI_PROPERTY_RUNS=5 node_modules/.bin/vitest run packages/core/src/__tests__/property packages/core/src/__tests__/dev_warning_channel.test.ts --configLoader native --no-cache --pool threads --reporter dot` | **10 files, 40 tests passed.** Seeds and scaled counts printed. |
| Nightly reproduction | `ANI_PROPERTY_RUNS=500 node_modules/.bin/vitest run packages/core/src/__tests__/property/engine_agreement.test.ts --configLoader native --no-cache --pool threads --reporter dot --silent` | **Exit 1: two failed, three passed.** Numeric failures recorded above. |
| Compiler checks | `node_modules/.bin/tsc --noEmit --incremental false -p packages/<pkg>` for core/layout/react/vue/solid/svelte/codemod; web additionally `--skipLibCheck` | Core/layout/react/codemod **pass**. Vue/Solid/Svelte fail module resolution because their workspace core links are absent. Web fails TS5101. |
| Browser and bench typechecks | Same no-emit/nonincremental command with `-p tests/browser` and `-p bench/layout` | **Both pass.** |
| Web diagnostic follow-up | `node_modules/.bin/tsc --noEmit --incremental false --ignoreDeprecations 6.0 --skipLibCheck -p packages/web` | **Exit 2.** Missing generated route/content types and `.source`; this override is not credited as the required gate. |
| Changed-file Biome | Python collected changed `.ts/.tsx/.js/.mjs/.json/.css` paths from `git diff --name-only --diff-filter=ACM 92eb0a4^ 836f35a`, then invoked `node_modules/.bin/biome check --no-errors-on-unmatched --diagnostic-level=error` with those paths | **Exit 1.** 55 paths supplied, 52 checked, two formatter errors. No fixes applied. |
| Source-link coverage | Node stdin assertions over workspace imports, dependencies, `SOURCE_ENTRIES`, generated aliases and published manifests | **Pass:** five imported workspace specifiers, three workspace dependencies; aliases and manifest paths consistent. |
| Freshness guard | Executed the exact guard functions against an in-memory filesystem | **Pass:** fresh output, newer source, newer config and missing dist produce the expected outcomes. |
| Drift completeness | Parsed DRIFT’s matrix | **57 unique rows; 57 nonempty resolutions.** |
| Browser log integrity | Counted case-result lines and inspected affected test sources | Chromium **267 PASS**; WebKit **265 PASS + 2 SKIP**; each has **13 bed + 5 corpus** passes. |
| Release-history correction | Compared changelog hashes with `git show 56828f4:<path>` | Core/layout/react changelogs **match the release commit exactly**. |
| Freeze integrity | `git rev-parse HEAD`, `git diff --exit-code HEAD --`, `git status --porcelain=v1` | Correct frozen revision; no tracked changes; supplied `node_modules` link only. |

An initial nightly invocation using `--reporter basic` failed during reporter loading. It was corrected to `dot`; the successful test startup and substantive failures are from the command listed above.

**Read-only limitations:** `scripts/source_link.test.mjs` creates temporary fixtures; the revert script edits a worktree; Next/build commands generate files; Playwright launches create browser profiles. These were not executed under the instruction to write nothing to disk. Browser judgments therefore use the committed logs and source, not a claimed independent browser run.

## Remediation Order

1. **Restore one coherent documentation authority — J-001/J-002.**  
   Correct the identified sentences and task ownership. Keep implementation gaps assigned to their intended phases.

2. **Repair the CP0 guard and changed-file gate — J-003/J-004.**  
   Address the omitted web scope and the two formatter failures. Preserve test assertions.

3. **Return the nightly engine disagreement to execution — J-005.**  
   Fold the existing 2.F repair into the active phase under `00_plan.md:85`. A later task owner is insufficient proof that the required nightly tier passes.

4. **Reconcile the declared property policy — J-006.**  
   Record the actual adopted counts explicitly. This must not conceal the 500-run failures.

5. **Complete the missing validation proof — J-007/J-008.**  
   Provide or reproduce the Mail mutation, consecutive D8 runs and full typecheck result in the execution environment.

No separate evidence framework, fixture system or new report file is required.

## Fix Proof Report Requirements

The fixer must submit a proof report in the conversation or the existing execution-report location containing:

- Corrected revision and changed files.
- Essential correction and implementation rationale for each defect.
- Exact verification commands and exit/results.
- Mapping to every failed or blocked Task/Valid/CP0 row.
- Mail mutant failure, restored pass and restoration check.
- Five consecutive passing runs per engine for each mandatory D8 case.
- Full typecheck and changed-file Biome results.
- Seed-specific and complete 500-run property results.
- Residual risks and still-owned future implementation gaps.

Aggregate “all green” statements do not replace the missing specific outcomes.

## Re-Judgment Entry Criteria

Re-judgment can begin when:

1. J-001–J-006 corrections are inspectable in atomic commits.
2. J-007’s specified validation outcomes are supplied.
3. J-008’s actual full typecheck succeeds in a correctly provisioned environment, or a precise environmental block is demonstrated.
4. The updated self-judgment accurately distinguishes default-unit, nightly-unit, browser-exception and environmental results.
5. All previously passing rows remain supported.

The verdict remains **FAIL** if the required nightly tier still fails, the guard remains narrower than its authority, contract contradictions remain, or Biome still exits nonzero.

Evidence-dependent rows remain **BLOCK** if the required mutation, consecutive-run or full-typecheck proof is unavailable.

## Final Ruling

**CP0 is rejected as complete.**

The engine/adapter evaluation fixes and browser smoke foundation have substantial evidence. The permitted S2/S3 browser failures may remain assigned to P1. CP0 nevertheless has unresolved authority inconsistencies, incomplete gate coverage, a reproduced Biome failure, real nightly engine failures and missing required verification proof.

Repair the identified rows and return for re-judgment.