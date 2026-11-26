---
"@freestylejs/ani-core": minor
---

- `waapiTimeline` and `compileToKeyframes` sample sampled segments (springs, custom timings) every 1/120 s instead of every 1/60 s (ARCHITECTURE C-7.1). Each keyframe still equals the RAF value at its time to 1e-9; between keyframes the browser interpolates linearly, and the drawn error of a 400 px, 0.5 s spring falls from 1.78 px to 0.49 px. A sampled segment produces about twice as many keyframes.
- The same constant is the `dt` the WAAPI compiler hands to stepped timings (`TimingFunctionContext.dt`): it is now 1/120 s. The built-in timings are pure functions of time and do not change; a custom timing whose output depends on `dt` gives different keyframes.
