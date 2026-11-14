# Brief H-mid · P4 task 4.D Remaining beds: Messages context menu (new), Folder and App Store (polish)

Read again: briefs/00_common.md → strategy/final.md Phase 4 → p4_plan.md §4.D (acceptance = definition of done)
→ 01_decisions.md ("4.A rulings", O8, G4) → packages/web/src/components/ios/README.md → packages/gesture/README.md
(the package your drags must use) → tests/browser/cases/ios_beds.ts (the 0.E bed smoke gate) and
tests/browser/cases/qualification.ts (your 4.C proxies) → tests/browser/cases/fp_corpus.ts (the FP corpus).

Worktree `../ani-wt/p4d`, branch `feat/ani-pg-p4d` = 4.A (feat/ani-pg-p4a: `@freestylejs/ani-gesture`,
`@freestylejs/ani-react/gesture`, web beds migrated) + your 4.C (merged). Dists built (core, layout, gesture,
react). Reassigned from H-high (busy with 3.B and CP2-J-001).

## Why
p4_plan §4.D: the remaining beds become scene sources for 2.A's sequence model and 3.E's scale curve. A bed that
warns, is outside the smoke gate, or has no proxy row is not evidence of anything.

## Scope
- **Messages context menu (new bed, `ios_messages_menu.tsx`):** long-press a message bubble → the bubble lifts
  (layout handoff to a focused copy above a dimmed, blurred backdrop is the iOS behaviour; use layout's shared
  element / presence, not a hand-written tween), a reaction bar and an action menu present; drag across the menu
  to highlight, release on an item to choose, release outside or Escape to dismiss; keyboard path (context-menu key
  / Shift+F10, arrows, Enter, Escape) with focus moved by the bed, not by layout (§8 focus rule, A5 recipe).
  Pointer ownership through `usePointerDrag` (`@freestylejs/ani-react/gesture`); the long-press threshold and the
  slop are the bed's product policy (put pure helpers beside the other iOS policy in `interaction_math.ts`, with
  unit tests). Register it in the lab (`lab.tsx`, `index.ts`, the README table), the smoke gate (`ios_beds.ts`),
  and the FP corpus where the corpus pattern applies.
- **Folder and App Store (polish):** warning-free in development (no `ANI_DEV_*` during their smoke runs, asserted
  by the gate's existing console capture), and built on `@freestylejs/ani-gesture` wherever they drag (today they
  may not drag at all; do not add a drag the iOS original does not have).
- **Proxy rows:** a `qualification:*` row for each of the three beds (event → first DOM write; release → first
  moving frame where a release exists) through your 4.C machinery; refresh the report only through
  `pnpm qualification:proxies` when the machine allows (it is advisory, G4).
- Unit/jsdom tests for the new bed's state machine (long-press, drag-highlight, release-choose, dismiss, keyboard,
  unmount mid-press), React 18.3 tier included.
Blocked: engine source (`packages/core|layout|gesture/src`, `packages/react/src`): an engine or package
disagreement is a finding to report with a minimal repro, not to fix; port 3311; git; ui-kit. No new known
failure (§4.D acceptance).

## Report
Per 00_common: files, each acceptance item's evidence (command + summary line: smoke gate C+W, FP corpus, unit and
18.3 tiers, typecheck incl. web (`npx fumadocs-mdx && npx next typegen` then web's own `tsc`), biome), proxy rows,
findings with repros, open risks. Logs `.trace/ani_production_grade/p4d_*.log`.
