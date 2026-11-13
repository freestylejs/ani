# P0 — Authority & foundation (tasks · validation · checkpoint)

Serves: strategy/final.md Phase 0 and protocol step 0. Rulings: R2 (signal channel), R8 (evidence tiers), G2.
Phase objective: one authoritative contract on paper; the evaluation fixes and test beds landed; a fast,
truthful dev loop; every warning coded and documented; every lab example smoke-tested in a real browser;
deterministic suites free of wall-clock judgments.

---
## 0.A Authority revision (owner: director)
**Requirement.** Resolve every row of `02_doc_drift.md` with an authority decision (Code / Doc / Test /
decision record). Revise the authority documents to the final target state of 01_decisions (O1–O8,
D1–D6):
- `packages/layout/ARCHITECTURE.md`: §4.5, §5.10, §7, §11.3, L-DRIVE-1, the S4 statement per O7 pending
  the spike, the D1 engine dev check, and the D3 drive promises;
- `NATIVE_QUALITY.md`: gesture ownership per O5;
- `packages/react/src/API.md`: ownership per R3/O3, `useLayoutTrigger`;
- `packages/layout/README.md`: drive, diagnostics, `stats.lastMovers`;
- `packages/core/src/API.md`: follow time origin, `physics.springConstants`;
- `errors.mdx`: code catalog;
- `CONTRIBUTING.md`, `tests/browser/README.md` (evidence tiers), `GATE_AMENDMENT.md` (size policy O4).
Fix every pure doc-stale row.

**Acceptance.**
1. `02_doc_drift.md` gains a resolution column: every row carries one of Code | Doc | Test | Decision.
2. Every Doc-authority row whose code is not yet compliant appears in the *Implementation gap register*
   (bottom of this file) with its owning task ID.
3. No revised sentence contradicts 01_decisions.
4. No document describes a removed or legacy path as current.

**Validation.**
- The director re-greps each revised claim.
- The tribunal samples nothing: it checks every row of the drift matrix against the resolution column
  and the revised text.

## 0.B Land the evaluation output (owner: director)
**Requirement.** Commit the uncommitted evaluation work atomically:
- engine fixes L1 (held move+resize), L2 (release × handoff), L3 (rider velocity under hold) and the
  focus-in-follower warning (scope.ts);
- adapter fixes L4 (SSR re-serialization), L5 (held gesture style), L6 (presence initial ignores
  resolver), L7 (paint-only frames), L8 (AnimatePresence before the first participant)
  (context.ts, presence.tsx);
- their regression tests (layout.test.tsx, presence.test.tsx, layout_drive.ts L_DRIVE_GESTURE);
- the test beds and lab registration (packages/web/src/components/ios/**, app/ios/style.css).

**Acceptance.**
1. Each fix has a test that fails with the fix reverted and passes with it. The evidence is the
   director's revert-run log in cp0_judgment.md.
2. Full vitest and browser suites pass, apart from the documented environmental D8 cases until 0.F
   lands.
3. Commits are atomic per module (engine / adapter / web test beds).

## 0.C Source-linked dev loop (owner: H-mid)
**Requirement.**
- `next dev` resolves `@freestylejs/ani-{core,layout,react}` (and every other workspace package the web
  app imports) to `packages/*/src`, compiled by Next (`transpilePackages` plus Turbopack and webpack
  aliases), with `__ANI_DEV__` defaulting to true from source (core/src/env.ts).
- `next build` / `next start` keep consuming built `dist`, and stale dist is made impossible: the web
  build depends on the package builds (turbo `^build`), or a freshness guard fails the build.
- Published package manifests are untouched.
- CONTRIBUTING.md documents the loop.

**Acceptance.**
1. With a dev server on a helper-owned port (e.g. 3312), editing `packages/layout/src/scope.ts` (a
   harmless string) is reflected in the served page without a restart or rebuild. The measured reload
   time is recorded, advisory under load.
2. `next build` fails (or rebuilds first) when a package src file is newer than its dist.
3. `pnpm ts:typecheck` passes.
4. No published `exports`/`main` field points at `src`.

## 0.D Coded warning channel (owner: H-high)
**Requirement.**
- Every raw `console.warn/error` in package `src` outside `packages/core/src/dev.ts` reports through the
  coded dev channel (`devWarn(code, message, key)`): scope.ts:1391, 3245, 3276; view_transition.ts:39;
  layout_group.tsx:188; presence.tsx:241; context.ts:319, plus any others found.
- New codes join `AniDevWarningCode` (packages/core/src/error.ts) with a `docsFor` anchor, and `errors.mdx`
  gets one heading per code (cause, consequence, remedy).
- Dedup is per (code, key element), not per scope. The production behaviour stays a no-op.

**Acceptance.**
1. A node test fails on any `console.warn|console.error` in `packages/*/src/**` (excluding
   `__tests__`, and excluding `core/src/dev.ts`).
2. A node test fails when an `AniDevWarningCode` member has no `errors.mdx` heading, or a heading has no
   code.
3. Existing tests that assert warning text are updated to the coded form; no test is weakened.
4. vitest is green for packages/core, packages/layout and packages/react.

## 0.E Bed smoke gate + false-positive corpus (owner: H-high)
**Requirement.**
- A browser-harness module renders every `IOS_EXAMPLES` id **with the app CSS** (packages/web/src/app/ios/style.css
  plus the components' CSS).
- Per example, it asserts:
  - a non-empty render (visible descendants with a non-zero rect and opacity > 0);
  - zero console warn/error/pageerror;
  - one scripted interaction probe with a geometry or state assertion, on a manual clock where the
    example accepts `clock`.
- A table check fails when an id has no probe.
- A false-positive corpus module adds one real-browser row per fixed false positive (L4, L5, L7, L8) and
  one for S3 (a custom property feeding a paint-only declaration). The S3 row is a documented known
  failure owned by task 1.C.
- Beds currently failing because of S2/S3 (Notifications, Mail, Swipe) are documented known failures
  owned by 1.B/1.C, with the exact warning.

**Acceptance.**
1. The gate passes for every non-known-failure example in Chromium and WebKit.
2. Mutation evidence: re-introducing the Mail root-cascade bug (`.ani-ios.ani-ios-mail` →
   `.ani-ios-mail`) makes the gate fail. The command and output are in the helper's report.
3. Runtime is reported.

## 0.F Timing policy (owner: H-mid)
**Requirement.**
- vitest gets a global `testTimeout` of 60 s that serves only as a hang detector.
- Property tests read `ANI_PROPERTY_RUNS` (default 100; CI PR and main 100; nightly 500 — amended from 50/25/500 by
  decision P-RUNS, 2026-11-14, CP0 J-006), print their seed, and
  carry no per-test wall-clock timeout.
- D8 browser cases (ios_quality:ExposureControlledRelease, react_layout:J27, react_layout_r18:E5) are
  made independent of wall-clock spacing, or moved to the labelled proxy tier with the same assertion
  and an explicit label.
- No retries.

**Acceptance.**
1. The D8 cases pass 5/5 consecutive runs in Chromium and WebKit on this loaded machine, or are relocated
   to the proxy tier with a label and a written rationale.
2. `ANI_PROPERTY_RUNS=5` and `=100` both work, and the seed is printed.
3. No `it(..., <number>)` wall-clock timeout remains on a compute-bound property test.

---
## Checkpoint CP0 — gate
**Inventory:** 0.A, 0.B, 0.C, 0.D, 0.E, 0.F.

**Gates:**
- (1) every task's acceptance is met with inspectable evidence;
- (2) `npx vitest run` is green;
- (3) the browser suites are green in Chromium and WebKit except documented known failures, each owned
  by a P1 task;
- (4) `pnpm ts:typecheck` and biome are clean on changed files;
- (5) cp0_judgment.md is written;
- (6) the commits are atomic and the tree is clean apart from the next phase's work.

## Implementation gap register (Doc is authority; code follows in the named task)
| Gap | Authority | Owning task |
|---|---|---|
| **The register of record is `02_doc_drift.md` §9** (one copy; CP0 J-002). The rows below are mirrored for reading; §9 wins on any difference. | | |
