# Brief H-high · P3 tasks 3.A-FF, 3.E curve, 3.B

Read again: briefs/00_common.md → strategy/final.md Phase 3 → strategy/perf.md (W2 Tier 0/Tier 1, W3) →
p3_plan.md §3.A (incl. 3.A-FF), §3.B, §3.E (acceptance = definition of done) → p3a_report.md (the Tier-0 module
you extend, `tests/browser/cases/tier0.ts`) → 01_decisions.md (Q-F, J-002, O6, G4) → ARCHITECTURE §7.2, §9.1, §11.4.

Worktree `../ani-wt/p3b`, branch `feat/ani-pg-p3b` from `feat/ani-pg-p3` c5d357d (it carries p2f 8b69c5d + p3e:
3.A Tier-0 and the 3.E engine fields `stats.lastMovers`, `metrics.movers`/`maxNodes`, `ANI_DEV_LAYOUT_MOVER_HEADROOM`).
Dists are built. Edits and test runs there need `dangerouslyDisableSandbox`.

## Why
Tier 0 proves work counts; it cannot see a slower frame. A core library for worldwide use needs (a) the one
Firefox geometry contract it states (§11.4 S2) to block nightly, (b) a published scale envelope so users know the
300 → 301 cliff and the participant cap before they hit them, and (c) a relative A/B gate that catches a real
slowdown in CI without wall-clock absolutes (G4: load is evidence, not failure).

## Order and boundary
1. **3.A-FF** — nightly Firefox job running the §11.4 S2 rows (L-MEAS-14 + classic-scrollbar variant), failing
   the nightly on them; every other Firefox result reported, not gating. Files: the nightly workflow,
   tests/browser runner/README as needed. Evidence: a local Firefox run of the S2 rows (if Playwright Firefox is
   installed; if not, say so — do not install browsers without reporting) and the workflow diff.
2. **3.E curve** — bench scale curve per §3.E (viewport 2560×1440, 24–40 px tiles, N = 100/300/301/600/1000/
   2000/2001 per engine: frame p95, commit cost, cap status), bench README + JSON; the cliff and the cap as rows
   with their diagnostics; a test that the default `maxNodes` stays within the throttled budget. Wall-clock
   numbers are labelled advisory (load 60–480). Do not change engine code; if the curve shows an engine defect,
   report it with the row.
3. **3.B** — Tier-1 relative A/B gate exactly as §3.B: interleaved merge-base/head, five fresh processes + one
   discarded warm-up, ≥ 200 frames, per-process median, median of paired ratios, fail iff ratio > 1.15 and
   bootstrap 95 % lower bound > 1.05; Chromium decides (CDP thread time), WebKit reported; the listed scenarios
   incl. the React scene through `bundleForBrowser`; calibration CV > 10 % → advisory, retried ≤ 3. Decision rule
   unit-tested with `node --test`; a synthetic 1.3× slowdown in head fails; an unchanged head passes (run as many
   consecutive CI-shaped runs as the machine allows and report the count honestly). CI job in the PR workflow.

Blocked: engine/public API changes, `maxNodes` default changes, anything under packages/react/src or
packages/layout/src (H-mid owns the dist/export work in p3c), port 3311, git. Changesets only if a published
package changes (it should not).

## Report
Per 00_common, one report per task as each finishes (send it, then continue to the next task): files, acceptance
evidence (command + summary line), mutants (3.A-FF: a broken S2 row fails the nightly step; 3.B: the 1.3×
injection), logs under `.trace/ani_production_grade/p3b_*.log`, open risks.
