# P4 — Ecosystem & qualification (Phase Based Plans; drafted 2026-11-14 during P3, opens at the CP3 freeze)

**Phase goal.** Direct manipulation becomes an installable product with a fixed velocity contract, the layout
engine's remaining ergonomic traps are documented or warned about, and every native-quality claim is backed by its
proper evidence tier: production proxies where a proxy is evidence, an explicit BLOCK record where only a device is.

**Boundary.** Allowed: a new `packages/gesture/**` (`@freestylejs/ani-gesture`), `packages/react/src/gesture/**`
plus its `exports` entry (`@freestylejs/ani-react/gesture`, O5), `packages/web/src/components/ios/**` (migration
to the package), `packages/layout/src/presence*.ts` and the dev channel for the A3 warning, `tests/browser/**`,
docs (`packages/*/README.md`, `API.md`, `packages/web` docs content), `.changeset/**`, `.trace/**`.
Blocked: any change to layout's measured-geometry contract or read counts (Tier 0 must stay green unchanged); a
gesture dependency in core or layout (R7: "not inside layout or core"); `layoutEnter` (D5); device claims without
device evidence (O8).
**Non-goals.** Vue/Solid/Svelte gesture adapters (later, through the same session); real-device qualification
(O8 BLOCK: recorded, not faked); a group-level default `layout` (api W6 option c, owner did not request it).
**Rollback point.** The CP3 commit. **Owner decisions in force:** O5 (ani-gesture 0.1.0 after R1/R4; hook at
`@freestylejs/ani-react/gesture`), O8 (device qualification BLOCK), D5, D6, Q-F, G4. REL-1 stays open (5.C).

## 4.A `@freestylejs/ani-gesture` 0.1.0 and the migration (owner: H-high) — R7 step 2, devcycle W6
**Requirement.**
- **Package core**, framework-agnostic and peer-free (it imports neither layout nor core):
  - `createPointerSession(element, handlers)`: pointer capture, pointer id, axis lock and slop, cancel reasons, and
    a keyboard hook.
  - `createVelocityEstimator()`, pure. Its velocity contract is written against D7/D8/D9:
    - window, units (px/s) and final-up sampling, which matches the up-event release (f1d807e);
    - the output `{ x, y }` is exactly what `handle.release(velocity)` accepts.
- **Pure gesture math** moves from `interaction_math.ts`: `recordSample`, `sampleVelocity`, `rubberBand`,
  `finiteClamp`. The iOS-only math (`exposure*`, `sliderPose`, `swipeRelease`, `layoutSpring`) stays in web.
- **React hook** `usePointerDrag` at `@freestylejs/ani-react/gesture` (O5), a thin adapter over the session.
- **Migration:** web's iOS beds import the package; `use_pointer_drag.ts` and the pure math are deleted from web
  (hard migration, G1). `gesture_quality.test.tsx` moves with the code.
- **Package hygiene:** README, API section, changeset (`@freestylejs/ani-gesture` 0.1.0, `ani-react` minor), and
  `exports`/`sideEffects`. The 3.D packed-artifact gate and the 3.C size ratchet cover the new entry.

**Acceptance.**
- Unit tests of the session (capture, cancel reasons, slop, axis) and the estimator (window and units, against
  recorded traces).
- A browser case replays recorded pointer traces and asserts the release velocity within a stated tolerance.
- Every iOS bed stays green in the bed smoke gate (0.E), and web no longer has a copy of the moved code.

## 4.B Ergonomics: the A3 warning and the recipes (owner: director for the warning; H-mid for the recipes) — api W6/W7
**Requirement.**
- **A3:** in a development build, a typed coded warning (D2 channel) when a presence pose containing `opacity` is
  applied to an element whose `layoutId` crossfade is live; once per scope. Its `errors.mdx` entry says to put
  presence on an inner layer. (`useLayoutTrigger`, A1, landed in 1.C; D5 rules out `layoutEnter`.)
- **Recipes,** each a tested example:
  - A4: the "Resizing cards" counter-scale pattern, with the Island `Piece` participant plus an inner presence
    layer, and the read-cost note;
  - A5: the §8 focus rule, linking `focus-in-follower`;
  - A8: `AnimatePresence custom` semantics ("data, not an exit-variant resolver");
  - A10: mount-then-raise as two flushes, or a presence `enter`.

**Acceptance.**
- The warning's unit test fails without it, fires once per scope and is silent in production.
- Every recipe example runs as a test.
- A drift pass (analyzing-documentation-drift) over the guide sections reports 0 open rows.

## 4.C Production qualification proxies and the device BLOCK record (owner: H-mid) — perf W6/W7, O8
**Requirement.**
- **React production proxies:** at least 30 samples per metric on the five beds (`qualification:*` extended), in
  Chromium and WebKit, with the production build, run through the 3.D packed artifact.
- **Simulated 120 Hz:** the runner's frame-rate emulation, labelled "simulated" in every report.
- **Latency metrics in diagnostics:** event to first DOM write, release to first moving frame.
- **BLOCK record:** `NATIVE_QUALITY.md` gains a device-qualification table (iPhone ProMotion, 60 Hz iPhone, a
  240 fps camera) whose every row is BLOCK, naming the missing instrument. No row may read PASS without device
  evidence (O8).

**Acceptance.**
- A proxy report is reproducible from one command: samples, p50/p95 and the tier label.
- The BLOCK rows are present and linked from the README "Native quality" claims.
- A claim without evidence is a drift finding.

## 4.D Remaining beds (owner: H-high after 4.A) — ledger
**Requirement.** The Messages context menu, Folder and App Store beds, polished as scene sources for 2.A's
sequence model and 3.E's scale curve:
- each is warning-free, in the bed smoke gate, with a qualification proxy row;
- they are built on `@freestylejs/ani-gesture` where they drag.

**Acceptance.** Each bed passes the smoke gate (0.E) and the FP corpus; no known failure is added.

## Checkpoint CP4 — gate
- **Inventory:** 4.A–4.D, plus any CP3 tribunal folds.
- **Gates:**
  - package tests;
  - the packed consumer imports `@freestylejs/ani-gesture` and `@freestylejs/ani-react/gesture` (3.D);
  - Tier 0 unchanged;
  - bed smoke;
  - proxies report;
  - vitest (19 and 18.3), the property tier, both browser suites;
  - `pnpm ts:typecheck`; changed-file biome; `pnpm check` (2.C spec check).
- **Records:** docs drift 0 on the touched sections; `cp4_judgment.md`; atomic commits.
