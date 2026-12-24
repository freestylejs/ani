---
"@freestylejs/ani-core": minor
---

Ani 3, beside the API it replaces: `import { ani } from '@freestylejs/ani-core/next'` (core ARCHITECTURE §14). One name holds everything. A definition (`ani.to`, `ani.sequence`, `ani.loop`, `ani.spring`, ...) is a plain value that knows no element and no playing; `ani.value` and `ani.list` are state; `to`, `timeline` and `scrub` give the timeline of one passage, with `duration`, `pause`, `seek`, `scrub` and `finished`. Two timelines share a value key by key. `engine: ani.browser` draws the same motion with Web Animations: CSS easings as they are, springs as a few cubic curves, endless loops without the main thread. The motion is `follow`'s and `rafTimeline`'s to 1e-9, and no measured path is slower. `@freestylejs/ani-core/ani` has the same names one by one, for bundlers that keep a whole re-exported namespace. Both entries are temporary: the package root takes them over in a later release. Nothing existing changes.
