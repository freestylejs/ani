# Brief H-mid · CP0 folds J-003, J-004, J-007 (D8 runs)

Read again: briefs/00_common.md → `cp0_trial_result.md` (the CP0 tribunal: J-003, J-004, J-007 and their
"Robust correction mandate" and "Re-judgment evidence" columns; these are your definition of done) →
p0_plan.md §0.D acceptance 1 and §0.F acceptance 1.

## Why
The tribunal rejected CP0. Three of its rows are yours to repair with proof: the raw-console guard leaves out
the web package (J-003), changed-file Biome exits 1 on two formatter errors (J-004), and the five consecutive
runs per engine of the D8 cases are not inspectable (J-007). The fixes land on the P1 line and are re-judged
with CP1.

## Worktree
`/Users/june/Documents/project/freestylejs/ani-wt/p1r` (branch feat/ani-pg-p1r at 8c3260a = the integrated P1
line: P1.A, 1.B (yours), 1.C, 1.D, 1.E, 1.G merged). Dists built; unsandboxed shell. Your 1.B work is merged;
the clock's `disposed` was removed by the director (its `dispose()` stops and clears a loop that stays
usable), so the plan row now names every disposable except the clock.

## Tasks
1. **J-003.** `packages/core/src/__tests__/dev_warning_channel.test.ts` must cover `packages/*/src/**`
   including `packages/web/src`, with only the stated exclusions (tests, core's channel `core/src/dev.ts`).
   - List every raw `console.*` in `packages/web/src` and decide per site: a library-style warning goes
     through `devWarn` with a coded, documented warning (only if it really is one); demo/lab code that does
     not need to log stops logging. Report the list with your decision per site before large changes.
   - Negative control: a temporary raw `console.warn` added to one web source file makes the guard fail;
     removed, it passes. Record the command and both outputs.
2. **J-004.** Run `node_modules/.bin/biome check --diagnostic-level=error` on every file changed in
   `git diff --name-only --diff-filter=ACM 92eb0a4^ HEAD` (ts/tsx/js/mjs/json/css). Apply formatter fixes
   only (no assertion or tolerance change); show the diff is formatting-only and the check exits 0.
3. **J-007 (D8 part).** Five consecutive runs per engine (Chromium, WebKit) of each D8 case named by 0.F
   acceptance 1 (you fixed them in 1372b8f: list them), each run its own process, on this line. Record the
   exact command, the engine and version, and each run's outcome line in
   `/Users/june/Documents/project/freestylejs/ani/.trace/ani_production_grade/cp0_fix_J007_d8.log`.

## Verify
`npx vitest run --testTimeout=90000 packages/core/src/__tests__/dev_warning_channel.test.ts` plus the
targeted web tests you touch; `cd packages/web && npx fumadocs-mdx && npx next typegen && npx tsc --noEmit
--skipLibCheck`; biome as in task 2.

Rules: no git, no sub-agents, port 3311 is not yours, only this worktree. Report per 00_common, with a proof
section per J-row (changed files, commands, outputs, mapping to the tribunal's re-judgment evidence).
