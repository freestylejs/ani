# Brief H-mid · follow-ups to 0.F (main tree), then P1 task 1.E `physics.springConstants` (own worktree)

Read again: briefs/00_common.md → 01_decisions.md (D4, D7, G1) → p1_plan.md §1.E (acceptance = definition of done).

## Part 1 — 0.F follow-ups (main tree: /Users/june/Documents/project/freestylejs/ani)
Director rulings on your report:
1. **Case counts.**
   - `ANI_PROPERTY_RUNS`: default (unset) = **100**, pull requests = **100**, push to main = 100, nightly = 500.
   - Reason: no gate may be weaker than before the policy, and the generator-health guards (`expectShare`) must run on every local and PR run.
   - Keep `expectShare()` gated at ≥ 100, and update its comment accordingly.
2. **Per-test timeouts.** Remove the redundant per-test `60_000` timeouts in `packages/react/src/__tests__/use_ani.test.tsx:85` and `bindings.test.tsx:50`. The global hang detector covers them.
3. **Nightly failures.** The two nightly seeds (10771392 opacity, 10764540 x) are registered as a P2 core-correctness defect owned by the director. Do not touch core for them.
4. **Verify.**
   - The property suite at the default.
   - The two react test files.
   - The YAML parses.

## Part 2 — 1.E in the worktree `/Users/june/Documents/project/freestylejs/ani-wt/p1e`
The worktree is on branch `feat/ani-pg-p1e` from a7427c9; node_modules are linked inside the worktree. The sandbox blocks writes there, so use the unsandboxed shell for edits and tests. Never run git.

**Authority.** The text is already written in the main tree's `packages/core/src/API.md` (search `springConstants`) and `packages/web/content/docs/core-api/follow.mdx`. Implement exactly that contract: `physics.springConstants(spring | { duration, bounce? }, mass = 1) → { m, k, c }` with `m = mass`, `k = m·ω₀²`, `c = 2·m·ζ·ω₀`, computed from `Spring.omega` / `Spring.zeta` (`packages/core/src/physics/spring.ts:164-176`). Do not re-derive ω or ζ.

**Design.**
- One function in the physics module, exported through the existing `physics` namespace.
- Validation: invalid input (a non-finite or ≤ 0 `mass`, invalid spring options) throws `AniError('ANI_INVALID_CONFIG')`, consistent with `physics.spring`. A `Spring` instance is accepted as is.
- Types: a `SpringConstants` interface `{ readonly m; readonly k; readonly c }`, the same shape `follow({ spring })` accepts. Read follow.ts for the exact type and reuse it if one exists.
- Hard migration: delete every hand copy of this conversion and migrate the callers. Grep `packages/web/src/components/ios/` (`device.tsx`, `interaction_math.ts`, `ios_maps_sheet.tsx`, `ios_notifications_stack.tsx`, `ios_photos.tsx` reference omega/zeta) and the docs examples.

**Acceptance (p1_plan.md 1.E).**
- An oracle test in core drives a manual-clock `follow` with the returned constants against the closed form `Spring.at`.
  - Grid: duration ∈ {0.25, 0.4, 0.55, 0.8} × bounce ∈ {−0.3, 0, 0.15, 0.3}.
  - Sample at t ∈ {k·16 ms} until settle, and require ≤ 0.05 px. State the follower's integrator and step in the test.
  - It must fail first: show it failing against a deliberately wrong conversion (e.g. `c = m·ζ·ω₀`) and include the output.
- Unit tests for validation and for `Spring` vs options input.
- The web component tests in `packages/web/src/components/ios/__tests__` pass after the migration.
- `npx tsc --noEmit -p packages/core` and `-p packages/web` pass. For web, first build core's dist inside the worktree (`cd packages/core && npx tsup`).
- Add a changeset entry (`.changeset/core-spring-constants.md`, minor) in the worktree.
- Do not edit docs in the worktree: the main tree already has them. If the implementation must deviate from the doc text, stop and report the exact sentence.

## Report
Per 00_common, with evidence per acceptance item, the failing-first output, and the list of migrated call sites.
