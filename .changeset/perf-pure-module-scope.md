---
"@freestylejs/ani-core": patch
"@freestylejs/ani-gesture": patch
---

Importing a module of `@freestylejs/ani-core` or `@freestylejs/ani-gesture` runs nothing a bundler must keep: module-level tables, scratch buffers, the shared spring registry, the default clock and the frozen defaults are created by calls a bundler may drop when nothing uses them. A consumer no longer carries what it does not call: the gesture kinematics functions alone are about 950 B gzip. Behaviour is unchanged.
