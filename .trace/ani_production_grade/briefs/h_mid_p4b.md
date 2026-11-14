# Brief H-mid · P4 task 4.B recipes (A4, A5, A8, A10) and the guide drift pass

Read again: briefs/00_common.md → strategy/final.md Phase 4 → strategy/api.md (C4, C5, C6, W6, W7) →
p4_plan.md §4.B (acceptance = definition of done) → 01_decisions.md ("4.B A3 ruling": A3 is closed by the existing
`ANI_DEV_LAYOUT_PRESENCE_OPACITY` warning, no code, subject per D2; D5 rules out `layoutEnter`).

Worktree `../ani-wt/p4b`, branch `feat/ani-pg-p4b` (the P3 line 265a3a8; dists built). Your 4.C is committed on
p4c (ecf191b, ab353a2). Do not touch p4c or p3 (the J-004 browser mutation run uses p3 now; do not run browsers
in p3 while it is active).

## Why
api W6/W7: the engine's remaining ergonomic traps are inherent (scale-FLIP, the drive port's ordering, frozen
props of a departing child), so they are taught, not hidden. A recipe that is not run as a test is a drift risk.

## Scope
Each recipe is a section in `packages/web/content/docs/guides/layout.mdx` (and API.md / the React README where the
API is listed) with one example that runs as a test (React, jsdom or the browser suite where geometry matters;
place tests beside the package they exercise, e.g. `packages/react/src/__tests__/recipes/*.test.tsx`):
- **A4 Resizing cards:** the counter-scale pattern: the card `layout: true`, text and children as their own
  `layout: 'position'` participants (the Island `Piece` idea), presence opacity on an inner layer (A3), and the
  read-cost note (one rect per participant per capture). The test proves the child is not stretched (its drawn
  scale is the identity at a mid frame) and the inner-layer presence produces no `presence-opacity` warning while
  presence on the participant itself does.
- **A5 the §8 focus rule** in the guide's Accessibility section, linking `focus-in-follower` (errors.mdx): the
  author moves focus; the test shows the skipped crossfade and the diagnostic when focus is inside the follower.
- **A8 `AnimatePresence custom`:** data, not an exit-variant resolver; read by `usePresence().custom`; the case
  is an exit direction that depends on a prop changed in the same render that removed the child. Document it in
  API.md and the guide; the test proves the departing child reads the new `custom`.
- **A10 mount-then-raise:** two flushes (mount at rest, then raise in a later commit / `useLayoutTrigger`), or a
  presence `enter`; never `layoutEnter` (D5). The test shows both routes animate and the single-commit attempt
  does not raise.
- Then a drift pass (analyzing-documentation-drift) over the guide sections you touched plus the A2 Photos recipe
  if present: claims vs code/tests; report the matrix; 0 open rows is the acceptance.
Blocked: engine source (`packages/*/src` outside tests) — an engine disagreement is a finding to report, not to
fix; port 3311; git; ui-kit.

## Report
Per 00_common: files, each recipe's test (command + summary line), the drift matrix, open risks.
Logs `.trace/ani_production_grade/p4b_*.log`.
