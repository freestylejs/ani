---
"@freestylejs/ani-react": major
---

Ani v1 for React (see the `v1-core` changeset for the release shape).

- **Breaking: core is a peer dependency** of `@freestylejs/ani-react` (it was a dependency), so one copy of core's clock and warning channel serves the page. Install `@freestylejs/ani-core` beside the adapter.
- **Breaking: explicit entries.** The `"./*"` export pattern is removed: the entries are `.`, `./layout` and `./gesture`. The optional peers are `@freestylejs/ani-layout` of the same release and `@freestylejs/ani-gesture` `^1.0.0`.
- The layout entry imports its helpers from `@freestylejs/ani-layout/adapter`.
- **Breaking: presence on one clock.** `usePresence` runs its exit and watchdog on an explicit `clock` option, else the enclosing `LayoutGroup`'s clock, else `defaultClock`; `usePresenceControl({ maxExit })` takes seconds (was `maxExitMs`) on the same clock and no longer arms a wall `setTimeout`.
- **Breaking: the `/gesture` entry follows `@freestylejs/ani-gesture` 1.0.0.** Its re-exported types change with the gesture surface (`surface/react-gesture.txt`): `startTranslation`, `startScale` and `startRotation` are replaced by `travel`, `zoom` and `turn` (begin-relative); `Clock` and the `clock` option of `Tap` and `LongPress` become `Timers` and `timers`. The hooks themselves keep their names and signatures.
- `useFollow`'s options (`FollowOptions` and `resolver`) accept `undefined` as not given.
