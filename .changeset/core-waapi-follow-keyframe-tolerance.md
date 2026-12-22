---
"@freestylejs/ani-core": major
---

`waapiFollow` thins its keyframes by default. The new `keyframeTolerance` option (CSS px, default `0.1`; a tenth of it in degrees on rotate and skew, a thousandth on scale, a hundredth on opacity) drops keyframes while the drawn path stays within that limit of the full 1/120 s run at every instant. The kept keyframes keep their exact times and values, and the run's state, velocity and landing are unchanged. Pass `keyframeTolerance: 0` to keep every 1/120 s keyframe, exactly as before.

What changes by default: the drawn position can differ from the full run by up to 0.1 px, and `getKeyframes()` on a follower's animation returns fewer keyframes.

Why: WebKit's cost to start a native animation grows faster than its keyframe count. Measured on an iPad Pro, Safari 27.4 standalone, against a 9 ms baseline: the next frame after a release was held 19 ms by the default spring (174 keyframes), 26 ms by duration 0.6 / bounce 0.25 (215), 58 ms by 0.8 / 0.4 (355) and 330 ms by 1 / 0.6 (694); thinned at 0.1 px (50, 54, 67 and 98 keyframes) every one held it 9 to 10 ms. 150 elements started at once went from 2.5 s to 0.13 s.

The surface lock counts the new optional member of `WaapiFollowOptions` as a changed declaration.
