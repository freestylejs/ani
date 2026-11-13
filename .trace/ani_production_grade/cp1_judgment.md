# CP1 self-judgment (director; judging-checkpoint-completion model)

- **Target:** checkpoint CP1 (p1_plan.md), inventory 1.A–1.H plus the CP0 folds J-001–J-008.
- **Frozen at:** branch `feat/ani-production-grade` after the merge of the integrated P1 line `feat/ani-pg-p1a`
  (commit hashes below; the merge commit is named in "Gates").
- **Stance:** a helper's PASS is evidence, not truth; every row cites an inspectable artifact. The CP0 tribunal's
  failed rows are re-proven here (section "CP0 fix proof report").

## Verdict (self): PENDING GATES

## Judgment matrix
| Task | Requirement | Evidence | Re-check by the director | Result |
|---|---|---|---|---|
| 1.A-1 | dt-invariance oracle, 30/60/120/144 Hz + 24 ms hiccup, 0.05 px, failing first | `packages/layout/src/__tests__/time_origin.test.ts` (6 scenarios × 5 schedules); `p1a_oracle_failing_first.log` | file read; vitest | PASS |
| 1.A-2 | X-ENGINE | moved to 1.G | — | see 1.G |
| 1.A-3 | first frame after a velocity release advances `v·dt` ±0.1 px at 60/120 Hz | time_origin rows "release with velocity after painted drag frames" at 60 and 120 Hz (0.05 px against the oracle, whose first step is `v·dt` to first order); L-DRIVE-1 first-frame check (`expectedBox(oracle, DT)`, 0.01 px) | — | PASS |
| 1.A-4 | §11.3 inverted mutation fails a named row | `layout_ops.ts` MUTATION: M7 "first update at dt = 0 regardless of its origin → L-DRIVE-1" | browser logs (Gates) | PENDING |
| 1.A-5 | helpers, L-DRIVE-1, bench oracles rewritten to R1, none weakened | 7fc8d57 (browser), 57d75e7 (bench: G2 release row + dt = 0 stall negative control; node --test 169/169) | `git show --stat` | PASS |
| 1.A-6 | full suites green | Gates | — | PENDING |
| 1.B-1 | StrictMode follower test: one instance, zero DISPOSED_USE, mount jump survives; failing first | `packages/react/src/__tests__/owned_lifecycle.test.tsx` (b73daa7); H-mid failing-first log (3/5 failed on old owned.ts) | file read | PASS |
| 1.B-2 | dependency-change, unmount (one microtask), long hide disposal tests | same file | — | PASS |
| 1.B-3 | `disposed` on every disposable (clock excluded by amendment) | `core/src/__tests__/disposed.test.ts`, `layout/src/__tests__/disposed.test.ts` (d835a50) | amendment recorded in p1_plan | PASS |
| 1.B-4 | no `_disposed` outside owning classes | grep (H-mid report; re-run at gates) | — | PENDING |
| 1.C-1 | FP corpus rows green in C+W | `fp_corpus:*` (ae990b6) | browser logs | PENDING |
| 1.C-2 | true positives once per participant, vanilla + React | same | — | PENDING |
| 1.C-3 | no observer in production | `layout/src/__tests__/dev_prod.test.ts` (`__ANI_DEV__ = false`); mutation `const dev = true` fails it (H-high) | file read | PASS |
| 1.C-4 | `stats` counts unchanged | §7 count cases in the browser suites; jsdom count tests | Gates | PENDING |
| 1.C-5 | 1.C known failures removed | ios_beds S3 entry removed (ae990b6) | Gates | PENDING |
| 1.D | one test per outcome + idempotence, DRIVE_RELEASE_ORDER, Maps bed on the promise, types | drive.test.ts D5 (10 rows, all failing first: `p1d_failing_first.log`), drive_outcome.test.ts; e916634; types in 49c8c1c | vitest; tsc | PASS |
| 1.E | follow + springConstants vs `Spring.at` grid ≤ 0.05 px; docs | `physics/__tests__/spring_constants.test.ts`; 76f895e, 109dfc4 | — | PASS |
| 1.F | no P0 known failure left; beds + corpus green with zero warnings under StrictMode | H-high p1f (pending) | Gates | PENDING |
| 1.G | D9; X-ENGINE C+W ≤ 0.5 px mid-interval and frame-aligned; failing first; core rows | 99d103e (follow.test D9 rows, 4 failing first: `p1g_follower_failing_first.log`), d199f0a (X-ENGINE, 4 rows failing first: `p1g_xengine_failing_first.log`) | browser runs | PASS (C+W 0.083 px) |
| 1.H | one instant; seeds in core failing first; 500 tier green | 9cdf1ed; `p1h_failing_first.log` (5/7 failed); `p1h_property_500.log` (43/43) | re-run at gates | PENDING |

## CP0 fix proof report
| Row | Correction | Changed | Verification | Result |
|---|---|---|---|---|
| J-001 | ARCH §4.5 painted hold, §10 D8 start rule (80327f8); L-DRIVE-1 row + §10 kill-switch take exception (0bde766); UNCAPTURED per participant (errors.mdx, 9399c65) | ARCHITECTURE.md, errors.mdx | drift re-check (cp1_drift_recheck.md) | PENDING |
| J-002 | Firefox nightly gate → task 3.A-FF; p0_plan register points at 02_doc_drift §9 | 02_doc_drift.md, 00_plan.md, p0_plan.md | read | PASS |
| J-003 | guard covers web; demo shader logs removed; negative control | 563c079 | H-mid: fails with a temporary web `console.warn`, passes restored | PASS |
| J-004 | formatter-only fix | 83acd63 | changed-file biome exit 0 (H-mid); re-run at gates | PENDING |
| J-005 | task 1.H | 9cdf1ed | see 1.H | PENDING |
| J-006 | P-RUNS decision; p0_plan amended to 100/100/500 | 01_decisions.md, p0_plan.md | read | PASS |
| J-007 | Mail mutation re-run (H-high); five consecutive D8 runs per engine | `cp0_fix_J007_mail.log` (pending), `cp0_fix_J007_d8.log` (C 5/5, W 5/5) | logs | PENDING |
| J-008 | the real `pnpm ts:typecheck` in the provisioned main tree; web's own TS 5.9.3 after `next typegen` (the TS5101 came from running root TS 6 against web) | — | Gates | PENDING |

## Gates
| Gate | Evidence | Result |
|---|---|---|
| vitest (default) | | PENDING |
| property tier 500 | | PENDING |
| browsers C+W | | PENDING |
| typecheck (`pnpm ts:typecheck`) | | PENDING |
| changed-file biome | | PENDING |
| bench self-tests | node --test 169/169 on p1a | PASS |
| docs drift re-check of P1 rows | cp1_drift_recheck.md | PENDING |
| atomic commits, clean tree | | PENDING |

## Deviations
- **DV-1** 1.A's draft `deltaSince` (throws outside a tick) became `startDelta` (measures to `now()` outside a frame,
  one-frame clamp) by D7; p1_plan 1.A text amended to the ruling.
- **DV-2** 1.B: the clock has no `disposed` (its `dispose()` is a reusable reset); amendment in p1_plan.
- **DV-3** 1.H was a P2 task (2.F), pulled into P1 by the CP0 tribunal (J-005).

- **DV-4** CP1-D1 (changesets compute layout 1.0.0 / React 3.0.0 from the peer-dependent default) is not
  decided by the director: recorded as REL-1 (01_decisions.md), an owner decision for 5.C. No release happens
  in this program (G3).

## Pre-freeze findings (full browser suites on p1a before the p1f merge: `p1a_pre_cp1_{chromium,webkit}.log`)
| Finding | Engines | Cause | Fix | Proof |
|---|---|---|---|---|
| `waapi:W_ORIGIN` "the first frame started at τ = 0" | C | the run predates 1bc5414 (W_ORIGIN judges D8 against the flush's own t₀ reads) | already on p1a (merge 9c343e4) | targeted re-run: C+W PASS |
| `react:OwnerAbortedRender`, `react_layout_r18:OwnerAbortedRender` "expected 0, received 1" | C+W | 1.B defers an unmount's disposal one microtask; the case read `clock.size` synchronously | ad60561: await that microtask | C+W PASS |
| `showcase:DragRejectedReorderRelease` raw `ANI_DEV_DRIVE_RELEASE_ORDER` | C+W | the docs-site drag list released from a microtask or a layout effect, between a render's capture and its flush (a §5.10 contract violation that 1.D made visible) | f1d807e: the up event requests the reorder, then releases (the React README's order); the case asserts the accepted-slot announcement | `showcase:*` C+W 18/18 PASS |
| CP1-D6 L-DRIVE-ORDER had no browser case | — | — | fa334de `layout_drive:L_DRIVE_ORDER` | C+W PASS (0.0000 px); negative control: suppressing the warning fails it ("expected 1, received 0"), scope.ts restored (shasum 43f762e0…) |
| CP1-D2..D5, D7..D9, §9 follower row | — | drift (cp1_drift_recheck.md) | 1da3304, eca5bad, bb7b4b6, 818baa9, fa334de (D5); 02_doc_drift §9 row | read |

## Known failures carried forward
- none planned; any found at the gates is listed here with its owner.
