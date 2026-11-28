---
"@freestylejs/ani-core": patch
---

- `compileToKeyframes` expands folded finite loops (more than three iterations, nested loops included) before compiling, so a plan built directly from `construct()` emits every iteration.
- A paused WAAPI timeline stays paused when `seek()` moves a finished target back into its active interval.
- Subclasses of `LinearTimingFunction` and `BezierTimingFunction` are sampled through their own `step()` instead of being delegated to CSS easing.
- A resolver that emits the CSS property `offset` throws `ANI_INVALID_OPTIONS`; WAAPI reserves that key for keyframe progress.
- Zero-duration jumps are detected in the resolved declaration domain, so a small raw change that a resolver magnifies keeps its left-limit frame.
