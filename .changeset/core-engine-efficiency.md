---
'@freestylejs/ani-core': patch
---

Lower the memory and CPU cost of RAF timelines, followers and groups without changing any output: style writes, values, velocities, update payloads, promise timing and WAAPI keyframes stay byte-identical to the previous release. Writers keep an exact-size record, followers and timelines create their listener state on first use, spring channels store their legs as rows of numbers and compute a spring's settle time only when it is needed, compiled plans share their read-only tables, and a quiet clock tick skips its membership pass.
