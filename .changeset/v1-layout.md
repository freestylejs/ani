---
"@freestylejs/ani-layout": major
---

Ani v1: the layout surface is explicit and pinned (see the `v1-core` changeset for the release shape).

- **Breaking: the adapter entry.** `mergeLayoutMotion`, `sameLayoutMotion`, `validateMotion`, `validateMotionLayers`, `reconcilePresence`, `settlePresence` and `hasDOM` leave the root entry for `@freestylejs/ani-layout/adapter`, which is not application API. `isActiveViewTransition`, `reducedLayoutMotion` and `cssEasing` are no longer exported.
- **Breaking: explicit types.** The root entry lists its types by name instead of `export type * from './types'`.
- `supportsLinearEasing` and `supportsViewTransition` stay public feature probes.
- Core is a peer dependency; the package exports exactly `.` and `./adapter`.
- **Breaking: the presence watchdog runs on the clock.** `PresenceOptions.maxExitMs` (wall-clock milliseconds) is replaced by `maxExit` in seconds of the presence's clock (finite ≥ 0 or `Infinity`, validated with `ANI_INVALID_OPTIONS`; default the exit's duration + 1 s, or 10 s when endless). It follows `timeScale`, stands still while paused or hidden and is driven by a manual clock's frames; no wall timer remains.
- **Breaking: `type: 'timing'` takes stateless curves only**, so `timing.spring` (now the physical, stateful spring) throws there: layout's physical spring is `type: 'spring'` with the same `{ duration, bounce }`.
