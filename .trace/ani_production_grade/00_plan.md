# 00 — Phase plan: Ani production grade (Phase Based Plans model)

## 최종 목표 (Final goal)
Ani satisfies, exactly and under one final authority, every contract in its revised authority documents
(ARCHITECTURE.md, NATIVE_QUALITY.md, package READMEs, API.md, docs site, errors.mdx), realizing
strategy rulings R1–R8 and Phases 0–4. Every behaviour is proven at code level by deterministic
unit/integration/e2e tests. CI gates make a regression in correctness, developer signals, performance,
size or the published artifact impossible to merge silently. The moat is preserved: numbers-only core,
explicit engines, spec-as-contract, truthful degradation, thin adapters.

**Done means:** every task below is PASS in its checkpoint tribunal; the full suites are green on
Chromium and WebKit; the documentation-drift re-run finds zero unresolved drift; the final review rubric
passes; the remaining BLOCKs (device qualification, O8) are explicit.

## 1. Task charter
- **Goal:** realize strategy/final.md R1–R8 and Phases 0–4 as code + docs + tests, hard-migrated.
- **Constraints:**
  - the moat guardrails (briefs/00_common.md);
  - V2 locked decisions;
  - the authority order G2;
  - no push, no publish;
  - every behaviour change is failing-first tested.
- **Non-goals:**
  - new animation features beyond the strategy;
  - ui-kit;
  - npm publishing;
  - device certification claims;
  - a `layoutEnter` option (D5);
  - geometry caches, workers or WASM.
- **Accepted side-effects:**
  - public API changes listed in 01_decisions (D3, D4, D6, `disposed` getters, ani-gesture package,
    `useLayoutTrigger`);
  - removal of the web app's private gesture code;
  - removal of the React dev MutationObserver heuristic;
  - spec rewrites of §4.5/§5.10/§7/§11.3.
  Each is recorded in CHANGELOG/changesets.

## 2. Boundary map
- **Allowed:** `packages/{core,layout,react,vue,solid,svelte}/src/**` and their docs/configs, new
  `packages/gesture/**`, `packages/web/**` (examples, docs content, next config), `tests/**`, `bench/**`,
  `.github/workflows/**`, root configs/scripts, `.changeset/**`, `CONTRIBUTING.md`, `GATE_AMENDMENT.md`,
  `.trace/ani_production_grade/**`.
- **Blocked:**
  - anything under a `ui-kit` directory;
  - `node_modules`;
  - git history rewriting;
  - pushing or publishing;
  - `~/.claude` settings.
- **Integration points:**
  - core ↔ layout: the `DEV` flag, `devWarn`, the clock;
  - layout ↔ react: scope `capture/flush/update/take`, presence link;
  - react ↔ web: examples;
  - harness ↔ src aliases;
  - CI ↔ scripts.
- **Blast radius:** scope.ts (~8 kLOC) changes are the highest-risk. Each engine change ships with oracle
  rows; the full browser suite runs at every checkpoint.

## 3. Phase plan table
| Phase | Objective | Planned changes (tasks) | Verification | Rollback point | Exit result |
|---:|---|---|---|---|---|
| P0 | Authority & foundation | 0.A authority revision (drift) · 0.B land L1–L8 · 0.C source-linked dev loop · 0.D coded warning channel · 0.E bed smoke gate + FP corpus · 0.F timing policy | docs drift matrix resolved for revised sections; vitest + targeted browser; smoke gate runs per lab id | branch tip before CP0 commits | CP0 tribunal |
| P1 | Contract corrections | 1.A time-origin rule R1 · 1.B stable ownership R3 · 1.C engine uncaptured-move check R2/D1 · 1.D drive promises R4/D3 · 1.E springConstants D4 · 1.F all beds warning-free (known failures removed) | dt-invariance oracle; X-ENGINE gate; StrictMode identity tests; FP corpus green; full suites | CP0 commit | CP1 tribunal |
| P2 | Correctness program | 2.A model-based sequence testing with hold ops + mutation gate · 2.B adapter phase machine + ordering permutations · 2.C spec consistency audit · 2.D single-source derived quantities · 2.E S4 spike → fix or bound (O7) | generated properties fail on each reverted L-fix; permutation suite; audit map complete | CP1 commit | CP2 tribunal |
| P3 | Production hardening | 3.A Tier-0 deterministic gates (3.A-FF: nightly Firefox job gating the §11.4 S2 rows, Q-F) · 3.B Tier-1 relative A/B gate · 3.C dist/dev for layout+react, sentinel, size ratchet · 3.D packed-artifact gate · 3.E scale envelope + cap observability · 3.F allocation measure → fix | gates fail on injected regressions (mutation of each gate); packed consumer import/SSR | CP2 commit | CP3 tribunal |
| P4 | Ecosystem & qualification | 4.A ani-gesture package + migration · 4.B ergonomics (useLayoutTrigger, recipes, A3 warning) · 4.C production qualification proxies (≥ 30 samples, simulated 120 Hz) + device BLOCK record · 4.D remaining beds (Messages context menu, Folder, App Store) | package tests + bed smoke; proxies report; docs examples run | CP3 commit | CP4 tribunal |
| P5 | Final review & release readiness | 5.A full suites green · 5.B drift re-run = 0 · 5.C final rubric + changesets · 5.D final tribunal over P0–P5 | all gates; final tribunal | CP4 commit | FINAL tribunal |

Detailed tasks, validation procedures and checkpoint gates live per phase in `p{N}_plan.md`, written
when the phase opens (P0 now). Each `p{N}_plan.md` holds, per task: requirement, files/boundary, owner,
acceptance criteria, validation procedure (commands), and the checkpoint inventory.

## 4. Execution protocol (Strict Execution Pipeline + pipelined tribunals)
1. Open phase N: write `p{N}_plan.md` (tasks, valid, checkpoint). Folding rule: any task the CP(N−1)
   tribunal FAILED is added to phase N's inventory with its remediation order.
2. Execute tasks in phase N. The director owns core algorithms and modules. Helpers (≤ 2 concurrent,
   reused) take separable tasks with a brief in `briefs/`.
3. Phase checks: targeted tests per task, then the full suites (vitest, browser Chromium + WebKit,
   typecheck, lint).
4. Self-judgment: the director writes `cp{N}_judgment.md` with the judging-checkpoint-completion model
   (authority set, judgment matrix, defects), then repairs recursively until the self-judgment passes.
5. Freeze: atomic checkpoint commit(s) `cp{N}` on the branch (commit-procedure model).
6. Chief Justice: codex `gpt-6.1-sol` / `xhigh` runs in a git worktree at the checkpoint commit
   (`../ani-wt/cp{N}`, node_modules symlinked). It writes `cp{N}_trial_result.md` (verdict, judgment
   matrix, defects, defect disposition, FIX guide). ≤ 2 tribunals run concurrently.
7. Proceed to phase N+1 without waiting. When a trial arrives: on PASS, record it in 03_progress.md; on
   FAIL, fold its remediation into the current phase (step 1) and include the failed rows in the next
   checkpoint's inventory, with a fix proof report.
8. Crash safety: `03_progress.md` is updated after every task and checkpoint (state, commits, running
   helpers/tribunals, next action).

## 5. Ownership
- **Director:** 0.A, 0.B, 1.A, 1.B, 1.C, 1.D, 2.B, 2.D, 2.E, 3.E (engine part), 3.F, 4.B (hook +
  warning), integration, every checkpoint.
- **Helper H-mid (Sonnet 5.5 high, reused):** 0.C, 0.F, 1.E, 3.B, 3.C, 3.D, 4.C, docs recipes.
- **Helper H-high (Opus 5.5 high, reused):** 0.D, 0.E, 2.A, 2.C, 4.A, 4.D.
- Assignments may move between helpers when one is idle. Briefs name the exact files each helper owns.
