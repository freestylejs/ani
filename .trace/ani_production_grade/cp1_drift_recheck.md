# CP1 drift re-check of the P1 rows (read-only)

Target: `/Users/june/Documents/project/freestylejs/ani-wt/p1a` at `cc2b2cf` (integrated P1 line). Method: the
analyzing-documentation-drift sequence (authority documents, exact claims, code and test evidence, drift matrix).
Authority order is 01_decisions G2: ARCHITECTURE > NATIVE_QUALITY > package READMEs / API.md / docs site > comments.
Nothing in p1a was edited. Severity: S1 contradicts a normative claim or the target state of a ruling; S2 public
document states something the code or release plan does not do; S3 wording, comment or evidence-tier gap.

## 1. Changed-file Biome (task 3)

Command (in p1a): `git diff --name-only --diff-filter=ACM 92eb0a4^ HEAD`, filtered to ts/tsx/js/mjs/json/css, piped
to `node_modules/.bin/biome check --diagnostic-level=error`.

- 112 files listed, 110 checked (the other two, `packages/web/next.config.mjs` and `vitest.config.ts`, match the
  `!**/*.config.*` exclusion of `biome.json`).
- Result: `Checked 110 files in 1030ms. No fixes applied.` Exit code 0. No error at any file:line.

## 2. Drift List Matrix

Nine mismatches. None is S1.

| ID | Sev | Document:line | Claim | Evidence | Drift type | Suggested action |
|---|---|---|---|---|---|---|
| CP1-D1 | S2 | `.changeset/*.md`, `.changeset/config.json`, `packages/layout/package.json:36-38`, `packages/react/package.json:49-53` | Every P1 changeset declares `minor` for ani-layout and ani-react; README: "Layout 0.2.0 pairs with React adapter 2.0.0 (optional layout peer `^0.2.0`)" | `npx changeset status --verbose` in p1a reports `ani-core 2.1.0` (minor) but **`ani-layout 1.0.0` and `ani-react 3.0.0` at major**. Cause: layout lists `@freestylejs/ani-core` as a peerDependency and react lists `@freestylejs/ani-layout` as a peerDependency; with `config.json` as is, a bump of a peer makes its dependents bump at major. Not caused by one P1 change: the rule applies to any changeset in the plan. | Release plan contradicts the changesets and the docs' pairing statement | Director decision before the release: set `___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH.onlyUpdatePeerDependentsWhenOutOfRange: true` in `.changeset/config.json` (then layout 0.3.0 / react 2.1.0 and the react peer range moves to `^0.3.0`), or accept the majors and say so in the changesets and README. Re-run `changeset status` and record the result. |
| CP1-D2 | S2 | `.changeset/` (absent) | One changeset per user-visible change | `git log 56828f4..HEAD`: commits with user-visible `src` changes and no `.changeset`/CHANGELOG edit: `92eb0a4` (held node exact through resize, handoff, nested riders: engine behaviour L1-L3), `24d5e30` (new warning `ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER`, a crossfade skipped for focus), `8d28303` and `98ba56d` (React: mount capture before the first flush when presence commits first; presence initial style through the presence resolver), `6930115` (every development warning now printed as `[CODE] message <docs url>` through core's `devWarn`, deduped per (code, subject), new codes and `AniDevWarningCode` type; 0.D). `df53338` is superseded by `engine-dev-checks.md`. The other P1 commits each have a changeset (`core-time-origin`, `core-spring-constants`, `core-one-instant`, `layout-time-origin`, `layout-drive-completion`, `engine-dev-checks`, `stable-ownership-disposed`). | Missing release notes | Add changesets (patch for the fixes; minor for the coded warning channel across core/layout/react) or fold them into the existing ones. |
| CP1-D3 | S2 | `packages/layout/ARCHITECTURE.md:1080,1317,1411`; `packages/layout/README.md:66`; `packages/web/content/docs/guides/layout.mdx:316,825` | `stats.lastMovers`; code `ANI_DEV_LAYOUT_MOVER_HEADROOM`; diagnostics `metrics.movers`/`maxNodes` are documented as current | `packages/layout/src/types.ts` `LayoutStats` (lines ~101-120) has no `lastMovers`; `AniDevWarningCode` (`packages/core/src/error/ani_error.ts:25-47`) and `errors.mdx` have no `MOVER_HEADROOM`; `grep lastMovers packages/**/src` finds nothing | Doc ahead of code (registered gap, row owned by 3.E) | Keep as the registered 3.E gap, but the user-facing docs (README, layout.mdx) state it as shipped: either mark it "planned" until 3.E lands or move those sentences into the 3.E commit. ARCH is the target document and may stay. |
| CP1-D4 | S3 | `packages/layout/ARCHITECTURE.md:1264-1280` (§7.4 module table) | Module ownership table is complete | `packages/layout/src/drive_outcome.ts` (class `DriveOutcome`, the resolve-once completion of §5.10) has no row; `src/dev/` is described as one row (`io.ts`, `uncaptured.ts`; `geometry.ts` and `index.ts` are covered by "`GeometryChecks`") | Doc stale (1.D module added) | Add a `drive_outcome.ts` row ("Shell: the resolve-once completion promise of a drive handle, §5.10"). |
| CP1-D5 | S3 | `tests/browser/cases/layout_drive.ts:121-125` (docblock of `L_DRIVE_1`) | "the release path is … its first update `dt = 0`" | ARCH §11.2 row L-DRIVE-1 and §5.10: the first release update advances by the painted frame's `dt` (or `startDelta` for an unpainted hold); `grep "dt = 0"` finds this as the only stale statement of the old rule in `tests/` and `bench/` outside the negative controls | Comment stale (the assertions were rewritten, the comment was not) | Replace the sentence with the §4.5 rule. |
| CP1-D6 | S3 | `packages/layout/ARCHITECTURE.md:1564` (§11.2 row L-DRIVE-ORDER) and §11.2 intro ("Chromium and WebKit gate") | The row is a manual-clock browser row | The only test is the jsdom case `packages/layout/src/__tests__/drive.test.ts:731` (`ANI_DEV_DRIVE_RELEASE_ORDER … interrupted by the flush`); there is no case in `tests/browser/cases/`. The row asserts "a landing at the new A", which the jsdom rect model asserts (R8: jsdom never certifies geometry) | Evidence tier mismatch | Either add a browser case `L_DRIVE_ORDER`, or state in the row that the warning count and promise outcomes are jsdom-tier and the landing geometry is covered by L-DRIVE-1. |
| CP1-D7 | S3 | `packages/web/content/docs/core-api/dynamic_timeline.mdx:177-181`; `parallel.mdx:43`; `stagger.mdx:45` | "Same-property overlap: the segment that started most recently produces the value; if two start together, the later one in declaration order wins." | `packages/core/src/API.md:100` (the authority) adds: times within 1e-9 s are one instant; a zero-length segment applies at its start time; RAF and WAAPI follow the rule (1.H, `plan_builder.ts:234-247`). The docs-site page was not updated | Docs-site lags API.md | Copy the "one instant" sentences to dynamic_timeline.mdx. |
| CP1-D8 | S3 | `packages/core/src/API.md:1192` (physics `springConstants`) | Plan 1.E acceptance: "The docs state RK4 vs closed form and the tolerance units" | The text says "`follow` integrates numerically while `physics.spring` is closed form, and a follower's `tolerance` is in value units where layout's settle tolerance is in px". The integrator (RK4, fixed substeps, `API.md:938`) is not named there; tolerance units are stated | Wording gap against the acceptance text | Say "RK4" in the sentence. |
| CP1-D9 | S3 | `packages/layout/README.md:20`; `packages/react/README.md:160-170` | `useLayoutTrigger` is part of "Layout 0.2.0 pairs with React adapter 2.0.0"; the README snippet comments name `@freestylejs/ani-gesture` | `useLayoutTrigger` is new in the unreleased minor (`engine-dev-checks.md`); `@freestylejs/ani-gesture` does not exist (task 4.A, register row open) | Version statement and forward reference | After CP1-D1 is decided, state the pairing with the next versions; keep the gesture mention as the 4.A gap or reword to "your pointer code". |

## 3. Claims checked and matching (claim to evidence)

### 1.A time origin (D7, D8)
- ARCH §4.5 (`origin`, from rest `startDelta`, moving continues the painted frame, "no frame has drawn yet keeps the origin", fades and size continuations in step) to `packages/layout/src/scope.ts:226-238` (`TimeOrigin`), `:2130`, `:2594`, `:2704`, `:2711`, `:3470`, `:3771-3809` (`advanceOf`; fades `d.fade.origin`).
- Hold "painted" (drawn by a frame, or taken from a node presented moving; unpainted hold releases from rest at `release()`) to `scope.ts:3184-3188`, `:3470`, `:3817`; L-DRIVE-1 row to `tests/browser/cases/layout_drive.ts` (`L_DRIVE_1`).
- Core clock docs `clock.now()`, `clock.startDelta(origin)` (ms domain, at most one ordinary frame, maxDeltaTime, time scale, TypeError `ANI_INVALID_OPTIONS`, outside a frame measures to `now()`) to `packages/core/src/loop/clock.ts:149,159,730-751`; tests `loop/__tests__/clock.test.ts:386-461`. `clock.mdx:52` and `API.md:1155-1156` agree with the code.
- ARCH §10 WAAPI start `min(max(0, ts − t₀), 1000/60)` with t₀ = `performance.now()` at the flush to `packages/layout/src/realize/waapi.ts:16,102-112`, `scope.ts:995`; gates `waapi:W1`, `W3`, `W_ORIGIN` exist (`tests/browser/cases/waapi.ts:71,194,231`); `pnpm test:waapi-trace` exists in package.json.
- §11.3 mutation "first update advances by 0 regardless of its origin" to `tests/browser/cases/layout_ops.ts:2926,3387,3438,3454` (M7). Bench README G2 row, and the scoring label/oracle (`bench/layout/scoring.ts` `elapsedAt`, F8 release row) agree; bench self-tests 169/169 when I ran them on the 1.A line (not re-run on cc2b2cf).
- Changeset `layout-time-origin.md` states the same rules as ARCH §4.5/§10.

### 1.B stable ownership
- React API.md ownership paragraph, `useTimeline`/`useFollow` text, react README lines 55-59, `use-timeline.mdx:32-35`, `use-follow.mdx:31`, `use-ani-states.mdx:40` (deferred one-microtask disposal cancelled by StrictMode reconnect; synchronous disposal on a dependency change; hide longer than a microtask disposes and the reveal re-creates; `disposed` for continuations) to `packages/react/src/ani/owned.ts` and `packages/react/src/__tests__/owned_lifecycle.test.tsx` (5 rows).
- `disposed` rows: `core/src/API.md:140,248,295,375,1045` and interface listings, `follow.mdx:111`, `group.mdx`, `timeline.mdx:170`, `dynamic_timeline.mdx`, `states.mdx:66`, ARCH §7.1 (`readonly disposed` on `LayoutGroup`), `layout.mdx:824,827`, layout README to getters on `rafTimeline`, `rafGroup`, `waapiTimeline`, `follow`, `createStates`, `createTimelineController`, `createLayoutGroup`, `createPresence`; tests `core/src/__tests__/disposed.test.ts`, `layout/src/__tests__/disposed.test.ts`. No document lists `clock.disposed` (the amendment is applied): `grep -r "clock.disposed"` in docs is empty.
- `_disposed` outside the owning classes: none (only `this._disposed` in four core classes).

### 1.C engine dev checks
- ARCH §7.5 per-code table, "one channel", dedupe per (code, subject), reads excluded from `stats`, held excluded, once per participant at ≥ 1 px to `packages/layout/src/dev/uncaptured.ts`, `dev/geometry.ts`, `dev/io.ts`, `packages/core/src/dev.ts:128-165` (`noteOwnedWrite`, `ownedWritesOf`; API.md:1324 documents them as internal exports); production gate `packages/layout/src/__tests__/dev_prod.test.ts:74,84`; `dev_checks.test.ts`.
- Every `AniDevWarningCode` member has an `errors.mdx` heading and vice versa (`packages/core/src/__tests__/dev_warning_channel.test.ts`, bidirectional; also scans `packages/web/src` since 563c079). Both new codes `ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM` and `ANI_DEV_LAYOUT_FIXED_DESCENDANT` have headings (`errors.mdx:174,178`) and are emitted.
- React remedy names `useLayoutTrigger()` first: `errors.mdx:171`, ARCH §7.3/§7.5, `react/src/API.md:154,160`, `react/README.md:125-134`, `layout.mdx:344-348`, and the emitted message `dev/uncaptured.ts:186`. The hook: `packages/react/src/layout/use_layout.ts:142` (signature `(): void`, matches ARCH §7.3 line 1198). `OWNED_STYLE`, `canonicalStyle`, `TRIGGER_WARNING` are gone from `packages/` (the only `authoredStyle` hits are local variables in a test).
- ARCH §7.4 `dev/` row exists; errors.mdx per-code "Printed once per …" sentences agree with ARCH §7.5's subject column for the codes I compared (spot check: cap, stale, duplicate-id, focus, no-fit, drive rows); I did not read every `warn(` call site.

### 1.D drive promises
- ARCH §5.10 types, completion table, "repeated calls return the same promise", "a handle that `take` returned already `invalidated` resolves `invalidated`", state table (`released`/`cancelled` re-take resolves `'interrupted'`, invalidating events resolve `'disposed'` for dispose else `'invalidated'`), "commit before release" and `ANI_DEV_DRIVE_RELEASE_ORDER` once per handle to `packages/layout/src/types.ts:34-62`, `drive_outcome.ts`, `scope.ts:2755`, `:3335-3342`, `:3344-3350`; tests `packages/layout/src/__tests__/drive.test.ts:719-762` and the L-DRIVE-4 browser row.
- Layout README (lines 169-173), `layout.mdx:531-615`, react README snippet and `errors.mdx` `ANI_DEV_DRIVE_RELEASE_ORDER` agree with the types. The Maps bed uses the promise (`packages/web/src/components/ios/ios_maps_sheet.tsx:299,608`).
- Changeset `layout-drive-completion.md` (including the cancelled-landing retarget) matches ARCH §5.10.

### 1.E / 1.G / 1.H
- 1.E: `core/src/API.md:1192,1203-1204` and `follow.mdx:75` to `packages/core/src/physics/spring.ts` (`springConstants`: `m = mass`, `k = m·ω²`, `c = 2·m·ζ·ω`), oracle test `physics/__tests__/spring_constants.test.ts`; `device.tsx` copy deleted; callers use `physics.springConstants` (109dfc4).
- 1.G follower time origin: `API.md:278`, `follow.mdx:73`, `clock.mdx:52` to `follow.ts:185-189,254,361`, `timeline.ts:506-509,881-897`; the six D9 rows are in `ani/raf/__tests__/follow.test.ts:18-175` (frame-aligned, mid-interval, same-interval jump, at rest longer than a frame, zero velocity, running, bare clock); `X_ENGINE` is `tests/browser/cases/layout_drive.ts`.
- 1.H: `API.md:100` to `packages/core/src/ani/core/plan_builder.ts:112-132,234-247`, `plan_runtime.ts`, `utils/time/is_end.ts`; the three parked seeds are `property/engine_agreement_tie_order.test.ts`; changeset `core-one-instant.md`. Loop docs (`API.md:836`, `loop.mdx:64`: "values of a `sequence` of copies to 1e-9") agree.

### Changesets
- Bump levels for the existing seven P1 changesets are sensible taken alone (minor for new API, patch for 1.H). The release plan they produce is not sensible (CP1-D1). Contents of `core-time-origin`, `layout-time-origin`, `layout-drive-completion`, `engine-dev-checks`, `stable-ownership-disposed`, `core-spring-constants`, `core-one-instant` contradict no document.

### Documented claim without a direct test (indirect evidence only)
- ARCH §7.1/§7.5 "a development build and a production build report the same `stats` for the same scene": no test compares the two builds; the existing exact read-count rows (G13, capture tests) run with the checks enabled in development, which shows the checks add no counted reads. Treat as indirectly proven (1.C acceptance 4 is met in that reading).

## 4. §9 gap register (02_doc_drift.md) status after P1

| Row (owner) | Status | Evidence |
|---|---|---|
| Time origin D7 (1.A) | **Satisfied** | 49dbfd0 (engine), 80327f8 (docs), 7fc8d57 (browser expectations) |
| `Clock.now()` / `startDelta` (1.A) | **Satisfied** | dfee9a6 |
| L-DRIVE-1 asserts, M7 polarity, five frame helpers, bench oracle and G2 (1.A) | **Satisfied** | 7fc8d57, 57d75e7; one stale docblock remains (CP1-D5) |
| Follower `set()` from idle (1.A, now D9/1.G) | **Satisfied, with changed target** | 99d103e. The register row still states the old Q-A rule ("starts at the `set()` instant"); the target was replaced by D9. Update the row text. |
| Fuzz generates drive ops; promises resolve; reverting L1-L8 fails (2.A) | **Open (P2)** | ARCH §11.3 states it; `layout_ops.ts` fuzz has no drive operations yet |
| Engine uncaptured check; React observer deleted (1.C) | **Satisfied** | 9399c65, 0f967cf, ae990b6 |
| Ancestor-transform and fixed-descendant checks, codes, headings, `dev/` module (1.C) | **Satisfied** | 9399c65 |
| Check reads excluded from `stats` (1.C) | **Satisfied (indirect)** | see section 3 note |
| Deferred disposal; synchronous dependency disposal; Activity/Suspense re-create (1.B) | **Satisfied** | b73daa7 |
| `disposed` on follower, rafTimeline, waapiTimeline, rafGroup, states, `LayoutGroup` (1.B) | **Satisfied** (also presence handle; clock intentionally excluded) | d835a50 |
| `release()`/`cancel()` promises; `ANI_DEV_DRIVE_RELEASE_ORDER`; rows L-DRIVE-4 additions and L-DRIVE-ORDER (1.D) | **Satisfied except the row's tier** | 49c8c1c, 0bde766; L-DRIVE-ORDER is a jsdom test (CP1-D6) |
| `physics.springConstants`; `device.tsx` copy deleted (1.E) | **Satisfied** | 76f895e, 109dfc4 |
| `useLayoutTrigger()` (1.C) | **Satisfied** | 0f967cf |
| `stats.lastMovers`, `metrics.movers`/`maxNodes`, `MOVER_HEADROOM` (3.E) | **Open (P3)** | CP1-D3 |
| `dist/dev` pair, sentinel, ratchet budgets (3.C) | **Open (P3)** | |
| Production proxies on the packed artifact (3.D) | **Open (P3)** | |
| Relative merge-base cost gate (3.B) | **Open (P3)** | |
| `@freestylejs/ani-gesture` and `ani-react/gesture` (4.A) | **Open (P4)** | referenced by ARCH, README, layout.mdx |
| Nightly Firefox job (3.A-FF) | **Open (P3)** | |
| `HOLD_OFFSET_QUANTUM` constant (2.E) | **Open (P2)** | no constant in code; `layout_drive.ts` still uses a literal |
| `L_OPS_2B` case (2.C) | **Open (P2)** | `grep L_OPS_2B tests/browser/cases` is empty |
| L-DRIVE-GESTURE row | **Satisfied** | `layout_drive.ts` `L_DRIVE_GESTURE` |
| All warnings coded via `devWarn` (0.D) | **Satisfied** | 6930115; guard covers web since 563c079 |
| `ANI_DEV_LAYOUT_UNCAPTURED` keyed per participant (1.C) | **Satisfied** | `dev/uncaptured.ts` |
| Headings and `AniDevWarningCode` members for not-yet-emitted codes (1.C, 1.D, 3.E) | **Satisfied except `MOVER_HEADROOM` (3.E)** | |
| CONTRIBUTING D34 (director) | **Satisfied** | 50e7106 (structure list, CI parity) |
| test.yml D39 (director) | **Satisfied** | `.github/workflows/test.yml:42-43` lists the full `test:ci` chain |
| CP0 J-003, J-004, J-007 (D8) | **Satisfied** | 563c079, 83acd63, `cp0_fix_J007_d8.log` |

Open P1-owned rows: none. The open rows are all owned by P2 to P4 tasks.
