---
"@freestylejs/ani-core": patch
"@freestylejs/ani-layout": patch
"@freestylejs/ani-react": patch
"@freestylejs/ani-vue": patch
"@freestylejs/ani-svelte": patch
---

- Every package but `@freestylejs/ani-solid`, which needs Node 22.12 as Solid 2 does, now declares `"engines": { "node": ">=18" }`, the oldest Node the published files are verified on (import and require of every entry, server rendering of a React layout scope, and production bundling run against the packed tarballs). Package managers that enforce `engines` will now warn or refuse on older Node.
- `@freestylejs/ani-svelte`: `import` works from Node 18, but CommonJS `require` needs Node 22.12 or later, because svelte 5's `svelte/store` is an ES module only. This is documented in the package README.
