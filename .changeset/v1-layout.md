---
"@freestylejs/ani-layout": major
---

Ani v1: the layout surface is explicit and pinned (see the `v1-core` changeset for the release shape).

- **Breaking: the adapter entry.** `mergeLayoutMotion`, `sameLayoutMotion`, `validateMotion`, `validateMotionLayers`, `reconcilePresence`, `settlePresence` and `hasDOM` leave the root entry for `@freestylejs/ani-layout/adapter`, which is not application API. `isActiveViewTransition`, `reducedLayoutMotion` and `cssEasing` are no longer exported.
- **Breaking: explicit types.** The root entry lists its types by name instead of `export type * from './types'`.
- `supportsLinearEasing` and `supportsViewTransition` stay public feature probes.
- Core is a peer dependency; the package exports exactly `.` and `./adapter`.
- **Breaking: `type: 'timing'` takes stateless curves only**, so `timing.spring` (now the physical, stateful spring) throws there: layout's physical spring is `type: 'spring'` with the same `{ duration, bounce }`.
