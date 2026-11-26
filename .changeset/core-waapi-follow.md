---
"@freestylejs/ani-core": minor
---

- New `waapiFollow(initial, { spring, tolerance, reducedMotion })`: the native counterpart of `follow` on the document timeline (ARCHITECTURE §11). `jump()` writes inline in the calling task (the held phase); every `set(target, { velocity })` becomes a fresh run of one native animation per bound element, sampled every 1/120 s from Ani's closed-form springs, plus a targetless run clock, so the browser keeps a release moving on its own animation engine. `value` and `velocity` are read from Ani's springs at the run's time (the browser's start time, or its hold while the start is pending), never from computed style. A run lands by writing the target inline and leaves no filled animation behind. A binding writes only `transform` and/or `opacity`, fixed at `bind`; any number of bindings can share a run and join it mid-flight. Construction is inert and server-safe; `bind` / `set` without the Web Animations API throw `ANI_INVALID_OPTIONS` (there is no frame-clock fallback).
- New types `WaapiFollower`, `WaapiFollowOptions`, `WaapiFollowTarget`.
