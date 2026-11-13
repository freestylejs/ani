# CP0 self-judgment (director; judging-checkpoint-completion model)

- **Target:** checkpoint CP0 (p0_plan.md), inventory 0.A–0.F.
- **Frozen at:** branch `feat/ani-production-grade`, commits `92eb0a4..830900a` (the 0.B commits `92eb0a4..a7427c9`;
  CP0 `f925917..830900a`). The program records under `.trace/` are committed after this file.
- **Stance:** a helper's PASS is evidence, not truth. Every row below cites an inspectable artifact (commit,
  file, log or command). Rows that deviate from the plan say so.

## Verdict (self): PASS with stated deviations (D-1…D-6). Known failures are each owned by a later task.

## Judgment matrix
| Task | Requirement | Evidence inspected | Re-check by the director | Result |
|---|---|---|---|---|
| 0.A-1 | every drift row carries a resolution | `02_doc_drift.md` §4: 57 rows D01–D57, each with a Resolution cell (Code / Doc / Test / Decision → task) | rows grepped: every `\| D..` row ends in a resolution plus its owning task | PASS |
| 0.A-2 | gap register with owning tasks | `02_doc_drift.md` §9 "Implementation gap register" (the p0_plan copy points there, D-1) | read in full; `useLayoutTrigger` re-owned to 1.C by ruling, dated | PASS |
| 0.A-3 | no sentence contradicts 01_decisions | ARCH §4.5 time origin = D7 (`startDelta`, one-frame clamp, 120 ms block kept); D3′ completion table; Q-B, Q-E, Q-F, Q-G wording | §4.5 read against D7 and the P1.A implementation; the D3 → D3′ correction verified in §5.10 | PASS |
| 0.A-4 | no legacy path described as current | H-high's re-grep found no "gesture layer", `.trace/`, "earned", "13.5 kB", "re-creates", "once per group" or "0.2.x" outside the historical ITERATIONS note | `git show f925917 e0d1840 1f73bbe --stat` plus spot reads | PASS |
| 0.B-1 | each fix fails when reverted | `cp0_revert_runs.log`: L1, L2, L3, focus warning, L4, L5, L6, L7, L8 each `reverted: exit 1` / `with fix: exit 0` | log read; e.g. L6 `expected '<div style="opacity:0;blur:8px">' to contain 'filter:blur(8px)'` | PASS |
| 0.B-2 | suites green apart from D8 | before 0.F: vitest 2064/2065, Chromium 248/249, WebKit 244/247 (D8 only); after CP0, see Gates | — | PASS |
| 0.B-3 | atomic commits per module | 92eb0a4 (engine), 24d5e30 (focus), df53338 / 8d28303 / 98ba56d (adapter), a7427c9 (beds) | `git log --stat` | PASS |
| 0.C-1 | src edit reflected without a restart | H-mid: Turbopack HMR delivered in 1.07/2.14/1.15 s, webpack 2.43 s on port 3312; the chunk served is `packages_layout_src_*` | advisory timing under load ~75 (G4) | PASS (proxy) |
| 0.C-2 | stale dist fails the build | `scripts/assert_fresh_dist.mjs` via web `prebuild`: exit 1 "Stale dist: packages/layout …"; `scripts/source_link.test.mjs` 5/5, including stale, fresh, missing and tsup.config cases | test file read | PASS |
| 0.C-3 | typecheck | per-package `tsc --noEmit` for core, layout, react, web (`--skipLibCheck`) and tests/browser: all clean on the CP0 tree | run by the director at 830900a | PASS (D-2) |
| 0.C-4 | no manifest points at src | source_link test asserts it for every package; `package.json` exports untouched | `git show 96ef016 --stat` | PASS |
| 0.D-1 | test fails on raw console in src | `packages/core/src/__tests__/dev_warning_channel.test.ts`; failing first against HEAD with exactly seven sites (scope.ts ×3, view_transition, context, layout_group, presence) | file read | PASS |
| 0.D-2 | code ↔ errors.mdx heading both ways | same test, two-way catalog checks; failing first with 2 headings vs 20 codes | — | PASS |
| 0.D-3 | warning-text tests updated, none weakened | regressions.ts stale string in coded form; waapi W4 asserts the per-element `[ANI_DEV_LAYOUT_UNSUPPORTED]` | `git show 6930115 -- tests/` | PASS |
| 0.D-4 | vitest core/layout/react green | full vitest (Gates) | — | PASS |
| 0.E-1 | gate passes for every non-known-failure bed, C+W | `ios_beds:*` 13/13 and `fp_corpus:*` 5/5 in Chromium and WebKit; known failures asserted with exact text and count (S2 → 1.B: notifications ×10, mail ×8, swipe, slider, exposure, maps; S3 → 1.C: mail ×1, fp S3 ×1) | full-suite runs (Gates) include both modules | PASS |
| 0.E-2 | Mail cascade mutation fails the gate | `FAIL ios_beds:Mail … [data-ios-mail] draws nothing (clipped … h:0)`; file restored, shasum `37d724fa…` identical, `git diff` empty | report read; the file is unchanged in the 0.E commit | PASS |
| 0.E-3 | runtime reported | Chromium 19.9 s + 4.4 s; WebKit 17.7 s + 6.1 s | — | PASS |
| 0.F-1 | D8 cases 5/5 in C+W | 10/10 runs ("4 passed") at load ~70; under CPU stress ExposureControlledRelease 24/24 after the `reactIdle` barrier; J27/E5 reproduction FAIL before, PASS after | full-suite runs (Gates) | PASS |
| 0.F-2 | `ANI_PROPERTY_RUNS` 5 and 100 work; seeds printed | N = 5/25/50/100 pass; line `[property] engine_agreement: seeds 0xa44001 + 0..N, cases 100` | — | PASS (D-3) |
| 0.F-3 | no per-test wall-clock timeout on property tests | grep of `}, <number>)` / `timeout:` in property/ → none; the react per-test 60 s timeouts removed too | — | PASS |

## Gates
| Gate | Evidence | Result |
|---|---|---|
| (2) vitest | `cp0_vitest.log`: 2072/2073 at 1372b8f-era tree. The 1 failure, `dynamic_island` "4:55 vs 4:59", was a wall-clock read in a deterministic tier. It was fixed in 830900a by pinning `Date.now` (assertion unchanged; the bed reading the injected clock is 1.F); 14/14 alone. Final full run at 830900a: `cp0_vitest_final.log` **173 files, 2073/2073 passed**, property tiers at `ANI_PROPERTY_RUNS=100` (seed lines printed) | PASS |
| (3) browsers | main tree = 830900a. `cp0_chromium.log`: **267 passed, 0 failed, 0 known failures, 0 skipped** (174.5 s). `cp0_webkit.log`: **265 passed, 0 failed, 0 known failures, 2 skipped** (212.6 s); the 2 skips are `core:C1` and `core:C2` (CDP: Chromium only, by design). The S2/S3 known failures are asserted inside `ios_beds:*`/`fp_corpus:*` with exact text and count, so they count as passes of the known-failure assertion | PASS |
| (4) typecheck / biome | tsc clean for every package and tests/browser. Biome on all changed files: 0 errors, 2 pre-existing warnings (scope.ts `useDefaultSwitchClause`, react_layout.ts `noConsole`) | PASS (D-4) |
| (5) this file | — | PASS |
| (6) atomic commits, clean tree | 12 CP0 commits by concern. The tree is clean except the generated `packages/web/next-env.d.ts` (dev-server artifact, deliberately unstaged) | PASS |

## Deviations (stated, not hidden)
- **D-1** The 0.A gap register lives in `02_doc_drift.md` §9, not in p0_plan.md's placeholder table.
- **D-2** `pnpm ts:typecheck` (turbo: rebuilds every dist) was replaced by per-package `tsc --noEmit` on the same
  sources, so the dev environment is not disturbed. Same compiler, same configs.
- **D-3** Property-run policy is stronger than planned: default and PR 100 (plan: 50/25), nightly 500. No gate is
  weaker than before the policy.
- **D-4** Two biome warnings predate the program and are outside the changed hunks.
- **D-5** 0.A was executed by H-high under director decisions (owner listed: director).
- **D-6** The nightly 500-run property job is red on three seeds (10764540, 10764547, 10771612). They share one real
  core defect (start-time tie order and plan time versus fold time). It is owned by P2 task 2.F; regression tests are
  parked in `p2_inbox/`. Seed 10771392 was an oracle defect, fixed in 17fb3a1.

## Known failures carried forward (each owned)
- S2 (StrictMode disposed follower) in 6 beds → 1.B.
- S3 (custom property → paint-only) in Mail and the fp S3 row → 1.C.
- Nightly seeds → 2.F.
- `ios_dynamic_island` reads `Date.now` → 1.F.
