# P3 — Production hardening (Phase Based Plans; written 2026-11-14 during P2, opens at the CP2 freeze)

**Phase goal.** A performance, allocation, size or packaging regression cannot merge silently, and the
published artifact is tested as published. Every gate is load-independent where it hard-fails (counts, bytes,
sizes, imports) and relative where it times (paired A/B); each gate is proven by a mutation that it fails on.

**Boundary.** Allowed: `bench/**`, `tests/browser/**`, `tests/release/**`, `scripts/**`, `.github/workflows/**`
(new jobs and their steps only), `packages/*/package.json` (exports/conditions for 3.C only), package build
configs (`tsup.config.*`), `packages/layout/src/**` and `packages/react/src/layout/**` for 3.C (dev text folding),
3.E (cap observability) and 3.F (allocation fixes, only when measured), docs for those surfaces, `.trace/**`.
Blocked: public API changes beyond 3.E's planned fields (`stats.lastMovers`, diagnostics `metrics.movers`/
`maxNodes`, `ANI_DEV_LAYOUT_MOVER_HEADROOM`, all already specified in ARCHITECTURE as planned), any behaviour
change outside 3.E/3.F, wall-clock hard gates (G4), a geometry cache (NATIVE_QUALITY).
**Non-goals.** Device qualification (P4, O8 BLOCK); changing `maxNodes`'s default without the 3.E evidence
(O6: it is a budget); a per-node priority cap (W3 option b, not requested).
**Rollback point.** The CP2 commit. **Owner decisions in force:** O4 (ratchet size budgets; `dist/dev` for
layout and react), O6, Q-F (Firefox advisory except the nightly S2 rows), G4, P-RUNS. REL-1 stays open (5.C).

## 3.A Tier-0 deterministic gates (owner: H-high) — perf W2 Tier 0, W1
**Requirement.** One browser module run in the production build on every PR (`--build production`, the same
source-define proxy as `qualification:*`), Chromium and WebKit:
- work counters from `group.stats`: a commit reads ≤ 2N rects + 2N offset pairs + the exact computed-style
  count; a steady frame reads 0; writes per frame ≤ the changed declarations (the G9 floor audit), at N = 30 and
  300; a React commit's CDP `LayoutCount` and `RecalcStyleCount` ≤ 2 each (Chromium);
- the dt-invariance oracle rows already in jsdom (`time_origin.test.ts`) stay in the default tier (no copy).
**3.A-FF.** A nightly Firefox job runs the §11.4 S2 rows (L-MEAS-14 and its classic-scrollbar variant) and
fails the nightly on them (Q-F); every other Firefox result is reported, not gating.
**Acceptance.** Each counter gate fails on an injected extra read/write (a mutant per gate, recorded); the job is
in `.github/workflows/test.yml` (PR) and the Firefox job in the nightly workflow; README of tests/browser lists
the tiers.

## 3.B Tier-1 relative A/B gate (owner: H-high after 3.A) — perf W2 Tier 1
**Requirement.** CI builds merge-base and head, runs both interleaved (A, B, A, B …) in one job, five fresh
processes plus one discarded warm-up, ≥ 200 frames each, on the existing bench/layout certification shape.
Statistic: per-process median, median of paired ratios; fail only when the ratio > 1.15 **and** the bootstrap
95 % lower bound > 1.05. Chromium decides (CDP thread time, `tdur`), WebKit is reported. Scenarios: reverse,
remove-first, insert, reorder; visible N 30/100/300; ten held drags; presence mount/unmount of 100; one React
scene through `bundleForBrowser` (shipped adapter path). A run whose calibration CV > 10 % is advisory and retried
up to three times (load is evidence, not failure).
**Acceptance.** A synthetic 1.3× slowdown injected in head fails the gate; an unchanged head passes five
consecutive CI-shaped runs; the decision rule is unit-tested (`node --test`).

## 3.C `dist/dev` for layout and react, sentinels, size ratchet (owner: H-mid) — R6, perf W4, O4
**Requirement.**
- layout and react ship a development/production export pair exactly like core (`development` condition →
  `dist/dev`, production folds `__ANI_DEV__`), so production bundles carry no dev text; dev messages stay
  byte-identical in development.
- A sentinel test greps every production bundle for registered dev-only strings (e.g. the remedy texts of
  `ANI_DEV_*`) and fails if one survives.
- Real-consumer size budgets for five entries (core raf-minimal, ani-layout, ani-react/layout, one adapter,
  everything): esbuild minify with the production condition, gzip and brotli reported; budget = measured + 3 %,
  ratchet-only (a budget may rise only with an owner-approved changeset line).
**Acceptance.** Production bundle sizes before/after recorded (expected win reported, not promised); the
sentinel test fails when a guard is removed (mutant); the size gate fails on a +4 % injected payload; existing
`tests/browser/bundle.test.ts` and `qualification:*` stay green.

## 3.D Packed-artifact gate (owner: H-mid after 3.C) — devcycle W2
**Requirement.** `pnpm pack` per package → a temp consumer installs the tarballs and `import`s and `require`s
every `exports` entry, SSR-renders a React layout scope, bundles it with esbuild in production; `publint` and
`@arethetypeswrong/cli` pass; the `qualification:*` production proxies run against the packed bundle (not
`src`), Chromium. Node matrix: 24 and the oldest supported engine in `engines`.
**Acceptance.** A broken `exports` entry (mutant) fails it; the job runs in CI; the release contract test links
to it.

## 3.E Scale envelope and cap observability (owner: director for the engine, done early as 2b8562b on `feat/ani-pg-p3e`; the bench curve goes with 3.B to its owner) — R5, perf W3, O6
**Requirement.** Bench scale curve with visible = N (viewport 2560×1440, 24–40 px tiles): N = 100/300/301/600/
1000/2000/2001 per engine, frame p95, commit cost, cap status. Implement the planned observability exactly as
ARCHITECTURE specifies (§7.2 `stats.lastMovers`, diagnostics `metrics.movers`/`maxNodes`, §7.5
`ANI_DEV_LAYOUT_MOVER_HEADROOM` at ≥ 80 %, §9.1 row), remove the "planned (task 3.E)" markers, document
scope partitioning as the scale lever, and gate the N = 2000 commit's read count (4N) in 3.A.
**Acceptance.** The curve published (bench README + JSON); the cliff (300 → 301: whole-flush snap) and the
participant cap are rows with their diagnostics; a test that the default `maxNodes` stays within the throttled
budget; docs and README restore the three fields as shipped; changeset.

## 3.F Allocation: measure, then fix (owner: director; measurement may go to H-high) — perf W5
**Requirement.** Chromium CDP GC trace over a 300-mover two-second run: scavenges/s, ms/scavenge, bytes
allocated per frame (load-independent → a Tier-0 ratchet budget in 3.A); a Chromium soak (1 000–5 000 mount/
unmount/reorder cycles) asserting heap and DOM counters return to baseline and detached DOM = 0 after
`dispose()` and after the last participant leaves, which confirms or refutes the `lastTree`/`lastSupport`
retention hypothesis. Fixes in yield order (`queuePose` compare-before-format, scratch hoists, solve pooling,
`descendantsOf` index) **only if** the measurement exceeds scavenge > 0.3 ms or > 1 scavenge per frame at 300
movers, each with before/after numbers.
**Acceptance.** Measurement report; soak green (or the retention defect fixed with a failing-first soak); any fix
shows its measured win and keeps every suite green.

## Checkpoint CP3 — gate
**Inventory:** 3.A–3.F, 3.A-FF, plus any CP2 tribunal folds.
**Gates:** every new gate fails on its recorded mutation; the packed consumer imports/SSR; vitest, property
tier, sequence PR budget, both browser suites, production proxies; `pnpm ts:typecheck`; changed-file biome;
docs (§7.2, §7.5, §9.1, §11, bench and tests READMEs) match; cp3_judgment.md; atomic commits.
