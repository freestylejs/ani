---
"@freestylejs/ani-core": patch
---

`waapiTimeline.play` copies one parsed `KeyframeEffect` per keyframe list instead of having the browser parse the same keyframes again for every element. Starting a sampled spring on 1,000 elements takes about 5x less time. The animations it creates are the same: keyframes, timing, composite and target, and the error for a target that is not an element.
