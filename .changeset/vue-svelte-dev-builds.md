---
"@freestylejs/ani-vue": minor
"@freestylejs/ani-svelte": minor
---

`@freestylejs/ani-vue` and `@freestylejs/ani-svelte` ship a production build without development text and a development build (`dist/dev`) behind the `development` export condition, like the other packages: the detailed error messages of `useAniGroup` (Vue) and `useTimeline` (Svelte) appear only under that condition. Each package reads its own development flag; `DEV` is no longer exported from `@freestylejs/ani-core/adapter`.

`@freestylejs/ani-svelte`: the `useAniGroup` action keeps its binding when Svelte calls its `update` with the same index (Svelte 4 calls it whenever an `{#each}` item changes), instead of unbinding and binding again.
