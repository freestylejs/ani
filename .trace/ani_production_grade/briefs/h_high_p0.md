# Brief H-high · P0 tasks 0.A (authority revision, executing the director's decisions) then 0.D (coded warning channel)

Read again: briefs/00_common.md (updated: no sub-agents or forks; do everything yourself) →
01_decisions.md (now with Q-A…Q-H) → 00_plan.md → p0_plan.md (0.A, 0.D acceptance).

## Why (teleology)
- 0.A makes the documents the single final authority (G2): the implementation phases are judged
  against them. A wrong sentence becomes a wrong product.
- 0.D makes every developer signal a coded, documented, DEV-only fact channel (R2). Today three call
  paths even print in production (D10).

## Part 1 — 0.A: apply the revisions (you may now EDIT docs)
1. **Resolution column.** Add a `Resolution` column to every row of `02_doc_drift.md` §4:
   `Code` | `Doc` | `Test` | `Decision <ID>`, plus the owning task when code or tests must follow
   (e.g. `Doc → 1.A`). Then append a section `## 9. Implementation gap register`
   (`| Gap | Authority (doc §) | Owning task |`) listing every Doc-authority row the code does not
   satisfy yet.
2. **Revise the documents** per §8 of your drift report and the decisions. Normative content to encode
   (write it in the documents' own style and precision; keep §-numbering stable; add no "legacy" or
   "previously" wording):
   - **R1 time origin** (ARCHITECTURE §4.5, §5.10, §11.3, the L-DRIVE-1 row; core API.md `follow` per Q-A):
     - Every track has a time origin: the instant at which its B was true. Its first update advances
       by `min(frameTime − origin, dt)`, where `dt` is the clock's lag-smoothed delta; afterwards by
       `dt`.
     - From-rest track: origin = the clock's `now()` at the flush (a long block after the commit costs
       at most one frame of progress, not the block).
     - Node moving at the flush (retarget, reduced-motion re-plan, handoff from a moving node), or the
       release of a hold that a frame has drawn: B is the presented box of the last painted frame and
       origin = that frame's time.
     - A release of a hold no frame has drawn yet: from rest at the release instant.
     - Core follower: a `set()` from idle starts at the `set()` instant.
     - §11.3 mutation becomes: "start a track's first update at dt = 0 regardless of its origin"
       (must fail).
     - L-DRIVE-1: "first release update advances by the time since its origin".
   - **R2 / D1 / Q-C dev checks** (ARCHITECTURE §7 plus §4.2/§4.6/§2.4; react API.md; layout README
     diagnostics):
     - A development-only engine check reports a participant whose transform-free layout box moved
       ≥ 1 px outside a captured flush (`ANI_DEV_LAYOUT_UNCAPTURED`, per-framework remedies at the
       errors anchor; React names `useLayoutTrigger()` first, D6).
     - It also reports a non-translating ancestor transform at add/first flush and a fixed descendant
       at add (Q-C).
     - Held elements are excluded.
     - Dev probe reads are excluded from §7 counts and `stats` (O2); production counts are unchanged.
     - The React MutationObserver heuristic no longer exists (do not describe it).
   - **R3** (react API.md ownership line ~5, use_follow JSDoc wording in docs, use-timeline.mdx):
     - A synchronous StrictMode effect reconnect keeps the committed object (dispose is deferred one
       microtask and cancelled by the reconnect).
     - A dependency change disposes synchronously.
     - A hide longer than a microtask (Activity / Suspense re-hide) disposes, and reveal re-creates
       from the initial value (O3).
     - Core disposables and `LayoutGroup` expose a read-only `disposed`.
   - **R4 / D3** (ARCHITECTURE §5.10, layout README, react docs):
     - `release()`/`cancel()` return `Promise<LayoutDriveState>`, resolving with the hold's terminal
       state. Read `types.ts` `LayoutDriveState` and name the exact terminal members.
     - A recipe states that the detent/state commit (`update()`) goes before `release()`.
     - A dev warning `ANI_DEV_DRIVE_RELEASE_ORDER` fires when release runs with an open, unflushed
       capture.
     - The drive stays translate-only (say so).
   - **R5 / O6** (layout README `stats`, ARCHITECTURE budget section): `stats.lastMovers` and headroom in
     diagnostics metrics; a dev warning at ≥ 80 % of `maxNodes`; overflow stays all-or-nothing.
   - **R6 / O4 / Q-D** (`GATE_AMENDMENT.md`):
     - Delete GATE_AMENDMENT.md after moving its live `raf-group` gate criteria into the bench docs that
       own that gate.
     - Docs that quote bundle numbers cite the ratchet budgets of task 3.C, or carry no numbers.
   - **R7 / O5** (NATIVE_QUALITY, layout README port wording): gesture duties belong to
     `@freestylejs/ani-gesture` (pointer session + numbers-only velocity estimator), with the React hook
     in `@freestylejs/ani-react/gesture`.
   - **R8 / G4 / Q-E / Q-F** (`tests/browser/README.md` evidence tiers, ARCHITECTURE §11.1/11.2/11.6,
     public docs):
     - Evidence tiers: deterministic tiers block; proxies advise and carry a label.
     - Firefox per Q-F.
     - Withdraw "earned"/certified claims (Q-E).
     - Production proxies are labelled as bundling `src` until 3.D re-points them at packed artifacts.
   - **Q-B**: `'reduced'` is silent except the coded no-fit warning.
   - **S4 / O7**: state the held re-layout origin bound normatively now (≤ 1 CSS px from integer
     `offsetLeft/Top`). Task 2.E may tighten it.
   - **D4**: core API.md `physics.springConstants`.
   - **Q-G CHANGELOGs**: restore released sections to their text at the release commit (find it with
     `git log --oneline --grep "release: 0.2.0"`). Put later bullets into `.changeset/*.md` entries
     under the next version.
   - **Pure doc-stale rows**: revise the docs to the code (Code is authority), with the evidence you
     already cited.
3. **Files you may edit in Part 1:** `packages/layout/{ARCHITECTURE.md,NATIVE_QUALITY.md,README.md,CHANGELOG.md}`,
   `packages/react/src/API.md` and package READMEs/CHANGELOGs, `packages/core/src/API.md` and
   `packages/core` CHANGELOG, `packages/web/content/docs/**`, `tests/browser/README.md`,
   `bench/**/README*`, `README.md` (root), `GATE_AMENDMENT.md` (delete), `.changeset/*.md` (new), and
   `02_doc_drift.md`.
   **Do NOT edit** `CONTRIBUTING.md`: H-mid owns its dev-loop section now. Put the rows you would
   change in the gap register; the director applies them later.
   **Do NOT edit** any code in this part.
4. When Part 1 is done, report briefly (files + per-ruling summary), then continue to Part 2 without
   waiting.

## Part 2 — 0.D: coded warning channel (code)
p0_plan.md 0.D acceptance is your definition of done. Additions from the drift work:
- DEV-guard the production console paths (D10/Q-H).
- Give the existing `presence-opacity` warning (scope.ts ~6198, SD1) and the reduced no-fit warning
  (Q-B) codes.
- Check whether `devWarn`/`devKey` need exporting from core for layout and react. They are separate
  packages: use a public-but-internal export path consistent with how layout already imports `DEV` from
  core (e.g. the same entry), and document it as internal in the API docs.
- Dedup per (code, element) via `devKey`.
- Codes are named `ANI_DEV_<AREA>_<WHAT>`, consistent with the existing codes in
  `packages/core/src/error.ts`.
- Files you own in Part 2:
  - the warning sites in `packages/{core,layout,react}/src/**`; this phase you are the only editor of
    `packages/layout/src/scope.ts`, and you touch only its warn sites;
  - `packages/core/src/{error.ts,dev.ts,index.ts}` for the exports;
  - `packages/web/content/docs/errors.mdx`;
  - the new node test (put it under `tests/release/` or `packages/core/src/__tests__/`; pick the location
    whose runner already runs in `test:ci`);
  - tests that assert warning text.
- Verify:
  - vitest for core/layout/react, plus `packages/web/src/components/ios/__tests__`;
  - the browser cases that assert warnings (grep `console.warn`/`warn` in `tests/browser/cases`), run
    outside the sandbox for Chromium only, targeted;
  - `npx tsc --noEmit -p packages/<pkg>` per touched package.

Report per 00_common, with evidence per acceptance item.
