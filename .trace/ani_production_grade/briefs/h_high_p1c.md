# Brief H-high · P1 task 1.C Engine dev checks (reassigned from the director, 2026-11-14)

Read again: briefs/00_common.md → 01_decisions.md (D1, D2, D6, O2, Q-C, D7) → p1_plan.md §1.C (acceptance =
definition of done) → ARCHITECTURE §7.5 and §2.4/§4.2/§4.6 (you wrote them; they are the authority) →
strategy/findings.md S3, L4, L5, L7, L8.

## Why
D1 replaces a React-only MutationObserver heuristic with one measured-truth engine check. That single
check serves vanilla, Vue, Solid, Svelte and React, and it cannot misfire on paint-only writes. Your 0.E
corpus (fp_corpus.ts) and the bed gate are the judge: S3 and the Mail UNCAPTURED known failures must flip
to clean. L4/L5/L7/L8 and their positive controls must keep their verdicts.

## Phase A: design only (now; the CP0 freeze is in progress)
Read only. Do not edit any file except your design note.

Write `.trace/ani_production_grade/p1c_design.md` (≤ 2 pages) with:
1. **Module and classes.**
   - `packages/layout/src/dev/`: `UncapturedChangeCheck`, `GeometryChecks`, and a core dev write ledger.
   - Show the interfaces and where the scope injects them. They are injected only when `DEV`, through
     one seam, with no new god-functions in scope.ts.
2. **The exact hook points in `scope.ts`.** Use function names, not line numbers:
   - the flush read phase (baseline: offset boxes read in the same reflow);
   - capture open/consume (coverage);
   - hold exclusion;
   - add/first flush (Q-C checks).
   Explain why each adds no forced reflow and no production read (O2: `stats` unchanged).
3. **The Ani-owned write ledger.**
   - Which core and layout writers note `(target, property)`, and how DEV-only stripping is guaranteed.
   - How it survives unbind and is cleared at delivery.
4. **Message, subject and dedup per (code, participant).** Include the React remedy naming
   `useLayoutTrigger()` first (D6; the hook itself is 4.B, so the remedy text may name it now since the
   docs already do).
5. **Deletion list in the React adapter (hard migration).**
   - `context.ts`: `OWNED_STYLE`, `authoredStyle`, `canonicalStyle`, `movesLayout`, `TRIGGER_WARNING`,
     the `holds` map, `heldTarget`.
   - What replaces each one's role, if any.
6. **Test plan mapped to each acceptance item.**
   - jsdom unit tests for the logic: no geometry claims.
   - Real-browser rows in fp_corpus.ts: flip S3 to a passing row and add the true-positive rows.
   - The `__ANI_DEV__ = false` production test.
   - The §7 count tests stay green.
7. **Risks.**
   - MutationObserver delivery timing versus flush and capture.
   - Text nodes and characterData.
   - Shadow roots.
   - Cross-document participants.

## Phase B: implementation (after the director sends the branch)
The director creates a worktree from the CP0 commit and messages you its path. Implement there per your
design note and p1_plan §1.C, then report per 00_common with failing-first evidence.
Rules: no sub-agents, no git, port 3311 is not yours, and tests run only in your worktree.
