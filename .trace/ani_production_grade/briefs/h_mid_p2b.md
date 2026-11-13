# Brief H-mid · P2 task 2.B (harness part): adapter ordering permutations

Read again: briefs/00_common.md → strategy/final.md Phase 2 → strategy/logic.md **W3** (the component set, the
permutation matrix, the eight named risks) → p2_plan.md §2.B (acceptance = definition of done) →
`packages/layout/ARCHITECTURE.md` §7.3 (React adapter) and §4.1–§4.2 (capture/flush) →
`packages/react/src/layout/context.ts` (the scope: `touch`, `commit`, `add`, `run`, `initialCapture`/
`initialPending`, `queued`, `generation`, `touched`) → the existing React layout tests
(`packages/react/src/__tests__/`, `packages/react/src/layout/__tests__/` if present) and how React 18.3 is
tested today (`tests/browser/cases/react_layout_r18.ts`, any vitest alias for React 18).

## Why
L8 (a presence that commits before the first participant queued a capture-less first flush) was fixed by one
more flag in the scope. W3 says the remaining orderings are untested and lists eight that can still break. The
director will replace the flags with one phase machine (`idle → mount-pending (capture owed) → flush-queued →
flushing`, rule: "a flush is never queued without the capture it owes"). Your harness comes first: it must
pass on today's adapter (no behaviour change is allowed), and it is the proof that the machine changes nothing
that works and closes what does not.

## Worktree
`/Users/june/Documents/project/freestylejs/ani-wt/p2b` (branch feat/ani-pg-p2b at 7ef3e34 = the CP1 merge;
dists built; unsandboxed shell). Allowed: new test files under `packages/react/src/layout/__tests__/` or
`packages/react/src/__tests__/`, test-only helpers beside them, and (only if a row needs real layout)
`tests/browser/cases/`. Blocked: `packages/react/src/layout/context.ts` and every other production source (the
machine is the director's), core and layout sources, docs.

## Tasks
1. **Instrumentation without production API.** Count, per scope: captures taken, flushes run, and capture-less
   flushes (the engine's `capture-less-flush` diagnostic / `ANI_DEV_LAYOUT_*` warnings), plus every console
   output. Use what exists (`stats.captures`, diagnostics, the coded dev channel) or a `vi.spyOn` on the
   created group; add nothing to the public surface.
2. **Permutation matrix.** The W3 component set {AnimatePresence P, participant X, participant Y, Portal(X'),
   Suspense(Z), nested AnimatePresence P2} in all 720 sibling orders × StrictMode on/off × {initial mount, later
   reveal (Suspense resolve or a state toggle that mounts the set)} × React {19, 18.3 if vitest can load it;
   otherwise report how, and run 18.3 through the browser tier}. Assert per case: I4 (every flush after a
   registering commit has its capture; zero capture-less flushes), I5 (after unmount every participant's `style`
   is byte-identical to its pre-mount value), I7 (zero warnings and diagnostics), and captures == flushes (no
   orphan capture). Measure the wall time; if the full matrix exceeds 60 s in jsdom, propose a reduction with
   its rationale before cutting.
3. **Eight named cases**, one per W3 risk (1 Portal after presence; 2 Suspense reveal; 3 several LayoutGroups,
   same `layoutId` in sibling groups, `add` to a second scope; 4 StrictMode replay × `initialPending` ×
   `recreate()`; 5 nested AnimatePresence + outer unmount draining `members` while a run is queued; 6 group
   created by a later participant after a presence-only mount; 7 abandoned concurrent render leaving
   `touched`; 8 `mode="wait"`/popLayout entering child in a later commit). Each case states the ordering and the
   expected capture/flush counts. If a case fails on today's adapter, that is a finding: keep it failing (mark
   it `it.fails` with the finding text) and report it; do not change production code.
4. **Mutants of today's phase rule** (applied by hand in your worktree, reverted after, each run recorded):
   e.g. drop the pending initial capture in `run`, drop the `queued` early return in `touch`, skip the
   `generation` check, reset nothing in `recreate`. For each named case, at least one mutant it kills; a table
   mutant → killing case(s). Restore `context.ts` byte-identical (shasum before/after).

## Verify
`npx vitest run --testTimeout=90000 <your files>`; `node_modules/.bin/biome check --diagnostic-level=error` on
your files; `npx tsc --noEmit -p packages/react` (or the package's typecheck script).

## Report
Per 00_common: files, matrix size and wall time, the eight cases with their counts, any finding (case failing
today, with the ordering), the mutant table with shasums, residual risks. Rules: no git, no sub-agents, port
3311 is not yours, only this worktree.
