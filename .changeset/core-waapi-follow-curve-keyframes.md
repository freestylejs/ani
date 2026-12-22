---
"@freestylejs/ani-core": minor
---

`waapiFollow` keyframe thinning (`keyframeTolerance`, 0.1 by default) now also keeps curved segments: where a chord would leave the tolerance, the keyframe that starts the segment takes `easing: cubic-bezier(1/3, y1, 2/3, y2)`, the spring's cubic Hermite in time, kept only where it stays within the tolerance at every dropped sample and at the middle of every 1/120 s step it spans (ARCHITECTURE C-11.6). A 0.6 s, bounce 0.25 spring over 400 px from rest goes from 57 keyframes to 10; keys moving in proportion (every run launched from rest) take long curves, others shorter segments. Kept keyframes keep their times and values; state, velocity, landings and promises are unchanged. `keyframeTolerance: 0` still keeps every 1/120 s keyframe, all linear.

Why: an engine's cost to start an animation grows with its keyframes. In a browser harness starting 150 elements at once, WebKitGTK 2.52 held the main thread for about 100 ms over three frames with 62 keyframes each (Ani's run showed it as a 50 ms freeze after the first frame); with 11 curved keyframes it held none and kept moving through a 120 ms main-thread block like a 2-keyframe animation. Chromium 140's first move went from 34 ms to 25 ms.
