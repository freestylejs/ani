# FINAL fold proof (FINAL-J-001, FINAL-J-002; CP3-J-003 status)

Proof report for the defects in `final_trial_result.md` ("Fix Proof Report Requirements", lines 395–409).
Director-written; every claim cites a log or a commit. Nothing was pushed or published (G3).

## 1. Revision and commits
Line `feat/ani-pg-p5`, from the first FINAL freeze 4ca9052 (merged as 136a551):

| Commit | Concern | Files |
|---|---|---|
| 2a7ab23 | FINAL-J-002: release note agrees with R7 | `.changeset/layout-sequence-findings.md` (1 line) |
| a91c325 | FINAL-J-001: key-restore bookkeeping owns no departed participant, with regressions | `packages/layout/src/scope.ts`, `packages/layout/ARCHITECTURE.md` (§9.5), `packages/layout/spec/rows.json` (§9.5-01/02), `tests/browser/cases/layout_soak.ts` (`KEY_RESTORE`), `tests/release/retention_key.test.ts` (new), `package.json` (`test:release`) |
| 384fe20 | Doc drift found while writing this report: `tests/browser/README.md` listed only the ENGINE/REACT soaks | `tests/browser/README.md` (KEY_RESTORE row, module row) |
| 5cbd4c8 | REL-FF drift D12-02: the showcase pill named Firefox | `packages/web/src/components/layout_showcase.tsx` (1 string) |

Corrected revision: **5cbd4c8**. 5.A run 4 ran at a91c325. 384fe20 changes only a README table and 5cbd4c8 only a
showcase string. After each, biome (672 files) and spec_check (279/279) pass again.

## 2. FINAL-J-001: root cause and correction
**Root cause.** R6 (52c3cb8) added `keyRestored: Set<Participant>`. An idle `set(el, { layoutKey })` restore
marks a participant so that the next take baselines from its own read (no false camera shift). The set is
strong, and only a clock frame clears it. An idle or disposed scope never takes a frame. So after an idle key
change, three things retained the participant and its element, against §9.5:
- a departure;
- the last departure;
- `dispose()` of a group the app still references.

The tribunal probe found `[0,10,0,10]`; our base probe found 10/10 for all three key-changed cases.

**Correction (ownership boundary; no frame forced, no read added, contract not weakened).** In `scope.ts`
(sha 5f59a45a → f4949122):
- `releaseDeparted(p)` is the path for every identity end (remove, document mismatch). It now calls
  `forgetKeyRestored(p)`.
  - That deletes `p` from the set.
  - If `p` was marked, its registered descendants get the mark instead. The restore changed what they present
    until the next frame (R6), so a take of a descendant still baselines from its own read, and `chainOf` never
    needs the departed participant.
- `releaseScratch()` (empty scope, `dispose()`) clears the set.
- Live holds are untouched. Their `keyRebase` flag is set at the restore itself, so R6's hold half does not
  depend on the set.

**Authority.** ARCH §9.5 now states the clause: an idle `layoutKey` restore's mark "ends with the participant
(its registered descendants inherit it)". Its gate sentence names `KEY_RESTORE` and the unit tier. Rows
§9.5-01/§9.5-02 map `layout_soak:KEY_RESTORE`.

## 3. Retention before/after (group referenced by the app throughout; unchanged-key controls)
| Evidence | Base (2a7ab23 scope.ts) | Mutant (only the purge reverted, sha 941c09f5…) | Fixed (f4949122) |
|---|---|---|---|
| Unit tier `tests/release/retention_key.test.ts`: forced GC (`v8.setFlagsFromString` + `vm`), WeakRef, 10 runs per case, public operations on the production dist | FAIL: departure/last/dispose key-changed 10/10 each, controls 0 (`final_j001/probe_base.log`) | FAIL, same 10/10 (`probe_mutant.log`) | PASS, all 0 (`probe_fix.log`) |
| Browser `layout_soak:KEY_RESTORE` (Chromium heap snapshot, detached by id, holders named) | FAIL, held via `… .keyRestored Set → … <div id="ksoak-2">` (`soak_base.log`) | FAIL, same holder (`soak_mutant.log`); restored by shasum f4949122 | PASS: 8 elements, none alive at the three boundaries, controls too (`soak_fix.log`) |

The first draft of the soak case kept the element alive through its own suspended async frame, and the
control failed. The operations now run in their own frame. That is why the control is meaningful.

## 4. R6 and held-size behaviour preserved
- seq_rows N-R6 6/6 (`final_j001/v_nr6.log`).
- seq_rows + `drive_held` (held-size, R7) + `kept_compose`: 71/71 (`v_rows.log`).
- Nightly `ANI_SEQUENCE_SEEDS=10000`: 76/76, 0 failing (`v_nightly.log`).
- Engine-change rule (DV-P5-1), C and W, after the build:
  - Chromium: `layout:*` 55/55, `layout_seq:*` 29/29, `layout_drive:*` 12/12, `layout_soak:*` 3/3.
  - WebKit: the same three suites pass; `layout_soak` skips by design (Chromium-only, CDP).
  - Logs: `final_j001/b_*.log`.

## 5. FINAL-J-002: release-note wording
`.changeset/layout-sequence-findings.md:16` previously said that a kept nested node taken while held "holds
its presented size". It now says that the node "keeps animating its size toward its layout while it is held,
from its presented size and size rate". That matches ARCH `:950`, where the size channels keep their track
toward the take read's size target from the presented size at its current rate. It also matches
`layout-nightly-sequence-fixes.md:8` and `drive_held.test.ts:230,254–262`. The supported claim "Its hold reads
one rect a frame…" is kept verbatim. The change is wording only; there is no engine change.

## 6. Final gates at the corrected line (5.A run 4 at a91c325; `p5a_gate_*.log`, archived in `p5a_r4/`)
Each log ends `== exit=0` and names `HEAD a91c325`.

| Gate | Result |
|---|---|
| build, 8 packages | exit 0 |
| vitest --coverage | 213 files, 2589/2589; all files 96.92 / 88.88 / 98.3 / 98.04; layout/src 95.56 / 89.35 / 97.17 / 97.11 |
| React 18.3 | 185 passed, 4 skipped |
| property 500 | 44/44 |
| sequence PR / nightly 10000 | 76/76 / 76/76 |
| node_tests (release + bundle + size) | 64/64. Run 3 had 63; the new test is `retention_key` ("an idle layoutKey change leaves no departed or disposed participant owned") |
| node_bench | 28/28 |
| browser Chromium full dev | 343 passed, 0 failed, 5 skipped (incl. `PASS layout_soak:KEY_RESTORE`) |
| browser WebKit full dev | 330 passed, 0 failed, 18 skipped (the new one is `KEY_RESTORE`, a CDP-only skip) |
| prod tier0 C / W | 5/0; 3/0 + 2 CDP skips. Read lines are byte-identical to run 3 (cmp after removing timings and allocation lines). ALLOC_300 commit 1570.1 KiB ≤ 1765, frame 290.9 KiB ≤ 316 |
| prod qualification C / W | 10/0 / 10/0 |
| typecheck / typecheck full | exit 0; turbo 13/13 incl. web's own TS |
| biome whole tree | 672 files, no fixes |
| spec_check | 279 rules, 279 mapped |
| tree clean | exit 0 |
| Firefox | BLOCK (below) |

## 7. Authority mapping
| Authority | How it is satisfied |
|---|---|
| 3.F / ARCH §9.5 retention | §2 correction; §3 failing-first regressions at both tiers; ARCH §9.5 clause and gate sentence; rows §9.5-01/02 |
| 5.B drift 0 | changeset reconciled (§5); ARCH §9.5 clause matches `scope.ts`; `tests/browser/README.md` lists KEY_RESTORE (384fe20); `p5b_drift_matrix.md` §12 |
| 5.C rubric, changesets | `p5c_rubric.md` updated: correctness/lifecycle row cites FINAL-J-001. There is no new changeset, because the defect existed only in unreleased P5 code (52c3cb8), whose changeset `layout-nightly-sequence-fixes.md` already describes R6. 26 changesets in total |
| FINAL gates | §6 |
| Done means | `final_judgment.md`, re-issued for the new FINAL commit |

## 8. CP3-J-003 (Firefox): waived by the owner (REL-FF, 2026-11-16)
- Host: Playwright Firefox closes at launch on this host (`cp3_fix_J003_firefox_probe.log`; the tribunal's own
  launch probe agrees).
- Not run: the baseline, `FF1.patch`, `FF2.patch` and the restoration.
- Venue for the evidence: the `firefox-nightly` job after an owner push, or the owner's terminal, with:

  ```sh
  node tests/browser/run.ts --browser firefox --case layout_meas:L_MEAS_14 --case layout_meas:L_MEAS_14_CLASSIC
  ```

  Run it clean, then apply FF1 and FF2 separately, then restore and re-run.
- Owner decision REL-FF (01_decisions): Firefox is outside the target set (Chromium, Safari/WebKit).
  CP3-J-003 is closed by waiver, not by evidence. No record claims a Firefox result, and the nightly job and
  the fallback code are unchanged. The web showcase's Firefox claim was corrected (5cbd4c8; drift §12 row 6).

## 9. Residual risks and provenance
- The unit tier relies on V8's `--expose-gc`, set at runtime. It takes 10 runs per case, and a retaining
  defect shows as 10/10, not as a flaky count.
- `forgetKeyRestored` walks the registry only when the departing participant was marked (an idle key change,
  then a departure before the next frame). That is O(n·depth) on a rare path.
- Carried from `final_judgment.md`:
  - the rect model's `transform-origin` default is `0 0`;
  - `frameJump` takes path 3 for a moved parent;
  - ani-web cannot be built in a linked worktree;
  - O8 device qualification is BLOCK;
  - REL-1 is the owner's decision.
- Provenance:
  - The fix and its logs were produced in worktree `../ani-wt/p5` by helper H-high, then verified by the
    director from those logs and from run 4.
  - The run-4 script lived in the session scratchpad, which has since been cleared. Its gate commands are
    recorded in the header of each log and in `cp_gates.sh`.
