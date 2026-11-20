---
"@freestylejs/ani-vue": major
---

Ani v1 for Vue (see the `v1-core` changeset for the release shape).

- **Breaking: core is a peer dependency** of `@freestylejs/ani-vue` (it was a dependency): install `@freestylejs/ani-core` beside the adapter.
- **Breaking: explicit entries.** The package exports exactly `.`; the `"./*"` export pattern is removed.
