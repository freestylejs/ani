# FINAL self-judgment (director; judging-checkpoint-completion model)

- **Target:** Checkpoint FINAL (`p5_plan.md`): 5.A–5.C, the open tribunal folds (CP4-J-001; CP3-J-003), and the
  program's final goal (`00_plan.md` "최종 목표", "Done means"). 5.D is the CHIEF JUSTICE's run over this record.
- **Line:** `feat/ani-pg-p5` from the CP4 commit 80e2bb4, head **72466e9**. The FINAL r3 commit merges it into
  `feat/ani-production-grade` as **76122e3**; its tree equals 72466e9 outside `.trace/`.
- **Earlier FINAL r2 merges:** eb66737 at 5cbd4c8, judged in `final_trial_result_r2.md`, and 5b24559 at 384fe20.
- **Re-issue (FINAL r3).** The r2 tribunal accepted FINAL-J-001 and FINAL-J-002. It found FINAL-R2-J-001 (S1):
  the dev source link lacked gesture, and `test:source-link` failed 2/5. That fold is 72466e9, with its proof in
  `final_fold_proof_r2.md`.
- **Re-issue (FINAL r2).** The first freeze (4ca9052, merged as 136a551; records 7bbf007) got TRIBUNAL FAIL in
  `final_trial_result.md`: FINAL-J-001 (S1), FINAL-J-002 (S3), and CP3-J-003 carried as BLOCK. Both defects are
  folded (2a7ab23, a91c325, 384fe20); the proof is in `final_fold_proof.md`. This file is re-issued for r2. Run 3
  rows are replaced by run 4 (`p5a_r3/` keeps run 3).
- **Stance:** a helper's PASS is evidence, not truth; every row cites an inspectable artifact. Nothing was pushed
  or published (G3).

## Tribunal outcome
FINAL r3 was judged by the CHIEF JUSTICE in `final_trial_result_r3.md` (2026-11-16): **TRIBUNAL PASS**.
- No S0, S1 or S2 defect remains.
- There is one accepted S3 note, FINAL-R3-N-001, about a test comment.
- Earlier rounds: `final_trial_result.md` (FAIL: FINAL-J-001, FINAL-J-002) and `final_trial_result_r2.md` (FAIL:
  FINAL-R2-J-001). Both were folded.

## Verdict (self)
**PASS. CP3-J-003 (Firefox) is closed by the owner's waiver REL-FF (01_decisions), not by evidence.** The
targets are Chromium and WebKit (the Safari engine). Every 5.A gate exits 0 at
a91c325 (run 4). The four files changed after it are text and development-config only: a README table, a
showcase string, `scripts/source_link.mjs` and CONTRIBUTING. At 72466e9, biome, spec_check, every `test:ci`
node step and the web typecheck were re-run (`final_r2_j001/affected.log`; `final_fold_proof_r2.md` §6). Drift is 0, the 5.B delta included. Every rubric row passes or is justified. The changesets are
audited (26), and CP4-J-001 (tribunal PASS), FINAL-J-001 and FINAL-J-002 are folded and proven. O8 device qualification stays BLOCK (recorded, not claimed).
REL-1 stays the owner's decision (config unchanged).

## Judgment matrix: 5.A full suites (run 4 at a91c325; `p5a_gate_*.log`, archived in `p5a_r4/`, each ends `== exit=0`)
| Requirement | Log | Result |
|---|---|---|
| build of all eight packages | p5a_gate_build.log | PASS (tsup ok ×8) |
| `vitest --coverage`, all floors | p5a_gate_vitest.log | PASS: 213 files, 2589/2589; all files 96.92 / 88.88 / 98.3 / 98.04; layout/src 95.56 / 89.35 / 97.17 / 97.11 |
| React 18.3 tier | p5a_gate_react18.log | PASS: 185 passed, 4 skipped |
| property tier at 500 runs | p5a_gate_property500.log | PASS: 44/44 |
| sequence PR budget | p5a_gate_sequence.log | PASS: 76/76 |
| sequence nightly (`ANI_SEQUENCE_SEEDS=10000`, recorded) | p5a_gate_sequence_nightly.log | PASS: 76/76, 0 failing (run 1: 41 cases → fixed, see below) |
| browser Chromium, full, development | p5a_gate_browser_chromium.log | PASS: 343 passed, 0 failed, 0 known, 5 skipped (incl. `layout_soak:KEY_RESTORE`) |
| browser WebKit, full, development | p5a_gate_browser_webkit.log | PASS: 330 passed, 0 failed, 0 known, 18 skipped (KEY_RESTORE: CDP-only) |
| production `tier0:*` C / W | p5a_gate_prod_tier0_{chromium,webkit}.log | PASS: C 5/0, W 3/0 (+2 CDP-only skips); read lines byte-identical to run 3 (and so to CP4) on both (cmp); ALLOC_300 commit 1570.1 KiB ≤ 1765, frame 290.9 KiB ≤ 316 |
| production `qualification:*` C / W | p5a_gate_prod_qualification_{chromium,webkit}.log | PASS: C 10/0, W 10/0 |
| packed-artifact + size + release node tests (Node 24 + engines floor) | p5a_gate_node_tests.log | PASS: 64/64 (new: `retention_key`, §9.5 FINAL-J-001) |
| bench node tests (size ratchet, perf rules) | p5a_gate_node_bench.log | PASS: 28/28 |
| typecheck: every package, tests/browser, bench/layout | p5a_gate_typecheck.log | PASS |
| every node step of `pnpm test:ci` at 72466e9: test:spec, source-link, bench-layout, browser-harness, release, size (DV-P5-4) | `final_r2_j001/affected.log`, `final_r2_j001/ci_*.log` | PASS: 16, 5, 169, 11, 25, 15. `test:source-link` was not in the gate list before FINAL-R2-J-001: base 3/2, fix 5/5 |
| typecheck full, uncached, incl. web's own TS after `fumadocs-mdx` + `next typegen`, bench/perf | p5a_gate_typecheck_full.log | PASS: turbo 13/13 (run 2's web TS2339 did not reproduce: `p5a_r2/summary.txt`) |
| whole-tree biome | p5a_gate_biome.log | PASS: 672 files (run 2's unformatted test → d812869) |
| spec_check + negative controls | p5a_gate_spec.log | PASS: 279 rules, 279 mapped; controls 16/16 |
| tree clean | p5a_gate_tree.log | PASS |
| Firefox | 3.A-FF ruling; `cp3_fix_J003_firefox_probe.log`; REL-FF | WAIVED by the owner (REL-FF). Not run: no Playwright Firefox launch on this host. The `firefox-nightly` job is unchanged |

**5.A history.**
- **Run 1** (`p5a_r1/`, at 0fe83ae). Two failures:
  - Sequence nightly failed 41 cases, all pre-existing. They are diagnosed in `p5a_nightly_diagnosis.md` (R1–R12), ruled in 01_decisions "5.A nightly rulings" / "fix rulings" / "R9 re-ruled", and fixed in 4e2acc5 (oracle) and 52c3cb8 (engine, spec, rows, changeset). Every minimal seed became a permanent PR-tier row (seq_rows "5.A nightly rows", N-K5, kept_compose R9-K).
  - Chromium GT3/GT5 flaked; the GT timed-replay ruling fixed it in f826dce (`p5a_gt_flake.log`).
- **Run 2** (`p5a_r2/`, at 6a5fa09). Two regressions of 52c3cb8 in the full browser suites, fixed and merged at 4ca9052 (01_decisions "5.A run 2 regressions"):
  - `layout:J32B`, Chromium and WebKit: fixed in 7bfe3e9, with row J32B-R.
  - WebKit K2 seed 97: an oracle threshold, fixed in 97b04e0.
- **Run 3** (`p5a_r3/`, at 4ca9052): every gate exit 0. It was judged by the FINAL tribunal, whose own retention
  probe found FINAL-J-001. No gate exercised an idle `layoutKey` change before a departure or a dispose.
- **Run 4** (`p5a_r4/`, at a91c325): every gate exit 0, with the two FINAL-J-001 regressions included.

## Judgment matrix: 5.B documentation drift = 0
| Requirement | Evidence | Result |
|---|---|---|
| Full authority set, claim inventory → evidence → Drift List Matrix → rulings | `p5b_drift_matrix.md` §1–§10 (P5B-01..16; rulings in 01_decisions "5.B drift rulings") | PASS |
| Every row resolved with a commit | §10: P5B-01/02/03 (4770989, 02df68a, a465849), P5B-04 (84af95b), -05..-08/-10 (1d7b2b9), -11/-12 (33b56cc), -13 (053b6b4), -14 (7729880), -15 (818a208), -16 (75ce8ad); -09 per Q-E (1d7b2b9) | PASS |
| P5 doc changes after the matrix (E1/E1R docs, gesture README fold, nightly-fix ARCHITECTURE/rows.json, new changesets) | §11 "Delta at the final line": 19 claims, D11-01/D11-02 (S3) resolved in 8d1b71d. ARCH §5.7 J-032 wording (7bfe3e9) and §11.3 I8 threshold (97b04e0) were added after §11; checked by the director against `measure.ts` `frameJump` and the `exec.ts` rider rule | PASS |
| E1 published-contract recheck | `p5b_e1_recheck.md`; `p5c_e1.log`, `p5c_e1r.log` | PASS |
| Owner questions listed | REL-1 only (versions); none open for the docs | PASS |

## Judgment matrix: 5.C rubric + changesets
| Requirement | Evidence | Result |
|---|---|---|
| Missing-point scan | `p5c_rubric.md` §1 (all PASS) | PASS |
| Unnecessary-code scan: dead code, unreachable arms, stale TODOs, pass-through wrappers, temporary compat paths (G1) | §2: 75ce8ad, ce6a027, 65bfce9 removals (tests named); rejected items justified (`tauOf`, plan-runtime sort, `checkEnd`, `exitResult`, context guard); `p5c_code_scan.md`, `p5c_tests_lrg.log` | PASS |
| Class B spec tests and their findings | 1a1898a, a9093fb, 5944853; F1/F2 → E1 (9b44188, c195e77, 098d7b6), E1R (541c9ea) | PASS |
| Side-effect audit against 00_plan §1 | §3 | PASS |
| Changesets: one per user-visible change, right package and bump, no duplicates or stale entries; `changeset status` | `p5c_changesets.log` (26; status at 4ca9052: core minor; layout and react major; vue/solid/svelte/codemod/web patch); 5.B §11 changeset check | PASS |
| REL-1: versions under the current config and option (a) recorded, config untouched | `p5c_rubric.md` §4; `git diff 80e2bb4 4ca9052 -- .changeset/config.json` empty | PASS (decision open, owner) |

## Open folds
| ID | Re-judgment entry criteria (cp4_trial_result.md:285-297) | Evidence | Result |
|---|---|---|---|
| CP4-J-001 (S1) | (1) the quick start uses the supported factory and registers its card before take; (2) the exact example typechecks and its gesture-to-drive path executes; (3) the records name the corrected revision; (5) affected checks green, frozen atomically | 638f609 `packages/gesture/README.md` quick start + `packages/react/src/gesture/__tests__/readme_quickstart.test.ts` (reads the README block, transpiles and runs it: take on press, move, release to landing, cancel, teardown unregisters); `cp4_fix_J001.log` (snippet tsc exit 0; old snippet TS2559 control; 3/3, react18 11/11); revision named here; 5.A runs 3 and 4 green | PASS |
| FINAL-J-001 (S1) | (1) correction at §9.5's boundaries; (2) regression failing on the freeze, passing on the fix, group retained; (3) R6, held-size, nightly, browser/soak pass; (5) gates at the corrected revision | a91c325 (`scope.ts` purge in `releaseDeparted`/`releaseScratch`; ARCH §9.5 clause; rows §9.5-01/02). Two tiers: `layout_soak:KEY_RESTORE` and `tests/release/retention_key.test.ts` (base and mutant FAIL 10/10, fix 0; controls 0). N-R6 6/6, 71 rows, nightly 76/0, C+W `layout:*`/`layout_seq:*`/`layout_drive:*`; run 4 | PASS (`final_fold_proof.md` §2–§4, §6) |
| FINAL-J-002 (S3) | (4) reconciled release note | 2a7ab23 `layout-sequence-findings.md:16`, mapped to ARCH `:950`; `p5b_drift_matrix.md` §12 | PASS (`final_fold_proof.md` §5) |
| FINAL-R2-J-001 (S1) | `final_trial_result_r2.md` entry criteria 1–6: atomic correction; the unchanged suite 5/5; both entries in the alias maps and gesture in `transpilePackages`; production and manifest checks pass; records; the earlier folds still hold | 72466e9 (`source_link.mjs`, CONTRIBUTING). `source_link_base.log` 3/2 → `source_link_fix.log` 5/5, incl. "next build keeps dist" and "no published manifest points at src". Dev loop on the main tree: `devloop.log`. Test:release 25/25 (retention), drift §13 | PASS (`final_fold_proof_r2.md`) |
| CP3-J-003 (S2) | (4) Firefox baseline + FF1/FF2 mutation/restoration evidence | Not run; it cannot be produced on this host (`cp3_fix_J003_firefox_probe.log`). Owner decision REL-FF (2026-11-16) removes Firefox from the target set | **WAIVED (owner, REL-FF)**: closed without evidence; no Firefox claim is made |

## FINAL gate
| Gate | Result |
|---|---|
| Inventory 5.A–5.C + open folds | above |
| 5.A full list | PASS at a91c325, run 4 (Firefox waived, REL-FF) |
| drift 0 | PASS (incl. §12: D12-01 resolved 384fe20, D12-02 resolved 5cbd4c8) |
| rubric PASS | PASS |
| changesets audited | PASS |
| `final_judgment.md` | this file |
| atomic commits | P5: `git log --oneline 80e2bb4..72466e9` (each commit one concern; merges of p5n carry no edits) |
| `03_progress.md` final state; open items O8, REL-1 | updated with the FINAL commit |

## "Done means" (00_plan)
| Clause | Evidence | Result |
|---|---|---|
| Every task PASS in its checkpoint tribunal (CP3-J-003 waived) | CP0–CP4 trial results each FAIL with folds; each fold re-judged PASS at the next checkpoint (cp*_fold_proof.md; CP4 tribunal: CP3-J-001/002/004 pass), CP4-J-001 (FINAL tribunal: PASS); FINAL-J-001/002 above; CP3-J-003 waived by the owner (REL-FF) | PASS (CP3-J-003 waived, REL-FF) |
| Full suites green on Chromium and WebKit | 5.A run 4 | PASS |
| Drift re-run finds zero unresolved drift | 5.B incl. §11, §12 | PASS |
| Final review rubric passes | 5.C | PASS |
| Remaining BLOCKs explicit (O8) | NATIVE_QUALITY device record DQ-1..DQ-3; 01_decisions O8; the CP3-J-003 waiver above | PASS (explicit) |

## Deviations and residual risks
- **DV-P5-1:** an engine change ran only its touched browser module before commit. This let 52c3cb8's J32B regression through to run 2. Rule now in force: a layout engine change runs `layout:*`, `layout_seq:*` and `layout_drive:*` on C+W before commit.
- **DV-P5-2:** my first R9 condition ("compose through the parent's map") contradicted the pinned H18-B contract. It was withdrawn after measurement, and the engine was fixed to H18-B on every axis (01_decisions "R9 re-ruled").
- **DV-P5-3:** R6 added a data structure that holds participants without a §9.5 ownership check, and no gate
  covered its lifecycle; the tribunal found it (FINAL-J-001). Rule now in force (01_decisions "FINAL tribunal"):
  a new engine structure that holds participants gets the §9.5 ownership check at review.
- **DV-P5-4:** the gate script `cp_gates.sh` ran a hand-picked subset of the node steps of `test:ci`, which
  omitted `test:source-link`. The gesture migration's source-link omission therefore went unseen from 4.A to
  the FINAL r2 tribunal (FINAL-R2-J-001). `cp_gates.sh` now runs every node step of `test:ci` (`ci_node`).
- **Risk:** `rect_model.ts` defaults `transform-origin` to `0 0`, where CSS uses `50% 50%`. The default is documented and 19 test files depend on it. That is why plain-div runs hid the R9 defect. Origin-sensitive rows set the origin explicitly (kept_compose runs both). It also models inline `matrix()` transforms only on opt-in (J32B-R).
- **Risk:** `frameJump` credits a parent-frame jump only to a parent that changed size in place. A centred parent whose box moves takes path 3, which restarts continuously (invariant 5's exception) instead of keeping the track. This is accepted, and stated in §5.7.
- **Environment:** ani-web `pnpm build` cannot run in a linked worktree (Turbopack: `node_modules` symlink out of the root). Web is typechecked, not built, by the gates. Wall-clock proxies are advisory (G4).
