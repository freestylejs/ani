# 03 — Progress ledger (crash-safe; update after every task/checkpoint)

## Current state
- Branch: feat/ani-production-grade @ 76122e3 (FINAL r3: merge of feat/ani-pg-p5 @ 72466e9) + the FINAL r3
  records commit. Earlier: FINAL r2 eb66737 + records 8ebbbd6 (TRIBUNAL FAIL, final_trial_result_r2.md). Earlier: FINAL 136a551 + records 7bbf007 (TRIBUNAL FAIL, final_trial_result.md).
- Phase: **PROGRAM COMPLETE. FINAL r3 accepted: TRIBUNAL PASS (final_trial_result_r3.md).** FINAL r3 frozen, self-judged PASS with CP3-J-003 waived by the owner (REL-FF) (final_judgment.md, final_fold_proof.md);
  CHIEF JUSTICE re-judgment → final_trial_result_r3.md.
- Open by design: O8 device qualification (BLOCK) and REL-1 versions (owner). CP3-J-003 Firefox is waived by the
  owner (REL-FF, 2026-11-16).
- Nothing pushed or published (G3).
- Helpers: H-high (ad3ed4415d65f3689) and H-mid (a439355a93635db78), both idle.
- Tribunal venue: worktree ../ani-wt/cp3, detached at the records commit, with its dists rebuilt.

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

- CP1 frozen at 561e2ba (merge 7ef3e34 of p1a; records ab673c2). Pre-freeze findings fixed on p1a: f1d807e (showcase
  drag released between a render's capture and flush), ad60561 (OwnerAbortedRender awaits the 1.B microtask),
  fa334de (L_DRIVE_ORDER browser row + negative control), CP1 drift D2–D9 (H-mid) 1da3304/eca5bad/bb7b4b6/818baa9.
  REL-1 recorded (owner decision, 5.C). Gates at 7ef3e34 all PASS (cp1_gate_*.log).
- **CP1 tribunal: TRIBUNAL FAIL** (cp1_trial_result.md): CP1-J-001 (S1, held-only batch lost the held history →
  false UNCAPTURED after the hold) and CP1-J-002 (S2, 1.A-3 v·dt bound certified with a spring). All CP0 folds and
  DV-1..4 accepted. Folded into P2 (p2_plan "CP1 folds"). Fixed on feat/ani-pg-cp1fix (worktree cp1fix, base
  561e2ba): c04a99a (J-001; failing-first + C/W corpus row → cp1_fix_J001.log), 3978a16 (J-002; velocity-matched
  L_DRIVE_RELEASE_STEP, exact −6.6667/−3.3333 px, zero-first-delta mutant fails → cp1_fix_J002.log).

## P2 (in flight)
- 2.A H-high (p2a, feat/ani-pg-p2a at 7ef3e34): design approved with R-A/R-B/R-C + conditions; Phase B running.
- 2.B harness H-mid (p2b, feat/ani-pg-p2b at 7ef3e34): running. 2.B machine (director, p2d): 1d9a9b4
  FlushSchedule (5 flags → one phase machine; owed capture taken before the first flush; re-created scope owes
  its capture → D10, J26 updated); unit 11/11, mutant skipping the owed capture fails 5/11; §7.3 contract.
- 2.D (director, p2d): 8dfb1c3 HeldSize + adoptPresented (−178 lines in scope.ts; full suites C 277/277,
  W 275/275); 8e1a8ba drawn_velocity.ts (originVelocity, carriesDrawnVelocity); mutants killed
  (p2d_drawn_velocity_mutants.log). I2/I8 mutant gate pending 2.A.
- 2.E done (5d0e06c, director, p2d): S4_DPR1/2/3 C+W; O7 closed (integer read kept, HOLD_OFFSET_QUANTUM).
  cp1fix merged into p2d (c5a44ab).
- 2.B harness done (H-mid): committed 3233a88 on p2b (720 orders x StrictMode x 3 scenarios, 8 W3 cases, 4 phase
  rows; green React 19.2.1 + 18.3.1 on the old context.ts; 14 context.ts mutants, M8/M15 equivalent). Merged into
  p2d (bb60556). On the machine (H-mid): 103/103 on 19.2.1 and 18.3.1; mutants S1–S17 (p2b_mutants_p2d_final.log;
  S4 equivalent); case 4b (J26 shape) fails on 7ef3e34, passes on p2d. Committed on p2d: 8b5711b (React 18.3 unit
  tier in-repo + CI step; 3 StrictMode tests fixed by the director to assert the committed identity), 4635b21
  (PR covering family 9 orders / all 120 triples; nightly 720 on 19 + 18.3; case 4b).
- 2.C done: bb0ded9 (H-mid: spec/rows.json 275 rules, findings.json 13, scripts/spec_check.ts in `pnpm check`,
  test:spec); 574126f + 7177d71 (director: 13 findings ruled 2026-11-14, F-01/06/07/08/10 resolved with rows,
  F-02→2.A, F-03/04→3.G fold, F-05/12→3.C, F-09→3.D, F-11→3.E, F-13→4.A; status+ruling enforced, 16 controls);
  7ef4fbc test:source-link in test:ci. p2d head 7ef4fbc: layout 624/624, react 150/150 (19 + 18.3), spec_check 0.
- cp2_judgment.md drafted (2.B-1/2.B-4/2.C/2.D/2.E PASS rows; CP1 fold proof report; 1.A-3 correction; DV-10).

## P3 (started early, director, feat/ani-pg-p3e, worktree p3e, base c5a44ab)
- 3.E engine half 2b8562b (lastMovers, metrics movers/maxNodes, ANI_DEV_LAYOUT_MOVER_HEADROOM, changeset).
- 3.F (uncommitted in p3e): memory_probe.ts (sampling alloc, GC trace, DOM counters, snapshot retention paths);
  module layout_alloc (ALLOC_300, ALLOC_RAF, SOAK). Fix trigger NOT met (production 0.156 scavenges/frame, 0.187 ms)
  → no throughput fix. Retention hypothesis CONFIRMED (lastSupport + capture scratch + layer memo; 40 detached after
  the last leaves / after dispose) → fixed in scope.ts (releaseDeparted/forgetDeparted/releaseScratch, §9.5 new),
  failing-first + 6 mutants killed (p3f_retention.log), report p3f_report.md, changeset layout-retention.md.
  Full suites with the final engine: C 285/285, W 280 + 5 skips. Committed: 0e6e85e (probe + layout_alloc),
  6deb2b5 (fix + §9.5 + layout_soak ENGINE/REACT; the unfixed engine fails both rows).
- 3.A done (director; moved from H-high's queue; H-high keeps 3.A-FF, 3.B, the 3.E curve): 2535981 tier0.ts
  (N30/N300/N2000 commit+steady, REACT_COMMIT, ALLOC_300 ratchet), productionOnly marker, MoverGrid, CI steps,
  README Tier 0; 9 mutants killed (p3a_mutants.log), report p3a_report.md. p3e head 2535981.
- 3.G done (director, feat/ani-pg-p3g from p2d 7ef4fbc, worktree p3g): 765ba27 time_origin.test.ts §4.5 pair
  origins (crossfade fades on a running scope, held size at take, release size continuation) + §5.7/§9.4 reduced
  re-plan row; F-03/F-04 resolved (§5.10-11 → F-05); M-G1..M-G8 killed (p3g_mutants.log; round 1 found the idle-
  scope equivalence). Layout 628/628, spec_check 270 mapped / 5 finding-only.

- 2.A engine findings → director, feat/ani-pg-p2f (worktree p2f from p2d 7ef4fbc; H-high's harness snapshot
  untracked in packages/layout/src/__tests__/sequence for replay): 59c7494 pruneFrame (F5 hang, F4 stack
  overflow), abe04cf settleOrRest §4.5 (F12), 4a4b53e take adopts geometry (F11 leak), a17de98 lastDrawn copy
  (F1, F3). F8 already fixed by CP1-J-001. Open: F7/F9 (release B must be the last PAINTED box, not the DOM's
  written-unpainted state), F6, F10 (held size/origin under same-task re-layout), F2 (reduced handoff + presence
  jump). Evidence p2f_engine_findings.log (before: 12 fail incl. 2 hangs; after: 5 fail). Layout 624/624 each commit.

- 2.A done by H-high (report 2026-11-14): committed on feat/ani-pg-p2a 4dc4205..4202a28 (harness, K5 React, browser
  layout_seq/_r18, §11.3, nightly CI); PR tier green jsdom/C/W; mutation gate L1 L2 L3 L6 L7a L7b L8 killed, L4a/L5b/L5c
  invalid substitutes, L5a equivalent but tier-unreachable (→ R-D c.bare). Merged into p2f (e62277c); fixed findings
  flipped to regression rows, F5 guards deleted, F-02 resolved (2cc1395); b5bc7a5 owner-first settle (seed 77);
  2f78c38 release from last painted origin (F7, F9). Open engine: F2, F6, F10 (director). H-high resumed on p2a
  (ff to 2cc1395): T1 4000-seed sweep triage incl. K3 classes a–e, T2 mutation gate re-run (R-B/R-D), T3 2.D-2 gate.

- 2.A engine findings closed on p2f (2026-11-14): 82141b7 heldCameraShift by origin points + adoptPresented
  (F10); 833d2bf unposedRead shared by take and the held read (current box origin); b34fa12 the held flush takes in
  a resize in place made before its capture (F6); e428d1e F6/F10 rows flipped; f7c6d61 an ended presence exit stays
  exiting until enter()/unmount (F2; §6-09 rule + jsdom unit row + seq row, both kill the reverted fix); 8b69c5d
  changeset layout-sequence-findings (patch). FINDINGS is empty; the open-findings suite is declared only while one
  is open. Layout 659/659, React 152/152, spec_check 276 rules / 270 mapped, controls 16/16.
  p2f_engine_findings.log after-section regenerated at 8b69c5d: 13/13 rows PASS (before: 12 fail incl. 2 hangs).
  Ruled out: settleOrRest for invalidateHold riders (every invalidation event snaps the subtree by its own rule;
  no scene reaches a held owner with riders under an animating ancestor).
  Browser suites at 8b69c5d: C 314/314, W 312 + 2 CDP skips (p2f_browser_*.log).

- P3 integration line feat/ani-pg-p3 (worktree p3, from p2f 8b69c5d): c5d357d merges p3e (clean; semantic joins:
  §7.5-11/§9.1-04 mapped to caps.test headroom rows, F-11 resolved, §9.5-01 → layout_soak ENGINE/REACT, React fake
  stats gain lastMovers). tsc core/layout/react/browser/web 0; vitest 194 files / 2262; spec_check 277/273.
  p3g NOT merged: its row "a release's size continuation starts in step with its release origin" encodes p2d's
  resize-in-place semantics (adopt the stale-pose rect 186.67, continue to 240); p2f takes a resize in place at rest
  at the layout size (§5.10 translate-only, model I8). → P3 item **3.G-R**: re-express that row on a reachable
  release-planned continuation, and decide whether scope.ts's release continuation branch (`!hold.size.track &&
  !near(target)`) is still reachable; delete it if dead.
- H-mid (a439355a93635db78) resumed on 3.C then 3.D in worktree p3c (feat/ani-pg-p3c from c5d357d), incl. F-05/F-12
  catalogue + sentinel, F-09 'use client' assertion.

## Next actions
1. (done) 3.A; 2.C ruled.
2. H-mid idle until the CP2 freeze (then 3.C with F-05/F-12, 3.D with F-09). CP2 tribunal prompt drafted
   (cp2_tribunal_prompt.md, placeholders {CP2_SHA} {CP2_MERGE} {P2A_LOGS}); gate scripts scratchpad/cp2_*_gates.sh.
3. On H-high's report (2.A): review the mutation gate; merge cp1fix if needed; re-express L1/L3/L8 vs p2d; 2.D I2/I8.
4. CP2: merge p2a + p2d (carries cp1fix, p2b); gates; cp2_judgment; commit records; tribunal from worktree cp2.
5. P3 after CP2 freeze: 3.A/3.B (+3.E curve, 3.A-FF) H-high, 3.C/3.D H-mid; p3e rebased onto the CP2 commit.

- 2026-11-14 (session resumed after a restart; scratchpad was cleared, provision script rebuilt):
  p2f: 31ac807 merge of p2a (H-high's c.bare/I8/triage); 730269b oracle: key restores in its task (K3 seed 178);
  03c64ae F14 fix; a822bca F18 harness fix + §5.10 'ended' row; 23c8389 F16 fix + §5.8 Nested pairs (§5.8-07);
  bfb372d §7.4 fade_nesting row. FINDINGS empty; layout+react 733/733; spec_check 277/271; 1000-seed sweep 35/35.
  Browser suites C+W on p2f running → p2f_browser_*.log.
- P3: 2d8e6e8 memory_probe fix on feat/ani-pg-p3. p3c (H-mid): 3.C committed ab3eba1 (export pair), 6d86d4d
  (catalogue, F-05/F-12 resolved), d41c85e (sentinel + size ratchet); full vitest 197/2292, node tests 22/22;
  H-mid on 3.D. p3b (H-high, new worktree from p3 c5d357d): 3.A-FF done (local Firefox BLOCK), 3.E curve done
  (bench/perf, envelope test 5/5, mutants M-E1..3), now 3.B.

- CP2 (2026-11-14): f099b5b F14 open-capture refinement (browser L_DRIVE_ORDER C+W); p2f browsers at f099b5b
  C 314/314, W 312 + 2 skips. **6d0b0ae** merges p2f into feat/ani-production-grade (tree == f099b5b); every
  cp2 gate exit 0 (vitest 195/2270, react18 14/152, property500 44, sequence 37, spec 277/271, typecheck, biome 54
  files, node tests 8/8, browsers); cp2_judgment self PASS; records 19934b4. Tribunal running from worktree cp2
  (detached 19934b4) → cp2_trial_result.md.
- P3 line feat/ani-pg-p3: 450711c CP2 merged in; 9f8ca2d p3g merged with 3.G-R (row re-expressed on the frozen-size
  route; mutants p3g_r_mutants.log; the release continuation branch is reachable and stays); a397f40 p3c merged
  (3.C, 3.D; vitest 198/2308, spec 278/277, sentinel, size within budget); 265a3a8 p3b's committed part merged
  (3.A-FF, 3.E; package.json/bundle.ts conflicts joined). Open in P3: 3.B (H-high, p3b). P4: H-mid on 4.C (p4c).
- 3.D committed on p3c: fedfbfa (engines >=18, svelte note, changeset), c780bcf (packed-artifact gate).

- 2026-11-14 (P4 + CP2 folds):
  - **4.C committed** on p4c: ecf191b (device record DQ-1..3 BLOCK + native_quality guard), ab353a2 (six-bed
    proxies, `--frame-rate`, `qualification:proxies`, nightly workflow). Six-bed proxy run exit 0 (4 combinations,
    8/8 each); `p4c_proxy_report.md/.json` refreshed.
  - **CP2-J-004 evidence**: `cp2_fix_J004.log`: L1–L3 × Chromium/WebKit all KILLED by generated `layout_seq` rows,
    restored trees 29/29, sha1 identical (fold proof updated).
  - **4.B committed** on p4b: aad51e9 (recipes A4/A5/A8/A10, 13 tests on React 19 and 18.3, drift 20/20).
  - **4.A committed** on p4a: ee2f15c (package), 76c9cc1 (React `/gesture`), 600a513 (web beds migrated, copies
    deleted), 0023d6a (browser trace replay G1–G8, GT1–GT7), 485ea1a (packed gate + size ratchet). Evidence:
    gesture+react 95 tests; full vitest 2367/2367; React 18.3 163/163; beds+gesture C 40/40, W 33/33 (+7 skips);
    packed gate 27/27; size 5/5; mutants `p4a_mutants.log` (4/4 unit, 3/4 browser: coalesced is a measured limit).
  - **CP3 fold F-COV1** (found by running coverage, which no CP gate did): `react/src/ani/**` 91.37 % < 92 % on the
    P3 line. H-mid's Activity rows found a real defect (useFollow/useAniStates unbound after a long hide with a
    render in between). Fixed: 7c9e9ac (+ test), 0c2daa1 (curve.json writer formats), changeset; cherry-picked onto
    feat/ani-pg-p3 as ed4c587, b61c544, 5ae9ea8; b526f04 sorts scope.ts imports (CP2 changed-file lint missed it).
    **Gate change for CP3:** `cp_gates.sh` must run `vitest --coverage` (floors) and biome on all of `packages`.
  - **OBS-1** (open): `seq_react.test.tsx` K5 (both tests) failed once inside a loaded combined run (84 s, load ~37);
    not reproduced in 5 runs incl. 4 concurrent. No record was kept; gate runs now set `ANI_SEQUENCE_GATE_OUT`.
  - p4d (H-mid, 4.D) = p4a + p4c merged (clean; tsc, node tests 16/16, gesture 16/16).

- 2026-11-14 (CP3 freeze, CP4 integration):
  - CP3 gates at p3 b019cc5 all exit 0 (vitest+coverage 200/2318, react18 155, property500 44, sequence 43, spec 16,
    node 56, typecheck, biome 639 files, tree); browsers dev C 317/0, W 312/0; production tier0 C 5/W 3(+2 CDP skips),
    qualification C 3/W 3. **CP3 commit a0f8b51** (merge of feat/ani-pg-p3). cp3_judgment.md filled except 3.B-4.
  - 3.B-4: H-high running 4 CI-shaped unchanged A/B runs (real `git worktree add --detach` base) on p3 →
    p3b_ab_unchanged_ci_r{3..6}.log. CHIEF JUSTICE CP3 starts when they finish (prompt cp3_tribunal_prompt.md).
  - CP4 line feat/ani-pg-cp4 (worktree cp4): 1915c07 p4b merged, 8b96132 p4d merged (biome ignore union), aeb0532
    spec mapping fix (DV-15). CP4 non-browser gates exit 0 (vitest 210/2410, react18 176, node 63 incl. gesture
    packed/publint/attw/size/sentinel). CP4 browser suites deferred until the A/B runs end (load).
  - P5 opened early: p5_plan.md; H-mid on 5.B drift analysis (read-only) in cp4.
  - CP4 folds from 5.B on feat/ani-pg-cp4: 4770989 (P5B-01 proxy gate 8 beds), 02df68a (ARCH gesture
    responsibilities, §8-03 mapped, F-13 resolved, spec controls self-contained), a465849 (P5B-02 doc sites).
  - P5 line feat/ani-pg-p5 (worktree p5, from a465849): 75ce8ad, ce6a027 (5.C removals), 84af95b..818a208 (5.B
    P5B-04..15). 5.B rulings in 01_decisions. p5c_rubric.md drafted; p5c_changesets.log (REL-1 previews).
  - Waiting: A/B r3..r6 (H-high). Then: fill 3.B-4, commit CP3 records, CP3 tribunal; CP4 browser suites + proxy
    report refresh (8-bed gate) → CP4 freeze → CP4 tribunal; 5.A full suites on p5.

- 2026-11-14 (CP3 tribunal, folds, CP4 freeze):
  - CP3 frozen as 2099786 (merge p3 incl. 29462d5 DV-18) + records 61e6800. **CP3 tribunal: TRIBUNAL FAIL**
    (cp3_trial_result.md): J-001 S1 size ratchet rebaseline, J-002 S2 full typecheck, J-003 S2 Firefox evidence,
    J-004 S1 soak end points. Folds on feat/ani-pg-cp4: 7e59506 (J-001), ff94dae + 3e6685f (J-004), J-002 by
    evidence (cp3_fix_J002_typecheck.log), J-003 BLOCK by environment. Proof: cp3_fold_proof.md.
  - CP4 gates re-run at 3e6685f all exit 0: vitest+coverage 210/2410, react18 176, property500 44, sequence 43, node
    63, node_bench 28, spec 278, typecheck + full uncached 13/13, biome 668, tree; browsers dev C 342/0, W 330/0;
    production tier0 C 5/W 3, qualification C 10/W 10; proxies report (cp4_r1, 8ac9e3b) exit 0. cp4_judgment.md
    self PASS with CP3-J-003 BLOCK carried. **CP4 commit 80e2bb4** (tree = 3e6685f outside .trace).
  - P4/fold rulings recorded in 01_decisions (4.C, 4.D, gesture responsibility, CP3-J-001/J-004 fold designs, 3.B-4).
  - P5 (feat/ani-pg-p5): 65bfce9 class-A removals; 1a1898a / a9093fb class-B spec tests (H-high core, H-mid
    layout/react/gesture; 377 tests, spec 279). H-high findings F1/F2 upheld → **E1 errors contract** (01_decisions):
    core applied (uncommitted, 1235 core tests); E1 (8) layout + vue in progress (H-high).
  - Next: CP4 tribunal (cp4_tribunal_prompt.md) on a detached worktree at the records commit; E1 commit; 5.A.
  - E1 committed on p5: 5944853 (test format), 9b44188 core, c195e77 layout, 098d7b6 vue/solid (+3 patch
    changesets); root vitest+coverage 211/2537 all floors, react18 181, tsc, biome 669, size/release 73/73.
    0fe83ae merges the program line (CP4 + records) into p5 (no non-.trace change). CP4 tribunal running
    (codex, worktree cp3 at ac1b6c5). 5.A full suites running on p5 (p5a_gate_*.log). H-mid: E1 drift re-check
    (read-only) → p5b_e1_recheck.md. Worktrees cp2, cp2fix, p3b, p4a, p4b, p4d removed (clean, merged).
  - CP4 tribunal FAIL: CP4-J-001 (gesture README) fixed 638f609 (cp4_fix_J001.log); CP3-J-003 Firefox BLOCK carried.
  - 5.A run 1 (p5a_r1/, at 0fe83ae): all green except the nightly sequence (41 cases K1–K5, pre-existing) and
    Chromium gesture:GT3/GT5 (flaky; test defect: window-boundary sample vs 0.1 ms coarsening; fixed f826dce).
    E1R (H-mid re-check, 7 rows) committed 541c9ea.
  - Nightly diagnosis (H-high, p5a_nightly_diagnosis.md): 12 root causes — engine R1 R6 R7 R8 (+R11 R12 probable),
    oracle R2 R3 R4 R5, rulings R9 R10 (engine is the contract). Rulings in 01_decisions; H-high implementing in p5n.
  - final_tribunal_prompt.md drafted ({RECORDS}/{FINAL} filled at the freeze). Next: merge p5n → p5, 5.A run 2,
    rubric, final_judgment.md, FINAL freeze, CHIEF JUSTICE.
  - Nightly fixes committed on p5n: 4e2acc5 (oracle), 52c3cb8 (engine + spec + rows + changeset); R9 re-ruled to
    H18-B on every axis (frameJump); merged 6a5fa09. 5.A run 2 (p5a_r2/): biome (d812869), web typecheck not
    reproduced, J32B C+W + WebKit seed 97 regressions → 7bfe3e9 / 97b04e0, merged 4ca9052. 5.B delta (§11):
    D11-01/02 S3 → 8d1b71d.
  - **5.A run 3 at 4ca9052: every gate exit 0** (vitest 213/2589 all floors, react18 185, property500 44, sequence
    PR 76 + nightly 10000 76/0, browsers C 342/0 W 330/0, prod tier0 C 5 W 3 (reads = CP4), qualification C 10 W 10,
    node 63, bench 28, typecheck full 13/13, biome 671, spec 279/279, tree). p5c_rubric.md filled (all PASS),
    p5c_changesets.log (26; status core minor, layout/react major, rest patch), final_judgment.md (self PASS;
    CP3-J-003 BLOCK by environment; O8 BLOCK; REL-1 owner).
  - Final state: open items O8 device qualification (BLOCK), REL-1 versions (owner), CP3-J-003 Firefox (BLOCK,
    environment). Nothing pushed or published. Next: FINAL commit (merge p5), records commit, CHIEF JUSTICE.
  - FINAL commit 136a551 + records 7bbf007. CHIEF JUSTICE (codex, on cp3): **TRIBUNAL FAIL**.
    - FINAL-J-001 S1: `keyRestored` retention after an idle `layoutKey` change.
    - FINAL-J-002 S3: changeset wording.
    - CP3-J-003: BLOCK, carried.
    - CP4-J-001: PASS.
  - Folds on p5:
    - 2a7ab23: J-002 changeset.
    - a91c325: J-001 purge in `releaseDeparted`/`releaseScratch`; KEY_RESTORE soak; `retention_key` unit tier;
      ARCH §9.5; rows. Base and mutant FAIL, fix PASS.
    - 384fe20: browser README KEY_RESTORE row (drift §12, D12-01).
  - **5.A run 4 at a91c325: every gate exit 0.**
    - node 64, with `retention_key`.
    - C 343/0/5, incl. KEY_RESTORE; W 330/0/18.
    - tier0 reads = run 3 (cmp); ALLOC_300 1570.1/290.9 KiB.
    - Archived in p5a_r4/.
  - FINAL r2: merge 5b24559.
    - Records: final_fold_proof.md; final_judgment.md re-issued; p5c_rubric §6; p5b_drift_matrix §12.
    - Next: the CHIEF JUSTICE re-judgment. Expected verdict: BLOCK (Firefox) if all else passes.
  - 2026-11-16 owner: Firefox ignored; the targets are Chromium and Safari.
    - REL-FF recorded; CP3-J-003 waived.
    - Showcase pill corrected in 5cbd4c8 (drift D12-02).
    - The first r2 tribunal launch was stopped before it reported, so it could be re-briefed with the waiver.
    - FINAL r2 re-merged as eb66737.
  - FINAL r2 tribunal (final_trial_result_r2.md): **FAIL**.
    - FINAL-J-001/002 PASS, CP4-J-001 PASS, CP3-J-003 waived.
    - New: FINAL-R2-J-001 S1. The dev source link lacked gesture, and `test:source-link` failed 2/5.
  - Fix: 72466e9 (source_link.mjs, CONTRIBUTING), 5/5 (base 3/2).
    - Dev loop verified on the main tree with `next dev :3420`; the server was stopped afterwards.
    - Affected checks at 72466e9 green.
    - `cp_gates.sh` gained `ci_node` (DV-P5-4).
  - FINAL r3: merge 76122e3.
    - Records: final_fold_proof_r2.md; drift §13; rubric; final_judgment re-issued.
    - Next: CHIEF JUSTICE r3.
  - **FINAL r3 tribunal: TRIBUNAL PASS** (final_trial_result_r3.md). No S0/S1/S2.
    - One accepted S3 note: FINAL-R3-N-001, a test comment at `gesture.ts:277`.
    - Program complete.
    - Open by design: O8 (device BLOCK) and REL-1 (owner).
    - Nothing pushed or published.
