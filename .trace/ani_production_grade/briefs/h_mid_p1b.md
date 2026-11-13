# Brief H-mid · P1 task 1.B Stable ownership (reassigned from the director, 2026-11-14)

Read again: briefs/00_common.md → 01_decisions.md (R3 in strategy/final.md, O3, G1, D2) → p1_plan.md §1.B
(acceptance = definition of done) → strategy/findings.md S2 → `packages/react/src/ani/owned.ts` and its users
(`use_follow.ts`, `use_timeline.ts`, `use_ani_states.ts`).

## Why
S2: StrictMode's effect replay disposes the object `useOwned` created, and the reconnect pass then uses the
disposed follower. Six iOS beds log `ANI_DEV_DISPOSED_USE` (asserted today as known failures owned by 1.B in
`tests/browser/cases/ios_beds.ts`). A core library must keep one instance across React's replay without leaking
on real unmounts, and every disposable must say whether it is disposed, so no consumer ever reads a private
field (the Folder bed casts to `_disposed`).

## Worktree
`/Users/june/Documents/project/freestylejs/ani-wt/p1b` (branch feat/ani-pg-p1b at 57d75e7 = the integrated P1
line: P1.A time origin, 1.E springConstants, the bench rewrite). Dists are built; node_modules linked. Use the
unsandboxed shell for every edit and test there. Do not touch `packages/layout/src/dev/**`,
`packages/react/src/layout/context.ts` or `tests/browser/cases/fp_corpus.ts` (H-high, 1.C) or
`packages/core/src/ani/raf/follow.ts` beyond adding the `disposed` getter (the director is changing its
`set()` time origin in another worktree; keep your hunk minimal so the merge is trivial).

## Step 0 (verification of your bench work on the integrated line, small)
Re-run the five-scene deterministic bench in this worktree, Chromium and WebKit, 1 run, the same command as
before (`node bench/layout/run.ts --engine … --scene s-reorder --scene s-sheet --scene s-card --scene s-island
--scene s-bulk --runs 1 --out <scratchpad>`). Report the per-scene G1–G13 lines and the invocation verdict
(NOT CERTIFIED is expected; FAIL is not).

## Task 1.B (p1_plan §1.B)
1. `useOwned` defers `dispose()` by one microtask; a synchronous effect reconnect of the same slot (the
   StrictMode replay) cancels it. A dependency change disposes the previous committed object synchronously in
   the new slot's setup. A hide longer than a microtask disposes; reveal re-creates (the existing replace
   path, O3: correct, not identity-preserving). Keep `owned.ts` a small cohesive unit (one responsibility);
   document the lifecycle in its header comment.
2. `readonly disposed: boolean` on every core disposable and on `LayoutGroup`: RAF timeline, group, states,
   follower, WAAPI timeline, clock and presence handle. Types, API.md / README rows and the docs site page
   that lists each member are updated (00_common "Public API changes").
3. Delete the Folder bed's `_disposed` casts (`packages/web/src/components/ios/ios_app_folder.tsx`) in favour of
   `disposed`. Grep: no `_disposed` access outside its owning class anywhere in `packages/` and `tests/`.
4. Remove every S2 `knownFailure` entry from `tests/browser/cases/ios_beds.ts`: the beds must log nothing
   (the gate reports "no longer reproduces" while an entry stays).
5. A changeset (minor) for the `disposed` getters and the `useOwned` lifecycle.

## Acceptance (p1_plan §1.B, all with evidence)
1. A StrictMode test calls `set`/`jump` on the follower from a mount effect and asserts the same instance
   throughout, zero `ANI_DEV_DISPOSED_USE`, and that the mount-time jump survives. It fails before the change
   (show the failing output).
2. Dependency-change and unmount disposal tests (unmount awaits one microtask), including: a hide/reveal
   longer than a microtask disposes and re-creates.
3. `disposed` getters tested on every disposable (false → true on `dispose()`, idempotent).
4. Grep for `_disposed` outside owning classes is empty.
5. `ios_beds:*` in Chromium and WebKit: every bed clean with the S2 entries removed
   (`node tests/browser/run.ts --browser chromium --case 'ios_beds:*'`, same for webkit).
6. Targeted vitest for react, core (the touched modules), and web ios tests; per-package `tsc --noEmit` for
   core, layout, react, web (`--skipLibCheck`); biome on changed files.

Report per 00_common.
