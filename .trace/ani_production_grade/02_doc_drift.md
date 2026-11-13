# 02 — Documentation drift analysis (drift-auditor, 2026-11-14)

**Program goal.** Make Ani production grade: predictable, diagnosable, fast, hard to misuse and honest
about its limits, proven by tests rather than claimed (00_common.md). `packages/layout/ARCHITECTURE.md`
is the contract.

**What this file contributes.** The director revises the authority documents from this matrix. Each
row therefore ties one checkable claim to file:line evidence. A row marked "Strategy Rx decides" is an
implementation or test gap that final.md has already ruled on. Every other row needs an authority
decision.

**Method.** I used `analyzing-documentation-drift`: (1) inventory, (2) claim extraction, (3) empirical
evidence, (4) drift collection, (5) Drift List Matrix, (6) User Ask Matrix.

**Constraints.** The audit was read-only. Nothing was run except greps, `git show`, `git log`, `ls`
and `node -e` reads of package.json; no tests, builds or browsers. Two read-only sub-audits (docs-site
slice and devcycle/CI slice) ran as forks of this auditor. I spot-checked their key claims
(index.mdx:82, motion.ts:37/109-110, layout.mdx:22, errors.mdx anchors, ani_error.ts:22-24,
core/src/index.ts:59) and merged them below.

Line numbers refer to the working tree on `feat/ani-production-grade` at the time of the audit
(HEAD 492305c plus uncommitted changes).

---

## 1. Authority inventory

| # | Document | Authority type | Claimed domain | Audience | Related code/tests | Confidence |
|---|---|---|---|---|---|---|
| A1 | packages/layout/ARCHITECTURE.md (1614 lines, v4) | Normative engine and adapter spec; declares itself "the authority" (l.3-8) | Layout engine, React layout adapter, acceptance rows, fuzz/mutation, bench gates | Engine maintainers, judges | packages/layout/src/*, packages/react/src/layout/*, tests/browser/cases/layout*.ts, bench/layout/* | **High.** This is the contract. |
| A2 | packages/layout/NATIVE_QUALITY.md (81 lines) | Delegated product-profile and qualification contract (l.3) | Gesture/layout ownership, evidence classes, interaction matrix | Maintainers, qualification judges | web/src/components/ios/*, tests/browser/cases/qualification*, bench/layout | High (delegated) |
| A3 | packages/layout/README.md (448 lines) | Published package README | Vanilla API, options, defaults, drive, report, limits, checks | npm users | packages/layout/src/types.ts, motion.ts, scope.ts | Medium-high (user-facing) |
| A4 | packages/layout/CHANGELOG.md (latest 0.2.0 section) | Release record | What 0.2.0 shipped | npm users | git history, tests/release/contract.test.ts | Medium |
| A5 | packages/react/src/API.md (141 lines) | API reference | React core hooks, ownership, StrictMode | React users | packages/react/src/ani/owned.ts, use_*.ts | High for the hooks it covers. It covers no layout hooks. |
| A6 | packages/react/README.md, packages/react/CHANGELOG.md | Published README and release record | React hooks and layout surface, quality claim | npm users | packages/react/src/** | Medium |
| A7 | packages/core/src/API.md (1324 lines): follow, physics, errors | API reference | Follower, clock joiner rule, physics, errors | Core users | packages/core/src/ani/follow.ts, loop/clock.ts, physics/spring.ts, error/ani_error.ts, dev.ts | High |
| A8 | packages/web/content/docs/errors.mdx | Public error catalog | Every ANI error/warning code with an anchor | All users (docs URLs are printed by devWarn) | core/src/error/ani_error.ts, dev.ts | High (it is linked from runtime messages) |
| A9 | packages/web/content/docs/guides/layout.mdx (56 KB), showcase/layout.mdx, guides/performance.mdx, guides/testing.mdx, react/use-follow.mdx, react/use-timeline.mdx, react/use-ani-states.mdx, index.mdx | Public docs site | Layout guide, perf claims, React hooks | All users | as A1/A3/A5 | Medium-high |
| A10 | CONTRIBUTING.md, README.md (root) | Contributor and landing docs | Repo structure, commands, packages | Contributors, visitors | package.json, packages/* | Medium |
| A11 | tests/browser/README.md | Harness documentation | Real-browser harness scope, options, cases | Contributors, judges | tests/browser/run.ts, bundle.ts, cases/* | Medium |
| A12 | GATE_AMENDMENT.md | Release-gate amendment | Size gate, bench p95 gate, judge notes | Release owner | bench/browser/*, (deleted) bench/size/* | **Ambiguous.** No ratification record was found (G-blocked). |
| A13 | bench/layout/README.md, bench/layout/ITERATIONS.md, bench/browser/README.md, bench/soak/README.md | Bench protocol and evidence log | Gate definitions, self-tests, certification log | Perf owners, judges | bench/** | Medium |
| A14 | .github/workflows/{test,publish,release}.yml; package.json `description`/`scripts` | Executable configuration (evidence, and implicitly claims through labels) | CI gates, labels ("production proxies"), taglines | CI, users | — | High as evidence; low as prose |

Out of scope: strategy/*.md (they are inputs). Their own stale claims are listed in §7 because the
director acts on them.

## 2. Claim scope summary

Counts are approximate numbers of distinct checkable claims inspected. Drift rows follow §4.

| Doc | Claims checked | Match | Drift rows | Blocked |
|---|---|---|---|---|
| ARCHITECTURE.md (§1, §2, §4.1-4.5, §5.10, §7.1-7.4, §8, §9, §10, §11.1-11.6, §12) | ~150: types and defaults (35), diagnostics (17), drive table (14), 37 row IDs, fuzz, mutation, gates and scenes | ~120 | 26 | 2 (D32, D33) |
| NATIVE_QUALITY.md | 14 | 11 | 2 (D26, D28) | 1 (device qualification, by design) |
| layout README.md | ~60 (options and defaults table, drive, report, codes, checks commands, bench flags) | ~50 | 12 | 0 |
| layout CHANGELOG (0.2.0) | 6 | 3 | 2 (D21, D55) | 1 (whether 0.2.0 was published) |
| react src/API.md | 14 | 11 | 2 (D18, D58) | 0 |
| react README / CHANGELOG | ~15 | ~9 | 6 | 0 |
| core API.md (follow, physics, errors) | 24 | 22 | 3 (D06, D57, D59) | 0 |
| errors.mdx | 10 anchors and 1 intro claim | 10 | 2 (D09, D10) | 1 (non-`/en/` URL resolution) |
| guides/layout.mdx | ~55 | ~42 | 13 | 2 (WebKit `scrollend`; Suspense/Transitions under StrictMode) |
| showcase/layout.mdx | 8 | 8 | 0 | 0 |
| performance.mdx / testing.mdx | 12 / 14 | 10 / 14 | 2 / 1 (gap) | 0 |
| use-follow / use-timeline / use-ani-states .mdx | 7 / 5 / 8 | 5 / 3 / 7 | 2 / 1 / 1 | 0 |
| index.mdx | 3 | 2 | 1 (D22) | 0 |
| CONTRIBUTING.md / README.md (root) | 8 / 10 | 6 / 8 | 1 / 1 | 0 |
| tests/browser/README.md | 13 | 8 | 1 (merged D34) | 0 |
| GATE_AMENDMENT.md | 7 | 3 | 3 | 1 (G6 git notes) |
| bench/layout README + ITERATIONS / bench/browser / bench/soak | ~15 / 15 / 10 | ~8 / 12 / 10 | 4 / 1 / 0 | 0 |
| workflows / package.json | ~12 | ~10 | 2 (D24, D41) | 0 |

## 3. Evidence inspected

- **Layout engine.** packages/layout/src/types.ts (full), motion.ts:35-43 and :108-111, dom.ts:15-28,
  224-260, 456, 575-593; scope.ts:161-174 (defaults), 1380-1392 (warn helper), 2265-2360 (readHolds),
  2640-2660, 2733-2806 (takeDrive), 3238-3285 (handle/terminal warns), 3390-3396 (H18-E presented
  origin), 3500-3545 (release track, `d.started = false`), 3706-3712 (first-dt skip), 4655, 5329-5344,
  5899-5936, 6187-6201, 6441-6451, 6494, 7844. I also inspected every `warn(` caller and every `DEV`
  use (DEV appears only at scope.ts:5, 1388, 3242, 3273). I listed every core import of every layout
  module.
- **React adapter.** packages/react/src/ani/owned.ts:1-73; layout/index.ts; use_layout.ts:135-140;
  layout_group.tsx:118-190; presence.tsx:34-44, 230-250, 504-520, 673-676; context.ts:296-325.
- **Tests.** tests/browser/cases/layout_ops.ts:1883-2875: the fuzz event alphabet at 2348-2690, 16
  seeds at 2138-2140, 0 `take(` calls in the range; MUTATION at 2920-3440 (M7 at 3386/3423/3437).
  layout_drive.ts:118-128, 205-212, 2781, 3755, 3780-3815. Row-ID grep for all 37 §11.2 rows across
  tests/, bench/ and packages/*/src.
- **Bench and CI.** bench/layout/fingerprint.ts:149-160 against the host (`node --version`, `sw_vers`);
  bench/layout/ITERATIONS.md path references; `git show --stat 3978a27` (36 bench/layout/iteration-*
  files and 125 `.trace` entries deleted); `git show --stat 492305c` (size gate removed);
  .github/workflows/test.yml (full); package.json scripts:17-44, description:6, private:4;
  packages/*/package.json name, version, description and peers.
- **Docs.** errors.mdx headings against ani_error.ts:20-25; core/src/index.ts:59. I also grepped
  every `.trace` reference in tracked *.md, *.mdx, *.ts, *.json and *.yml files.

---

## 4. Drift List Matrix

Severity: S0 dangerous · S1 API/behaviour/setup/test claim wrong · S2 misleading architecture/detail ·
S3 wording/minor. Type: Doc stale | Code stale | Test stale | Partial | Missing evidence | Ambiguous
authority.

### 4.1 R1 — time origin

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D01 | S1 | ARCHITECTURE.md §4.5 l.481-482; §5.10 l.883 | "A track started by a **release** starts from rest timing-wise: its first update has `dt = 0`"; release row "first update `dt = 0`" | scope.ts:3541-3542 `// §4.5: a release starts from rest…` `d.started = false`; scope.ts:3710-3711 skips the first dt. Doc and code agree today; R1 reverses both | Code stale vs R1 (spec sentence to rewrite) | One duplicated frame per release (mean 16.7 px, max 33 px at 2000 px/s, 60 Hz) | Strategy R1 decides: rewrite §4.5 bullet 3 and the §5.10 release clause as "origin = timestamp at which B was true; release B = presented box of the last painted frame (scope.ts:3390-3396), so the first update advances the full frame dt" | Decision O1 (Doc revised: ARCH §4.5, §5.10) → 1.A |
| D02 | S1 | ARCHITECTURE.md §4.5 l.473-475; guides/layout.mdx:22 | "A track from rest starts its time at its first clock update, whose `dt` is forced to 0: its first painted frame is B"; "The first painted frame after a change shows the previous picture" | scope.ts:3710-3711 (`if (d.started) d.elapsed += dt else d.started = true`) | Code stale vs R1 | One frame of commit-to-motion latency on every from-rest run | Strategy R1 decides: "origin = `clock.now()` at flush; the first update advances `min(frameNow − origin, smoothed dt)`" (this keeps "a 120 ms block costs one late frame"). Revise layout.mdx:22 with it | Decision O1 (Doc revised: ARCH §4.5, layout.mdx:22) → 1.A |
| D03 | S1 | ARCHITECTURE.md §11.2 l.1376 (row L-DRIVE-1) | "first release update `dt = 0`" | tests/browser/cases/layout_drive.ts:118-124 (doc comment), :205-210 `expectClose(…, 0.01, 'release first update is dt = 0')`, :2781 (H13-15 "first release update is the held box (dt = 0)") | Test stale vs R1 | The row asserts the behaviour R1 removes | Strategy R1 decides: rewrite the row to "first release update advances the frame dt; `c(0)` = presented origin, `c′(0) = v`". Rewrite the two assertions failing-first | Test (Decision O1; row revised) → 1.A |
| D04 | S1 | ARCHITECTURE.md §11.3 l.1412 (mutation list) | "release with `dt ≠ 0`" must fail a row | layout_ops.ts:2924-2926 (M7 is "P4/L-DRIVE-1"), :3386 `// 7. release with dt ≠ 0 -> L-DRIVE-1`, :3423, :3437 | Test stale vs R1 | The spec's own mutation protects defect S1 | Strategy R1 decides: invert to "release with `dt = 0` must fail" (and from-rest with dt = 0) | Test (Decision O1; mutation inverted in §11.3) → 1.A |
| D05 | S2 | bench/layout/README.md:588-593, :435-436 | Oracle: "a timing track from rest has `k = 0`"; author timeline "first frame advances by `dt`, unlike a from-rest layout track"; S-SHEET negative control "start the first release frame at A (G2)" | bench/layout/oracle.ts and scene controls follow the dt = 0 rule (per README) | Test stale vs R1 | The bench oracle will contradict R1 | Strategy R1 decides: update the bench oracle, the S-SHEET control and the README text together with 1.1 | Test (Decision O1; bench README G2 revised) → 1.A |
| D06 | S2 | core API.md:1123; core-api/clock.mdx:52, :135 | "The first update advances by the time since it subscribed" | loop/clock.ts:517 `joinedAt.set(…, this.now())`. R1 adds an internal exception for a velocity-seeded follower `set()` from idle | Ambiguous authority | The documented core guarantee gains an undocumented carve-out | Strategy R1 decides the behaviour (internal flag, no public API). Owner decides whether core docs state the carve-out (§5 Q-A) | Decision Q-A (Doc revised: core API.md follow, clock.mdx, follow.mdx) → 1.A |
| D07 | S2 | Test-harness oracle comments (normative for the suites): tests/browser/cases/layout_kit.ts:84, layout_frames.ts:95, layout_meas.ts:86, layout.ts:213, react_layout.ts:150 | "the first frame after a flush has `dt = 0`, so frame k (from 0) shows elapsed k·DT" | Same files: the frame-indexing helpers derive expected elapsed time from that rule | Test stale vs R1 (not mentioned in strategy) | Every frame-indexed oracle in five case files shifts by one frame when R1's from-rest clamp lands | Strategy R1 decides the rule; 1.1 must budget for updating the shared frame-index helpers, not only L-DRIVE-1 | Test (Decision O1) → 1.A |

### 4.2 §11.3 fuzz (roadmap 2.1)

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D08 | S1 | ARCHITECTURE.md §11.3 l.1401-1408 | The model-based fuzz generates "…take, move, release, cancel…", and its properties include "every handle reaches a terminal state" | layout_ops.ts:2348-2690: the event alphabet is capture, frame, move+flush, unpresented change, detach/re-add, presence exit, handoff-in-scroller, reduced motion, kill switch, visibility, fault, adoption, layoutKey. There are **0** `take(` calls in 1883-2864. The only "handles" are presence handles. 16 seeds × 10-14 events (2138-2140, summary at 2864) | Code/Test stale (Doc is authority) | L1-L3 (hold × feature) lived exactly in this gap | Strategy 2.1 decides: implement hold ops (all-pairs plus a seeded nightly run, I1-I9). The spec sentence stays. Add "revert L1-L8 must fail a generated property" to the §11.3 mutation list | Doc (§11.3 kept, L1–L8 revert gate added) → 2.A |

### 4.3 R2 — warnings are facts

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D09 | S1 | errors.mdx:6, :153, :159; core API.md:1274-1306 (no dev-warning table) | "Development builds also emit the `ANI_DEV_*` warnings below" (2 listed) | ani_error.ts:22-24 has 2 members. 7 raw sites carry no code: scope.ts:1391 (the helper behind 14 `warn(kind,…)` callers), :3245, :3276; view_transition.ts:39 (callers :190, :223); layout_group.tsx:188; presence.tsx:241; context.ts:319. `devWarn` is not exported from the core root (core/src/index.ts:59 exports types only) | Missing evidence (catalog incomplete) | Layout/React warnings have no code, anchor or docs URL | Strategy R2 decides: every site goes through `devWarn(code,msg,key)` with an errors.mdx anchor, plus a "no raw console" test. Layout/React need a non-public path to `devWarn` (an implementation choice for 0.3) | Decision D2 → 0.D |
| D10 | S1 | guides/performance.mdx:69 ("dev warnings never run" in production); errors.mdx:6; ARCHITECTURE.md §7.2 l.1110-1111 ("dev builds additionally log warnings") | Warnings are development-only | presence.tsx:238-243 is guarded only by `typeof console !== 'undefined'`, although its comment says "development warning". view_transition.ts:38-40 `warn()` has no DEV guard, so its callers at :190 (MAX_NAMES) and :223 (update > 100 ms) print in production | Code stale (**not in strategy**) | Production consoles get un-coded warnings, which breaks the documented production contract | Strategy R2 covers the channel. Also add the DEV guard (devWarn is dropped in production). Add a production-bundle sentinel test (R6) | Decision Q-H → 0.D |
| D11 | S1 | ARCHITECTURE.md §7.3 l.1146-1151; guides/layout.mdx:344; react README.md:122-123 | A development-only MutationObserver "warns once per scope when the DOM around its participants changed with no capture" | context.ts:253 and :301-319 (`warned` once per scope, `capturedSinceCheck`, `movesLayout` over the `OWNED_STYLE` allowlist at :107-135) | Code stale vs R2 | False positives L4, L5, L7, S3 spend the single warning a real miss needs | Strategy R2 decides: Doc will be revised to "warns only when it has measured that a participant's transform-free layout box moved ≥ 1 px since the last flush, in a mutation batch with no pending capture; held elements excluded; deduped per (code, element)". Delete `OWNED_STYLE` and `canonicalStyle` | Decision D1 (Doc revised) → 1.C |
| D12 | S2 | ARCHITECTURE.md §9.1 l.1253-1255; layout README.md:263; guides/layout.mdx:660 | "printed once per scope for `'unsupported'`, `'capped'` and `'stale'`; `'culled'` and `'reduced'` … stay silent" | scope.ts:1387-1392 dedupes per (scope, kind). **And** scope.ts:2648-2651 and :3510-3513 `warn('reduced', …)` on a reduced-motion no-fit, so `'reduced'` is not silent | Code stale vs R2, plus Partial (the reduced no-fit warns) | Dedupe hides later, different causes. The docs contradict the no-fit warning | Strategy R2 decides the dedupe: per (code, element). Owner decides whether a reduced no-fit is a warning or only the `reduced-no-fit` diagnostic (§5 Q-B) | Decision D2 + Q-B (Doc revised) → 0.D |
| D13 | S3 | ARCHITECTURE.md §7.3 l.1138; guides/layout.mdx:308 | "a nested group that sets one prints a development warning" | layout_group.tsx:182-190 module-global `nestedWarned`: once per **page lifetime**, not per group or scope | Partial | Every later misconfigured group is silent | Strategy R2 decides: dedupe per (code, element) | Decision D2 → 0.D |
| D14 | S3 | ARCHITECTURE.md §8 l.1221, §7.2 table l.1102; guides/layout.mdx:165, :272, :737 | `focus-in-follower` is a diagnostic with action `'none'` | scope.ts:6494-6497 also prints a dev warning (the DX fix in findings.md) | Doc stale | The warning is undocumented | Strategy R2 decides: give it a code and an errors.mdx anchor, and document it in §8 | Decision D2 (Doc revised) → 0.D |
| D15 | S2 | ARCHITECTURE.md §7 / §11.5 l.1455-1456 | "Read counts are exact … `stats` counts every read" | No dev-probe exclusion sentence exists yet. R2's measured trigger check adds dev-only reads | Missing (planned spec line) | Without the sentence, R2's probe breaks §7/§11.5 read-count claims in dev builds | Strategy R2 decides (owner decision 2): add "development-only probe reads are excluded from the §7 read counts; production counts unchanged" | Decision O2 (Doc revised: §7.1, §7.5, §11.5) → 1.C |
| D16 | S2 | ARCHITECTURE.md §4.2 l.384-386 | "Non-participant ancestors must only translate. Dev builds check this with a memoised computed-style walk at `add` and at the first flush, and warn once" | No such walk exists: DEV is used only at scope.ts:1388, 3242, 3273, and none of the 14 `warn(kind)` kinds is an ancestor check (kinds: reduced, drive-follower, unsupported, in-frame, duplicate, spring-timeout, presence-opacity, capped, stale, focus-in-follower) | Code stale or Doc stale (**Ambiguous authority**, not in strategy) | A promised development safety net is missing. Production detects such ancestors only through the support check | Ask (§5 Q-C) | Decision Q-C (Doc) → 1.C |
| D17 | S2 | ARCHITECTURE.md §4.6 l.522-524; §2.4 l.112 ("dev warning; the fix is a portal") | "A dev-only subtree check at `add` warns once per participant" for a viewport-fixed descendant inside a posed participant | No subtree check: `viewportFixed` (dom.ts:577-593) is used only by the §5.8 handoff test (scope.ts:6062). No warn kind covers it | Code stale or Doc stale (**Ambiguous**, not in strategy) | The documented fix-pointer never fires | Ask (§5 Q-C) | Decision Q-C (Doc) → 1.C |

### 4.4 R3 — stable ownership

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D18 | S1 | react src/API.md:5, :31, :136; react README.md:55; use-follow.mdx:31-32; use-ani-states.mdx:40, :61 | "StrictMode effect reconnection re-creates a disposed object"; "`follower` is stable (StrictMode re-creates it once in development)" | owned.ts:55-69: the cleanup sets `slot.disposed = true; dispose()` and the reconnect creates a replacement. The docs match the code today | Code stale vs R3 | An effect in the same component holds the disposed instance (ANI_DEV_DISPOSED_USE ×10 per restore; Maps jump lost) | Strategy R3 decides: Doc will be revised to "StrictMode reconnection keeps the committed object; disposal is deferred one microtask and cancelled by a same-task reconnect; a dependency change still disposes synchronously; a long hide (Activity/Suspense) falls back to a fresh instance". Add a `disposed` getter | Decision O3/R3 (Doc revised) → 1.B |
| D19 | S1 | use-timeline.mdx:31, :34; JSDoc use_follow.ts:22 ("`follower` is stable"); use_timeline.ts:8-9 | "Every later render returns the same object"; "the instance you hold is never a disposed one" | owned.ts:62-66 and :54-58 (as D18) | Doc stale **now** (it contradicts the code before R3) | Users are told the hazard cannot happen | Strategy R3 decides: these lines become true after 1.2 lands. Until then they are wrong. Revise them together with D18 | Decision O3/R3 (Doc revised) → 1.B |

### 4.5 R4 — drive truthfulness

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D20 | S1 | ARCHITECTURE.md §5.10 l.864-865; layout README.md:136-156; guides/layout.mdx:530, :552, :584; react README.md:159; layout CHANGELOG.md:19 | `release(velocity?): void`, `cancel(): void`; completion only through the preceding `update()` report | types.ts:46-47; scope.ts:3253-3262 | Code stale vs R4 | No completion signal; the ordering rule (update, then release) lives in a demo comment | Strategy R4 decides: `release()`/`cancel()` return `Promise<LayoutDriveState>` (never rejects, same promise on repeat, resolved when already terminal). Add a documented "update() then release()" recipe and a dev warning when release meets an open unflushed capture. Drive stays translate-only | Decision D3′ (Doc revised) → 1.D |

### 4.6 R6 — production bundles and size

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D21 | S1 | web/content/docs/index.mdx:82 | "CI enforces size budgets … minimal `rafTimeline` under **13.5 kB** … root entry under **26.4 kB**" | 492305c removed the size step, the `size` script and bench/size/*. The deleted budget.json (`492305c^:bench/size/budget.json`) held 12400 and 23700, so the doc numbers never matched it either | Doc stale (two ways) | A false public CI guarantee | Strategy R6 decides: ratchet-only budgets on real consumer entries (core-raf, ani-layout, ani-react/layout, one adapter). Quote only numbers that a live gate enforces | Decision O4 (numbers removed from index.mdx) → 3.C |
| D22 | S1 | GATE_AMENDMENT.md:42-56, :74-75 | Size gate "raf-minimal ≤ 12.4 KB … (`bench/size/budget.json`)" is an approved release gate | The file was deleted in 492305c. No size step in test.yml:34-39; no `size` script in package.json:10-44 | Ambiguous authority | A gate document names a non-existent gate | Strategy R6 decides the direction (budgets return as ratchets). Owner decides whether GATE_AMENDMENT is retired or rewritten (§5 Q-D, owner decision 4) | Decision Q-D (GATE_AMENDMENT.md deleted; raf-group gate moved to bench/browser/README.md) |
| D23 | S2 | GATE_AMENDMENT.md:34 | "The absolute p95 gate is enforced by `pnpm bench:check`" | test.yml:83-84 runs only `bench:browser --smoke`; publish.yml:45-46 runs only `test:ci`; bench/browser/README.md:155-157 says "CI is not changed" | Partial | The release gate depends on a manual run | Strategy R8/3.1-3.2 decides the tiering. Reword it as a manual release-machine gate, or wire it into publish | Doc (bench:check stated as a manual release-machine gate) |
| D24 | S2 | package.json:6 (root) | "Tiny, but Powerful Declarative Animation Library." | Root is `"private": true` (package.json:4). No published package uses "Tiny": core is "Core functionality for the Ani animation library.", layout "Declarative layout animation and presence for Ani.". No size gate exists; layout ≈ 50.8 KB gz (final.md R6) | Missing evidence (unfalsifiable tagline) | Low reach (private manifest) but it is the GitHub tagline | Owner decision 4. Keep it only with a live budget | Decision O4 → 3.C (root package.json is outside the 0.A file list) |
| D25 | S2 | guides/performance.mdx:69 | "The package ships two variants of every entry … warning text costs no bundle size" | True only for core (core tsup builds two variants; `development` export condition). layout and react package.json/tsup.config.ts have no `development` condition and no `__ANI_DEV__` define. Their messages are call arguments, so they cannot be folded (scope.ts:1387-1391) | Partial | Overclaims for layout and react | Strategy R6 decides: a `dist/dev` pair for layout/react plus a sentinel test. Until then, limit the sentence to core | Decision O4 (Doc: layout/react ship the dev pair) → 3.C |
| D26 | S2 | .github/workflows/test.yml:73-78 ("Production interaction proxies"); bench/layout/README.md:92-94; NATIVE_QUALITY.md:43 ("Production-path real-rAF cadence") | Runs labelled production exercise the production path | tests/browser/bundle.ts:15-32 aliases every package to `packages/*/src`, with only `NODE_ENV=production` and `__ANI_DEV__=false` defined. No run imports `dist`. test.yml:72 honestly says "source fixtures" | Partial | "Production" evidence never touches the published bytes, which carry dev prose (R6) | Strategy R6 and 3.4 decide: run the proxies against the packed artifact, or relabel them "production-define source proxies" | Decision G4/O4 (labelled as a src proxy) → 3.D |

### 4.7 R7 — gesture layer

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D27 | S2 | ARCHITECTURE.md §1 l.33-34, §5.10 l.854-855, :870-872, §8 l.1224-1226; NATIVE_QUALITY.md:16-20; layout README.md:210-213, :218-223, :310-311; guides/layout.mdx:562-564, :615-620, :744-746, :753; react README.md:156-159; layout CHANGELOG.md:19; types.ts:24-27; use_drive.ts:13-16 | "The gesture layer owns pointer capture, `pointerId`, `touch-action`, velocity estimation, keyboard operation and announcements" and "declares a structurally identical port" | packages/ = codemod, core, layout, react, solid, svelte, vue, web. The gesture code is app-private: web/src/components/ios/use_pointer_drag.ts (287 lines) and interaction_math.ts (189 lines) | Ambiguous authority (a duty assigned to a non-existent product) | Users are told a layer exists that they cannot install | Strategy R7 decides: step 1 is an internal module with a one-way import rule; step 2 is `@freestylejs/ani-gesture` after R1/R4. Until it is published, the docs say "your gesture code (see the iOS lab for a reference)" | Decision O5 (Doc revised) → 4.A |

### 4.8 R8 — evidence tiers and dangling evidence

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D28 | S1 | guides/layout.mdx:851-858; react README.md:199-201; layout README.md:416 | The iOS-native-grade claim is "earned": `.trace/ani_ios_production/p5_bench.md`, `bench/layout/iteration-12/pre-fix/report.json` | 3978a27 deleted p5_bench.md and bench/layout/iteration-12/*; `.trace/` now holds only ani_production_grade/. layout.mdx:851→852 is also a broken sentence ("…native-device claim.\nis a final TRIBUNAL PASS…") | Missing evidence | A public quality claim whose evidence is gone | Strategy R8 decides the tiers. Cite commit-pinned evidence (`3978a27^:path`) or drop the "earned" claim, and restate it against NATIVE_QUALITY evidence classes | Decision Q-E (claims withdrawn) |
| D29 | S2 | ARCHITECTURE.md:10; layout README.md:417-418 | "Current execution plan and checkpoint judgments: `.trace/ani_native_grade_v4/`" | `ls .trace/` lists only ani_production_grade (3978a27 purged 125 `.trace` entries) | Doc stale | Dangling authority pointer | Point to `.trace/ani_production_grade/` (00_plan.md, 01_decisions.md) or drop the line | Code (pointer replaced) |
| D30 | S2 | ARCHITECTURE.md §11.4 l.1424 ("recorded in the evidence trace"), §11.5 l.1551-1555 (iteration log is evidence); bench/layout/ITERATIONS.md (19 distinct `bench/layout/iteration-N/*.json\|log` paths; :1212 `.trace/ani_ios_production/…`); bench/layout/README.md:20-21 (`iteration-13/`) | The P5 certification and spike outcomes are recorded and retrievable | `git show --stat 3978a27` deletes 36 bench/layout/iteration-* files. No iteration-* directory exists | Missing evidence | Certification is no longer reproducible from the tree | Owner decides: re-home the evidence (archive branch or tag) and cite it by commit, or declare P5 evidence historical (§5 Q-E) | Decision Q-E (log and ARCH §11.4/§11.5 state reports are run artifacts) |
| D31 | S2 | ARCHITECTURE.md §11.5 l.1458-1478 | Cost gates are decided on the pinned instrument: macOS 27.0.1 (Darwin 27.0.0), Node 24.19.0, pnpm 10.20.0, chromium-1187, webkit-2203 | bench/layout/fingerprint.ts:149-160 pins 27.0.1. The host now reports `sw_vers` 27.2 (Node v24.19.0 matches) | Missing evidence / Blocked | By §11.5 l.1473-1474, every cost report from this machine is now advisory: **no reachable instrument can decide G8-G12** | Strategy R8 and 3.2 decide the direction (paired A/B relative timing). Owner decides whether to re-pin the instrument (owner decision 8) | Decision O8 (advisory stated in ARCH §11.5) → 3.B |
| D32 | S2 | ARCHITECTURE.md §11.1 l.1340-1341, §11.2 heading l.1346 ("Chromium, Firefox, WebKit, manual clock"), §11.4 S2 Firefox "normative fallback" l.1419 | Deterministic rows run in three engines, including Firefox | layout README.md:445 and ARCHITECTURE §11.6 l.1535-1536 say "Firefox advisory". test.yml:59 installs only chromium and webkit. run.ts:470 can launch Firefox, but no CI job does | Ambiguous authority (doc against doc) | The normative Firefox anchoring fallback has no gating evidence | Ask (§5 Q-F) | Decision Q-F (Doc revised) → director (nightly Firefox workflow) |
| D33 | S2 | tests/browser/README.md:3-4, :12, :20-26, :51-53, :95-122 | Mounts "each binding (React, Vue, Solid, Svelte) and the core in headless Chromium"; options `--case`, `--list` and `--headed` only; dev `NODE_ENV` only; case table B1-B7, C1-C2 | run.ts:35-56 (21 modules incl. layout*, qualification, ios_quality, waapi), :78-81 (`--browser`, `--build`, `--coverage`); bundle.ts:27-32 production mode; run.ts:62-67 React 18.3/compiler variants | Doc stale | The primary geometry harness and its CI flags are undocumented | Strategy R8 decides the tiers. Rewrite the README scope, flags and file table | Code (README rewritten) |
| D34 | S2 | CONTRIBUTING.md:21-38, :108-114 | Structure lists core/react/solid/svelte/vue/web; testing = Vitest `pnpm test` | packages/ also has layout and codemod. The CI gate is `pnpm test:ci` (package.json:23) plus `pnpm test:browser` in Chromium and WebKit (test.yml:62-78). No Node version is stated; local biome (D5) is not mentioned | Doc stale / Partial | Contributors cannot reproduce CI | Add the packages and a "CI parity" section (dev W1/W5) | Code → director (CONTRIBUTING.md is owned by H-mid in P0) |
| D35 | S2 | README.md (root):7-16; :66 | Package table: core, react, vue, solid, svelte, codemod; link `./LICENSE.md` | `@freestylejs/ani-layout` 0.2.0 is public; the file is `LICENSE` | Doc stale | Layout is not discoverable; broken link | Add a layout row; fix the link | Code |
| D36 | S3 | guides/testing.mdx | (gap) | Nothing says jsdom does not certify geometry or CSS | Missing | Users repeat D3 (Mail 59/59 green, blank in browsers) | Strategy R8 decides: add the sentence | Decision G4 (testing.mdx rule added) |
| D37 | S2 | bench/layout/README.md:110-113, :61, :85-86, :588 | "`test:bench-layout` is deliberately not part of `test:ci`"; "all eight self-test files"; a list of 10; "the §1.6 formula" | package.json:23 includes `test:bench-layout` (added in 3978a27); package.json:36 lists 11 files; ARCHITECTURE has no §1.6 | Doc stale | Misstates what CI gates | Update the README | Code |
| D38 | S3 | bench/browser/README.md:4-5, :39, :135 | "Every number collected so far lives in Node with no DOM"; "core is built automatically before the run"; `node bench/browser/run.ts --update-budget` | bench/layout and the browser cases exist. Only the pnpm scripts build (package.json:34, :37); run.ts:222 reads packages/core/dist directly | Partial | A direct `--update-budget` can measure a stale dist | Use `pnpm bench:browser --update-budget` or document the build step | Code |
| D39 | S3 | .github/workflows/test.yml:34 | "biome check -> typecheck -> build -> tests with coverage thresholds" | package.json:23 also runs test:bench-layout, test:browser-harness and test:release | Partial | Minor | Fix the comment | Code → director (workflow file outside the 0.A file list) |
| D40 | S3 | GATE_AMENDMENT.md:36 vs bench/browser/README.md:127; GATE_AMENDMENT.md:62-64 | Floor "p95 3.9-4.2 ms" against "p95 4.0 ms"; "git notes under `refs/notes/judge` keep `judged_by`" | The two docs disagree; `git notes --ref=judge list` returns 0 locally | Partial / Missing evidence | Minor | Use one figure; fetch the notes or reword | Decision Q-D (resolved by deletion; one p95 figure kept) |

### 4.9 S4 bound (roadmap 2.5)

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D41 | S2 | ARCHITECTURE.md §11.4 S4 l.1421 ("an inexact read only adds the bound of §5.10"); §5.10 "Bound" l.927-929; §12 | A bound for the held read exists in §5.10 | §5.10's only bound is "up to one frame of compositor scroll". The integer offset quantization is unspecified: dom.ts:26-28 reads integer `offsetLeft/offsetTop`, and scope.ts:2331-2345 treats a sub-pixel re-layout as camera motion. The test asserts an unnamed 1 px: layout_drive.ts:3794-3798 `expectClose(worstOrigin, 0, 1, 'held origin stays within 1 px…')` (G1) | Missing evidence (unnamed bound) | A test tolerance with no spec sentence; the §11.4 cross-reference points at the wrong bound | Strategy 2.5 decides: name "≤ 1 px, non-accumulating held re-layout residual" in §5.10/§12 as a named constant, and tie the test to it. Owner decision 7 covers DPR 2/3 | Decision O7 (Doc: `HOLD_OFFSET_QUANTUM` named in §5.10/§11.4/§12) → 2.E |
| D42 | S2 | layout README.md:174-175; guides/layout.mdx:575-577 | "a supported re-layout is taken into the hold" | It is taken in only when the presented rect moved > 0.01 px **and** the integer offsets changed (scope.ts:2318-2333). A fractional re-layout under 1 px is absorbed as camera shift | Partial | An unstated residual | Revise with D41 | Decision O7 (Doc revised) |

### 4.10 Pure doc stale (no ruling needed beyond "code is authority")

| ID | Sev | Document | Claim | Evidence (file:line) | Drift type | Impact | Suggested action | Resolution |
|---|---|---|---|---|---|---|---|---|
| D43 | S2 | ARCHITECTURE.md §1 l.35-36, §4.5 l.485; layout README.md:168-169; guides/layout.mdx:18, :567-568 | "a held element reads one rect per frame"; "The only read added to a frame is one rect per held element" | scope.ts:2277-2281 and :2318-2330: when the presented rect moved > 0.01 px, it also reads `offsetLeft/offsetTop` (`stats.layoutOffsets += 2`). On a resize it also runs the support re-check (`heldRectSupported`, plus reads at :2392 and :2423). ARCHITECTURE §7.2 l.1011 and README l.63-64 already list `layoutOffsets`, so the docs contradict themselves | Doc stale (internal contradiction) | Understates a §7 read contract | Code is authority: "one rect per held element; plus one offsetLeft/Top pair when the presented box moved; plus the support reads on a resize" (roadmap 2.3) | Code |
| D44 | S2 | ARCHITECTURE.md §7.2 table l.1091-1104 | Code table (12 rows); `measurement-unsupported` "emitted when …" | types.ts:165-166 and scope.ts:2771 (`drive-rejected`), 2652 and 3514 (`reduced-no-fit`) have no table row. `measurement-unsupported` is never emitted (only types.ts:156); README l.346 calls it "reserved" | Doc stale / Partial | The spec's diagnostics table is behind the README | Add the 2 rows; mark `measurement-unsupported` reserved (the S1 spike passed) | Code |
| D45 | S2 | ARCHITECTURE.md §5.10 state table l.876-887; §10 l.1304-1305 | take preconditions; "`take` throws `ANI_INVALID_OPTIONS`" on WAAPI | scope.ts:2763-2775: an exiting crossfade follower is rejected (warn, `drive-rejected`, throw). scope.ts:2748-2760: a take during a released or cancelled landing settles it and starts a new hold. scope.ts:2792-2803: kill switch before the waapi check, so snap mode returns an invalidated handle even on WAAPI. README l.162-166 documents all three | Doc stale (README ahead of spec) | The contract under-specifies three shipped rules | Code is authority: add 3 rows to §5.10 and the kill-switch exception to §10 | Code |
| D46 | S2 | layout README.md:83-85; guides/layout.mdx:111-116 | "`duration` in seconds (default `0.35`) … or `{ type: 'spring', bounce }`"; the spring row shows "—" | motion.ts:37 (spring duration "Default: 0.55"), :109-110 `DEFAULT_SPRING_DURATION = 0.55`, :42 (bounce default 0). ARCHITECTURE:555 documents both | Doc stale | Users assume a 0.35 s spring | State the spring defaults (0.55 s, bounce 0) | Code |
| D47 | S3 | ARCHITECTURE.md §7.4 l.1174-1187 | Module-boundary table | measure.ts (20.9 KB, "Pure measurement functions … §4.2, §4.4, §5.7") and fault.ts (the §9.2 fault seam) are missing | Doc stale | Module ownership is incomplete | Add both rows | Code (dev_checks.ts row: Doc → 1.C) |
| D48 | S3 | ARCHITECTURE.md §2.1 l.57-59 | "Layout uses only core's public exports: the clock …, timing functions, `physics`, `createAniError`, `DEV`, and the reduced-motion policy type" | presence.ts imports `ani` and `createStates`; motion.ts imports the timing-function classes; types.ts imports RunResult, Resolver and GroupableRecord | Doc stale (list incomplete) | Minor | Extend the list | Code |
| D49 | S3 | ARCHITECTURE.md §11 l.1328-1329 | "Every row of §11.2 **fails on the 0.2.0 engine**" | The current package is 0.2.0 (packages/layout/package.json) | Ambiguous (self-referential version) | The sentence is unfalsifiable now | Name the pre-v3 baseline by commit | Code |
| D50 | S3 | ARCHITECTURE.md §11.2 l.1384 | Row "L-OPS-2b" | No case is named L-OPS-2b (0 hits). `callback-error` is covered unnamed in layout_ops.ts, runtime.test.ts and transaction.test.ts | Partial | The row-to-test trace is broken | Name the test after the row | Doc (row names case `L_OPS_2B`) → 2.C |
| D51 | S3 | ARCHITECTURE.md §2.4 l.109 | React 18.3 and 19 | react/package.json:51-52 peer `react >=18.0.0` | Partial | The support matrix differs from the manifest | Align (peer `>=18.3.0` or the matrix "18.x") | Code (matrix states the peer range) |
| D52 | S3 | layout README.md:194, :205 | "(P4-C7)", "(P4-C10)" | Internal checkpoint IDs whose traces were deleted (3978a27) | Doc stale (hygiene) | Noise in a public README | Remove the IDs | Code |
| D53 | S2 | layout CHANGELOG.md:7-10, :18, :20; react CHANGELOG.md:7-8; layout README.md:380-384 | Bullets appended to the released 0.2.0/2.0.0 sections; the member list lacks `captureAdded`; 14 codes (lacks `measurement-unsupported`); "Migrating to 0.2.0 … replaces the 0.2.x hidden symbol lifecycle" | 3978a27 appended to sections after release commit 56828f4 with no version bump; `.changeset/` is empty; types.ts:137, :156; tests/release/contract.test.ts:30 pins 0.2.0 | Ambiguous authority | It is unclear what the published 0.2.0 contains | Ask (§5 Q-G) | Decision Q-G (sections restored to 56828f4; three changesets added) |
| D54 | S3 | use-follow.mdx:38-43 | Options table: spring, clock, resolver | follow.ts:41-45 also has `reducedMotion` (core API.md:288; core-api/follow.mdx:82) | Partial | A missing option | Add the row | Code |
| D55 | S3 | core API.md:1155-1193 (physics) | No `{duration,bounce}` → `{m,k,c}` bridge | `springConstants` lives in web device.tsx:215 and is imported by ios_maps_sheet.tsx, ios_photos.tsx and ios_notifications_stack.tsx | Missing (planned) | Three beds copy the formula | Roadmap 1.5 decides: `physics.springConstants` plus an API.md entry | Decision D4 (Doc) → 1.E |
| D56 | S3 | react src/API.md (whole file); react README.md:177 | API.md documents only the core hooks. AnimatePresence `custom` appears only in the return shape | presence.tsx:40-44, :260, :669 implement it. layout.mdx:402 and :405 document it fully. API.md has 0 lines about layout | Partial | The React API reference omits the layout surface | Add a layout section, or link ARCHITECTURE §7.3 and the guide, including `custom` (roadmap 4.2 A8) | Doc (API.md layout section; `useLayoutTrigger` per D6) → 4.B |
| D57 | S3 | guides/layout.mdx:602 | "An exiting crossfade follower is rejected with a `drive-rejected` diagnostic" | scope.ts:2767-2775 also throws `ANI_INVALID_OPTIONS` (README l.164 says so) | Partial | Callers are not told it throws | Say that it throws | Code |

---

## 5. User Ask Matrix

All questions below are decided in `01_decisions.md` (Q-A…Q-H; D20 is governed by D3′, which supersedes D3). The Resolution column of §4 records each outcome.

Rows that a ruling decides are implementation, test or doc-sequencing gaps, not questions. Questions
are grouped in batches of 1-3 and labelled Q-A to Q-G.

| Drift ID | Decision needed | If Code is authority | If Doc is authority | If Test is stale | Recommended default | Question |
|---|---|---|---|---|---|---|
| D01, D02 | none (ruled) | — | — | — | **Strategy R1 decides:** Doc will be revised (§4.5 bullets 1 and 3, §5.10 release clause) and the code changed to the time-origin rule (owner decision 1) | — |
| D03, D04, D05, D07 | none (ruled) | — | — | L-DRIVE-1 asserts, M7 polarity, bench oracle and frame-index helpers are stale | **Strategy R1 decides:** the tests are stale under R1. Rewrite failing-first, invert M7. D07 widens 1.1's test scope | — |
| D06 | Is the follower carve-out documented? | Keep API.md:1123 as is (internal flag) | Add a sentence: "a velocity-seeded set() from idle starts at the set timestamp" | — | Document it (it changes observable first-frame motion) | **Q-A:** R1 changes the core follower's first frame for velocity-seeded `set()` from idle. State it in core API.md/clock.mdx, or keep it internal? |
| D08 | none (ruled) | — | Doc is authority (§11.3 unchanged) | — | **Strategy 2.1 decides:** implement hold ops in the fuzz | — |
| D09, D10, D11, D13, D14, D15 | none (ruled) | — | — | — | **Strategy R2 decides:** devWarn codes and anchors, measured trigger check, dedupe per (code, element), dev-probe read exclusion (owner decision 2). D10 adds a DEV guard on presence.tsx:241 and view_transition.ts:39 | — |
| D12 (reduced no-fit) | Is a reduced no-fit a dev warning? | Keep the warning; document "reduced is silent except no-fit" | Drop the warning; keep only `reduced-no-fit` | — | Keep the warning, coded (the author asked for maxDuration and it could not be met) | **Q-B:** a reduced-motion no-fit prints a dev warning today (scope.ts:2648, 3510), but three docs say `'reduced'` is silent. Keep it as a coded warning? |
| D16, D17 | The dev ancestor-transform walk and the fixed-descendant subtree check are promised but absent | Delete §4.2 l.384-386, §4.6 l.522-524 and §2.4 l.112 "dev warning" | Implement both dev-only checks via devWarn (dev reads excluded per R2's line) | — | Doc is authority: both are cheap, dev-only, and the only pointer to the portal fix. Implement with R2 (0.3) | **Q-C:** ARCHITECTURE promises two dev-only checks that do not exist (non-translating ancestor at add/first flush; fixed descendant at add). Implement them under R2, or strike the sentences? |
| D18, D19 | none (ruled) | — | — | Adapter tests asserting synchronous unmount disposal must `await` a microtask | **Strategy R3 decides:** Doc will be revised to "reconnection keeps the committed object…". D19 is wrong until 1.2 lands, so revise in the same change | — |
| D20 | none (ruled) | — | — | — | **Strategy R4 decides:** `Promise<LayoutDriveState>` plus the recipe and dev warning. Update ARCHITECTURE §5.10, types.ts, README, guide, react README and changeset | — |
| D21, D25, D26 | none (ruled) | — | — | — | **Strategy R6 decides:** ratchet budgets, `dist/dev` for layout/react, proxies on packed artifacts. Until then remove the index.mdx numbers and limit performance.mdx:69 to core | — |
| D22, D24 | GATE_AMENDMENT and "Tiny" | Retire the size section of GATE_AMENDMENT; drop "Tiny" | Restore the gate and keep "Tiny" | — | Follow R6: rewrite GATE_AMENDMENT's size section to point at the R6 ratchet budgets; keep "Tiny" only once a budget is live | **Q-D:** (1) Was 492305c a decision that size no longer gates, or only that the old scenarios were obsolete? (2) Is GATE_AMENDMENT.md still an authority? If yes, its size section must be rewritten; if no, delete it. (Owner decision 4) |
| D23 | none (R8 tiering) | — | — | — | Reword as a manual release-machine gate until 3.2 lands | — |
| D27 | none (ruled) | — | — | — | **Strategy R7 decides:** keep the port wording; replace "the gesture layer" with "your gesture code" until `@freestylejs/ani-gesture` ships (owner decision 5) | — |
| D28, D30 | Where P5 evidence lives | Declare P5 evidence historical; remove "earned" | Re-home the deleted evidence (tag or archive branch) and cite it by commit | — | Cite by commit (`3978a27^:…`) and drop "earned" from the public docs until R8 device qualification exists | **Q-E:** 3978a27 deleted the P5 certification reports (36 bench files plus `.trace/ani_ios_production`). Should the evidence be re-homed under a tag so the docs can cite it, or should the public "earned" claims be withdrawn? |
| D29 | none | Point at `.trace/ani_production_grade/` | — | — | Code (tree) is authority | — |
| D31 | Re-pin the instrument? | — | — | — | Strategy R8 and 3.2 (relative A/B) make the absolute pin less central; record the 27.2 fingerprint as advisory meanwhile | (owner decision 8 covers it) |
| D32 | Firefox's status | §11.1/11.2 say "Chromium and WebKit (Firefox advisory)" | Add a Firefox CI job (nightly) for the normative S2 fallback | — | Doc = README: Firefox advisory, plus a nightly Firefox job for L-MEAS-14 only (the normative fallback needs some evidence) | **Q-F:** ARCHITECTURE §11.1/11.2 require Firefox, while the README and §11.6 call it advisory and CI never runs it. Which is it, and does the normative Firefox anchoring fallback (§11.4 S2) need a gating job? |
| D41, D42 | none (ruled, with owner decision 7) | — | — | The test's 1 px becomes the named constant | **Strategy 2.5 decides:** name the ≤ 1 px bound in §5.10/§12 | — |
| D43-D52, D54, D57 | none | Revise the docs to the code (evidence in §4.10) | — | — | Code is authority (code and tests agree; docs lag) | — |
| D53 | What shipped in 0.2.0 | Leave the history as is | Move the post-release bullets to a new version with a changeset | — | Move them to an "Unreleased" or 0.2.1 section with a changeset | **Q-G:** were `@freestylejs/ani-layout@0.2.0` / `ani-react@2.0.0` published before 3978a27 appended to their CHANGELOG sections? If yes, those bullets belong to a new version. |
| D55, D56 | none (roadmap 1.5 and 4.2) | — | — | — | Implement with the roadmap items | — |

## 6. Blocked or missing evidence

- **D31.** No reachable deciding instrument for the §11.5 cost gates (host 27.2 against pinned 27.0.1).
- **D30 and D28.** P5 reports and spike outcomes exist only in git history (3978a27^).
- **D32.** No Firefox run in CI, so the §11.4 S2 normative fallback has no gating evidence.
- **D53.** Whether 0.2.0/2.0.0 were published (the sandbox denies the npm registry).
- Docs-site URL resolution for `https://ani.freestylejs.dev/docs/errors#…` without `/en/`. It depends
  on the i18n middleware (packages/web/src/proxy.ts); I did not run it.
- layout.mdx:160 (WebKit has no `scrollend`) and layout.mdx:386 (StrictMode also covers Transitions
  and Suspense): no direct test was found (only StrictMode itself, layout.test.tsx:310,
  react_layout.ts:3646-3687).
- GATE_AMENDMENT ratification: no record in git log or notes (D40).
- Device qualification (NATIVE_QUALITY:56-58) is BLOCK by design. This is not drift.

## 7. Stale claims inside the strategy inputs (for the director)

| ID | Strategy claim | Evidence | Effect |
|---|---|---|---|
| SD1 | findings.md A3 "opacity presence on a layoutId node disables crossfade" (implicitly silent); final.md 4.2 "A3 dev warning" | The warning exists: scope.ts:6198-6201 (`'presence-opacity'`). It is documented at layout.mdx:164 | Roadmap 4.2's A3 item is "give it a devWarn code and a test", not "add a warning" |
| SD2 | final.md owner decision 4 "'Tiny' is still the package tagline" | Only the private root (package.json:4,6 `private: true`, name `ani-monorepo`). No published package says Tiny | The decision is about the GitHub/monorepo tagline, not npm |
| SD3 | final.md 0.3 "7 raw console.warn → coded devWarn" (framed as dev warnings) | 3 call paths print in **production**: presence.tsx:238-243 and view_transition.ts:38-40 (callers :190, :223) have no DEV guard | 0.3 must add DEV gating, and an R6 sentinel should cover it (D10) |
| SD4 | api.md C6 "AnimatePresence `custom` … absent from API.md and the README" | Absent from API.md and the README props, but fully documented at layout.mdx:402, :405 | A8 is an API-reference gap only |
| SD5 | final.md 1.1 scope "L-DRIVE-1 row" as the R1 test edit | Five frame-index helpers also assume a first dt of 0 (D07) | 1.1 effort is likely M+, not M |
| SD6 | Matches, verified | R1's H18-E reference (scope.ts:3390-3396), the 7 site lines, fuzz 1883-2864 with zero drive ops, §11.3 M7 wording, API.md:5 wording, NATIVE_QUALITY:16-20, 492305c size-gate removal | — |

## 8. Doc revision list

### R1 (owner decision 1, phase 1.1)
- ARCHITECTURE §4.5 bullets 1 and 3 (l.473-475, 481-482); §5.10 release row (l.883); §11.2 L-DRIVE-1
  (l.1376); §11.3 mutation "release with dt ≠ 0" → "dt = 0 must fail" (l.1412).
- guides/layout.mdx:22; bench/layout/README.md:588-593, :435-436; core API.md:1123 and
  clock.mdx:52/135 (if Q-A says to document the carve-out).
- Test-side comments: layout_drive.ts:118-124, layout_ops.ts:2924-2926/3386, and the five
  frame-index helper headers (D07).

### R2 (phase 0.3 and 1.3)
- errors.mdx: one anchor per new layout/react code; the intro line 6 stays true only once D10 is
  fixed.
- core API.md: an `ANI_DEV_*` table (D09).
- ARCHITECTURE §7.3 trigger contract (l.1146-1151); §9.1 dedupe sentence (l.1253-1255); §7.2 cost
  line (l.1110-1111), with the dev-probe read exclusion (D15); §8 focus warning (D14); §4.2 l.384-386
  and §4.6 l.522-524 per Q-C.
- layout README:263; guides/layout.mdx:308, :344, :660 (with the Q-B outcome); react README:122-123;
  guides/performance.mdx:69 (production silence).

### R3 (phase 1.2)
- react src/API.md:5, :31, :136; react README.md:55; use-timeline.mdx:31, :34; use-follow.mdx:31-32;
  use-ani-states.mdx:40, :61; JSDoc in use_follow.ts:22 and use_timeline.ts:8-9. Add `disposed` to
  the core API.md disposables.

### R4 (phase 1.4)
- ARCHITECTURE §5.10 surface (l.864-865) and table; layout README Direct manipulation (l.136-156,
  plus the update-then-release recipe); guides/layout.mdx:530, :552, :584; react README:159; types.ts
  JSDoc; changeset.

### R5 (phase 3.5)
- No drift found. §9.1 l.1237 matches plan.ts. Document `stats.lastMovers` and the metrics headroom
  only when they land (owner decision 6).

### R6 (phase 3.3)
- index.mdx:82 (D21); GATE_AMENDMENT.md size section per Q-D (D22, D23); root package.json:6 per Q-D
  (D24); performance.mdx:69 (D25); test.yml:73-78 labels, bench/layout README:92-94 and
  NATIVE_QUALITY:43 "production-path" (D26).

### R7 (phase 4.1)
- Every "gesture layer" sentence in D27's list: ARCHITECTURE §1, §5.10, §8; NATIVE_QUALITY:16-20;
  layout README:210-223, 310-311; layout.mdx:562-564, 615-620, 744-753; react README:156-159;
  CHANGELOG:19; types.ts:24-27; use_drive.ts:13-16.

### R8 (phase 0.4 and 0.5)
- guides/layout.mdx:851-858 (dead evidence plus the broken sentence); react README:199-201; layout
  README:416-421 (D28, D29).
- ARCHITECTURE:10 (D29); §11.4 l.1424 and §11.5 l.1551-1555 with ITERATIONS.md paths per Q-E (D30);
  §11.5 instrument note (D31); §11.1/11.2 Firefox per Q-F (D32).
- tests/browser/README.md rewrite (D33); CONTRIBUTING (D34); testing.mdx jsdom rule (D36);
  GATE_AMENDMENT bench:check wording (D23).

### Roadmap 2.1, 2.3 and 2.5 (spec-consistency items)
- §11.3: keep it and add the L1-L8 revert gate (D08).
- §5.10/§12: name the ≤ 1 px bound and fix the §11.4 S4 cross-reference (D41, D42).
- §1, §4.5, README:168-169, layout.mdx:18/567: the held read count (D43).

### Pure doc stale (code is authority; no ruling needed)
- ARCHITECTURE: §7.2 table (D44); §5.10 table and §10 (D45); §7.4 modules (D47); §2.1 import list
  (D48); §11 "0.2.0 engine" (D49); §11.2 L-OPS-2b name (D50); §2.4 React range (D51).
- layout README: spring defaults l.83-85 (D46); P4-C IDs l.194/205 (D52); Migrating section l.380-384
  (D53, after Q-G).
- guides/layout.mdx:111-116 (D46), :602 (D57); use-follow.mdx:38-43 (D54); react API.md layout
  section and `custom` (D56).
- Root README:7-16 and :66 (D35); bench/layout README (D37); bench/browser README (D38); test.yml:34
  comment (D39); GATE_AMENDMENT:36/62-64 (D40); CHANGELOG member and code lists (D53).

## 9. Implementation gap register

Doc is authority (01_decisions, revised documents of task 0.A); the code or tests below do not
satisfy the revised text yet. Each row closes in its owning task.

| Gap | Authority (doc §) | Owning task |
|---|---|---|
| Time origin (D7): from-rest first update = `clock.startDelta(now() at flush)`; moving node and drawn-hold release continue the painted frame's `dt`; undrawn release from rest at the release instant; fades/size/release origins follow their pair (scope.ts:3541-3542, 3706-3711 still force dt = 0) | ARCH §4.5, §5.10 release row | 1.A |
| Core `Clock.now()` and `Clock.startDelta(origin)` (TypeError `ANI_INVALID_OPTIONS` on a non-finite origin) | core API.md `clock` | 1.A |
| L-DRIVE-1 asserts dt = 0 (layout_drive.ts:118-124, 205-210, 2781); M7 polarity (layout_ops.ts:2924-2926, 3386, 3423, 3437); five frame-index helpers (D07); bench oracle and G2 (bench/layout) | ARCH §11.2 L-DRIVE-1, §11.3, §11.6 first-frame row; bench/layout/README G2 | 1.A |
| Follower time origin (D9, supersedes Q-A): a follower records when its value became true (construction, `jump()`, landing, each frame that advanced it); a `set()` from idle with a non-zero start velocity runs its first update by `clock.startDelta(t_value)` (at most one ordinary frame); a zero-velocity `set()` from idle starts at the `set()` instant (the clock's real-time join); a running follower keeps its time; a clock without `now`/`startDelta` keeps its own join. **Status: satisfied by 99d103e** (core/src/ani/raf/follow.ts; rows in ani/raf/__tests__/follow.test.ts, `X_ENGINE`) | core API.md `follow`, `clock`; follow.mdx; clock.mdx | 1.A → 1.G |
| Fuzz generates take/move/release/cancel in every context; drive promises resolve; reverting any of L1–L8 fails a generated property | ARCH §11.3 | 2.A |
| Engine uncaptured-change check (`ANI_DEV_LAYOUT_UNCAPTURED` measured from transform-free boxes, ≥ 1 px, held excluded); React MutationObserver, `OWNED_STYLE`, `canonicalStyle` deleted | ARCH §7.3, §7.5; react API.md; react README; layout.mdx "When a change animates"; layout README "Development warnings" | 1.C |
| Ancestor-transform and fixed-descendant development checks, codes `ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM` / `ANI_DEV_LAYOUT_FIXED_DESCENDANT` with errors.mdx headings; module `dev_checks.ts` | ARCH §2.4, §4.2, §4.6, §7.4, §7.5 | 1.C |
| Development-check reads excluded from `stats` and §7 counts | ARCH §7.1, §7.5, §11.5 | 1.C |
| Deferred (microtask) unmount disposal cancelled by StrictMode reconnect; synchronous dependency-change disposal; Activity/Suspense re-create | react API.md ownership, `useTimeline`, `useFollow`; react README; use-timeline.mdx, use-follow.mdx, use-ani-states.mdx | 1.B |
| Read-only `disposed` on follower, rafTimeline, waapiTimeline, rafGroup, state machine and `LayoutGroup` | core API.md tables; ARCH §7.1; follow.mdx; layout.mdx vanilla table; layout README | 1.B |
| `release()`/`cancel()` return `Promise<LayoutDriveResult>` (`'ended'`, `'interrupted'`, `'invalidated'`, `'disposed'`; same promise on repeat); `ANI_DEV_DRIVE_RELEASE_ORDER` (code and errors.mdx heading); rows L-DRIVE-4 additions and L-DRIVE-ORDER | ARCH §5.10, §11.2; layout README; layout.mdx; react README; react API.md | 1.D |
| `physics.springConstants(spring \| {duration, bounce?}, mass = 1)`; web `device.tsx` copy deleted | core API.md `physics`; follow.mdx | 1.E |
| `useLayoutTrigger()` hook | ARCH §7.3; react API.md; react README; layout.mdx; NATIVE_QUALITY | 1.C (director ruling 2026-11-14: the UNCAPTURED React remedy names it) |
| `stats.lastMovers`; diagnostics `metrics.movers`/`maxNodes`; `ANI_DEV_LAYOUT_MOVER_HEADROOM` (code and errors.mdx heading) at ≥ 80 % of `maxNodes` | ARCH §7.1, §7.2, §7.5, §9.1; layout README; layout.mdx | 3.E |
| `dist/dev` pair for ani-layout and ani-react; production-bundle sentinel; ratchet size budgets; "Tiny" removed from root package.json:6 unless gated | performance.mdx:69; 01_decisions O4 | 3.C |
| Production proxies run against the packed artifact (until then they are labelled src proxies) | tests/browser/README "Evidence tiers"; NATIVE_QUALITY:43; bench/layout README | 3.D |
| Relative merge-base-versus-head cost gate | ARCH §11.5 instrument note | 3.B |
| `@freestylejs/ani-gesture` (pointer session, velocity estimator) and `@freestylejs/ani-react/gesture`; web private gesture code deleted | ARCH §1, §5.10, §8; NATIVE_QUALITY; layout README; layout.mdx; react README | 4.A |
| Nightly Firefox job gating the §11.4 S2 rows (L-MEAS-14) | ARCH §11.1, §11.2; tests/browser README; layout README "Checks" | **3.A-FF** (P3, director; assigned 2026-11-14 by CP0 J-002) |
| `HOLD_OFFSET_QUANTUM` as a named code constant; L-DRIVE-GESTURE cites it (layout_drive.ts:3794-3798 uses a literal 1); spike may tighten per O7 | ARCH §5.10, §11.4 S4, §12 | 2.E |
| L-OPS-2b exists as a case named `L_OPS_2B` | ARCH §11.2 | 2.C |
| L-DRIVE-GESTURE listed as an §11.2 row (case exists: layout_drive.ts:3755) | ARCH §11.2 | none (satisfied) |
| Every existing layout/react warning coded via `devWarn`, DEV-only, deduped per (code, subject); errors.mdx catalog; no-raw-console and catalog tests | ARCH §7.5; errors.mdx; core API.md "Development warnings" | 0.D (landed in the working tree; packages/core/src/__tests__/dev_warning_channel.test.ts) |
| `ANI_DEV_LAYOUT_UNCAPTURED` is still emitted by the React MutationObserver heuristic, keyed per scope (it cannot name the moved participant); the target is the engine check keyed per participant | ARCH §7.5 table (subject: participant) | 1.C |
| errors.mdx headings and `AniDevWarningCode` members for the not-yet-emitted codes `ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM`, `ANI_DEV_LAYOUT_FIXED_DESCENDANT` (1.C), `ANI_DEV_DRIVE_RELEASE_ORDER` (1.D), `ANI_DEV_LAYOUT_MOVER_HEADROOM` (3.E); the catalog test requires code and heading to land together | ARCH §7.5; layout README; layout.mdx | 1.C, 1.D, 3.E |
| CONTRIBUTING.md: add layout and codemod to the structure (D34); CI-parity section (`test:ci`, `test:browser` Chromium+WebKit, Node 24, local biome) | 02_doc_drift D34 | director (after H-mid's 0.C) |
| test.yml:34 comment lists the full `test:ci` chain (D39) | package.json:23 | director |

