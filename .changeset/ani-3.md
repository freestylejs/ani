---
"@freestylejs/ani-core": major
"@freestylejs/ani-layout": major
"@freestylejs/ani-react": major
"@freestylejs/ani-vue": major
"@freestylejs/ani-svelte": major
"@freestylejs/ani-solid": major
---

Ani 3: one grammar, and nothing beside it. `import { ani } from '@freestylejs/ani-core'` holds everything a motion is written with, and the API before it is gone. Version 2 was never published: this follows 1.x, and [Migrating from 1.x](https://ani.freestylejs.dev/en/docs/guides/migration) says what each name of it is now. `@freestylejs/ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one version number; `@freestylejs/ani-gesture` is versioned alone.

- **A definition is a plain value.** `ani.to`, `ani.sequence`, `ani.parallel`, `ani.stagger`, `ani.loop`, `ani.delay`, `ani.curve`, `ani.spring` and `ani.keyframes` know no element and no playing, so one definition is composed, exported and played by many.
- **`ani.value` and `ani.list` are state.** `to`, `set` and `scrub` say where they go, a turn keeps the speed they have, and each returns the timeline of that passage: `pause`, `play`, `seek`, `scrub`, `duration`, `finished`. Two timelines share a value key by key.
- **One word for the engine.** `engine: ani.browser` plays the same motion with Web Animations; the program does not change.
- **Components** have one hook for a value and one for a list, `useAni` and `useAniList`, with `useAniValue` to render from a value and `useAniEngine` to own an engine, under the same names in React, Vue, Svelte and Solid.
- **Layout and presence** take `transition` and `delay` where they took `motion`, and presence takes `{ enter, exit, initial? }` in any definition. `maxExit` is in seconds of the clock, and no wall timer remains.
- **Breaking: what came before is removed.** Of 1.x: `a`, `T`, the timelines and their classes, `createStates`, `createStyleSheet`, `compileToKeyframes`, the clock class, `AnimationClockInterface` (now `ClockLike`) and the event manager; `useAni` keeps its name and does something else. Of the unpublished version 2: `ani`, `rafTimeline`, `webTimeline`, `waapiTimeline`, `follow`, `rafGroup`, `createStates`, `createStyleSheet`, `timing`, `segment` and the functional nodes; `useTimeline`, `useFollow`, `useAniStates`, `useAniGroup` and `useAniRef`; the option `resolver` (`render` takes its place). There is no codemod: `@freestylejs/ani-codemod` is no longer part of the repository.
- **Breaking: explicit entries.** Core has `.`, `/ani` (the same names one by one), `/engine` (`FrameEngine` and the closed-form `channel`, for a renderer of your own), `/values`, `/testing` and `/adapter`; layout has `.` and `/adapter`; React has `.`, `/layout` and `/gesture`. The `"./*"` patterns are gone. The `/adapter` entries serve Ani's own packages and are stable within one release of the group only.
- **Breaking: core and layout are peer dependencies**, so a page has one clock.
- **Solid 2.** `@freestylejs/ani-solid` is written anew and does everything the React package does, `/layout` and `/gesture` included. Its peers are `solid-js` and `@solidjs/web` `^2.0.0`, and it needs Node 22.12 or later, as they do. Version 1 of the package stays for Solid 1.
- **Springs are physical everywhere**: `ani.spring({ duration, bounce })`, solved in closed form, so a value is the same at any frame rate and after any seek. `{ m, k, c }` is not read any more.
- **Types say it once.** What the types already say is not checked again at run time. What they cannot say still fails with an `AniError`: numbers out of range or not finite, keys a value does not have, a motion after one that never ends.
- **What cannot be drawn does not compile.** `bind(element)` and the `ref` and `style` of `useAni` take a value whose every key is a style; any other needs a `render`. A `render` that returns a name CSS does not have (`translateY`, `scaleX`, a slip) is an error at that name, and a value on `ani.browser` has no `scrub`. `Style` is the CSS a `render` returns, name by name.
- **Breaking: a number means one thing.** It is in px for every style that is a length (`gap`, `fontSize`, `letterSpacing`, `maxHeight` had no unit before), and has none for the names React lists and for custom properties. A key, a `render`, the first paint, `ani.browser` and `ani.keyframes` say the same in every framework. `zIndex` and other integers are written as integers.
- **Vue and Svelte follow `transition` and `count`** given as a getter, a ref or a store, as React and Solid do. Vue 3.2 or later is needed, as it was in fact.
- **Faster.** No measured path is slower than version 2, and most are faster: a frame of a list spends about a third less time, a spring's settling time is solved about twice as fast, and an endless loop on `ani.browser` uses no main thread.
- Fixed: an element that `popLayout` takes out of the flow while it still enters keeps the transform and the opacity it draws; a presence whose exit is turned back runs on the clock of the phase it is in; and a style React had rendered over is written again when the next phase starts.

size budget: layout physical springs, the native spring backend and the exact settle regimes; the entry is smaller than the last approved budget.
size budget: react-layout carries the layout entry's growth.
size budget: adapter-react the entry measures `useAniValue` and `useAniEngine` now; the hooks it measured before are gone.
size budget: adapter-vue the entry measures `useAniValue` and `useAniEngine` now; the hooks it measured before are gone.
size budget: adapter-svelte the entry measures `useAniValue` and `useAniEngine` now; the hooks it measured before are gone.
size budget: everything core, layout and react/layout with all of the above; about 8 % smaller than the last approved budget.
