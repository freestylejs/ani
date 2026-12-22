---
"@freestylejs/ani-core": minor
---

A bound `waapiFollow` run no longer starts a targetless clock animation: it times itself on its first element animation (ARCHITECTURE C-11.5). A targetless clock is made only while no element animation can time the run: a run with no binding, after the last binding's unbind, or after someone else cancels the element animation it timed itself on (then at the run's start time). Values, velocities, keyframes, landings and promises are unchanged; `document.getAnimations()` lists one animation fewer per bound run.

Why: a running targetless animation is not composited. In Chromium 140, while one ran, the compositor waited for a blocked main thread and dropped one frame at the start of every main-thread block. In a browser harness (120 ms block, six interleaved rounds) the longest gap during the block went from 32 ms to 18 ms, the same as a plain 2-keyframe animation; WebKitGTK 2.52 showed no drop before or after.
