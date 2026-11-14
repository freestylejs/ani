# CP2 fold proof report (CP2 tribunal: TRIBUNAL FAIL, `cp2_trial_result.md`)

The five CP2 defects fold into CP3 (00_plan §4 pipelining). Each row: correction, changed files, rationale, the
verification commands and results, the authority mapping, residual risks. Re-judged at CP3.

| ID | Sev | Status | Branch / commit |
|---|---|---|---|
| CP2-J-001 | S1 | fixed | `feat/ani-pg-cp2fix` 5936e16 (merged into feat/ani-pg-p3 43314f5) |
| CP2-J-002 | S1 | fixed | `feat/ani-pg-cp2fix` 49f7785 (merged 43314f5) |
| CP2-J-003 | S2 | evidence supplied | log `cp2_fix_J003_typecheck.log` |
| CP2-J-004 | S2 | evidence supplied | `cp2_fix_J004.py` → `cp2_fix_J004.log` |
| CP2-J-005 | S3 | corrected | log `cp2_fix_J005_sweep1000.log`; this report |

## CP2-J-002 — I7 compares each op's events with the model's prediction
- **Correction.** `sequence/events.ts` (new): `EventLedger` holds, per op, each predicted diagnostic by code, subject
  and count range (definite: exactly once more; planner-decided: at most once more) and each predicted warning by code
  and count range (a warning's subject is not in its text); `settle()` fails every difference and clears, so nothing
  stays predicted once its op drained. `sequence/exec.ts`: the `allowed` flags are gone; predictions per op: a `take`
  under `kill` → `runtime-disabled` on its element; `setMode('snap')` → each live mover (a live hold, or a node on a
  running oracle segment) exactly once, any other connected node at most once; a flush under `kill` or seeing the
  scaled root → its movers (every measured node when the root's scale toggled between capture and flush, else a node
  whose layout moved; a re-keyed node is a fresh baseline, §4.7), with one `ANI_DEV_LAYOUT_UNSUPPORTED` at an element's
  first `unsupported-geometry`. ARCHITECTURE §11.3 I7 states this; the §7.2 diagnostic table states the two
  cardinalities (`unsupported-geometry` one per snapped participant; `runtime-disabled` one per mover, per live mover
  at `setMode('snap')`, or the taken element), both read from the engine's emission sites (scope.ts take / setMode /
  flush) before encoding; rows §7.2-03/-08 updated.
- **Verification.** `events.test.ts` 6/6 (missing, duplicate incl. a possible event, wrong subject, two predictions
  need two events, warning ranges, unpredicted warning code, drained ledger allows nothing). Engine mutants
  (`cp2_fix_J002_mutants.py` → `cp2_fix_J002_mutants.log`, scope.ts restored by sha256 each): M-J2-DUP (an unsupported
  snap reported twice) KILLED; M-J2-MISS (a take under kill reports nothing) KILLED; M-J2-SPURIOUS (a flush reports an
  unsupported participant after the scale was undone) KILLED; M-J2-SUBJECT (every mover reported under the first
  mover's element) KILLED. A subject permutation among the movers keeps the multiset and is an equivalent mutant (the
  first form of M-J2-SUBJECT, survived, replaced). Tiers: layout+react 774/774; sequence PR budget 41/41;
  `ANI_SEQUENCE_SEEDS=1000` 41/41 (cp2fix at 49f7785).
- **Residual risk.** A planner-decided event (a nested node or a pair under kill/scale) is bounded to at most once,
  not required; its presence is not proven by I7.

## CP2-J-003 — the full workspace typecheck
- `cp2_fix_J003_typecheck.log`: main tree at the CP2 freeze 19934b4 (implementation tree == 6d0b0ae); web inputs
  generated per J-008 (`npx fumadocs-mdx && npx next typegen`); `TURBO_FORCE=true pnpm ts:typecheck` (no turbo cache:
  every task "cache bypass, force executing"): 11/11 tasks successful (core, layout, react, vue, solid, svelte,
  codemod, web and the builds they depend on), then `tsc -p tests/browser`, `bench/layout`; exit 0.

## CP2-J-005 — sweep evidence corrected
- The CP2 self-judgment cited `p2f_merge_sweep1000.log` (32 passed + 3 expected failures, before F14/F16/F18) and
  `p2f_f18_sweep1000.log` (34 + 1 expected failure, before F16) for a "35/35, no open finding" claim they do not show.
  The claim now rests on `cp2_fix_J005_sweep1000.log`: command `ANI_SEQUENCE_SEEDS=1000 npx vitest run
  packages/layout/src/__tests__/sequence`, worktree cp2 at 19934b4, 1000 seeds (each context the seeds s ≤ 1000 with
  s mod 4 = its index) plus the pair tier: 5 files, 35/35 passed, exit 0. The two older logs stand as what they are.

## CP2-J-004 — L1–L3 through the generated browser tier
- **Runner.** `cp2_fix_J004.py` (H-mid; no git command): per mutant × browser it records the target's sha1, applies
  the patch, runs `node tests/browser/run.ts --browser <b> --case 'layout_seq:*'` (must exit non-zero), restores by
  the inverse patch, requires the sha1 to match, and re-runs the same command on the restored tree (must exit 0).
  Worktree p3 at 265a3a8 (the P3 line: CP2 + 3.C/3.D + 3.A-FF/3.E). L1's original patch no longer applies there (the
  CP2 fixes moved its anchor); `mutants/p3j004/L1.patch` carries the same semantic edit (the held re-layout branch
  adopts only the geometry, not the presented size). L2/L3 are the original patches.
- **Result** (`cp2_fix_J004.log`, one JSON line each; run output `cp2_fix_J004_run.out`, exit 0):

| Mutant | Browser | Mutant run | First failing property | Restored run | sha1 restored |
|---|---|---|---|---|---|
| L1 | Chromium | exit 1, 27/29 | `SEQ_SEEDS_011` K1:seed=16, I8 on `a` at op 13: held size 200×40 ≠ presented 150×40 | 29/29 exit 0 | identical |
| L1 | WebKit | exit 1, 27/29 | same row | 29/29 exit 0 | identical |
| L2 | Chromium | exit 1, 23/29 | `SEQ_PAIRS_K3_A` K3:take×handoff@mid, I1 on `L0` at op 11: follower 3.46 px off its lead | 29/29 exit 0 | identical |
| L2 | WebKit | exit 1, 23/29 | same row | 29/29 exit 0 | identical |
| L3 | Chromium | exit 1, 27/29 | `SEQ_PAIRS_K3_B` K3:release×handoff@mid, I2 on `L1p` at op 14: frame 1 3.831 px off the oracle | 29/29 exit 0 | identical |
| L3 | WebKit | exit 1, 27/29 | same row | 29/29 exit 0 | identical |

- **Residual risk.** None for the defect: each semantic mutant is killed by a generated row in both engines, and the
  minimized identifying sequence is in the log.

## CP2-J-001 — the oracle follows moving trajectories
- **Correction** (H-high, `sequence/exec.ts`; 5936e16). Every frame each rider of a held or landing parent is checked
  at `own(t) + h(t)` (0.5 px; I8 while held, I2 otherwise; `h` = the parent's painted origin minus its current rest
  origin). `own` is planned by §5.10 at the take from `(drawn − h, v − ḣ)` and at a flush while held or landing from
  `(B − h, v − ḣ)` when the rider's A moved. A landing a flush retargets re-plans from the presented box with its drawn
  velocity at the last painted frame (an undrawn one keeps its release origin). Nested participants re-plan like any
  other; nested handoffs run. Velocity: the director's ruling (01_decisions "CP2-J-001 velocity ruling").
  ARCHITECTURE §11.3 I8 states all of it. No exclusion added (the pre-existing four stay: an unplanned track, two
  flushes in one frame for view segments, size continuation through a handoff landing, invalidated holds); no op
  disabled; the EventLedger unchanged; the independence guard (`seq_rows.test.ts`) green.
- **Item → evidence.** (1) busy riders: K2 7144 rider frames, 1776 on a residual; K3 2838 / 552
  (`cp2_fix_J001_coverage.log`). (2) held/nested replans: K2 402, K3 93 nested re-plans. (3) landing retargets: K1 8,
  K2 4, K3 2, K4 5 predicted. (4) nested handoffs: K3 18. (5) velocity: FD measured and rejected with numbers
  (`cp2_fix_J001_fd.log`), rule ruled.
- **Re-judgment evidence.** The tribunal's negative control `K2:take×c.class@mid`, `r1` x +20 px: 17 perturbed
  observations, 3 I8 violations (caught); a landing-retarget corruption (`b` x +2 after the retargeting flush): 18
  perturbed, 3 I2 violations; both unperturbed: 0 (`cp2_fix_J001_negctl.log`, script `cp2_fix_J001_negctl.test.ts`).
  Generated tiers: PR budget 41/41 (`cp2_fix_J001_pr.log`), `ANI_SEQUENCE_SEEDS=1000` 4 files green
  (`cp2_fix_J001_seeds1000.log`), browser `layout_seq` + `layout_seq_r18` Chromium 32/32 and WebKit 32/32
  (`cp2_fix_J001_browser_*.log`).
- **Residual risk.** The four pre-existing exclusions remain unpredicted motions (a contract miss etc. is not
  modelled by definition).

## CP3 fold F-COV1 — the coverage floor (found at P4, not by the tribunal)
- `react/src/ani/**` statements 91.37 % < 92 % on the P3 line (no CP gate ran coverage). H-mid's Activity rows
  (`owned_reveal.test.tsx`) found a real defect: after a long hide with a render in between, `useFollow` /
  `useAniStates` never bound the element to the re-created instance (the ref callback read the committed, disposed
  slot before `useOwned`'s layout effect published the new one). Fixed: each ref callback tests its own render's
  slot (ed4c587 on the P3 line, + changeset 5ae9ea8). Coverage after: `react/src/ani` 98.27 % statements; full
  `vitest --coverage` exit 0 (`cp3_fix_cov_full.log`). Also b526f04 (scope.ts import order) and b61c544
  (curve.json formatted). Gates now run coverage and whole-tree biome (`cp_gates.sh`).
