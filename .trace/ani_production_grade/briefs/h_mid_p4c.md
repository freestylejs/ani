# Brief H-mid · P4 task 4.C Production qualification proxies and the device BLOCK record

Read again: briefs/00_common.md → strategy/final.md Phase 4 → strategy/perf.md W6/W7 → p4_plan.md (phase goal,
boundary, §4.C acceptance = definition of done) → 01_decisions.md (O8 device BLOCK, G4 evidence tiers, Q-F) →
NATIVE_QUALITY.md → the `qualification:*` cases (tests/browser/cases) and your own 3.D packed-consumer mode.

Worktree `../ani-wt/p4c`, branch `feat/ani-pg-p4c` from `feat/ani-pg-p3c` c780bcf (3.C + 3.D). Dists built. P4
formally opens at the CP3 freeze; this starts early under the pipelining protocol, rollback point = the CP3 commit.

## Why
Native-grade claims must sit on their proper evidence tier: production proxies where a proxy is evidence, and an
explicit BLOCK where only a device can decide (O8). A claim without evidence is a drift finding.

## Scope
- React production proxies: ≥ 30 samples per metric on the five beds (`qualification:*` extended), Chromium and
  WebKit, production build, run through the 3.D packed artifact; p50/p95 and the tier label; reproducible from one
  command.
- Simulated 120 Hz through the runner's frame-rate emulation, labelled "simulated" in every report.
- Latency metrics: event → first DOM write, release → first moving frame. If this needs a new diagnostics field in
  the layout engine (`packages/layout/src`), stop and propose it to the director first (public API = spec + docs +
  changeset); a harness-side measurement needs no engine change and is preferred.
- `NATIVE_QUALITY.md`: a device-qualification table (iPhone ProMotion, 60 Hz iPhone, 240 fps camera), every row BLOCK
  naming the missing instrument; linked from the README "Native quality" claims. No row may read PASS.
Blocked: layout's measured-geometry contract and read counts (Tier 0 must stay green unchanged), `packages/gesture`
(H-high's 4.A later), port 3311, git. Wall-clock numbers are proxies (G4), labelled as such.

## Report
Per 00_common: files, acceptance evidence (command + summary line), the proxy report path, open risks. Logs under
`.trace/ani_production_grade/p4c_*.log`.
