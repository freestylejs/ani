# Brief H-high · CP2 fold CP2-J-001 (S1): moving trajectories escape the generated checks

Read first: `.trace/ani_production_grade/cp2_trial_result.md` (CP2-J-001: defect, disposition, re-judgment
evidence; it is the definition of done), then `p2a_design.md` (I2 at operation boundaries; I8's moving-rider
equation `own(t) + h(t)`; the painted-frame velocity rule), ARCHITECTURE §5.10 (descendants ride one common
displacement `h`; at take; a flush while held or landing; at release), §4.5, §11.3.

Worktree `../ani-wt/cp2fix`, branch `feat/ani-pg-cp2fix` (the P3 line + 49f7785, the director's CP2-J-002 fix: I7 is
now an `EventLedger` in `sequence/events.ts`; keep it intact). jsdom first; run browser `layout_seq:*` there only when
none of your 3.B runs is active (machine load), and never swap sources while a browser run uses that worktree.

## What to fix (the tribunal's list, exec.ts lines as of 19934b4)
1. Rider checks skipped while the rider's own motion is busy (`exec.ts:587`): predict the rider's residual and check
   `drawn = residual(t) + h(t)`, with `h(t)` = the held/landing parent's painted origin − its current rest origin
   (painted state only), and the residual planned by §5.10 at the take (from `drawn − h(t_take)`,
   `v − ḣ(t_take⁻)`) and at a flush while held or landing (from the measured `B − h(t_k)`, `v − ḣ(t_k)`).
2. Replan predictions skipped for held descendants and nested participants (`:1428`, `:1429`).
3. A landing retarget forgotten instead of predicted (`:1431`): §5.10 "a later flush retargeted the landing": the
   landing keeps its time origin and re-plans from the presented box with its drawn velocity.
4. Nested handoff cases skipped when an own residual or size continuation may run (`:1374`, `:1383`), wherever 1–3
   now make the motion known.
5. Velocity derived from an oracle segment (`oracle_seq.ts:116`) where the approved design asks for the painted-frame
   finite difference; if a finite difference cannot meet the approved tolerances in a case, show it with numbers and
   propose the rule; do not loosen tolerances silently.
Constraints: oracle independence (no solver/plan/scope/geometry imports; `seq_rows.test.ts` guards it), approved
tolerances, no new busy exclusions, no disabled ops, no hand-written substitutes for generated coverage. An engine
disagreement the extended oracle finds is a finding: record it with its minimized row (`findings.ts`) and report it to
the director (engine fixes are the director's), do not guard it in the model.

## Re-judgment evidence (required)
- The tribunal's negative control: `K2:take×c.class@mid` with rider `r1`'s observed x +20 px while it has a non-identity
  size scale now fails I2/I8 (a scripted, in-memory perturbation; record the script and output).
- A representative landing-retarget corruption fails (perturb the observed landing after a retargeting flush).
- Restored generated tiers pass in jsdom (PR budget and `ANI_SEQUENCE_SEEDS=1000`) and in Chromium and WebKit
  (`layout_seq:*`).
Logs: `.trace/ani_production_grade/cp2_fix_J001_*.log`, scripts beside them. Report per 00_common (files, each item's
evidence, any findings with rows). No git, no sub-agents, never port 3311.
