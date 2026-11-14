# Brief: H-mid, P2 task 2.C — spec consistency audit (logic W6)

**Worktree:** `ani-wt/p2d` (branch `feat/ani-pg-p2d`, head 4635b21). No git, no commits, no sub-agents, port 3311
untouched, targeted tests only.

**Pre-requisites.** Re-read `strategy/` (final, devcycle, api, perf, logic; W6 is in logic) and p2_plan.md §2.C.
The purpose: ARCHITECTURE.md is the top authority (G2). A normative sentence that no test pins can drift
silently, which is exactly how the CP0/CP1 defects were found. 2.C makes "every rule has evidence" a mechanical
check.

## Requirement (p2_plan 2.C)
Every normative sentence (must / starts / first / exactly / never, and equivalent normative statements: "is",
"keeps", "resolves", "reports" when they state a contract) of `packages/layout/ARCHITECTURE.md` §4–§10 gets a
rule id. `packages/layout/spec/rows.json` maps rule id → test row(s) → oracle → mutation (if any). A script run by
`pnpm check` fails when a rule id has no row. Contradictions, missing implementations, and tolerances looser
than the spec are listed as findings with owners.

## Design (director's rulings)
- **Rule id:** `§<section>-<nn>`, e.g. `§4.4-03`, numbered in document order within each subsection.
- **Row shape** (JSON, one object per rule):
  `{ "id", "section", "quote", "rows": [ … ], "oracle"?, "mutation"?, "note"? }`.
  - `quote` is an exact substring of the sentence, at least 40 characters, copied verbatim (whitespace may be
    normalized).
  - A `rows` entry is one of:
    - `{ "vitest": "<repo path>", "name": "<exact test title or a unique substring>" }`
    - `{ "browser": "<module>:<CASE>" }`
  - `oracle` names the oracle function or helper, if the row checks against one (`__tests__/oracle.ts` and so on).
  - `mutation` points at a recorded mutant log line in `.trace/ani_production_grade/*.log`, if one exists.
- **Check script** `scripts/spec_check.ts`, run with `node` (Node 24 runs TS directly, as `tests/browser/run.ts`
  does). It fails when:
  1. a normative sentence in §4–§10 has no rule, if you can detect normative sentences mechanically by the keyword
     list. If that is too noisy, the inventory is the JSON and point 2 is the drift guard; say which you chose and why.
  2. a rule's `quote` is no longer in ARCHITECTURE.md (the spec drifted from its row);
  3. a rule has no `rows` entry;
  4. a vitest file is missing, or the named title does not occur in it;
  5. a browser `module:CASE` is not exported by `tests/browser/cases/<module>.ts` (or re-exported, as
     `layout_ops` re-exports `layout_contracts`);
  6. ids are duplicated or out of document order.

  It prints one line per failure, with the id. Add it to the root `check` script, after biome.
- **Negative control:** `node --test` unit tests (e.g. `scripts/spec_check.test.ts`). Each must make the check
  fail: a deleted mapping, a drifted quote, a renamed test title, and a missing browser case (on in-memory
  copies). Add the file to an existing `node --test` script or a new one wired into `test:ci`.
- **Rules with no test today** are *findings*, not omissions. Give them `"rows": []` plus `"note": "finding
  F-nn"`, and have the check allow an empty `rows` only for an id listed in `packages/layout/spec/findings.json`
  (`{ id, kind: "missing-test" | "contradiction" | "looser-tolerance" | "missing-implementation", detail,
  owner }`). Use owner `"director"` unless the row obviously belongs to a P3/P4 task (name it). I rule every
  finding; do not change ARCHITECTURE.md or production source yourself.
- Tolerances: where a test's tolerance is looser than the spec's number (e.g. the spec says ≤ 0.01 px and the
  test uses 0.5), record a `looser-tolerance` finding with both numbers.

## Deliverables
1. `packages/layout/spec/rows.json`, `packages/layout/spec/findings.json`, `scripts/spec_check.ts`, the
   negative-control tests, and the `package.json` script wiring.
2. A report: rule count per section, mapped versus finding counts, the findings table, the check's runtime,
   negative-control results, and residual risks (e.g. sentences you judged non-normative, listed by section).

Biome `--diagnostic-level=error` must be clean on new files.
