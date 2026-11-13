# 03 — Progress ledger (crash-safe; update after every task/checkpoint)

## Current state
- Branch: feat/ani-production-grade @ 830900a (CP0 code complete; `.trace/` committed as the CP0 record)
- Phase: CP0 frozen, self-judged PASS (cp0_judgment.md); tribunal pending → cp0_trial_result.md. P1 running.
- Integrated P1 line: ../ani-wt/p1a (feat/ani-pg-p1a from 830900a): P1.A core/layout/browser + 1.E cherry-picked.
- Integrated P1 line p1a @ cc2b2cf: P1.A + 1.E + bench + 1.G + 1.D + 1.B/1.C merges + J-001 docs (0bde766) +
  1.H (9cdf1ed) + p1r merge (J-003 563c079, J-004 83acd63).
- Running helpers: H-high (ad3ed4415d65f3689) P2 2.A design note (read-only) → p2a_design.md;
  H-mid (a439355a93635db78) CP1 drift re-check (read-only) → cp1_drift_recheck.md.
- Running: full browser suites on p1a (bg bvl4502y1; started before the p1f merge: early signal only).
- Running tribunals: none. CP0 trial: **FAIL** (cp0_trial_result.md: J-001–J-008), folded into P1 (p1_plan "CP0 folds").
- Evidence worktree: ../ani-wt/evidence @ a7427c9 (removable).

## Log
- 2026-11-14 program opened; strategy docs copied into strategy/; 00_common, 00_plan, 01_decisions written.
- Chief Justice verified: `codex exec -m gpt-6.1-sol -c model_reasoning_effort="xhigh" … < /dev/null` (stdin must be closed).

- 0.B commits: 92eb0a4 (L1–L3 engine), 24d5e30 (focus warning + test), df53338 (L4/L5/L7 trigger FPs),
  8d28303 (L8 capture order), 98ba56d (L6 presence resolver), a7427c9 (web test beds).
- 02_doc_drift.md delivered (57 rows, Q-A…Q-G); decisions Q-A…Q-H recorded in 01_decisions.md.
- P1.A design note: core Clock gets public `now()` and `deltaSince(origin)` (lag-smoothed, scaled, same rule as
  joinedAt); layout tracks store an origin: from-rest = clock.now() at flush, continuing/release-of-painted =
  last painted frame (equivalent to today's started=true), release-unpainted = now() at release.
  Existing frame-index test helpers (D07) assume first dt=0 → rewrite in 1.A.

- 0.A + 0.D delivered by H-high (report in conversation): docs revised per R1–R8/D3′/D7, GATE_AMENDMENT deleted,
  CHANGELOGs restored to 56828f4 + 3 changesets (minor), 18 dev codes, devWarn/devKey internal exports,
  dev_warning_channel.test.ts (failing-first: 7 console sites). Rulings: G2 wording per D7; bump minor OK.
- Director fixed 0.B tsc error: react layout.test.tsx usePresence missing `exit` (tsc clean, 32/32).
- D7 (2026-11-14): first update of a pending origin = clock.startDelta(origin) = min(time since origin,
  one ordinary frame) (lag/scale/maxDelta like dt); running time (origin null) = dt. Keeps the 120 ms block rule.
  Core joiners unchanged (no dilation). Recorded in 01_decisions.md.
- P1.A (worktree): clock.now()/startDelta + 7 tests (48/48); scope.ts TimeOrigin replaces every `started` flag
  (drive, fade, ghost, hold size/release, retake) + hold.painted; oracle time_origin.test.ts 6 scenarios ×
  5 schedules failing-first (p1a_oracle_failing_first.log) → green; layout unit 542/542 after rewriting
  4 frame-index assertions (drive D2, flush_view nested()/H17-02, transaction OPS-01) from the rule.
  Worktree node_modules for layout/react re-linked to worktree core; core dist built in worktree.

- H-mid delivered 0.C/0.F (+ follow-ups: property runs default/PR 100, nightly 500; redundant timeouts removed)
  and 1.E in ../ani-wt/p1e (branch feat/ani-pg-p1e, uncommitted: physics.springConstants + 30 tests, failing-first
  log in scratchpad/h_mid/p1e_failing_first.log, web callers migrated, changeset core-spring-constants minor).
- H-mid seed diagnosis: 10764540 = real core tie-order defect (plan sort by raw float start; loop/sequence
  time noise) → **P2 task 2.F "one instant"** (director): tie tolerance END_TOLERANCE + one shared
  iteration-start formula for plan builder, plan_runtime fold, keyframe compiler; regression tests parked in
  p2_inbox/. 10771392 = oracle defect (vertical bezier end tangent) → fixed in P0 residuals (H-mid).
- H-high delivered 0.E: tests/browser/cases/ios_beds.ts (12 beds + Table) and fp_corpus.ts (L4/L5/L7/L8 + S3),
  CSS text loader in run.ts/bundle.ts; known failures asserted exactly (S2 → 1.B: notifications, mail, swipe,
  slider, exposure, maps; S3 → 1.C: mail, fp S3). Mail cascade mutation fails the gate. C 13/13+5/5, W 13/13+5/5.
- Reassignments (2026-11-14): 1.C → H-high (design note first: p1c_design.md), 1.B → H-mid after CP0.
- P1.A (worktree, uncommitted): browser D07 rewrite done — helpers (layout_kit/frames/layout/react_layout
  frames → (k+1)·DT; layout_meas restAt/movingAt → frameAt; layout.ts `since` deleted; END_FRAME), per-case
  derivations (13→12 pre-event frames for 0.192 s scenes; 0.2 s scenes = 16 + 184 ms; first release frame =
  track at DT), M7 inverted (first update at dt = 0 regardless of origin must fail L-DRIVE-1), WAAPI start
  at min(time since flush origin, 1/60 s) + new case waapi:W_ORIGIN, follower Q-A test.
  Chromium full suite on P1: 248/249 (the 1 = ExposureControlledRelease, fixed by 0.F in main).
  Pending in P1.A: X-ENGINE gate (needs 1.E), docs §10 + §4.5 "presented moving at take" clause (after rebase),
  bench oracle G2.

- CP0 gates at 830900a: vitest 2073/2073 (cp0_vitest_final.log); Chromium 267/267; WebKit 265 + 2 skips
  (core:C1/C2, CDP Chromium-only); tsc clean; biome 2 pre-existing warnings. Self-verdict PASS with D-1…D-6.
- D8 recorded (WAAPI start rule). F-X1 found while writing X-ENGINE → new task 1.G (follower release time
  origin, X-ENGINE gate moved there); D9 to be recorded in 1.G. 2.F recorded as an open design item.

- Bench R1 rewrite (H-mid) accepted: 881c1ab on p1 → 57d75e7 on p1a (G2 release row + dt = 0 stall negative
  control; node --test 169/169; Chromium/WebKit five-scene runs pass, s-island after the islandPlan offset fix).
  ARCH §4.5 painted-hold clause + §10 WAAPI start rule: 80327f8 on p1a. Tie-order inbox: seeds 10764547 and
  10771612 rows added (5 fail, 2 pass by design).

- 1.G done on p1a (director): D9 recorded; 99d103e feat(core) follower time origin (timeline playFrom, TimedClock
  guard; follow.test D9 rows 4 failing-first → p1g_follower_failing_first.log, 16/16 after; core+react 1247/1247,
  web 76/76); 2a67424 layout changeset; d199f0a X-ENGINE gate (4 rows failed before, 3.6–14.5 px →
  p1g_xengine_failing_first.log; Chromium + WebKit PASS, worst 0.083 px). ARCH §11.2 X-ENGINE row.

- 1.D done (49c8c1c): DriveOutcome resolve-once; per-outcome tests D5 (10 failing first → p1d_failing_first.log);
  cancelled-landing retarget defect found and fixed (old engine: the hold never finished); Maps bed on the promise
  (e916634). 1.B/1.C reviewed, committed in their worktrees and merged (clock `disposed` removed by director).

- 1.H done (9cdf1ed): unifyInstants in plan_builder; INSTANT_TOLERANCE (END_TOLERANCE/4, below the keyframe
  left-limit offset) in the runtime cursor and fold; fold caps i at count − 1 (found by the 500 tier: end of a
  finite loop). Seeds into core (8 rows; 5 failed first → p1h_failing_first.log). 500-run tier 43/43
  (p1h_property_500.log); default vitest 2164/2164.
- CP0 folds: J-001 docs 80327f8 + 0bde766; J-002/J-006 records; J-003/J-004 (H-mid); J-005 = 1.H; J-007 D8 runs
  10/10 (cp0_fix_J007_d8.log); J-007 Mail (H-high pending); J-008 at CP1 (real script in main tree).

- 1.F done (H-high, p1f → 9c343e4): island bed on its clock (4985f45; failing first under a skewed wall clock),
  W_ORIGIN test-side flake fixed (1bc5414; Chromium 8/20 → 20/20), J-007 Mail log. §10 t0 wording 82605d8.
- p2_plan.md written (2.A–2.E, CP2 gate).

## Next actions
1. On H-high's report: review, commit in p1f, merge into p1a.
2. CP1: merge p1a into feat/ani-production-grade (main tree); restart nothing on 3311 unless needed; run
   `pnpm ts:typecheck` (J-008), full vitest, 500-run property tier, both browser suites, bench self-tests,
   changed-file biome; write cp1_judgment.md (with the CP0 fix proof report); commit records; tribunal.
