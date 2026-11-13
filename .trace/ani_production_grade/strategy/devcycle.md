# Strategy: development cycle, warning quality, test pyramid, gesture layer, CI

Scope: D1-D7, warning quality (L4, L5, L7, L8, S2, S3), gesture (D6), CI. Read-only research; nothing was run.

## 1. Root-cause clusters

**C1. Three different dependency graphs, so "what was tested" is ambiguous (D1, D3).**
- vitest aliases `@freestylejs/ani-core` and `ani-layout` to `packages/*/src` (vitest.config.ts, `resolve.alias`).
- The real-browser harness bundles `packages/*/src` with esbuild and never builds (tests/browser/README.md: "No build is needed"; bundle.ts `define __ANI_DEV__`).
- `packages/web` depends on `workspace:^` packages whose `exports` point at `dist/` only (core, layout and react package.json). next.config.mjs has no `transpilePackages`, alias or condition (it is 12 lines).
- So the iOS test beds are the only consumer that goes through `dist`. The root `dev` script is `turbo run build && turbo run dev`. Each package's `dev` is `tsup --watch` with `dts: true`, and `clean: true` (core, layout) deletes `dist` on every rebuild. That wipe is the likely reason Next's persistent cache needs the `.next/dev` wipe (hypothesis, not measured). The `dts` pass is the likely bulk of the ~25 s (also unmeasured).
- Core already has a `development` export condition (dist/dev/*). It only switches dev/prod builds. It does not remove the rebuild.
- Core's source default is dev: `packages/core/src/env.ts` sets `__ANI_DEV__ = true` when undefined. So a source-linked dev loop needs no define.

**C2. Warnings are not one system (D2).**
- Core has a proper channel: `devWarn(code, msg, key)` in packages/core/src/dev.ts. It prints `[ANI_DEV_X] msg <docs url>`, warns once per interned key, and is dropped in prod. Codes and docs anchors exist: `AniDevWarningCode` in error/ani_error.ts, packages/web/content/docs/errors.mdx.
- layout and react bypass it with 7 raw `console.warn` sites: layout/src/scope.ts:1391, 3245, 3276; layout/src/view_transition.ts:39; react/src/layout/layout_group.tsx:188; react/src/layout/presence.tsx:241; react/src/layout/context.ts:319. None has a code or docs URL. `errors.mdx` documents only the 2 core dev codes.
- The trigger-contract warning (context.ts:67 `TRIGGER_WARNING`, :301-319 observer) infers "a layout-moving change happened" from syntax: an observer over `class` and `style` attribute mutations plus a property allowlist (`OWNED_STYLE`, :107-135; `authoredStyle`, `canonicalStyle`, `movesLayout`).
  - It is a denylist of harmless properties. Every false positive was an unlisted harmless thing: L4 (SSR re-serialization), L5 (gesture style on a held node), L7 (paint-only frames), S3 (`--var` writes, still "suspect" at :113-115).
  - It also has two exits that guess: `capturedSinceCheck` and `warned` (once per scope, :253 and :304). A false positive therefore spends the one warning a real miss needs. D2 records that this made a test pass for the wrong reason.
- L8 and S2 are different. They are state-machine errors (warning fires on a legitimate ordering) that a heuristic check cannot exempt.

**C3. The test pyramid has no layer that sees the product (D3).**
- jsdom has no geometry and no stylesheet cascade. The harness (`tests/browser`) has real layout and fails any case on any `console.warn/error` (README "How a case runs" step 4). But it bundles TSX only, with no app CSS: the Mail blank bug was a CSS cascade bug in `packages/web/src/app/ios/style.css`, which no harness path loads.
- Real-browser coverage of the beds: tests/browser/cases/ios_quality.ts covers Folder, Store and Exposure only. Mail, Maps, Photos, Island, Notifications and Swipe have jsdom tests only (packages/web/src/components/ios/__tests__/*). `IOS_EXAMPLES` in lab.tsx lists 12 examples, 9 of them with no browser case.

**C4. Wall-clock budgets in unit tests (D4).**
- engine_agreement.test.ts:501 and :510 declare `timeout: 20_000` around 100 generated trees. The comment says "~1 s alone, several times that on a loaded CI runner". It is a compute-bound loop judged by wall time.
- The global vitest config sets no `testTimeout`, no retry and no worker cap.

**C5. The gesture layer is unowned (D6).**
- NATIVE_QUALITY.md:16-19 and layout/README ("Pointer capture, `pointerId`, `touch-action`, velocity estimation, keyboard operation and announcements belong to the gesture layer") assign responsibilities to a package that does not exist.
- Today it is 476 lines of app code. `use_pointer_drag.ts` (287 lines) owns the session, capture and cancel reasons (`cancel | lost-capture | blur | disabled | unmount | axis`). `interaction_math.ts` (189 lines) has `recordSample` and `sampleVelocity` (80 ms window, 8 ms minimum span) next to iOS-only exposure and slider math.

**C6. CI (read from .github/workflows).**
- `test:ci` = biome check, typecheck, build (includes `next build`), coverage with per-package floors, layout bench unit tests, harness unit tests, release contract.
- The `browser` job runs Chromium with coverage, WebKit, production "qualification" proxies and a bench smoke.
- Commit 492305c removed the bundle-size gate (3 lines of yaml, the `size` script and bench/size/*; the message says "obsolete").
- Gaps:
  - No test of the packed artifacts. tests/release/contract.test.ts checks version pairs and `.d.ts` strictness. Nothing imports built `dist` in ESM and CJS, or hydrates it.
  - Production proxies also bundle from `src` with `__ANI_DEV__=false`, not from `dist`.
  - No size gate.
  - No smoke of the web routes.
  - No check that every dev-warning code has a docs anchor.

## 2. Workstreams

### W1. Source-linked dev loop with a dist guard (D1, partly D3)

- **Root cause:** C1.
- **Options:**
  - (a) Next `transpilePackages` plus `turbopack.resolveAlias` and webpack `resolve.alias` to `packages/*/src`, applied only in the dev phase (`phase === PHASE_DEVELOPMENT_SERVER`). Mirrors what vitest and the harness already do.
  - (b) A custom export condition (for example `"ani-source"`) listed first in each `exports` map, pointing at `./src/index.ts`, with the same name in web's `tsconfig` `customConditions` and in the bundler. Types resolve from source too. Risk: Turbopack's custom-condition support must be checked on next 16.0.7; the condition also ships in the published manifest, pointing at files not in `files`.
  - (c) Keep dist and fix the watch: `tsup --no-dts --watch` with `clean: false` and a stamp file. Still two processes and a stale-dist hazard.
  - (d) TS project references. Does not help the bundler.
- **Recommendation:** (a) for runtime, plus `tsconfig` `paths` for `@freestylejs/*` in web's tsconfig for typecheck. Packages and their `exports` stay untouched, so the published artifacts are byte-identical.
  - `next build` (docs site, CI) keeps consuming dist, which is the production truth.
  - Root `dev` becomes `next dev` alone; the `tsup --watch` chain is no longer needed.
  - Guard against stale dist wherever dist is still consumed (`next build`, `bench:browser`, `soak`): a `scripts/assert-fresh-dist.mjs` that fails when `max(mtime(src/**))` exceeds `dist/index.js` mtime, run as `prebuild`/`prestart` in web. turbo `build` already has `cache: false`, so CI always rebuilds.
- **Moat:** preserves; strengthens evidence (#5): dev, vitest and the browser harness test the same source graph. It does not change the numbers-only core.
- **Contract change:** none to published manifests or APIs; adapters unaffected. Cost: about 20 lines of next.config plus 1 script.
- **Validation:**
  - Edit one line in `packages/layout/src/scope.ts` and measure HMR (target under 3 s, no restart and no `.next/dev` wipe). Record before/after in CONTRIBUTING.md.
  - A test that fails when web's dev config does not alias all three packages.
- **Priority/effort:** P0 / S. Dependency: none. Unknown to verify first: Turbopack following aliases into `../` files under next 16.0.7 (fallback: `--webpack` for dev).

### W2. Packed-artifact gate (release truth) and CI hardening (CI, D1)

- **Root cause:** C6. Once W1 lands, nothing in CI would test the shipped bytes except `next build`.
- **Options:**
  - (a) A `test:artifacts` job that runs `pnpm pack` per package. A temp consumer installs the tarballs and does `import` and `require` of every `exports` entry, SSR-renders a React layout scope, and bundles it with esbuild in prod mode. Adds `publint` and `@arethetypeswrong/cli`.
  - (b) Extend only `tests/release/contract.test.ts`. Cheaper, but it still never executes the dist.
  - (c) Rely on `next build`. It exercises only the React path and does not cover CJS.
- **Recommendation:** (a). Run the existing `qualification:*` production proxies against the packed fixture's bundle, not `src`, so the "production" label becomes literally true. Chromium only, one file.
- **Gates for a production-grade release** (add to existing):
  - (i) Size budget restored. Owner decision needed: 492305c called it "obsolete" yet package.json still describes core as "Tiny". Without a number, "tiny" is unfalsifiable. Recommend a per-entry brotli budget with the size delta printed in the PR.
  - (ii) Artifact gate above, on a Node matrix (24 plus the oldest supported).
  - (iii) Docs catalog gate (W3).
  - (iv) Web route smoke (W4).
  - (v) Changesets present for any change under `packages/*/src`.
  - (vi) Optional Firefox: `run.ts:470` already launches it; leave it as a nightly job.
- **Moat:** strengthens (#5 evidence, #4 thin adapters verified from shipped files).
- **Migration:** none. **Priority/effort:** P1 / M.

### W3. Warning-quality policy (D2; L4, L5, L7, L8, S2, S3)

- **Root cause:** C2.
- **Policy** (one page, put into ARCHITECTURE.md and CONTRIBUTING):
  1. **A warning is a claim of fact, not a suspicion.** If the detector cannot decide, it must stay silent and emit a `layoutRuntime.onDiagnostic` event instead (works in prod, listener-gated, no console noise).
  2. **One channel.** All dev warnings go through `devWarn(code, msg, key)`. Layout and react get codes: `ANI_DEV_LAYOUT_TRIGGER_MISS`, `ANI_DEV_LAYOUT_CAPTURE_AGED`, `ANI_DEV_LAYOUT_NESTED_GROUP`, `ANI_DEV_PRESENCE_...`, `ANI_DEV_DRIVE_TERMINAL_MOVE`, and so on. Each has a docs anchor in errors.mdx (symptom, cause, fix, "when it is safe to ignore").
  3. **Dedup by cause, not by scope.** Key = code + element (via `devKey`), so a second, different miss still prints and the first false positive cannot mask it.
  4. **Every test bed and docs example must run warning-free.** This is already enforced for harness cases (any `console.warn` fails). Extend it (W4) and add a jsdom-level `afterEach` fail-on-warn in web's ios tests.
  5. **A false-positive corpus.** One fixture list, `tests/browser/cases/layout_warning_corpus.ts`, as a table of "benign mutation recipes" (SSR re-serialization, held gesture style, paint-only frames, `--var` consumed by paint, owned-write re-serialization, class toggles that do not move boxes) that must stay silent, and "true-miss recipes" that must warn once with the code. Each fixed false positive (L4, L5, L7, S3) is added as a row before the fix. This is the "failing-first regression" rule made structural.
- **Detector options for the trigger contract:**
  - (a) Keep the allowlist and add `--var` handling. Treadmill; S3 can be fixed only by guessing which var reaches a box.
  - (b) **Effect-based check.** After a mutation batch with no pending capture, read `offsetLeft/Top/Width/Height` of the registered participants in a microtask and compare them with the engine's last settled after-boxes. These are transform-free, so owned writes cannot move them. Warn only if a participant's layout box actually changed without a capture. This turns L4, L5, L7 and S3 from "classes of text" into "no box changed, no warning" by construction. Cost: dev-only forced layout on mutation batches only, outside the counted production reads (needs one line in ARCHITECTURE: "dev probe reads are excluded from §5/§7 read counts").
  - (c) Move the heuristic to the diagnostic stream only. Cheapest, but loses the developer-facing signal.
- **Recommendation:** (b), with (c) as the fallback for cases where the engine holds no settled box. For S2 (StrictMode disposed instance in `useOwned`) the proposal in the ledger (microtask-deferred dispose cancelled by a synchronous re-mount) is the right root-cause fix in the adapters. The warning is correct and must stay for real use-after-dispose; only the false trigger is removed. L8 is a pure ordering fix already landed.
- **Moat:** strengthens (#2 "truthful ... instead of guessing", diagnostics stream is already a contract). Risk: the probe adds dev-only layout reads, so keep it behind `DEV`; it must never run in production builds.
- **Contract/API:** new codes in `AniDevWarningCode` (core `ani_error.ts`) and errors.mdx; the `devWarn` signature stays. Vue, Solid and Svelte: their warnings are only the core ones, so nothing to migrate; React layout is the only adapter site. Migration cost: M.
- **Validation:**
  - (i) The corpus above, in Chromium and WebKit. The 6 known false positives are rows.
  - (ii) A unit test: every member of `AniDevWarningCode` has an `errors.mdx` heading (cheap `node --test`).
  - (iii) A lint (biome `noConsole` is already suppressed per line): a grep gate that fails on `console.warn(` under `packages/*/src` outside dev.ts.
  - (iv) All 12 `/ios` examples produce zero warnings (W4).
- **Priority/effort:** P0 for rules 1-3 and the catalog (S); P1 for the effect-based detector (M). Dependency: ARCHITECTURE owner for the dev-probe exclusion (Layout area).

### W4. Test pyramid and minimum browser smoke gate (D3)

- **Root cause:** C3.
- **Pyramid:**
  1. Pure unit (vitest, manual clock): math, planners, oracles. Fast, run on every save.
  2. jsdom adapter tests: lifecycle, ordering, warnings. Explicitly not for geometry or CSS. Add a rule: a jsdom test may not claim a visual outcome.
  3. **Real-browser harness (`tests/browser`)**: geometry, interruption, handoffs. Exists.
  4. **Bed smoke** (new): per `IOS_EXAMPLES` id, load, assert non-empty, zero console warn/error/pageerror, one interaction probe, then screenshot for a pixel-diff against a stored baseline for 2 viewport sizes.
  5. Production proxies and benches: exist.
- **Options for layer 4:**
  - (a) Harness-level: bundle the bed component plus its CSS with esbuild's css loader, serve from memory. Same runner, no Next, about 10-15 s for 12 beds in one browser.
  - (b) Route-level: `next start` on the built web, visit `/ios?example=<id>&isolated=1` (page.tsx already supports it). Catches real CSS, fonts and Next transforms. Needs the web build (CI `test:ci` already runs it, so share the artifact or build once in the browser job).
- **Recommendation:** both, split by cost: (a) joins `pnpm test:browser` (gating, fast, local); (b) runs in CI once after build. The Mail bug would have failed (a) at the "non-empty" assertion.
  - Non-empty probe: example root has at least N visible, non-zero-rect children with computed `opacity > 0` and `visibility` visible. Interaction probe per bed: one pointer drag or tap from a per-bed table, then assert that a transform or rect changed and settled.
  - Time budget (estimate, not measured): 12 beds x ~1-1.5 s per page, one browser launch, about 20-30 s per engine.
- **Moat:** strengthens (#5). **Contract change:** none. Add a "bed checklist" to the ios README: every new bed registers a probe in the table, else the gate fails ("each id in `IOS_EXAMPLES` has a probe entry").
- **Validation:** gate fails on a reverted style.css fix (mutation test the gate once). **Priority/effort:** P0 / M. Dependency: W3 (warning-free baseline).

### W5. Deterministic timing policy (D4)

- **Root cause:** C4. The assertion is correct; the budget is wrong.
- **Options:**
  - (a) Policy: no test judges wall time. A timeout is only a hang detector, set high (global `testTimeout: 60_000`, `hookTimeout: 30_000`) and not per test.
  - (b) Scale the workload: `ANI_PROPERTY_RUNS` (default 100 locally, 25 in the PR job, 500 nightly); the seed is already printed (`caseMessage(c.seed, ...)`).
  - (c) Retry. Hides real flakes; rejected.
- **Recommendation:** (a)+(b). The perf claims live only in `bench/*` (statistical protocol, `cost_validity`, `timeout.test.ts`), never in vitest. Add a grep gate against `Date.now|performance.now|setTimeout` in `__tests__` asserting on durations (an allowlist for the 5 files that use them: m6_loops, rm_reduced_motion, docs_examples, fx3_group_count, mig3a_delay, each to be reviewed to confirm a manual clock is used).
- **Moat:** preserves (manual clocks are already the standard). **Contract:** none. **Validation:** run the suite under `stress`-style load (the machine currently is) with zero timeout failures across 3 runs. **Priority/effort:** P1 / S.

### W6. Gesture layer (D6)

- **Decision:** extract, but do not fold into ani-layout, and do it in two steps.
- **Options:**
  - (a) Stay app code. Cheapest, but leaves NATIVE_QUALITY.md and layout/README promising a layer that users cannot install; the only user-visible drag path is private to the docs site.
  - (b) Fold into ani-layout. Rejected: layout is `sideEffects: false`, an auditable engine with exact read/write counts and a measured-geometry contract. Pointer listeners, capture and `touch-action` policy would add a second, event-driven contract and DOM side effects to the package whose value is its spec.
  - (c) New `@freestylejs/ani-gesture`: framework-agnostic core plus thin adapters.
- **Recommendation:** (c), staged.
  - Step 1 (now, S): move the gesture code in `packages/web/src/components/ios/` into an internal `gesture/` folder with a one-way import rule (no ios imports). Split `interaction_math.ts` into pure gesture math (`recordSample`, `sampleVelocity`, `rubberBand`, `finiteClamp`) and ios-only (`exposure*`, `sliderPose`, `swipeRelease`, `layoutSpring`).
  - Step 2 (after S1 is decided, M): publish `@freestylejs/ani-gesture` 0.x. Framework-agnostic `createPointerSession(element, handlers)` (capture, id, axis and slop, cancel reasons, keyboard hook) and pure `createVelocityEstimator`. React adapter as a thin hook (like `usePointerDrag`) in ani-react; Vue/Solid/Svelte later via the same session.
  - Gate: S1 changes what "release velocity" means (first update dt=0 duplicates a frame, about 33 px lost at 2000 px/s). The estimator's contract (window, units, final-up sampling) must be settled against that decision first, or the package would freeze the wrong semantics.
- **Moat:** strengthens #3 (direct manipulation is only native-grade if velocity estimation is), #4 (thin adapters). Keeps the numbers-only core untouched.
- **Contract:** new package; peer-free (does not import layout; it outputs `{x,y}` px/s that `handle.release(velocity)` accepts). Migration: web's own code moves to import it. **Validation:** gesture_quality.test.tsx (28.5 KB, already exists) moves with it; add a browser case replaying recorded pointer traces to assert velocity within tolerance. **Priority/effort:** step 1 P1 / S; step 2 P2 / L. Dependency: Layout area's S1 and A7.

## 3. Do not do

- Do not make `dist` resolution implicit in published manifests (a source condition that consumers could trigger) or point `main` at `src`.
- Do not add auto-retry, `retry: 3` or raised per-test timeouts as the D4 fix; do not add wall-clock assertions to vitest.
- Do not silence the trigger warning with more allowlist entries or an opt-out API for S3; an opt-out teaches users to disable the one check that finds A1.
- Do not make the warning "smart" by guessing which CSS variable reaches a box.
- Do not treat jsdom green as evidence for CSS or geometry; do not add a hybrid "jsdom-with-geometry" shim.
- Do not put gesture handling into layout or core, and do not add typed values or units to core for gesture math.
- Do not remove the production diagnostics stream or move heuristics into it as console output.
- Do not label `src`-bundled production runs as release qualification (W2).

## 4. Open questions for the owner

1. Bundle size: was removing the gate (492305c) a decision that size no longer matters, or an inconvenience of the old scenarios? If "Tiny" stays in the description, a budget should return.
2. Is a new published `@freestylejs/ani-gesture` wanted, and under which semver line (0.x while S1 is open)?
3. May dev-only forced layout reads (W3 option b) be added to the layout contract, excluded from the §5/§7 read counts?
4. Is `next dev --webpack` acceptable as a fallback if Turbopack will not follow the source aliases?
5. D5 (biome OOM under load) and D7 (EMFILE) are environment problems. The repo-side implications are only these: document `node_modules/.bin/biome` in CONTRIBUTING and use `pre-commit: pnpm check` via the local binary. For D7, a `watchOptions`/ulimit note belongs in the dev docs. Nothing more.
