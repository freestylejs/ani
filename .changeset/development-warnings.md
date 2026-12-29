---
"@freestylejs/ani-core": minor
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
"@freestylejs/ani-solid": minor
---

Development warnings: one form, one list, one page.

- **One form.** Every warning is `[ANI_DEV_<AREA>_<WHAT>] message <link>`, printed in development builds only and once for each thing it is about. It says what was measured and what to do, and the link leads to [the section of its code](https://freestyle-ani.vercel.app/en/docs/errors#development-warnings), which has the cause and the remedy. The new type `AniDevWarningCode` lists the codes.
- **What a type can stop is no warning.** A key or a name that cannot be drawn does not compile, so nothing is printed for it.
- **Layout measures, it does not guess.** The checks are the engine's, the same in every framework: a change no capture covered, a write to a property layout owns, an ancestor that does more than translate, a `position: fixed` descendant, focus inside a leaving shared element, a release before its commit. A change that moves nothing never warns.
- **A development and a production build** of core, layout, React and Solid. The `development` export condition (Vite, webpack and Next.js set it in development) loads `dist/dev`; every other condition loads the production build, which prints nothing and holds none of the words.
- Behaviour change: what `AnimatePresence` and `viewTransition` warn of is no longer printed in production.
- `group.stats.lastMovers` and the `metrics.movers` and `metrics.maxNodes` of every diagnostic say how near a change is to `maxNodes`, past which it jumps.
- React: `useLayoutTrigger()` makes the commits of a component animate its group without a participant of its own.
- `devWarn`, `devKey`, `noteOwnedWrite` and `ownedWritesOf` of `@freestylejs/ani-core/adapter` serve Ani's own packages.
