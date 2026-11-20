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
- Development builds warn `ANI_DEV_LAYOUT_OWNED_WRITE` once per participant when code that is not Ani changes a property layout owns during a live track (`translate`, `scale`, the corner radius while `radius` is on, `overflow-anchor` under the scroll fallback, a crossfade's `opacity`, a held follower's `inert`; presence's animated `opacity`), measured from the mutation records and layout's last writes (ARCHITECTURE §7.6); an author's plain inline replacement of a layout-owned declaration is the supported author path and is silent, and the message states only what was measured. Production builds never construct the check.
- `PresenceOptions.clock` accepts `undefined` as not given (as `FollowOptions`), so a component forwards an optional clock to `createPresence` or `usePresence` as is, also under `exactOptionalPropertyTypes`.
