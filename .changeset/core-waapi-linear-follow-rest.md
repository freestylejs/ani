---
"@freestylejs/ani-core": major
---

`waapiTimeline` writes a sampled spring interval as one keyframe whose easing is `linear()` through the same samples, where the platform supports `linear()` and every property of the interval follows one timing. A 0.6 s spring is 3 keyframes instead of 74, so starting it on many elements, and their first style pass, costs several times less. The drawn values stay within 1e-3 of the samples; `getKeyframes()` returns the shorter list. Intervals that mix timings, and platforms without `linear()`, keep their sampled keyframes.

`follow` takes `completion: 'rest'`: a motion ends on the first frame where every key is within `tolerance.position` of its target and slower than `tolerance.speed`, and the value lands on the target. It ends sooner than the default `'settled'` and computes no settle time per `set`, which is cheaper when targets change every frame.

The change is additive; it is classified major only by the surface lock's rule that a changed declaration line is major (an optional member, `completion`, added to `FollowOptions`), inside the fixed group's pending major release.
