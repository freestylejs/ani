# Bundle size gate

Decision O4: size gates real consumer bundles, ratchet-only.

Twenty-one entries (`measure.ts`): `core-raf-minimal` (`ani`, `rafTimeline`), `motion` (`ani.value` of
`@freestylejs/ani-core/ani`), `motion-browser` (`ani.value` and `ani.browser`), `motion-react`
(`useAni` of `@freestylejs/ani-react/next`), `motion-react-all` (all of it, and all of `ani`),
`motion-react-layout` (`@freestylejs/ani-react/next/layout`), `layout`
(`createLayoutGroup`, `createPresence`), `react-layout` (`@freestylejs/ani-react/layout`),
`adapter-react` (`useAni`, `useTimeline`), `adapter-vue` and `adapter-svelte` (`useAni`, `useTimeline`),
`motion-solid`, `motion-solid-all` and `motion-solid-layout` (the same of `@freestylejs/ani-solid`),
`gesture-pan` (a Pan-only consumer), `gesture` (`Pan`,
`Tap`, `LongPress`, `Pinch`, `Rotation`, `PointerTracker` and the kinematics), `gesture-kinematics` (the
kinematics alone), `gesture-scroll` (`ScrollModel` alone), `react-gesture`
(`usePan`, `useTap`, `useLongPress`, `usePinch`, `useRotation`), `solid-gesture` (the same) and `everything` (core, layout and react/layout). `size.test.ts` also checks that
the Pan-only bundle carries no other recognizer (gesture ARCHITECTURE G-11.2), and that a bare import of
every production entry of core, gesture and the framework bindings keeps nothing but numeric constants
(core ARCHITECTURE C-1.4): the small `adapter-*` and `gesture-*` entries hold only what they reach.
Each is bundled by esbuild from the built packages (`pnpm build` first), minified, browser
platform, the production condition (no `development`), React external. gzip (level 9) and
brotli (quality 11) are measured; both must fit the entry's budget in `budget.json`.

- Budget = measured + 3 %, rounded up (`budget.ts`).
- Ratchet: `node bench/size/check.ts --update` only lowers budgets. The accepted budget is the
  committed `budget.json` at the merge base (`baseline.ts`), not the `measured` values in the same
  file: a gzip or brotli budget above the baseline's fails, whatever `measured` was changed to, unless
  `approvedBy` names a changeset that carries a line `size budget: <entry> <reason>`. Unchanged and
  lowered budgets pass; an entry the baseline lacks is new and passes at measured + 3 %. A budget
  that is not measured + 3 % also needs the approval (`budget.ts`; `ratchet.test.ts`).
- Baseline ref: `ANI_SIZE_BASE` when set (CI sets it in the `test` job: the pull request's merge
  base, or a push's previous tip; the checkout is `fetch-depth: 0`). An unresolvable ref fails, and
  so does CI without `ANI_SIZE_BASE`; neither degrades to a pass. Locally the default is the merge
  base with `origin/main`, else HEAD (an uncommitted edit of `budget.json` is still checked). A file
  missing at the ref makes every entry new, and the gate prints that.
- `pnpm size` prints the table; `pnpm test:size` (`size.test.ts`, `ratchet.test.ts`) is the gate and its mutant (a payload that
  adds 4 % gzip fails; 2 % passes). `ANI_SIZE_INJECT=<percent>` injects the payload by hand.
- `tests/release/dev_sentinel.test.ts` is the companion gate: no development text in any
  production bundle.
