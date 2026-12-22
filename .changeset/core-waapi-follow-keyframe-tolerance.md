---
"@freestylejs/ani-core": major
---

`waapiFollow` takes an optional `keyframeTolerance` (CSS px; a tenth of it in degrees on rotate and skew, a thousandth on scale, a hundredth on opacity). With it, a run drops keyframes while the drawn path stays within that limit of the full 1/120 s run at every instant; the kept keyframes keep their exact times and values, and the run's state, velocity and landing are unchanged. Omitted or `0`, every keyframe is kept, exactly as before.

Why: WebKit's cost to start a native animation grows faster than its keyframe count. On an iPad Pro (Safari 27.4) a 694-keyframe spring (duration 1, bounce 0.6) held the next frame 341 ms; thinned at 0.1 px (98 keyframes) it held it 31 ms, against a 28 ms baseline. 150 elements started at once went from 2.5 s to 0.13 s.

The surface lock counts the new optional member of `WaapiFollowOptions` as a changed declaration; the change is additive.
