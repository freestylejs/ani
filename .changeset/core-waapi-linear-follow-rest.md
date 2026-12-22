---
"@freestylejs/ani-core": major
---

`waapiTimeline` takes `sampling: 'linear'` (and `compileToKeyframes` an options argument with the same `sampling`): a sampled spring interval is written as one keyframe whose easing is `linear()` through the same samples, where the platform supports `linear()` and every property of the interval follows one timing. A 0.6 s spring is 3 keyframes instead of 74, so starting it on many elements, and their first style pass, costs several times less. The drawn values stay within 1e-3 of the samples; `getKeyframes()` returns the shorter list. Intervals that mix timings, and platforms without `linear()`, keep their sampled keyframes. The default stays `'keyframes'`, the sampled keyframes as before: WebKit has not run a `linear()` easing on its compositor (capped at 60 Hz on 120 Hz displays), so `'linear'` is opt-in until device measurements show otherwise. New type `CompileKeyframesOptions`.

`follow` takes `completion: 'rest'`: a motion ends on the first frame where every key is within `tolerance.position` of its target and slower than `tolerance.speed`, and the value lands on the target. It ends sooner than the default `'settled'` and computes no settle time per `set`, which is cheaper when targets change every frame.

The change is additive; it is classified major only by the surface lock's rule that a changed declaration line is major (optional members added to `FollowOptions` and `WaapiTimelineOptions`), inside the fixed group's pending major release.
