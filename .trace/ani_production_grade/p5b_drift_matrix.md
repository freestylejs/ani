# P5 5.B documentation drift re-run: analysis stage (read-only)

Target: worktree `../ani-wt/cp4`, branch `feat/ani-pg-cp4` at `aeb0532` (CP3 plus all of P4). Method: the
`analyzing-documentation-drift` sequence (authority documents, claim inventory, evidence, drift findings, Drift List
Matrix, User Ask Matrix). Authority order is 01_decisions G2: ARCHITECTURE > NATIVE_QUALITY > READMEs / API.md / docs
site > comments; the dated rulings in 01_decisions decide authority where they apply and are cited, not re-asked.

Nothing in cp4 was edited. Commands run, all read-only: `grep`/`sed`/`ls`, `node scripts/spec_check.ts`,
`node --test scripts/spec_check.test.ts` (16/16), a scripted sample check of 14 `rows.json` rules against their named
vitest titles. No suite, no browser, no port.

**Scope honesty.** This is a claim-by-claim re-verification of the documents most likely to have moved (everything P3 and
P4 touched, every row of 02_doc_drift, ARCHITECTURE outside the machine-checked §4-§10, all changesets). It is not a
sentence-by-sentence read of every file. What was only sampled or not read is listed in section 7.

## 1. Result

| Severity | Count | Rows |
|---|---:|---|
| S0 | 0 | |
| S1 | 1 | P5B-01 |
| S2 | 3 | P5B-02, P5B-03, P5B-04 |
| S3 | 12 | P5B-05 to P5B-16 |
| Total | 16 | |

All 57 rows of 02_doc_drift.md were re-verified on this line (section 8): 49 match and 8 re-open, five wholly and three
in part: D24 (P5B-04), D27 (P5B-02, partly: the gap closed, a new overclaim opened), D30 (P5B-09, partly), D33 (P5B-05),
D34 (P5B-06), D37 (P5B-08), D39 (P5B-07), D56 (P5B-12, partly). None is blocked; the only blocked claims are the ones in
section 6 (device rows, Firefox, URL resolution, the WebKit `scrollend` fact).

One S1 is mine: the 4.D proxy-bed count (P5B-01).

Recommended routing:
- **Doc edit, code or ruling is authority (11):** P5B-02, -04 (after the director confirms O4's wording), -05, -06, -07,
  -08, -09, -10, -11, -12, -13, -15.
- **Code/test change (doc is authority) (2):** P5B-01 (test infrastructure, plus its NATIVE_QUALITY count), P5B-03
  (spec map and findings entry; the §8-03 sentence stays).
- **Owner/director question (1):** P5B-14 (the version-pairing sentence waits for REL-1); P5B-04 only if the director
  does not accept O4 as already deciding it.
- **Observation, not a doc drift (1):** P5B-16 (a stale TODO file, for the 5.C rubric).

## 2. Authority inventory (stage 1) and claim counts (stage 2)

"Claims checked" counts concrete claims I verified individually against evidence (API names/defaults/commands/paths/
numbers/behaviours/links), not every claim a file makes. Match / drift / blocked sum to it.

| Document | Authority type, confidence | Claims checked | Match | Drift | Blocked |
|---|---|---:|---:|---:|---:|
| packages/layout/ARCHITECTURE.md §1-§3 | Normative; high | 34 | 33 | 1 (P5B-02 via §5.10 pointer, §1 itself matches) | 0 |
| ARCHITECTURE §4-§10 | Normative; machine-mapped (278 rules, 277 mapped, 1 finding-only) | 14 sample (+ the machine check) | 13 | 1 (P5B-02, §5.10 Responsibilities) | 0 |
| ARCHITECTURE §7.2, §7.4, §7.5 tables | Normative; high | 41 | 41 | 0 | 0 |
| ARCHITECTURE §11, §12, §13 | Normative; not machine-mapped | 62 | 60 | 2 (P5B-15 wording; F-13 via §8-03 map, P5B-03) | 0 |
| packages/layout/NATIVE_QUALITY.md | Delegated contract; high | 24 | 22 | 2 (P5B-01 count, P5B-02 wording) | 0 (device rows BLOCK by ruling O8) |
| packages/layout/README.md | Published README; high | 52 | 50 | 2 (P5B-02, P5B-14) | 0 |
| packages/react/README.md | Published README | 31 | 29 | 2 (P5B-02 snippet comment, P5B-14) | 0 |
| packages/react/src/API.md | API reference | 22 | 21 | 1 (P5B-12) | 0 |
| packages/gesture/README.md + CHANGELOG | New API doc | 38 | 38 | 0 | 0 |
| packages/core/src/API.md (follow, clock, physics, dev table, disposed, one instant) | API reference | 18 | 18 | 0 | 0 |
| packages/core/README.md, vue/solid/svelte/codemod READMEs | Published READMEs | 12 | 12 | 0 | 0 |
| packages/web/content/docs/errors.mdx | Public catalogue | 33 (24 `ANI_DEV_*` + 8 error headings + intro) | 33 | 0 | 0 |
| guides/layout.mdx (grep-targeted sections) | Public guide | 26 | 25 | 1 (P5B-02) | 0 |
| core-api/clock.mdx, follow/dynamic_timeline, react/use-*.mdx, guides/performance, testing, index.mdx | Public docs | 17 | 16 | 1 (P5B-11) | 0 |
| CONTRIBUTING.md | Contributor doc | 14 | 10 | 4 (P5B-06 counts as 1 row) | 0 |
| README.md (root) | Landing | 10 | 10 | 0 | 0 |
| tests/browser/README.md | Harness doc | 27 | 22 | 5 (P5B-05, one row) | 0 |
| bench/size, bench/perf, bench/browser READMEs | Gate docs | 41 | 40 | 1 (P5B-10) | 0 |
| bench/layout/README.md | Bench protocol | 14 | 12 | 2 (P5B-08, P5B-09) | 0 |
| packages/web/src/components/ios/README.md | Product-surface doc | 9 | 5 | 4 (P5B-13, one row) | 0 |
| .changeset/*.md (22 changesets) | Release claims | 22 | 22 | 0 | 0 |
| Taglines (root package.json, web metadata/config) | Public claim | 5 | 0 | 5 (P5B-04, one row) | 0 |
| .github/workflows/test.yml comments | Executable-config prose | 6 | 5 | 1 (P5B-07) | 0 |
| packages/layout/spec/findings.json | Machine map of the authority | 13 findings | 12 | 1 (P5B-03) | 0 |
| **Total** | | **~490** | **~455** | **~30 claims in 16 rows** | **see section 6** |

Not inventoried as authorities (out of scope or no checkable claims): `.github/ISSUE_TEMPLATE/*`,
`.github/PULL_REQUEST_TEMPLATE.md`, `assets/commit*.md`, `SECURITY.md`, `packages/web/content/rules/WRITING_RULES.md`,
`packages/web/public/ios-assets/README.md`, `GATE_AMENDMENT.md` (retired: file absent, Q-D).

## 3. Evidence inspected (stage 3)

- Source: `packages/layout/src/{types,scope,dom,dev/*}.ts`, `packages/core/src/{dev,env,loop/clock,error/ani_error}.ts`,
  `packages/gesture/src/*`, `packages/react/src/{gesture,layout}/*`, `packages/react/package.json` peers,
  `bench/{size,perf}/*.ts`, `scripts/spec_check.ts`, `packages/layout/spec/{rows,findings}.json`.
- Tests and harness: `tests/browser/{run,bundle,qualification_report*}.ts`, `tests/browser/cases/{qualification,tier0,
  layout_seq,ios_beds,fp_corpus}.ts` and the exported case names of every layout module, `packages/layout/src/__tests__/
  sequence/*`, `packages/gesture/src/__tests__/session.test.ts`.
- Config and CI: root `package.json` scripts (`test:ci`, `check`, `ts:typecheck`), `.github/workflows/{test,qualification}.yml`,
  `.changeset/*`.
- Logs: `cp4_gate_*.log` (existence and exit lines), `p4c_proxy_report.md`, `p4d_qualification_*.log`, `p4d_stale_probe.log`.

## 4. Drift List Matrix (stage 5)

Type vocabulary: Doc stale, Code stale, Test stale, Partial, Missing evidence, Ambiguous authority.

| ID | Sev | Document:line | Claim | Evidence | Type | Impact | Suggested action |
|---|---|---|---|---|---|---|---|
| P5B-01 | S1 | `packages/layout/NATIVE_QUALITY.md` "Production proxies (4.C)" ("Nine beds (switch, folder, card, iOS app folder, the swipe row, the showcase drag list on the layout drive, the iOS App Store, and the Messages context menu)"); `tests/browser/qualification_report_lib.ts:106` `validate(run, minBeds = 9)`; `tests/browser/qualification_report.test.ts` (fixtures default to 9 beds, title "nine beds") | The proxy report needs, and the doc counts, nine beds | The distinct `data.bed` values the cases record are eight: `switch` (both `RAF_CADENCE_PROXY` and `EVENT_DOM_RESPONSE_PROXY`, `qualification.ts:446,463`), `folder` (`:497`), `card` (`:504`), `ios-app-folder` (`:534`), `swipe-actions` (`:715`), `drag-reorder` (`:762`), `app-store` (`:813`), `messages-menu` (`:1005`). `validate` counts `new Set(c.data.bed)` (`lib.ts:117-121`). The doc's own parenthesis names eight. `p4c_proxy_report.md` has six beds (the same list without the two 4.D beds); `p4d_qualification_webkit_beds.log` has seven `BED_*` cases plus `switch` is the eighth. The synthetic fixtures in the report test pass with nine, so `pnpm test:browser-harness` is green and hides it | Test stale (and Doc stale): the 4.D commit 8e555ed raised the floor to a count the cases cannot reach | `pnpm qualification:proxies` and the nightly `qualification.yml` job would exit 1 with "8 beds measured, need 9" on a correct run (the report is advisory by G4, but its exit code is the workflow's only failure signal). The doc states a count no run can produce | Code/test authority (the bed names are the fact). `validate` default 8, the report-test fixtures and title 8, NATIVE_QUALITY "Eight beds", and a new negative control for "need 8". Found by me in 4.D (my error); the F-fix should also run the real list through `validate` once the machine is quiet |
| P5B-02 | S2 | `ARCHITECTURE.md:924-929` (§5.10 Responsibilities: the gesture side "owns pointer capture, `pointerId`, `touch-action`, velocity estimation, conversion to view-space CSS px, keyboard operation and announcements"); `packages/layout/README.md:247-250`, `:350-352`; `packages/react/README.md:164-165` (snippet comment "usePointerDrag below owns the first four"); `packages/web/content/docs/guides/layout.mdx:686-689`, `:897`, `:906`; `packages/react/src/layout/use_drive.ts:13-16` (comment); `NATIVE_QUALITY.md` "owns ... cancellation and keyboard operation" | `@freestylejs/ani-gesture` owns `touch-action`, keyboard operation and announcements | `packages/gesture/README.md:45` ("Set `touch-action` on the element yourself"); `gesture.ts:52` (CSS `touch-action` remains the browser's authority); `README:63` and 01_decisions 4.A ruling ("`onKey` ... pass-through, no implicit key behaviour"); `grep -i "announce|aria-|role="` over `packages/gesture/src` and `packages/react/src/gesture` (non-test) is empty. The package owns pointer capture, the pointer id, touch axis intent (4 px slop), the velocity contract, cancel reasons and a keyboard hook; its frames are client pixels, and the caller turns them into the drive's offset (no view-space conversion in the package) | Doc stale (the 0.A text predates the 4.A shape ruling; the 4.A ruling is dated later) | The top authority and five documents tell users the package does something it explicitly leaves to them (a user following ARCH expects `touch-action` and announcements to be handled) | Code/ruling authority (4.A rulings): reword to "the package owns pointer capture, `pointerId`, touch axis intent, velocity estimation, cancellation and a keyboard hook (`onKey`, pass-through); the application owns `touch-action` CSS, what a key does and announcements". ARCH §5.10 is the director's edit; `rows.json` quotes of the changed sentence must be re-pinned (`spec_check` fails on a missing quote) |
| P5B-03 | S2 | `packages/layout/spec/findings.json` F-13 (`status: open`, "@freestylejs/ani-gesture does not exist in the workspace; the keyboard-operation requirement of the gesture port cannot be tested") and `rows.json` §8-03 (`rows: []`, `note: finding F-13`); ARCHITECTURE §11 sentence at `:1437` ("`@freestylejs/ani-gesture` (and any gesture implementing the port) must offer keyboard operation") | The gesture port's keyboard requirement cannot be tested; the package does not exist | The package exists (4.A, ee2f15c); `packages/gesture/src/__tests__/session.test.ts:67` "keydown reaches onKey with the live frame, or null when idle; a key can cancel" tests the hook; the Maps/Messages beds drive it (`ios_beds` probes). `node scripts/spec_check.ts`: "278 rules, 277 mapped, 1 finding-only, 13 findings" | Test stale / stale map (the finding's cause ended in 4.A) | The program's "0 open" gate would carry an open finding whose stated reason is false; §8-03 has no row | Doc is authority (§8-03 stays). Map §8-03 to the session test (and, if wanted, to a bed keyboard row), then mark F-13 `resolved` with the dated ruling. If P5B-02 rewords the sentence, re-pin its quote in the same edit |
| P5B-04 | S2 | root `package.json:6`; `packages/web/src/app/[lang]/(home)/page.tsx:31`; `packages/web/src/app/blog/page.tsx:28`; `packages/web/src/constant/config.ts:7` | "Tiny, but Powerful Declarative Animation Library." | O4: the "Tiny" tagline is kept only for packages whose measured gz size is gated, with the gated number in the README; elsewhere it is removed. `bench/size/budget.json`: core-raf-minimal measured 12 400 B gz (gated at 12 772), layout 59 514 B, react-layout 53 332 B, everything 76 778 B. No README states a gated number (`grep` for kB/gzip in READMEs: none). 02 D24 deferred it to 3.C; it was never closed | Doc stale against ruling O4 (D24 open since P0) | The site and repo present a size claim the library as a whole (layout adds about 53-59 KB gz) does not support, and no gate number backs it in a README | O4 decides. Recommended default: remove "Tiny" from the four product-wide taglines (keep "Powerful Declarative Animation Library"), and, if the owner wants the claim, put the gated core number in `packages/core/README.md` only. The director confirms the wording; the web metadata is a code edit, not a doc edit |
| P5B-05 | S3 | `tests/browser/README.md` Evidence tiers "Proxy", Run, "Files", "How a case runs" step 3 | The proxy tier "does not import the published `dist`"; flags are `--case`, `--list`, `--headed`, `--browser`, `--build`, `--coverage`; each case waits at most 10 s; the modules and Files table list what exists | `bundle.ts:39-47` and `run.ts:860-861` (`ANI_PACKED_CONSUMER` packed-artifact mode, used by `pnpm qualification:proxies` and `test:artifacts-browser`; NATIVE_QUALITY:43 says so); `run.ts:246-250` (`--frame-rate <Hz>`); `run.ts:79,723` (the 10 s default) with the per-case override `caseTimeouts` that `qualification.ts:102` exports; `tests/browser/cases/gesture.ts` (gesture:G1-G8, GT1-GT7; absent from the module list and the Files table); `tests/browser/qualification_report{,_lib}.ts` and `.test.ts` (absent from Files); the FP corpus paragraph names L4/L5/L7/L8/S3 and benign writes but not the 4.D Messages row | Partial / Doc stale | A reader concludes the production proxies never touch shipped bytes (true for the CI browser job, false for the packed run), cannot find `--frame-rate`, and does not know `gesture` is a module | Code authority: add the packed mode and `pnpm qualification:proxies`, `--frame-rate`, per-case `caseTimeouts`, `cases/gesture.ts`, the report files, the Messages corpus row |
| P5B-06 | S3 | `CONTRIBUTING.md` Structure tree and table (`:19-40`); "CI parity" (`:108-124`) | The monorepo structure; `pnpm test:ci` runs check, typecheck, build, coverage, bench-layout, browser-harness, release; the browser job list | `packages/gesture/` exists (README root lists it). `package.json` `test:ci` = `pnpm check && pnpm test:spec && pnpm test:source-link && pnpm ts:typecheck && pnpm build && pnpm test:coverage && pnpm test:bench-layout && pnpm test:browser-harness && pnpm test:release && pnpm test:size`; `check` = biome plus `scripts/spec_check.ts`. `test.yml`: the test job also runs `test:react18` and a soak smoke; the browser job also runs the Tier-0 production gates; jobs `perf-ab`, `property-nightly`, `firefox-nightly` and `qualification.yml` are not described | Doc stale | Contributors do not see the gesture package, and "CI parity" omits `test:spec`, `test:source-link`, `test:size`, spec_check, `test:react18`, Tier-0, the A/B gate | Code authority: add the gesture row/tree line and complete the chain and job list (D34's resolution aged) |
| P5B-07 | S3 | `.github/workflows/test.yml:42-43` (comment) | "test:ci = pnpm check (biome) -> ts:typecheck -> build -> test:coverage ... -> test:bench-layout -> test:browser-harness -> test:release" | `package.json` `test:ci` also runs `test:spec`, `test:source-link`, `test:size`; `check` includes `spec_check` | Doc stale (comment) | Minor; same class as D39 | Fix the comment (workflow file: director) |
| P5B-08 | S3 | `bench/layout/README.md:392` ("The self-tests in all ten files run by `test:bench-layout`") | Ten files | `package.json` `test:bench-layout` lists 11 files; README `:65` itself says "all eleven self-test files" | Doc stale (internal contradiction; D37 left one) | Misstates the gate | "eleven" |
| P5B-09 | S3 | `bench/layout/README.md:831-838` (file table lists `iteration-0/` ... `iteration-9/`), `:770` ("`iteration-10/report.json`"), `:845` ("`iteration-9/report.json`") | Those report directories exist and are the evidence for H19/Iteration 10 outcomes | No `bench/layout/iteration-*` exists (`ls | grep -c iteration` = 0; removed in 3978a27). `ITERATIONS.md:8-10` and README `:42` already say reports are run artifacts and the log is historical; `fingerprint.ts` still excludes the pattern by design | Missing evidence / Partial (D30's resolution did not reach the table and the "measured outcome" headings) | A reader is pointed at files that cannot be opened and results that rest on them (Q-E: withdraw claims that current gates do not prove) | Q-E decides: label the H19/Iteration 10/H17 outcome sections and the directory table "historical, files removed in 3978a27", or delete the nonexistent rows |
| P5B-10 | S3 | `bench/perf/README.md` end of "Throttled budget" ("The default stays a budget (decision O6) until throttled-device data exists (P4).") | A P4 task will supply throttled-device data | P4 is closed; the device record is BLOCK by O8 (NATIVE_QUALITY DQ-1..3) | Doc stale | A promise to a phase that ended | Reword to "until device data exists (the device record, NATIVE_QUALITY DQ-1..3, is BLOCK)" |
| P5B-11 | S3 | `packages/web/content/docs/core-api/clock.mdx:139-170` (the `Clock` member table) | The table lists the clock's members | `packages/core/src/API.md:1155-1157` lists `clock.now()`, `clock.startDelta(origin)`, `clock.inFrame`; `loop/clock.ts:149,159,730` implements them; clock.mdx prose (`:52`) names `startDelta` but the table omits all three. The `createClock` return description says "plus a read-only `size` and `read(fn)`" | Doc stale (docs site lags API.md, the CP1-D7 class) | A public API with no table row | Copy the three rows (and fix the return sentence) from API.md |
| P5B-12 | S3 | `packages/react/src/API.md` (sections: six core hooks and "Layout") | The React API reference is complete for the package's entries | `packages/react/src/gesture/use_pointer_drag.ts` and the `./gesture` export; the React README has a "Pointer gestures" section; API.md has none (D56's layout gap closed, the gesture entry is new) | Partial | One shipped entry is absent from the API reference | Add a short `@freestylejs/ani-react/gesture` section that links the gesture README |
| P5B-13 | S3 | `packages/web/src/components/ios/README.md:4` ("Eight ... eight Motion examples"), `:45` ("presents the eight actual reusable components"), the component table (9 rows), `:6` (`.trace/ani_motion_ios_parity/`, `.trace/ani_publish_readiness/`); `packages/web/src/app/ios/layout.tsx:8` ("Eight reusable iOS-inspired interactions") | The lab is eight components; the traces are recorded there | `lab.tsx` `IOS_EXAMPLES` has 13 entries and `STUDY_COUNT` is derived from it; Photos, Maps, Mail and Dynamic Island have no README table row (Messages has one); `ls .trace` has only `ani_production_grade` (D29 class) | Doc stale / Missing evidence | The route metadata and README state a count and list the code no longer matches; two pointers dangle | Code authority: counts to 13 (or "the examples in `IOS_EXAMPLES`"), rows for the four missing beds or a statement that the table lists the reference-based eight, drop or re-point the traces; `layout.tsx` description is a code edit |
| P5B-14 | S3 | `packages/layout/README.md:20-23`, `packages/react/README.md` (peer `^0.2.0`) | "Layout 0.2.0 pairs with React adapter 2.0.0 (optional layout peer `^0.2.0`); `useLayoutTrigger` ships in the next minor" | The unreleased changesets bump layout and react; REL-1 is open: the default config computes layout 1.0.0 and react 3.0.0, option (a) layout 0.3.0 and a moved peer range (01_decisions REL-1; cp1_drift_recheck CP1-D1/D9) | Ambiguous authority (the right sentence depends on the owner's REL-1 choice) | The README states the published pairing, true today, but it does not say what the next release pairs | Owner question; edit with the 5.C changeset decision. Not edited before |
| P5B-15 | S3 | `ARCHITECTURE.md` §11.6 heading "(P5)", its "Needs" column (P2, P4) and "P5 closes when one report on the pinned environment passes every scene" | Phase labels P2/P4/P5 | They are the v4 plan's phases (2026-10); this program's P2/P4/P5 are other phases (P5 is the final review), and the instrument is unreachable (§11.5, O8) | Ambiguous authority (wording) | Confusing against the program's own phase names; the "P5 closes" condition is unreachable by the same document's §11.5 | Director's choice: relabel as "the v4 plan's P2/P4/P5" or drop the column; keep the scene list |
| P5B-16 | S3 | `packages/core/TODO.md` (7 lines: "FEEDBACK ... Need multiple children hook. [check]") | (A stale TODO file, not a doc claim) | `grep` of the tree: nothing refers to it | Stale artifact | Rubric 5.C "stale TODOs" | Hand to 5.C (delete or move to the issue tracker); no doc edit |

Rows that exist in the machine map and were sample-checked and **match**: see section 7.

## 5. User Ask Matrix (stage 6)

Rulings already decide authority where they apply; those rows are not questions.

| Drift ID | Decision needed | If Code is authority | If Doc is authority | If Test is stale | Recommended default | Question |
|---|---|---|---|---|---|---|
| P5B-01 | Which count is right | Eight beds: `validate` 8, fixtures 8, doc "Eight" | Nine beds: add a ninth bed | The report test's synthetic nine | **Code**: the bed names are the fact; no ruling asks for nine | none (my 4.D defect; the fix is mechanical) |
| P5B-02 | Who owns `touch-action`, key behaviour, announcements | The application, with a key hook in the package (4.A ruling) | The package would have to set `touch-action`, handle keys and announce | n/a | **Ruling 4.A (later, dated) decides: Code**; reword ARCH §5.10, five docs, one comment | none for the content; the director edits ARCH |
| P5B-03 | Is F-13 still open | The package exists and tests `onKey` | n/a (the sentence stays) | The stale finding | **Doc is authority (§8-03 stays); the map is stale**: map the rule, close F-13 | none |
| P5B-04 | Keep "Tiny"? | Remove from the product taglines | Keep it and add the gated number to the core README | n/a | **O4 decides: remove** (keep only where a gated number is in a README) | Owner/director confirm that the site tagline falls under O4 (it names the whole library) |
| P5B-05 | Describe the packed mode | Add it | n/a | n/a | **Code** (3.D/4.C shipped it) | none |
| P5B-06, -07 | Contributor chain and structure | Add gesture, spec/source-link/size, jobs | n/a | n/a | **Code** | none |
| P5B-08, -10, -11, -12 | Wording and table lag | Edit the docs | n/a | n/a | **Code** | none |
| P5B-09 | Where the iteration evidence lives | Label historical / delete rows | Re-home the files under a tag | n/a | **Q-E decides: withdraw/label historical** | none |
| P5B-13 | Which beds the README table lists | Counts follow `IOS_EXAMPLES`; rows for the four missing beds | n/a | n/a | **Code** | Is the table "all examples" or "the reference-based eight"? (default: all, with "no reference" noted as for Messages) |
| P5B-14 | The release pairing sentence | Edit after REL-1 | n/a | n/a | Wait for REL-1 | **REL-1: choose option (a) or (b); then the pairing wording and the peer range follow** |
| P5B-15 | Phase labels in §11.6 | Relabel | n/a | n/a | Relabel as v4-plan phases | Is the director willing to touch §11.6 wording? (S3; leave if not) |
| P5B-16 | A stale TODO file | Delete | n/a | n/a | Delete in 5.C | none |

## 6. Blocked or missing-evidence rows

- **B-1 device qualification (DQ-1..DQ-3).** BLOCK by ruling O8; not drift. The docs say so consistently
  (NATIVE_QUALITY, layout.mdx "Release status", react README, tests/browser README).
- **B-2 Firefox.** The nightly job exists (`test.yml:266`); no Firefox run exists in this environment (Q-F, 3.A-FF).
- **B-3 docs-site URL resolution.** The runtime prints `https://ani.freestylejs.dev/docs/errors#<code>`
  (`ani_error.ts` `DOCS_URL`, errors.mdx); READMEs link `https://freestyle-ani.vercel.app/...`. Which host is canonical
  and whether the anchors resolve cannot be checked from here (no network). Unchanged from the P0 audit.
- **B-4 "WebKit 26 has no `scrollend`"** (`guides/layout.mdx:160`): an external browser fact; the layout code handles
  its absence (`scroll_active.test.ts`, `layout_ops`/`layout_meas` rows) but no case asserts the version fact.
- **B-5 whether 0.2.0/2.0.0 were ever published** (Q-G, restored to the release text; unverifiable offline).
- **B-6 the proxy report file.** NATIVE_QUALITY names `bench/qualification/results/latest.md`, a generated, gitignored
  path (`.gitignore:13`); no committed refresh exists (the last run is `p4c_proxy_report.md` under `.trace`, six beds).
  Not drift; it is blocked only in the sense that `pnpm qualification:proxies` has not been run on the 8-bed tree (and
  would fail validation today, P5B-01).
- **B-7 React 18.0-18.2.** ARCH §2.4 states that no gate exercises them; the peer is `>=18.0.0`. Consistent, a stated
  limit.

## 7. Method notes, what was and was not checked

Checked directly (match unless a row says otherwise): ARCH §1-§3 and §11-§13 claims; the §7.2 diagnostics table against
`types.ts`; the §7.4 module table against `packages/layout/src` (every named module exists, `drive_outcome.ts`,
`fade_nesting.ts`, `held_size.ts`, `drawn_velocity.ts`, `dev/*` included); the §7.5 warning table against
`AniDevWarningCode` and errors.mdx (24 dev headings; the bidirectional test `packages/core/src/__tests__/dev_warning_channel.test.ts` exists and the cp4 vitest gate exits 0); §11.2 row
names against the exported browser cases (E1-E5/Gallery in acceptance, `L_MEAS_1..14`, `L_HAND_1/2`, `L_SPRING_1..4`,
`L_DRIVE_*` incl. `L_DRIVE_ORDER`, `L_DRIVE_GESTURE`, `L_DRIVE_RELEASE_STEP`, `X_ENGINE`, `S4_DPR1/2/3`, `L_KEY_1`,
`L_DOC_1`, `L_A11Y_1`, `L_OPS_1/2`); §11.3 (`ANI_SEQUENCE_SEEDS` 200 PR / 10 000 nightly: `generate.ts:256-268`,
`layout_seq.ts:23`, `test.yml:231`; `findings.ts` empty; the mutation log files exist); §11.5 (`tier0:N30/N300/N2000/
REACT_COMMIT/ALLOC_300` exist; the A/B gate and `perf-ab` job exist); the `bench/size` and `bench/perf` READMEs against
their scripts and `budget.json` (budgets = measured + 3 %); the gesture README against `packages/gesture/src` (constants
80/8/32, `TOUCH_SLOP` 4, reasons, return shapes); the React README's `usePointerDrag` bindings; all 22 changesets
(sizes in `layout-react-dev-export-pair.md` equal `budget.json`; the engines changeset lists seven packages, gesture is a
new package with its own CHANGELOG; the gesture package ships at 0.1.0 by ruling 4.A, so no bump is wrong); the machine
map (`spec_check`: 278 rules / 277 mapped / 1 finding-only, its negative controls 16/16; a random sample of 14 rules
against their named vitest titles all found, five of them read for semantic fit).

Sampled only: `guides/layout.mdx` (1 008 lines: the intro, the drive, the Release status and the gesture sentences),
`core/src/API.md` (only the follow/clock/physics/disposed/one-instant/dev-warning rows named by 02 and the changesets),
`bench/layout/README.md` (51 KB: the CI sentences, the self-test count, the iteration references), the
vue/solid/svelte API docs and READMEs (Node/engines/disposal lines), the docs-site vue/solid/svelte/react pages
(`use-follow`, `use-timeline`, `use-ani-states` read; the rest not).

Not read: `showcase/layout.mdx`, `migration-v2.mdx`, `getting-started`/`core-concepts`, the solid/svelte/vue docs-site pages,
the codemod README beyond its first lines, `bench/soak/README.md` beyond its header, `bench/layout/ITERATIONS.md` beyond
its disclaimer (it declares itself historical). There is no docs-site page for `@freestylejs/ani-gesture` (only the
layout guide mentions it); that is a gap, not a drift, and is not a row.

Independent observation from the P4 follow-up (not a doc drift): an `ANI_DEV_LAYOUT_STALE` can appear when `flushSync` is
combined with a manual clock frame in the same task; ARCH §4.1 "Aging" already describes it and the real-clock and
real-key paths do not reproduce it (`p4d_stale_probe.log`). No doc claims otherwise.

## 8. Re-verification of 02_doc_drift.md (57 rows) on `aeb0532`

M = match (the revised claim holds with the evidence cited), P = re-opened as a P5B row.

| 02 row | Status | Evidence on this line |
|---|---|---|
| D01 ARCH §4.5/§5.10 release `dt = 0` | M | `grep "dt = 0"` finds only the negative-control comments (`layout_ops.ts:2927`, `scoring.*`); L-DRIVE-1 row (§11.2) states "the first release update advances by the time since its origin" |
| D02 from-rest first frame | M | layout.mdx:22 "The first painted frame after a change has advanced by the time since the change was committed"; `time_origin.test.ts` mapped §4.5-03 |
| D03 L-DRIVE-1 asserts | M | §11.2 row text; `layout_drive.ts` `L_DRIVE_1`; `L_DRIVE_RELEASE_STEP` |
| D04 §11.3 mutation | M | §11.3: "a track's first update advances by 0 regardless of its origin" ... `layout_ops.ts:3387,3438,3454` |
| D05 bench oracle/G2 | M | `bench/layout/scoring.test.ts:443` negative control G2; README G2 row (`:250`) |
| D06 core clock first update | M | clock.mdx:52 and API.md:278,1156 state the rule and `startDelta` (P5B-11 notes the member table only) |
| D07 five frame-index helpers | M | `layout_frames.ts:93-96` now "elapsed (k + 1)·DT"; no stale text in the five files |
| D08 fuzz without drive ops | M | §11.3 states the split (R-C): the fuzz has none, the sequence tier owns them |
| D09 devWarn catalogue | M | 24 `ANI_DEV_*` codes in `AniDevWarningCode` = 24 headings in errors.mdx (plus the 8 `ANI_*` error headings); `dev_warning_channel.test.ts` is the bidirectional test |
| D10 production console output | M | `presence.tsx:244` behind `DEV`; `view_transition.ts` and `presence.tsx` have no `console.` call (grep); the raw-console test and the 3.C sentinel are in the cp4 gates (vitest, node tests, exit 0) |
| D11 trigger heuristic | M | ARCH §7.5 uncaptured-change check; `useLayoutTrigger` in react README, API.md, errors.mdx |
| D12 dedupe/reduced no-fit | M | README `:315-318`, ARCH §7.5, errors.mdx REDUCED_NO_FIT |
| D13 nested group warning | M | errors.mdx NESTED_GROUP_OPTION "once per nested group"; observed live in `p4d_stale_probe.log` |
| D14 focus-in-follower | M | `ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER` heading and §7.5 row |
| D15 probe reads excluded | M | §7.5 "Reads" paragraph; §11.5; README `stats` bullet |
| D16 ancestor transform check | M | `dev/geometry.ts`; errors.mdx `:174`; §7.5 |
| D17 fixed descendant check | M | `errors.mdx:178`; §2.4 matrix names the code |
| D18 StrictMode re-creates | M | react README, API.md, `use-*.mdx` describe deferred disposal |
| D19 use-timeline "never disposed" | M | `use-timeline.mdx:32-34` |
| D20 release/cancel promises | M | README `:152-170`, §5.10, types.ts; layout.mdx completion bullet |
| D21 index.mdx size numbers | M | `index.mdx:82` points at bundlephobia, quotes no number |
| D22 GATE_AMENDMENT | M | file absent; raf-group gate in `bench/browser/README.md` |
| D23 bench:check wording | M | `bench/browser/README.md:159-161` "manual release-machine gate" |
| D24 "Tiny" tagline | **P** | P5B-04 |
| D25 performance.mdx two variants | M | `performance.mdx:69` states the pair for layout and react; `dist/dev` exists (3.C) |
| D26 production proxy label | M | tests/browser README "source proxy" plus packed mode via `ANI_PACKED_CONSUMER`; NATIVE_QUALITY:43 (the README's omission is P5B-05) |
| D27 gesture layer | **P** (partly) | The package exists, so the old gap is closed, but the new overclaim is P5B-02 |
| D28 "earned" claims | M | `grep earned` over docs: none; react README/layout.mdx say BLOCK |
| D29 `.trace/ani_native_grade_v4/` | M | ARCH:10 points at `ani_production_grade` (the iOS README's own traces dangle: P5B-13) |
| D30 dangling P5 evidence | **P** (partly) | ARCH §11.5/§11.6 say reports are run artifacts; `bench/layout/README.md` table and outcome headings still cite `iteration-*`: P5B-09 |
| D31 fingerprint pin | M | §11.5 "advisory until the instrument is re-pinned"; layout.mdx "Release status" |
| D32 Firefox | M | §11.1/§11.2 rewritten; nightly job `test.yml:266`; tests/browser README |
| D33 tests/browser README | **P** | P5B-05 |
| D34 CONTRIBUTING | **P** | P5B-06 |
| D35 root README | M | package table lists layout and gesture; `LICENSE` link correct |
| D36 testing.mdx jsdom | M | `testing.mdx:91` |
| D37 bench/layout README | **P** | P5B-08 (the other three claims fixed) |
| D38 bench/browser README | M | `:40-42` says the pnpm scripts build core |
| D39 test.yml comment | **P** | P5B-07 (it aged when `test:spec`, `test:source-link`, `test:size` joined `test:ci`) |
| D40 GATE_AMENDMENT p95 | M | deleted (Q-D); one figure in `bench/browser/README.md:131` |
| D41 S4 bound | M | `HOLD_OFFSET_QUANTUM` in `dom.ts:35`; §5.10, §11.2, §11.4, §12 name it; `layout_s4` rows exist |
| D42 "re-layout is taken into the hold" | M | README `:206-209` states the integer-offset condition and the 1 px bound |
| D43 held read count | M | ARCH §1 "plus its integer layout offsets when its presented box moved"; layout.mdx:18; README `:63` |
| D44 §7.2 table rows | M | `drive-rejected`, `reduced-no-fit` rows present; `measurement-unsupported` marked reserved |
| D45 §5.10 table / §10 | M | take table rows for follower, snap mode, re-take during landing present |
| D46 spring defaults | M | README "`0.55` for the spring ... bounce default `0`" |
| D47 §7.4 modules | M | measure.ts, fault.ts and the P1/P2 additions are rows |
| D48 §2.1 core import list | M | list includes the clock, timing, physics, `ani`/`createStates`, `createAniError`, `DEV`, `devWarn`, types |
| D49 "0.2.0 engine" | M | §11 intro rewritten ("the engine that preceded its defect's fix") |
| D50 L-OPS-2b | M | §11.2 row names case `L_OPS_2` (`layout_ops.ts` export) |
| D51 React range | M | §2.4 states the `>= 18.0.0` peer and which versions are gated |
| D52 internal checkpoint IDs | M | `grep "P4-C"` over docs: none |
| D53 CHANGELOG sections | M | `packages/layout/CHANGELOG.md` is the 0.2.0 release text; later changes are changesets (22) |
| D54 use-follow options | M | `use-follow.mdx:43` lists `reducedMotion` |
| D55 springConstants | M | API.md `:1192`, `physics.springConstants`, changeset; follow.mdx |
| D56 react API.md layout section | **P** (partly) | Layout section exists (`API.md:145-166`); the new gesture entry has none: P5B-12 |
| D57 drive-rejected throws | M | layout.mdx:750-751 "throws `ANI_INVALID_OPTIONS`" |

Gap-register rows owned by P1-P4 that this stage touched: all "Satisfied" in cp1_drift_recheck §4 hold; its open rows
`stats.lastMovers`/MOVER_HEADROOM (3.E), `dist/dev` + sentinel + budgets (3.C), packed proxies (3.D), A/B gate (3.B),
gesture package (4.A), Firefox nightly (3.A-FF), `HOLD_OFFSET_QUANTUM` (2.E) and `L_OPS_2B` (2.C) are now satisfied by
code and tests on this line (evidence above); `§8-03`'s row is the exception (P5B-03). The cp1 CP1-D1..D9 rows: D1 is
REL-1 (owner), D2 changesets exist (audit above), D3 closed by 3.E, D4 `drive_outcome.ts` row present, D5 docblock
fixed (`layout_drive.ts` no stale `dt = 0`), D6 `L_DRIVE_ORDER` is now a browser case (f099b5b), D7 closed (`dynamic_timeline.mdx:182`),
D8 closed (RK4 named at API.md:1192), D9 is P5B-14.

## 9. Open questions for the director (all optional except REL-1)

1. REL-1 (owner): option (a) or (b); P5B-14 follows it.
2. P5B-04: confirm that O4's tagline rule covers the site taglines (the default is to remove "Tiny" from the four places).
3. P5B-13: should the ios README table list all 13 beds (default) or only the reference-based eight?
4. P5B-15: touch §11.6's phase labels (S3) or leave them as v4 history?

## 10. Resolution (stage 2, 2026-11-14)

Applied in worktree `../ani-wt/p5` (from a465849), uncommitted; verification in `p5b_stage2.log` (biome clean; `spec_check`
278/278 mapped, its test 16/16; release tests contract, native_quality, dev_sentinel 20/20; web `fumadocs-mdx`,
`next typegen`, `tsc` exit 0). P5B-01, -02, -03 were resolved earlier on cp4 (4770989, a465849, 02df68a).

| Row | Status | Files |
|---|---|---|
| P5B-01 | Resolved (4770989) | `tests/browser/qualification_report_lib.ts`, `qualification_report.test.ts`, `NATIVE_QUALITY.md` |
| P5B-02 | Resolved (02df68a, a465849) | ARCH §5.10, both READMEs, layout.mdx, `use_drive.ts` comment, NATIVE_QUALITY, ios README |
| P5B-03 | Resolved (02df68a) | `packages/layout/spec/{findings,rows}.json` |
| P5B-04 | Resolved | `package.json:6`, `packages/web/src/app/blog/page.tsx`, `app/[lang]/(home)/page.tsx`, `src/constant/config.ts` ("Tiny, but" removed) |
| P5B-05 | Resolved | `tests/browser/README.md` (packed mode, `--frame-rate`, `pnpm qualification:proxies`, `caseTimeouts`, `gesture` module and files rows, report files, Messages corpus row) |
| P5B-06 | Resolved | `CONTRIBUTING.md` (gesture in tree and table; full `test:ci` chain; Tier-0; perf-ab, property-nightly, firefox-nightly, qualification.yml) |
| P5B-07 | Resolved | `.github/workflows/test.yml:42-44` (comment lists spec_check, `test:spec`, `test:source-link`, `test:size`) |
| P5B-08 | Resolved | `bench/layout/README.md` ("all eleven files") |
| P5B-09 | Resolved (Q-E) | `bench/layout/README.md`: three sections labelled historical, `iteration-*` file-table rows dropped, ITERATIONS row reworded |
| P5B-10 | Resolved | `bench/perf/README.md` (device record BLOCK, O8, instead of "(P4)") |
| P5B-11 | Resolved | `packages/web/content/docs/core-api/clock.mdx` (rows `now()`, `startDelta`, `inFrame`; return sentence) |
| P5B-12 | Resolved | `packages/react/src/API.md` (new `/gesture` section) |
| P5B-13 | Resolved | `packages/web/src/components/ios/README.md` (intro, `.trace` sentence removed, four new rows, route sentence), `packages/web/src/app/ios/layout.tsx` (count dropped: a server layout cannot read the client module's `IOS_EXAMPLES`) |
| P5B-14 | Resolved (version-neutral) | `packages/layout/README.md:19-23`, `packages/react/README.md:66` (published pair as published; unreleased changes ship in the next release; no predicted version). REL-1 stays the owner's |
| P5B-15 | Drafted, not applied (ARCHITECTURE is the director's) | proposed §11.6 diff in the stage-2 report |
| P5B-16 | Left to 5.C | `packages/core/TODO.md` |

## 11. Delta at the final line (6a5fa09)

Scope: every authority-doc hunk of `git diff 818a208 6a5fa09` (818a208 is where section 10 ended): ARCHITECTURE.md
(10 hunks, +43/-12 lines), `spec/rows.json` (+1 rule, 17 rules with new rows), core API.md, errors.mdx and the other
E1/E1R web and package docs, the gesture README quick start, the layout README, `bench/perf/README.md`,
`bench/size/README.md`, and the four changesets added since. Read-only: `grep`/`sed`/`git`, one `node scripts/spec_check.ts`
(279 rules, 279 mapped, 0 finding-only). No test, build or browser run. Rulings applied, not re-asked: E1 (1)-(8), E1R,
CP4 tribunal (CP4-J-001), GT timed-replay, 5.A nightly, 5.A nightly fix, R9 re-ruled (01_decisions).

**Result: 2 drifts, both S3, no S0/S1/S2.** Everything else in the delta matches its evidence.

### 11.1 Claim table (hunk, evidence, result)

| # | Document and hunk | Claim | Evidence (code path:line, test title) | Result |
|---|---|---|---|---|
| 1 | ARCH §4.5 (l.488-492) | a from-rest track re-planned before its first frame keeps its origin and start velocity, stays from rest | `scope.ts:2823-2830` (`pendingRest`, "5.A R12"), `:438-444`; `seq_rows.test.ts` "N-R12: a rider's undrawn residual re-planned after its parent landed at once (K2 1265)" and 4 siblings (rows `§4.5-03`) | match |
| 2 | ARCH §4.5 (l.497-501) | a flush that retargets a landing no frame has drawn re-plans from the landing's own start box and incoming velocity, keeps its origin | `scope.ts:7418-7470` (`start = trackOrigin(releaseTrack, 0)`, `origin = hold.releaseOrigin`, "5.A R8"); "N-R8: an empty flush while held, then an undrawn landing retargeted (K2 2049)" and 2 more (`§4.5-04`) | match |
| 3 | ARCH §5.7 path 1 "Under a re-planned parent" | a nested node's `J` is judged in its parent's drawn frame; a node whose A did not move keeps its own view-space track on every axis at its own view size, whatever positioning or transform-origin | `measure.ts:456,492-495,500-560` (`frameJump`, `jumpUnchanged`, `inFrame`), `scope.ts:6118-6140` (caller, rects already read); `kept_compose.test.ts` "R9-K: left-aligned and centred children keep their own view-space track at their own view size (unpositioned/absolute, origin 0 0 / 50% 50%)" (4 titles, rows `§5.7-11`, `§5.7-12`), `seq_rows.test.ts` "N-R9: a nested node's kept track under its parent's re-plan, through a long frame (K2 2673)"; R9 re-ruled (01_decisions) | match |
| 4 | ARCH §5.10 take row | size channels keep a track aimed at the take read's size target; a running track ending elsewhere, or a kept pose timeline's size, continues from the presented size at its current rate "over the time the replaced motion had left (its own motion when less than a frame is left)", no extra read | `held_size.ts:84` (`aimedAt`), `scope.ts:3356-3396,3671-3703` (`aimHeldSize`, `remaining`), `drive_held.test.ts` "a nested node taken during its kept pose timeline continues its size toward A at one rect a frame, and the release keeps it"; "N-R1: ..." (3), "N-R7: ..." (1), "N-K5: ..." (rows `§5.10-09`) | **match for the target and the continuation; partial for the time: D11-01** |
| 5 | ARCH §5.10 release row | a size continuation not aimed at the current size target is re-planned from the current size and rate as at take; time per §4.5 | `scope.ts:3821` ("5.A R1"), `:3392-3396`; "N-R1: ... lands and leaves no hold (K1 1820)" (`§5.10-16`) | match |
| 6 | ARCH §5.10 held point (l.961-965 bullet) | a `layoutKey` restore is not camera motion; a take of a node a restore touched baselines from its own read; the next held read of every live hold in its subtree takes no shift (a re-layout there is still taken in) | `scope.ts:1268-1270` (`keyRestored`), `:2603-2606` (`keyRebase`), `:3321-3323`, `:4082-4083` (cleared by the next frame), `:8716-8717`; "N-R6: ..." (6 titles, `§5.10-25`, `§4.7-01`) | match |
| 7 | ARCH §5.10 held read cost | a resize in place is taken in at a frame or a flush through the whole map the last frame drew, parents' maps included | `scope.ts:7296-7312` (`settleAt(captured.w * targetW / drawn.w, ...)`, "5.A R11"); "N-R11: a held resize in place under a scaling parent, then a flush (K2 5113)", "N-R10: ..." (2) (`§5.10-26`) | match |
| 8 | ARCH §5.10 "A flush while held or landing" | a descendant's residual is planned from `(B - h, v - ḣ)` with the descendant's drawn velocity `v` = its residual's plus `ḣ`, not a product rule through the parent's presented map | `scope.ts:7574-7583` ("5.A R12"); "N-R3: ..." (5), "N-R12: ..." (5) (`§5.10-30`) | match |
| 9 | ARCH §9.5 end points | DOM nodes and listeners return exactly and the heap within 512 KiB to warmed baselines (scope empty and alive; no scope); the dev scratch element stays until `dispose()`; a retention fails it | `tests/browser/cases/layout_soak.ts:5-12,54,284-285,344,369,523,534`; `dev/uncaptured.ts:74,266-267`; rows `§9.5-02` -> `layout_soak:ENGINE`, `layout_soak:REACT` (both exported) | match |
| 10 | ARCH §11.3 `c.bare` | an uncaptured width change of an unheld leaf, at rest or moving | `sequence/model.ts:317-333` (no rest condition), `exec.ts:1073,1206-1244`; R1 ruling | match (a stale word in a test comment: observation O-1) |
| 11 | ARCH §11.3 I2 | a release no frame drew starts from the take box; a reduced `'jump'` landing and a held in-place resize adopted by a cancel/release read are presented at once at their CSS box; a reduced flush leaves held nodes and riders at the held point | `sequence/exec.ts:1186,1433-1440,1475-1502` (oracle, "R5", "R2", "R10", "R4"); "N-R2: ..." (3), "N-R4: ...", "N-R5: ...", "N-R10: ..." (2) (`§5.10-16`, `§5.10-32`, `§5.10-26`) | match |
| 12 | ARCH §11.3 I8 | at a flush every riding descendant but a running residual whose own A did not move re-plans from `(B - h, v - ḣ)`; a running nested node whose A did not move keeps its own view-space track under a re-planning ancestor (§5.7 path 1, H18-B), predicted as its own segment | `sequence/exec.ts:1838,1854` ("5.A R3", "R9 re-ruled"); `keptUnderReplan` no longer exists (grep); "N-R3: ... (K2 5309)" etc. | match |
| 13 | `spec/rows.json` | `§9.5-02` added; rows added to 17 rules; no quote changed | `node scripts/spec_check.ts`: 279/279; a script check that each of the 563 vitest rows names a title present in its file: 0 missing; browser rows `layout_soak:ENGINE|REACT` exported | match |
| 14 | core API.md and errors.mdx (E1, E1R) | classes of `delay`, `duration`, `to`, `loopCount`, `offset`, `m,k,c`, `timeScale`, `lagThreshold`, `maxDeltaTime`, `startDelta`, `maxDuration`, follower `spring` and `set`, group `from` length, physics container; the rule paragraph; table row without "resolver" | re-verified in `p5b_e1_recheck.md` sections 3-4 at 0fe83ae; only 541c9ea changed core code since (`physics/spring.ts` `TypeError`, `ani/raf/group.ts` split check), its tests failed first (`p5c_e1r.log`) | match |
| 15 | web docs (ani, clock, follow, loop, stagger, timing, errors, reduced-motion, solid/vue group, vue follow) | the same classes, the count/structure rule, the layout/react/vue/svelte throw sentence | one-to-one with row 14; `vue/src/ani/use_ani_group.ts:51-60`, `svelte/src/ani/use_timeline.ts:15,29`, `layout/src/{motion,scope,runtime,view_transition}.ts` | match |
| 16 | layout README | same code thrown for `viewTransition`, `setMode`, `onDiagnostic`, react `take` | `view_transition.ts:412`, `runtime.ts:188,219`, `react/src/layout/use_drive.ts:34` | match |
| 17 | gesture README | quick start registers its card (`group.add`), converts client px, tears down session then `remove()`; both math functions throw `RangeError` for any non-finite argument by design | `packages/react/src/gesture/__tests__/readme_quickstart.test.ts` (executes the README block, CP4-J-001 proof `cp4_fix_J001.log`); `gesture/src/math.ts:12-18,34-38` | match |
| 18 | `bench/size/README.md` | the ratchet compares with the merge base's `budget.json`; `ANI_SIZE_BASE` rules; new entries pass | `bench/size/{budget,baseline}.ts`, `ratchet.test.ts` (10 tests; fold CP3-J-001 7e59506, mutant log `cp3_fix_J001_mutant.log`); `.github/workflows/test.yml` "Size baseline" step | match |
| 19 | `bench/perf/README.md` | negative control r3: 15/15 failed, frame ratios 1.22-1.31, lower bounds >= 1.147; five CI-shaped unchanged runs r3..r7 passed, 32-44 min, load 7-57, largest lower bound 1.004, largest median 1.206 (`reverse-30` r5, [0.726, 1.363]); `inject.ts` copies `package.json` and `tsconfig.json` | `p3b_ab_inject_1p3_r3.log` (all 15 FAIL, min frame ratio 1.216, max 1.309, min lower bound 1.147), `p3b_ab_unchanged_ci_r{3..7}.log` (a script over the five logs: max lower bound 1.004, largest median 1.206 r5 reverse-30 [0.726, 1.363]; runs 32.5-43.6 min; load 7.17-57.10), `p3b_inject_fix.log` (worktree and copy: same normalized sha256), `bench/perf/inject.ts:61-63` | match |

### 11.2 Changesets (count and consistency)

26 changesets (`.changeset/*.md` less README): the 22 audited in stage 1 plus 4 added since 818a208:
`core-error-classes` (core patch), `layout-error-classes` (layout patch), `vue-error-classes` (vue patch),
`layout-nightly-sequence-fixes` (layout patch). Checks at 6a5fa09:
- No duplicate or stale entry: the nightly changeset's seven bullets are distinct from `layout-held-node-exact`,
  `layout-sequence-findings` and `layout-time-origin` (different defects: a size re-aim, a kept-timeline take, a key
  restore, an undrawn release, a held resize under a scaling parent, an undrawn residual, a kept child under a re-planned
  parent); every bullet maps to a code site and test of table rows 1-12 (bullets 1-2 to row 4, 3 to row 6, 4 to rows 2/11,
  5 to row 7, 6 to row 1, 7 to row 3).
- The three `*-error-classes` changesets match their diffs (section 6 of `p5b_e1_recheck.md`); `core-error-classes` was
  extended by 541c9ea with the group `from` length and physics container sentences, both present in code (row 14).
- Bump kinds: all four new ones are patch; REL-1 (owner) is unchanged by them.
- One partial statement: bullet 1 of `layout-nightly-sequence-fixes` ("over the remaining time of the motion it replaces")
  has the same timing-only qualifier gap as the ARCH row (D11-01).

### 11.3 Drift List Matrix (delta)

| ID | Sev | Document:line | Claim | Evidence | Type | Suggested action |
|---|---|---|---|---|---|---|
| D11-01 | S3 | `packages/layout/ARCHITECTURE.md` §5.10 take row (and `.changeset/layout-nightly-sequence-fixes.md` bullet 1) | the re-aimed size continuation runs "over the time the replaced motion had left (its own motion when less than a frame is left)" | `scope.ts:3684-3689`: the remaining time replaces the duration only when the resolved motion is a **timing** curve (`resolved.kind === 'timing' && remaining > ONE_FRAME_S`); a spring motion continues over its own duration (a spring's perceptual duration is not compressed). 5.A nightly fix ruling (2) does not mention springs | Partial (the rule is stated for every motion kind; the code applies it to timing motions) | Doc edit, code is authority (director owns ARCH): "a timing motion over the time left; a spring over its own duration", same words in the changeset bullet. No ruling needed unless the director wants springs compressed (then a code change) |
| D11-02 | S3 | `tests/browser/README.md:167-168` (`layout_soak:ENGINE`, `layout_soak:REACT` rows) | the soak asserts zero detached elements, counts unchanged across the churn, heap at most 5 % past its earlier peak | `layout_soak.ts:5-12,54,344,369,523,534` and ARCH §9.5 (rows `§9.5-02`) add the end-point rule: DOM nodes and page listeners return exactly, heap within `TERMINAL_HEAP` = 512 KiB, to baselines warmed with the scope empty and alive and with no scope. The README row (not touched since 1d7b2b9) is true but omits it | Partial (a gate described without its newest assertion) | Doc edit: add one sentence to both rows (end points, exact counts, 512 KiB) |

Observations (not drift): O-1 `packages/layout/src/__tests__/sequence/model.ts:316` comment says "a resting, unheld leaf" while the filter (`:326-333`) and ARCH §11.3 now allow a moving leaf (a stale test comment, for 5.C). O-2 `layout/README.md:211` and `layout.mdx:719` ("the held node's size keeps its track under one hold-specific tolerance") are summaries that the §5.10 take/release refinement does not contradict. O-3 the rect model's `transform-origin` default is `0 0` (documented in `rect_model.ts`; `kept_compose.test.ts` covers both origins), already recorded as a residual test-fidelity risk by the director (R9 re-ruled).

### 11.4 Scope honesty

- Read: all 10 ARCHITECTURE hunks, the `rows.json` delta (a script diff of rules and rows against 818a208), the diffs of every non-trace doc named above, the four changesets, 01_decisions rulings listed in the request, and the code sites cited. `.trace/**` records, tests as authority, `final_judgment.md` and `p5c_rubric.md` were not audited (they are program records, not authority docs).
- Evidence for rows 1-12 is the cited code and the existence of each cited test title (spec_check and a title-existence script); I did not run any test, so "the named test passes" is taken from the 5.A gate and the nightly logs, not re-proved here.
- Row 19's numbers were recomputed from the logs; row 18's mutant result is from `cp3_fix_J001_mutant.log`, not re-run.
- Not re-verified in this delta: documents untouched since 818a208 (section 8 and section 10 stand), and docs whose text the nightly engine changes could make stale without a diff (`layout.mdx`, layout README "Direct manipulation"): grepped for contradiction (O-2), none found, not read line by line.

### 11.x Resolution (director, 2026-11-15)
| Row | Status | Commit |
|---|---|---|
| D11-01 | Resolved: ARCH §5.10 take row and changeset bullet 1 say "a timing motion over the time the replaced motion had left …, a spring by its own parameters" (code: `scope.ts` `aimHeldSize`) | 8d1b71d |
| D11-02 | Resolved: `tests/browser/README.md` `layout_soak:ENGINE`/`REACT` rows state §9.5's end-point rule | 8d1b71d |
| Obs. `sequence/model.ts:318` | Comment corrected (resting or moving leaf) | 8d1b71d |
Section 10's P5B-15 row ("drafted, not applied") was applied by the director in 818a208.

## 12. Delta after the FINAL tribunal (2a7ab23, a91c325, 384fe20)
| # | Document:line | Claim | Evidence | Result |
|---|---|---|---|---|
| 1 | `.changeset/layout-sequence-findings.md:16` (FINAL-J-002) | a kept nested node taken while held keeps animating its size toward its layout from its presented size and size rate; its hold reads one rect a frame | ARCH §5.10 take row (`:950`); `layout-nightly-sequence-fixes.md:8`; `drive_held.test.ts:230,254-262` | match (2a7ab23) |
| 2 | ARCH §9.5 lead-in | an idle `layoutKey` restore's mark ends with the participant, and its registered descendants inherit it | `scope.ts` `releaseDeparted` → `forgetKeyRestored`, `releaseScratch` → `keyRestored.clear()` | match |
| 3 | ARCH §9.5 gate sentence | `KEY_RESTORE`: three end points after an idle key change, with unchanged-key controls; unit tier `tests/release/retention_key.test.ts` against the production build | `tests/browser/cases/layout_soak.ts` `KEY_RESTORE`; `retention_key.test.ts`; `package.json` `test:release` | match |
| 4 | `spec/rows.json` §9.5-01/02 | map `layout_soak:KEY_RESTORE` | spec_check 279/279 | match |
| 5 | `tests/browser/README.md:167-169,211` | case table and module row | listed only ENGINE/REACT → D12-01 (S3, Partial), resolved in 384fe20 (KEY_RESTORE row, module row) | resolved |

| 6 | `packages/web/src/components/layout_showcase.tsx:732` | "every frame checked in Chromium, Firefox and WebKit" | ARCH §11 frame scoring: "Chromium and WebKit; Firefox advisory"; REL-FF → D12-02 (S3, Doc stale) | resolved: 5cbd4c8 |

Drift after §12: 0.

## 13. Delta for FINAL-R2-J-001 (72466e9)
| # | Document:line | Claim | Evidence | Result |
|---|---|---|---|---|
| 1 | `CONTRIBUTING.md` "Development loop" | `next dev` links core, gesture, layout and react (every subpath the app imports) to `packages/*/src` | `scripts/source_link.mjs` `SOURCE_ENTRIES`/`SOURCE_PACKAGES`; `source_link.test.mjs` 5/5; `final_r2_j001/devloop.log` | match (before 72466e9: Code stale, S1 = FINAL-R2-J-001) |
| 2 | `CONTRIBUTING.md` `'use client'` note | `dist/layout.js` and `dist/gesture.js` carry the banner and the sources do not; import both from client components | `packages/react/tsup.config.ts:36-38` (every non-index entry); `dist/gesture.js` begins `'use client';`; the 6 web importers of `/gesture` are `'use client'` | match |
| 3 | `scripts/source_link.mjs` doc comment | subpath keys mirror each `exports` map (gesture: `.` only) | `packages/gesture/package.json` `exports` | match |

Drift after §13: 0.
