# Bundle size gate

Decision O4: size gates real consumer bundles, ratchet-only.

Seven entries (`measure.ts`): `core-raf-minimal` (`ani`, `rafTimeline`), `layout`
(`createLayoutGroup`, `createPresence`), `react-layout` (`@freestylejs/ani-react/layout`),
`adapter-react` (`useAni`, `useTimeline`), `gesture` (`createPointerSession`,
`createVelocityEstimator`), `react-gesture` (`@freestylejs/ani-react/gesture`) and `everything`
(core, layout and react/layout).
Each is bundled by esbuild from the built packages (`pnpm build` first), minified, browser
platform, the production condition (no `development`), React external. gzip (level 9) and
brotli (quality 11) are measured; both must fit the entry's budget in `budget.json`.

- Budget = measured + 3 %, rounded up (`budget.ts`).
- Ratchet: `node bench/size/check.ts --update` only lowers budgets. A budget rises only by
  editing `budget.json` with `approvedBy` set to a changeset that carries a line
  `size budget: <entry> <reason>`; `size.test.ts` fails a raise without it.
- `pnpm size` prints the table; `pnpm test:size` is the gate and its mutant (a payload that
  adds 4 % gzip fails; 2 % passes). `ANI_SIZE_INJECT=<percent>` injects the payload by hand.
- `tests/release/dev_sentinel.test.ts` is the companion gate: no development text in any
  production bundle.
