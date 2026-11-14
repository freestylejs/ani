# CP4 self-judgment (director; judging-checkpoint-completion model)

- **Target:** checkpoint CP4 (p4_plan.md): 4.A–4.D, plus the CP3 tribunal folds (`cp3_trial_result.md`).
- **Line:** `feat/ani-pg-cp4` from the CP3 commit a0f8b51: 1915c07 merges p4b (4.B recipes aad51e9; its F-COV1
  commits 7c9e9ac/0c2daa1/ebe3aaf are already on CP3 as ed4c587/b61c544/5ae9ea8, so the merge kept CP3's formatted
  `use_ani_states.ts` and the p3b curve), 8b96132 merges p4d (4.A ee2f15c..485ea1a, 4.C ecf191b/ab353a2 via fa3c38e,
  4.D 83a1f84/8e555ed/2876c7e; biome ignore lists joined), aeb0532 (spec mapping fix), 4770989 (proxy gate bed count),
  02df68a (gesture responsibilities in ARCHITECTURE, §8-03 mapped, F-13 resolved), a465849 (the other gesture-responsibility statements): the folds found by
  5.B's drift analysis on this line (DV-16, DV-17). The CP4 commit is the
  merge of this line into `feat/ani-production-grade`.
- **Stance:** a helper's PASS is evidence, not truth; every row cites an inspectable artifact.

## Verdict (self): **PASS**: every 4.A–4.D row and every CP4 gate passes at 3e6685f; CP3-J-001, J-002
and J-004 are folded and proven; **CP3-J-003 stays BLOCK by environment** (no Firefox launch on this host; venue =
nightly job after an owner push, or the owner's terminal). Device qualification stays O8 BLOCK (recorded, not
claimed).

## Judgment matrix
| Task | Requirement | Evidence | Result |
|---|---|---|---|
| 4.A-1 | framework-free, peer-free package: `createPointerSession` (capture, pointer id, axis lock, slop, cancel reasons, keyboard hook), pure `createVelocityEstimator` (window, px/s, final-up; output = `handle.release` input), moved math | ee2f15c `packages/gesture/src/{gesture,session,velocity,math}.ts`; no core/layout import (package.json has no deps; R7); 01_decisions "4.A rulings" | PASS |
| 4.A-2 | `usePointerDrag` at `@freestylejs/ani-react/gesture`, a thin adapter | 76c9cc1 `packages/react/src/gesture/*`, exports entry, `'use client'` (F-09 widened) | PASS |
| 4.A-3 | hard migration: web beds import the package; `use_pointer_drag.ts` and the moved math deleted from web | 600a513 (deletions); bed-level tests stay in web (ruling) | PASS |
| 4.A-4 | unit tests of session (capture, cancel reasons, slop, axis) and estimator (window, units, recorded traces) | packages/gesture tests + react/src/gesture test (cp4_gate_vitest.log 2410/2410); mutants M-A1..M-A4 killed in unit (`p4a_mutants.log`) | PASS |
| 4.A-5 | browser replay of recorded traces asserts release velocity within a stated tolerance | 0023d6a `gesture:G1–G8` (C+W; contract on delivered events 1e-6), `GT1–GT7` (C, CDP timestamps, closed form 1 % + 1 px/s); `p4a_beds_{chromium,webkit}.log`; limit: coalesced path unit-only (M-A2 survives browser, ruled) | PASS |
| 4.A-6 | package hygiene: README, API section, changeset (gesture 0.1.0, react minor), exports/sideEffects; 3.D packed gate and 3.C size ratchet cover the entry | 485ea1a; `.changeset/gesture-package.md`; version ruling (manifest 0.1.0, no changeset bump); cp4_gate_node_tests.log: publint+attw on the gesture tarball, every entry imports/requires (Node 24 + 18), gesture entries budgeted, gesture dev-string sentinel | PASS |
| 4.A-7 | every iOS bed green in the smoke gate | `p4a_beds_*`, `p4d_ios_beds_{chromium,webkit}.log` (14/14 each); CP4 browser suites (gates) | PASS |
| 4.B-1 | A3: typed coded warning, once per subject, fails without it, silent in production; errors.mdx entry | 01_decisions "4.B A3 ruling" (exists since P0 6930115; D2 per-subject supersedes "once per scope"); 3.C catalogue row; sentinel; drift row 4 | PASS |
| 4.B-2 | recipes A4, A5, A8, A10 each a tested example | aad51e9; `p4b_recipes_tests.log` 13/13 (React 19 and 18.3) | PASS |
| 4.B-3 | drift pass over the guide sections: 0 open rows | `p4b_drift_matrix.log` 20/20 match | PASS |
| 4.C-1 | React production proxies ≥ 30 samples/metric on the beds, C+W, production build through the packed artifact; simulated 120 Hz labelled; latency metrics | ab353a2 (`--frame-rate`, `qualification:proxies`); `p4c_proxy_report.{md,json}`, `p4c_proxy_run.log`; "the qualification page bundle takes every Ani import from the installed tarballs" (cp4_gate_node_tests.log) | PASS |
| 4.C-2 | BLOCK record DQ-1..DQ-3 (ProMotion, 60 Hz iPhone, 240 fps camera), each naming the missing instrument, linked from README claims; no PASS without device evidence | ecf191b `NATIVE_QUALITY.md` §Device qualification record lines 61–79; layout README:475, react README:218; native_quality guard test | PASS |
| 4.D-1 | Messages context menu (new), Folder, App Store: warning-free, in the smoke gate, a proxy row each, built on ani-gesture where they drag | 83a1f84, 8e555ed; `p4d_ios_beds_{chromium,webkit}.log` 14/14 ("no logs"); `p4d_qualification_*` rows; Folder/App Store do not drag (no drag added, brief) | PASS |
| 4.D-2 | smoke gate and FP corpus pass; no known failure added | `p4d_fp_corpus_{chromium,webkit}.log` 14/14; CP4 browser suites 0 known failures | PASS |

## CP3 fold proof
Source: `cp3_trial_result.md` (TRIBUNAL FAIL); the fixer's proof report is `cp3_fold_proof.md`.

| ID | Re-judgment evidence required | Evidence | Result |
|---|---|---|---|
| CP3-J-001 (S1) | an unapproved simultaneous measurement + budget raise fails; unchanged/lowered pass; approved raise follows the documented exception | 7e59506 (`bench/size/{budget,baseline,check}.ts`, `ratchet.test.ts`, CI `ANI_SIZE_BASE` step); `cp3_fix_J001.log` 15/15; the tribunal's own numbers fail; mutant "baseline comparison removed" killed (`cp3_fix_J001_mutant.log`); re-run at the head `cp4_gate_node_bench.log` | PASS |
| CP3-J-002 (S2) | full uncached workspace typecheck at the corrected revision incl. browser and both bench contexts | `cp3_fix_J002_typecheck.log` (61e6800, turbo 11/11, 0 cached, + tests/browser, bench/layout, bench/perf); at the CP4 head `cp4_gate_typecheck_full.log` (turbo 13/13, 0 cached, exit 0) | PASS |
| CP3-J-003 (S2) | Firefox evidence for L_MEAS_14 / FF1 / FF2 | Playwright Firefox cannot launch on this host even unsandboxed (`cp3_fix_J003_firefox_probe.log`); venue stays the nightly `firefox-nightly` job (3.A-FF) after an owner push, or the owner's terminal | BLOCK (environment) |
| CP3-J-004 (S1) | last-departure and dispose end points asserted; terminal-only retention mutants fail them | ff94dae `layout_soak.ts` (warmed baselines, min-of-3 readings, page-world listener ledger, heap ≤ 512 KiB, nodes/listeners exact); 3e6685f ARCHITECTURE §9.5 + rows.json §9.5-02; six scope.ts end-point mutants killed in both rows, controls pass, sha restored (`p3f_terminal_mutants.log`); soak PASS in `cp4_gate_browser_chromium.log` (`layout_soak:ENGINE`, `:REACT`; CDP rows, WebKit skips them) | PASS |

## Gates (cp_gates.sh ../ani-wt/cp4 a0f8b51 cp4)
All re-run at the CP4 line head 3e6685f (the CP3 folds included); the first run at 8b96132/a465849 is kept in
`cp4_r1/`. The proxies report ran at 8ac9e3b (see its row). Typecheck adds the full uncached workspace run
(`cp4_gate_typecheck_full.log`) and the bench node tests (`cp4_gate_node_bench.log`: size ratchet, perf A/B rules).
Each log ends `== exit=0`.

| Gate | Log | Summary |
|---|---|---|
| build (core, layout, gesture, react, vue, solid, svelte, codemod) | cp4_gate_build.log | tsup ok |
| spec_check + controls | cp4_gate_spec.log (r1 failed: DV-15) | 278 rules mapped after 02df68a; controls 16/16 |
| vitest --coverage (all floors) | cp4_gate_vitest.log | 210 files, 2410/2410; all files 95.47 % stmts |
| React 18.3 tier | cp4_gate_react18.log | 176 passed, 4 skipped |
| property 500 runs | cp4_gate_property500.log | 44/44 |
| sequence (PR budget) | cp4_gate_sequence.log | 43/43 |
| typecheck (packages incl. gesture, tests/browser, bench/layout) | cp4_gate_typecheck.log | clean |
| typecheck full, uncached (`TURBO_FORCE=true pnpm ts:typecheck` + browser/bench contexts) | cp4_gate_typecheck_full.log | turbo 13/13, 0 cached |
| bench node tests (size ratchet, budgets, perf rules) | cp4_gate_node_bench.log | 28/28 (`ratchet.test.ts` incl. the tribunal case) |
| biome (whole tree) | cp4_gate_biome.log | 668 files clean |
| node tests (packed consumer incl. gesture + react/gesture entries, publint/attw, size incl. gesture budgets, sentinel, contract) | cp4_gate_node_tests.log | 63/63 |
| tree | cp4_gate_tree.log | clean |
| browser Chromium (full, dev; incl. beds smoke, FP corpus, gesture G1–G8/GT1–GT7) | cp4_gate_browser_chromium.log | 342 passed, 0 failed, 0 known, 5 skipped |
| browser WebKit (full, dev) | cp4_gate_browser_webkit.log | 330 passed, 0 failed, 0 known, 17 skipped |
| Tier 0 production (unchanged), C / W | cp4_gate_prod_tier0_{chromium,webkit}.log | C 5/0, W 3/0 (+2 CDP-only skips) |
| qualification production (nine cases, eight beds), C / W | cp4_gate_prod_qualification_{chromium,webkit}.log | C 10/0, W 10/0 |
| proxies report (`pnpm qualification:proxies`, packed artifact, native + simulated 120 Hz) | cp4_r1/cp4_gate_proxies.log (at 8ac9e3b; later commits change no package source, qualification case or report code) | 10 passed / 0 failed, eight beds; report `cp4_proxies/qualification-2026-11-14T12-00-19-134Z.md` |

## Deviations and observations
- **DV-15** 4.A renamed the F-09 test (it now covers `/layout` and `/gesture`) without remapping `rows.json`
  §7.3-11, so `spec_check` failed on the integrated line (`cp4_gate_spec_r1.log`); fixed aeb0532, re-run
  `cp4_gate_spec.log` exit 0. p4a's own gates did not run spec_check.
- **DV-16** (5.B P5B-01, a 4.D defect) the proxy report gate required 9 distinct beds while the nine cases
  measure 8 (`switch` has two cases): a real `pnpm qualification:proxies` / nightly run would exit 1; the report
  test passed on synthetic fixtures of nine beds. Fixed 4770989 (floor 8, fixtures = 9 cases over 8 beds, control
  that cases are not counted; NATIVE_QUALITY "eight beds over nine cases"); `p5b_fix01.log`.
- **DV-17** (5.B P5B-02/P5B-03) ARCHITECTURE §5.10/§8 and five docs credited the gesture package with
  `touch-action`, CSS px conversion, keyboard operation and announcements; 4.A (ruled) ships capture, pointerId,
  axis/slop, velocity, cancel reasons and an `onKey` hook. Docs restated to the package's real contract; §8-03
  mapped to the session key-hook test and two keyboard-operated beds; F-13 resolved; spec_check's empty-rule
  controls now synthesize their rule (the spec has no unmapped rule left: 278/278).
- **OBS-2** (4.D finding 1) `notifications_mail.test.tsx` fails under the React 18.3 config (React 18 drops a
  boolean `inert`); web is not a published package nor an 18.3 gate (the 18.3 tier covers core/layout/react);
  pre-existing, not added by P4 (`p4d_unit_react18.log`).
- **OBS-3** (4.D finding 2) Messages STALE report: correct for an impossible timeline (a manual frame between a
  flushSync commit and the microtask flush); documented in the testing guide (2876c7e).
