---
"@freestylejs/ani-react": major
---

Ani v1 for React (see the `v1-core` changeset for the release shape).

- **Breaking: core is a peer dependency** of `@freestylejs/ani-react` (it was a dependency), so one copy of core's clock and warning channel serves the page. Install `@freestylejs/ani-core` beside the adapter.
- **Breaking: explicit entries.** The `"./*"` export pattern is removed: the entries are `.`, `./layout` and `./gesture`. The optional peers are `@freestylejs/ani-layout` of the same release and `@freestylejs/ani-gesture` `^1.0.0`.
- The layout entry imports its helpers from `@freestylejs/ani-layout/adapter`.
