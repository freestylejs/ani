---
"@freestylejs/ani-core": patch
"@freestylejs/ani-gesture": patch
---

Importing a module of `@freestylejs/ani-core` or `@freestylejs/ani-gesture` runs nothing a bundler must keep: module-level tables, scratch buffers, the shared spring registry, the default clock and the frozen defaults are created by calls a bundler may drop when nothing uses them. A consumer that imports one binding hook no longer carries the core engine it does not call: `useAni` from `@freestylejs/ani-react` bundles to about 760 B gzip (was about 7 KB), `createAni` from `@freestylejs/ani-solid` and `useAni` from `@freestylejs/ani-vue` likewise, and the gesture kinematics functions alone to about 950 B. Behaviour is unchanged.
