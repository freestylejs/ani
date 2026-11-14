# CP2 self-judgment (director; judging-checkpoint-completion model)

- **Target:** checkpoint CP2 (p2_plan.md): 2.A–2.E plus the CP1 folds CP1-J-001 and CP1-J-002.
- **Lines:** `feat/ani-pg-p2a` (2.A, H-high), `feat/ani-pg-p2b` (2.B harness, H-mid), `feat/ani-pg-p2d` (director:
  2.B machine, 2.D, 2.E; merges `feat/ani-pg-cp1fix`), all from the CP1 freeze 7ef3e34/561e2ba;
  `feat/ani-pg-p2f` (director: the 2.A engine findings; from p2d 7ef4fbc, merges p2a at e62277c) is the CP2
  integration line.
- **Stance:** a helper's PASS is evidence, not truth; every row cites an inspectable artifact.

## Verdict (self): PASS (CP2 merge 6d0b0ae; every row and gate PASS; tribunal pending)

## Judgment matrix
| Task | Requirement | Evidence | Result |
|---|---|---|---|
| 2.A-1 | mutation gate: each L1–L8 hunk reverted makes a generated property fail; table | `p2a_mutation_gate.json` (`p2a_mutation_gate.py`, patches in `mutants/`, shasum-restored): L1 I8 (K1), L2 I1 (K3), L3 I2 (K3), L5a/b/c I7 (K1, via R-D `c.bare`), L6 I2 (K5), L7a I7b (K1), L7b I7 (K1), L8 I7 (K5), M-ORIGIN I8; L4a survives the tier and leaves its corpus row green, so under R-B it is no substitute and no evidence; L4 is killed through L7b (fails the L4 corpus row and the tier; §11.3) | PASS |
| 2.A-2 | I7 over the PR budget in jsdom and the browser tier; nightly in CI | jsdom PR budget green on p2f (default suite 733/733 at 23c8389); 1000 seeds green with no open finding (`cp2_fix_J005_sweep1000.log`: 35/35, exit 0, at the CP2 tree; corrected after CP2-J-005, the older `p2f_*_sweep1000.log` show 32+3 and 34+1 expected failures before F14/F16/F18); browser `layout_seq` C 32/32, W 32/32 (H-high, p2a); nightly `ANI_SEQUENCE_SEEDS` job in CI (p2a) | PASS |
| 2.A-3 | §11.3 lists the alphabet and pair matrix as implemented | 979f8f5 (R-C split) + p2a 35bc836 (R-D `c.bare` in K1/K2, one `ANI_DEV_LAYOUT_UNCAPTURED`, I7) merged in 31ac807; §11.3 findings sentence names no open set | PASS |
| 2.A-F | the engine findings the tier found are fixed in P2 (2.A ruling), each minimized row a regression row; no model guard hides an engine defect | p2f: 59c7494 (F4, F5), abe04cf (F12), 4a4b53e (F11), a17de98 (F1, F3), 2f78c38 (F7, F9), b5bc7a5 (seed 77), 2cc1395 (rows flipped, F5 guards deleted), 82141b7/833d2bf/b34fa12/e428d1e (F10, F6), f7c6d61 (F2, §6-09); F8 fixed by CP1-J-001; after the p2a merge (31ac807): 03c64ae (F14: a release takes a same-size re-layout's new A), 23c8389 (F16: a nested pair takes its enclosing pair's fade clock, §5.8-07), harness fixes 730269b (key restores in its task) and a822bca (F18: a release with nothing to land leaves the node at rest; §5.10 'ended' row). `findings.ts` FINDINGS = []; `p2f_engine_findings.log`: before 7ef4fbc 12 fail incl. 2 hangs, after 8b69c5d 13/13 PASS; the F2 jsdom unit row and seq row fail with the fix reverted; layout 659/659, React 152/152, spec_check 276/270 mapped, controls 16/16; changeset `layout-sequence-findings.md`; full browser suites at 8b69c5d: C 314/314, W 312/312 + 2 CDP skips (`p2f_browser_chromium.log`, `p2f_browser_webkit.log`) | PASS |
| 2.B-1 | one phase enum; "a flush is never queued without the capture it owes"; no behaviour change for passing orderings | 1d9a9b4 `flush_schedule.ts` (phases idle/mount-pending/flush-queued/flushing; owed capture taken immediately before the first flush); `flush_schedule.test.ts` 11/11, a mutant skipping the owed capture fails 5/11; React jsdom 121/121; React browser suites C+W green except J26, whose pinned warning was the W3 risk-4 defect (D10) | PASS (machine) |
| 2.B-2 | permutation matrix (720 orders × StrictMode × mount/reveal × React 18.3/19): I4, I5, I7, captures == flushes | 3233a88 harness (wrapper tally; 6 units × 720 orders × StrictMode × initial/reveal/toggle) + 4635b21 tiers; on the machine (p2d) React 19.2.1 and 18.3.1 103/103 with the full 720; PR tier = identity + reverse + greedy family covering all 120 ordered triples (9 orders, asserted); `ANI_ORDERING_FULL=1` nightly on 19 and 18.3 (test.yml) | PASS |
| 2.B-3 | eight named W3 risks, each failing on a seeded mutant of the phase rule | `p2b_mutants_p2d_final.log` (flush_schedule.ts / context.ts restored by shasum each row): S1 owed capture and S10 nothing owed kill cases 1–8; S14 (D10) 4/4b, S7 5, S9 6, S17 2/5/7/8; S4 (commit()'s one-flush guard) equivalent: `#run` enforces it, the commit guard only saves a microtask. Case 4b (J26 shape) fails on the 7ef3e34 adapter, passes on the machine | PASS |
| 2.B-4 | §7.3 documents the ordering contract | 1d9a9b4: ARCHITECTURE §7.3 "Capture/flush ordering" + the re-creation sentence | PASS |
| 2.C | rule ids, rows.json, `pnpm check` script, negative control, findings owned | bb0ded9 (H-mid): 275 rules of §4–§10 (bullet/paragraph/row units, exact quotes), `scripts/spec_check.ts` in `pnpm check` (fails on an unruled strong-keyword unit, a drifted quote, an unmapped rule, a missing test file/title or browser case, bad ids); deleting one mapping exits 1 (director probe); 14 negative controls. 574126f + 7177d71 (director): 13 findings ruled with dated rulings, 5 resolved with rows (F-01 velocity held to 1e-9, F-06 update rows + mutant, F-07 stale test removed, F-08 §11.2 case-name drift, F-10 module-boundary test), 8 open with owning tasks (2.A, 3.C, 3.D, 3.E, 3.G fold, 4.A); the check now enforces a status and a dated ruling per finding (16 controls) | PASS |
| 2.D-1 | one `adoptPresented`, one drawn-velocity source; scope.ts loses the copies | 8dfb1c3 (`HeldSize` + `adoptPresented(p, hold, rect, measured)`: three adoption copies and eleven size resets folded; scope.ts −178 lines); 8e1a8ba (`drawn_velocity.ts`: `originVelocity` replaces four formula copies; `carriesDrawnVelocity` replaces the plan's L3 condition) | PASS |
| 2.D-2 | a mutant of either function fails I2/I8 (2.A) | browser: without the rider clause → L_DRIVE_GESTURE fails; without the size term → L_DRIVE_2/3/FIX fail (`p2d_drawn_velocity_mutants.log`); 2.A tier (H-high T3): M-ORIGIN fails I8, M-L3 fails I2 | PASS |
| 2.D-3 | behaviour preserved | full browser suites after 8dfb1c3: C 277/277, W 275/275 (2 CDP skips); layout jsdom 575/575; deliberate convergences listed in 8dfb1c3 | PASS |
| 2.E | spike evidence at DPR 1/2/3 (C+W); decision recorded (O7 closed); chosen path with I8 green | 5d0e06c `layout_s4:S4_DPR{1,2,3}` (runner `deviceScaleFactor`): drawn ≤ 0.27 px, integer read ≤ 0.47 px, parent-relative candidate ≤ 0.0001 px in a flat parent but misreads an inner scroll entirely (3 px C / 2 px W); O7 closed in 01_decisions; `HOLD_OFFSET_QUANTUM` in `dom.ts`, cited by §5.10/§12/§11.2 and L-DRIVE-GESTURE G1; I8 via 2.A pending | PASS (I8 pending 2.A) |

## CP1 fold proof report
| Row | Correction | Changed | Verification | Result |
|---|---|---|---|---|
| CP1-J-001 (S1) | held participants are marked `wasHeld` at every batch, before classification (`heldParticipants`), so a held-only batch keeps the held history; thresholds, production reads and the true-positive path unchanged | c04a99a: `dev/uncaptured.ts`, `dev_checks.test.ts` (2 rows: held-only; participant inside a held element; each ends with a genuine miss warning once), `fp_corpus.ts` `HeldOnlyBatchThenPaint` | `cp1_fix_J001.log`: unfixed → both jsdom rows fail with the tribunal's "resized 100 × 0 px", the browser row fails C+W ("resized −612 × 0 px"); fixed → 13/13 jsdom, corpus 13/13 C+W; restored shasum 0a31d0d5 | PASS |
| CP1-J-002 (S2) | 1.A-3 is proven on a velocity-matched linear scene: the oracle's `c(τ) = B + (A − B)τ + kτ(1 − τ)²` has `k = v·D − (A − B) = 0` for `v = (A − B)/D`, so the first frame advances exactly `v·dt`; spring and X-ENGINE rows kept | 3978a16: `layout_drive:L_DRIVE_RELEASE_STEP`, ARCH §11.2 row | `cp1_fix_J002.log`: C+W −6.6667 px at 60 Hz and −3.3333 px at 120 Hz (= `v·dt`); an engine mutant whose release advances 0 on its first update fails C+W ("0 is not within 0.1 of −6.667"); scope.ts restored (43f762e0) | PASS |

Correction to cp1_judgment row 1.A-3: its "to first order" argument did not prove the literal bound; the row is
now satisfied by L_DRIVE_RELEASE_STEP (above), not by the spring scene.

## Gates
| Gate | Evidence | Result |
|---|---|---|
| vitest (default) | `cp2_gate_vitest.log` at 6d0b0ae: 195 files / 2270 tests | PASS |
| property tier 500 | `cp2_gate_property500.log`: `ANI_PROPERTY_RUNS=500`, 10 files / 44 tests | PASS |
| sequence PR budget | `cp2_gate_sequence.log`: 6 files / 37 tests, no open finding; 1000 seeds `cp2_fix_J005_sweep1000.log` 35/35, exit 0 (CP2-J-005 correction) | PASS |
| browsers C+W | `cp2_gate_browser_{chromium,webkit}.log` (run on p2f f099b5b, tree identical to 6d0b0ae): C 314/314, W 312 + 2 CDP skips | PASS |
| typecheck (`pnpm ts:typecheck`) | `cp2_gate_typecheck.log`: tsc core/layout/react, tests/browser, bench/layout exit 0 (web per J-008 unchanged by P2) | PASS |
| changed-file biome | `cp2_gate_biome.log`: 54 changed files since 561e2ba, error level clean | PASS |
| docs (§5.10, §7.3, §11.3, §12) | §5.10 Held read cost + 'ended' row, §5.8 Nested pairs (§5.8-07), §6-09, §7.3 ordering, §7.4 fade_nesting, §11.3; `cp2_gate_spec.log`: spec_check 277 rules / 271 mapped, exit 0; negative controls 16/16 | PASS |
| atomic commits, clean tree | `git log 561e2ba..6d0b0ae`; `cp2_gate_tree.log` clean apart from `.trace` records and `next-env.d.ts` (generated); also `cp2_gate_build.log`, `cp2_gate_react18.log` 14/152, `cp2_gate_node_tests.log` 8/8 | PASS |

## Deviations
- **DV-5** 2.D's `drawnVelocity(p)` is realized as the two pieces of knowledge the copies shared: the origin
  formula and the "carries its drawn velocity" rule (`drawn_velocity.ts`). Take's P4-C10 ancestor rule and the
  flush's product-rule map stay where they are measured; folding them would change measured behaviour.
- **DV-6** D10 (a re-created React scope owes its capture) changes J26's pinned warning to none; ruled by the
  director as the W3 risk-4 defect (I7), recorded in 01_decisions.
- **DV-7** 3.E's engine half (2b8562b) and 3.F (0e6e85e, 6deb2b5) on `feat/ani-pg-p3e` were done during P2's wait;
  they are P3 work, judged at CP3. 3.F found and fixed a retention defect (§9.5 new).
- **DV-8** 2.B's React 18.3 run exposed three react-package tests that assumed React 19's StrictMode state reuse
  (render candidates counted). They now assert the committed identity; `pnpm test:react18` runs the whole package
  on 18.3.1 in CI (8b5711b). useOwned is unchanged: its contract (the commit decides) held on both versions.
- **DV-9** 2.C moved from H-high to H-mid (00_plan §5 idle rule).
- **DV-10** 3.A moved from H-high's queue to the director (2535981 on p3e: tier0, 9 mutants); H-high keeps 3.A-FF,
  3.B and the 3.E curve. A P3 fold **3.G** (spec-gap rows F-03, F-04) is created by the 2.C rulings.

- **DV-11** 2.A's engine findings (F1–F12) were fixed in P2 on `feat/ani-pg-p2f` by the director (01_decisions,
  2.A integration rulings), not carried as open findings: two were S0 (a hang, a stack overflow), the rest S1
  against §4.5/§5.10/§5.8/§6. Two architecture sentences were added with their rows: §5.10 "Held read cost"
  (release B = last painted origin + camera shift) and §6 (an ended exit stays exiting until re-entry or unmount,
  rule §6-09). After the p2a merge, F14 and F16 were fixed the same way (F16 adds §5.8 Nested pairs, a rule the
  spec lacked); F18 and K3 seed 178 were oracle defects, fixed in the harness with a mutant each.

## Known failures carried forward
- none.
