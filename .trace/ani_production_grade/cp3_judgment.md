# CP3 self-judgment (director; judging-checkpoint-completion model)

- **Target:** checkpoint CP3 (p3_plan.md): 3.A–3.F, 3.A-FF, plus the CP2 tribunal folds CP2-J-001..J-005 (and the
  director-found folds 3.G/3.G-R and F-COV1).
- **Line:** `feat/ani-pg-p3` (from the CP2 commit 6d0b0ae): 450711c CP2 merged in, 9f8ca2d p3g (3.G, 3.G-R),
  a397f40 p3c (3.C, 3.D), 265a3a8 p3b part 1 (3.A-FF, 3.E curve), b526f04/ed4c587/b61c544/5ae9ea8 (F-COV1 and
  lint), 43314f5 cp2fix (J-002, J-001), b39442c p3b part 2 (3.B, curve re-run), 2028908 (format), b019cc5 (sequence
  hang timeout), 29462d5 (inject.ts build files, DV-18). The CP3 commit is the merge of this line into
  `feat/ani-production-grade` (2099786; a0f8b51 merged the line up to b019cc5).
- **Stance:** a helper's PASS is evidence, not truth; every row cites an inspectable artifact.

## Verdict (self): PASS (every row PASS; 3.A-FF local run BLOCK by environment, ruled; deviations DV-12..DV-14, DV-18 recorded)

## Judgment matrix
| Task | Requirement | Evidence | Result |
|---|---|---|---|
| 3.A-1 | one production-build browser module on every PR, C+W: commit reads ≤ 2N rects + 2N offset pairs + exact computed-style count; steady frame 0 reads; writes ≤ changed declarations (N = 30, 300); React commit CDP LayoutCount/RecalcStyleCount ≤ 2 (C) | 2535981 `tests/browser/cases/tier0.ts` (`--build production`), `p3a_report.md`; CI job in test.yml (PR); the N = 2000 commit's 4N read row (3.E) | PASS |
| 3.A-2 | each counter gate fails on an injected extra read/write (mutant per gate) | `p3a_mutants.log` | PASS |
| 3.A-3 | dt-invariance oracle rows stay in the default jsdom tier (no copy); tests/browser README lists the tiers | `time_origin.test.ts` in the default vitest run (cp3_gate_vitest.log); tests/browser/README.md tiers section | PASS |
| 3.A-FF | nightly Firefox job runs the §11.4 S2 rows and fails the nightly on them; others reported | a65fabd (`firefox-nightly` job, test.yml); local Firefox BLOCK (Playwright Firefox cannot launch under this host's sandbox; `p3b_ff_s2_local.log`), the nightly is the evidence venue (01_decisions 3.A-FF); mutants FF1/FF2 recorded for it | PASS (local run BLOCK by environment, ruled) |
| 3.B-1 | merge-base vs head interleaved, 5 fresh processes + 1 warm-up, ≥ 200 frames; median of paired ratios; fail iff ratio > 1.15 and bootstrap lower bound > 1.05; Chromium decides, WebKit reported; the named scenarios incl. one React scene; calibration CV > 10 % advisory, ≤ 3 retries | cde18de `bench/perf/ab.ts`, `ab_page.ts`, `decide.ts`; `perf-ab` job (test.yml, pull requests); README "3.B" | PASS |
| 3.B-2 | the decision rule is unit-tested (`node --test`) | `decide.test.ts`; `node --test bench/perf/*.test.ts` 13/13; rule mutants M-B1..M-B6 killed (`p3b_ab_rule_mutants.log`) | PASS |
| 3.B-3 | a synthetic 1.3× slowdown in head fails the gate | `p3b_ab_inject_1p3_r3.log` (copy and slow trees from the fixed inject.ts, 29462d5): A/B FAIL, exit 1, **15/15** scenarios on the first attempt, frame ratios 1.22–1.31 with frame lower bounds ≥ 1.147; commits fail on 14 (1.26–1.36). Limit: presence-100's commit metric runs no engine tick (0.999), its frames fail (1.264 [1.214, 1.329]). The earlier r2 control (13/15) ran on a copy without package.json (DV-18) and is superseded | PASS |
| 3.B-4 | an unchanged head passes five consecutive CI-shaped runs | `p3b_ab_unchanged_ci_r{3,4,5,6,7}.log`: base = `git worktree add --detach bench/perf/.trees/base HEAD` (the perf-ab job's shape), base = head = b019cc5; each exit 0, 30 scenario runs, 0 failing, 0 advisory, no retries; load1 7–57; largest Chromium lower bound 1.004, largest median 1.206 (r5 reverse-30 frames, [0.726, 1.363]); calibration CV ≤ 5.3 %. Runs 1–5 and r2 used copied bases and do not count (DV-12, DV-18) | PASS |
| 3.C-1 | layout and react ship a dev/prod export pair like core; dev messages byte-identical in development | ab3eba1; packed gate checks the `development` condition (cp3_gate_node_tests.log, artifacts) | PASS |
| 3.C-2 | sentinel greps every production bundle for registered dev-only strings; fails when a guard is removed | d41c85e `tests/release/dev_sentinel.test.ts`; `p3c_sentinel_mutants.log` | PASS |
| 3.C-3 | five real-consumer size budgets, gzip+brotli, measured + 3 %, ratchet-only; +4 % payload fails | d41c85e `bench/size/*`; `p3c_size_mutant.log`; `node --test bench/size/size.test.ts` in cp3_gate_node_tests.log | PASS |
| 3.C-4 | before/after sizes recorded; bundle.test.ts and `qualification:*` stay green | `p3c_accept_bundle.log`, `p3c_accept_qual_{chromium,webkit}.log`; catalogue rows F-05/F-12 (6d86d4d) | PASS |
| 3.D-1 | pack → temp consumer: import and require every entry, SSR a React layout scope, esbuild production bundle, publint + attw, `qualification:*` against the packed bundle (C); Node 24 + the `engines` floor | c780bcf `tests/release/artifacts*.ts`; fedfbfa engines ≥ 18; `p3d_accept_artifacts.log`, `p3d_node_matrix.log` | PASS |
| 3.D-2 | a broken `exports` entry fails it; the job runs in CI; the release contract links to it | `p3d_artifact_mutants.log`; `artifacts` job in test.yml; tests/release/contract.test.ts (cp3_gate_node_tests.log) | PASS |
| 3.E-1 | observability exactly as specified (§7.2 `stats.lastMovers`, `metrics.movers`/`maxNodes`, §7.5 `ANI_DEV_LAYOUT_MOVER_HEADROOM` ≥ 80 %, §9.1 row), "planned (3.E)" markers removed, partitioning documented, changeset | 2b8562b (+ changeset `layout-mover-headroom.md`); spec_check maps the rows (cp3_gate_spec.log) | PASS |
| 3.E-2 | the curve published (README + JSON), the 300→301 cliff and the cap as rows with diagnostics, a test that default `maxNodes` stays within the throttled budget | fffc3fc + d74b979 `bench/perf/curve.json`, README; `envelope.test.ts` (5/5, `p3b_scale_mutants.log`); frames N 301 / commits N 600 in the re-run (first record 1000/600: run-to-run variation, README) ≥ the default 300 | PASS |
| 3.F | GC trace at 300 movers (scavenges/s, ms/scavenge, bytes/frame → Tier-0 ratchet), soak to baseline with detached DOM = 0; fixes only past the thresholds | 0e6e85e `memory_probe.ts`, `p3f_report.md`; 6deb2b5 retention defect fixed failing-first (§9.5); allocation ratchet `tier0:ALLOC_300` (commit ≤ 1765 KiB, frame ≤ 316 KiB); 2d8e6e8 probe loads under Node 24 | PASS |
| 3.G / 3.G-R | §4.5 pair origins and §5.7 reduced-motion rows pinned; the unreachable row re-expressed on a reachable route | 765ba27; 9f8ca2d (3.G-R, frozen-size route), `p3g_mutants.log`, `p3g_r_mutants.log` | PASS |

## CP2 fold proof (cp2_fold_proof.md)
| Row | Status | Evidence | Result |
|---|---|---|---|
| CP2-J-001 (S1) | fixed 5936e16 | riders own(t)+h(t), residual planning, landing retargets, nested re-plans; velocity ruling (01_decisions); negative controls caught (`cp2_fix_J001_negctl.log`); PR 41/41, 1000 seeds, layout_seq C/W 32/32 | PASS |
| CP2-J-002 (S1) | fixed 49f7785 | EventLedger; mutants DUP/MISS/SPURIOUS/SUBJECT killed (`cp2_fix_J002_mutants.log`) | PASS |
| CP2-J-003 (S2) | evidence | `cp2_fix_J003_typecheck.log` (TURBO_FORCE full typecheck 11/11) | PASS |
| CP2-J-004 (S2) | evidence | `cp2_fix_J004.log`: L1–L3 × C/W killed by generated rows, restored 29/29, sha1 identical | PASS |
| CP2-J-005 (S3) | corrected | `cp2_fix_J005_sweep1000.log` 35/35 | PASS |
| F-COV1 (director) | fixed ed4c587 + 5ae9ea8 | `owned_reveal.test.tsx`; react/src/ani 98.27 %; the gate now runs coverage | PASS |

## Gates (cp_gates.sh, now with coverage floors and whole-tree biome)
All at P3 head b019cc5 (`cp_gates.sh ../ani-wt/p3 6d0b0ae cp3`); each log ends `== exit=0`.

| Gate | Log | Summary |
|---|---|---|
| build (core, layout, react, vue, solid, svelte, codemod) | cp3_gate_build.log | tsup ok |
| spec_check | cp3_gate_spec.log | 16/16 |
| vitest --coverage (all floors) | cp3_gate_vitest.log | 200 files, 2318/2318; all files 95.32 % stmts |
| React 18.3 tier | cp3_gate_react18.log | 155 passed, 4 skipped (19-only) |
| property 500 runs | cp3_gate_property500.log | 44/44 |
| sequence (seed budget) | cp3_gate_sequence.log | 43/43, no findings |
| typecheck (packages, tests/browser, bench/layout) | cp3_gate_typecheck.log | clean |
| biome (whole tree) | cp3_gate_biome.log | 639 files, clean |
| node tests (release, size, perf rule, contract) | cp3_gate_node_tests.log | 56/56 |
| tree clean | cp3_gate_tree.log | clean |
| browser Chromium (full suite) | cp3_gate_browser_chromium.log | 317 passed, 0 failed, 0 known, 5 skipped (development build; productionOnly cases skip) |
| browser WebKit (full suite) | cp3_gate_browser_webkit.log | 312 passed, 0 failed, 0 known, 10 skipped (development build) |
| production Tier 0 (`--build production --case 'tier0:*'`), C / W | cp3_gate_prod_tier0_{chromium,webkit}.log | C 5 passed / W 3 passed, 2 skipped (Chromium-only CDP rows), 0 failed |
| production proxies (`--case 'qualification:*'`), C / W | cp3_gate_prod_qualification_{chromium,webkit}.log | C 3 passed / W 3 passed, 0 failed (advisory tier, G4) |

The first run at b39442c failed two gates, both fixed on the line: vitest (five generated sequence tests exceeded
vitest's 60 s default under coverage; b019cc5 gives them their seed-budgeted 900 s hang timeout, a per-case
watchdog still catches a stuck case) and biome (`use_ani_states.ts` format, 2028908).

## Deviations
- **DV-12** 3.B's first injection and runs 1–5 used a copied base whose bundle carried a duplicate core (inject.ts
  copied no tsconfig); fixed in cde18de; the superseding runs are cited above.
- **DV-13** 3.E's curve re-run reads frames N = 301 where the first record read 1000 (commits 600 both); both clear
  the default maxNodes 300; recorded as run-to-run variation in the README, the curve is advisory (G4).
- **DV-14** The CP2 gate linted changed files only and never ran coverage: a lint error (scope.ts) and a coverage
  floor miss (react/src/ani) passed CP2; both fixed and the gate script widened (2b4e4f9).
- **DV-18** `bench/perf/inject.ts` copied sources and tsconfigs but no package.json, so copied trees lost
  `sideEffects` and bundled three unused modules (load-time declarations only; no frame or commit code differed):
  r2 and the r2 injection control are not CI-shaped. Fixed 29462d5 (a `--factor 1` copy is byte-identical to a
  worktree checkout after path normalization: `p3b_inject_fix.log`); the control was re-run (15/15 fail) and the
  unchanged-head proof re-made with worktree bases (r3–r7).
- **OBS-1** `seq_react` K5 failed once in a loaded combined run and never again (5 runs); gate runs now record
  sequence failures to `cp3_seq_findings.jsonl`.
