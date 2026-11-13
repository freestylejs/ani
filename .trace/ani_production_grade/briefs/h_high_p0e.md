# Brief H-high · P0 task 0.E (bed smoke gate + false-positive corpus)

Read again: briefs/00_common.md (no sub-agents or forks; no git; port 3311 is the director's) →
p0_plan.md §0.E (acceptance = definition of done) → strategy/findings.md rows L4, L5, L7, L8, S2, S3.

## Why (teleology)
The lab beds exist to find defects in real browsers. A bed that renders blank, warns, or no longer
reacts to its gesture is a regression nobody sees today. 0.E turns every bed into a blocking,
deterministic gate (G4: browser harness, manual clock where the bed accepts `clock`). It also pins each
fixed trigger-check false positive as a real-browser row so 1.C (the engine dev checks that replace the
React heuristic) is judged against the same corpus.

## Boundary
- New files only:
  - `tests/browser/cases/ios_beds.ts` (smoke gate + table check);
  - `tests/browser/cases/fp_corpus.ts` (false-positive corpus);
  - registration lines in the harness index or run.ts (whatever registers case modules; read run.ts);
  - a short "Bed smoke gate" paragraph in `tests/browser/README.md`.
- You may read anything under `packages/web/src/components/ios/**` and `packages/web/src/app/ios/**`.
  Do NOT edit components. If a bed needs a test hook (e.g. a `clock` prop it lacks), report it as a gap
  with the file and the line instead of editing.
- Rendering with app CSS: inject the CSS text into the harness page (read how run.ts bundles; import the
  .css files as text through the bundler's loader if available, else read them in the node side and
  pass them in). Tailwind utility classes the beds may use are a known limit: state which beds depend on
  them and how you handled it.
- Known failures:
  - The S3 row (custom property → paint-only declaration) is owned by 1.C.
  - Notifications, Mail and Swipe, when they fail for S2/S3, are owned by 1.B/1.C.

  Each known failure is expressed as an explicit, named `knownFailure: { owner, warning }` entry that
  asserts the exact current warning, so the row fails loudly when 1.C fixes it. Never express one as a
  skip.
- Note from 0.D: dedup is now per (code, subject). Count warnings with that in mind.

## Verify (outside the sandbox, targeted)
- `node tests/browser/run.ts --browser chromium --case 'ios_beds:*'` and `--case 'fp_corpus:*'`, then
  the same in WebKit.
- Mutation evidence (acceptance 2):
  1. Temporarily change the Mail root selector `.ani-ios.ani-ios-mail` → `.ani-ios-mail` in the bed's CSS.
  2. Show the gate failing.
  3. Restore the selector, then show `git diff --stat` for that CSS file is empty.
- Runtime per browser.

## Report
Per 00_common, plus:
- per-example probe table (id, probe, assertion);
- known-failure table (id, owner, exact warning);
- runtime;
- any bed that needed a hook you could not add.
