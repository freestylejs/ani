# Brief H-mid · Diagnosis: core engine_agreement seeds 10771392 and 10764540 (P2 correctness, report-only)

Read again: briefs/00_common.md → strategy/final.md (R8, Phase 2 "correctness program") →
packages/core/src/API.md (RAF/WAAPI engine contract, loops, `iterations`, zero-length segments).

## Why
`engine_agreement` asserts that one description gives the same values on the RAF and WAAPI engines
(explicit engine choice is part of the moat; their agreement is a proof obligation). Your nightly
extension found two generated trees where they disagree. A disagreement is either an engine defect
or an oracle/tolerance defect. Which one decides the fix and its authority row.

## Boundary
- Report only: **do not edit `packages/core/src/**` (except a new test file, below) or any doc.**
- Work in the main tree (no one edits core there now). Put any throwaway scripts in your scratchpad.
- You may add ONE new test file, `packages/core/src/__tests__/property/engine_agreement_seeds.test.ts`.
  It holds the two minimized trees as fixed regression cases, written so they fail today. The director
  will land it with the fix.

## Tasks
1. Reproduce both seeds deterministically, outside the property loop (fixed tree, fixed sample times).
2. Minimize each tree: the smallest description that still disagrees. Print the description.
3. For each one:
   - State which engine is wrong and why, against the API.md sentence that defines the behaviour
     (quote it). Two examples: the order of a zero-length jump at a loop boundary; the value "just
     before t" of a timing segment.
   - If the spec is silent or ambiguous, say so and propose the exact sentence.
4. Locate the code path in each engine (file:line) that produces each value.
5. Propose the minimal fix (no code edits) and the risk to other cases.

## Report
Per 00_common:
- minimized trees;
- per-engine values;
- spec quotes;
- code locations;
- proposed fix;
- the new test file and its failing output.
