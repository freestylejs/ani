---
"@freestylejs/ani-core": patch
---

Times within 1e-9 s are one instant. Sums taken in different orders (a loop's `i * period`, a sequence's durations added one by one) used to leave one instant a few ulps apart, so two segments starting at that instant were ordered by float noise instead of declaration, and a time sampled at a jump could miss it. Each instant is now stored once in the plan. A time sampled at a plan instant counts as that instant, so a zero-length segment applies at its start, and the end of a finite loop never starts an iteration it does not have. `rafTimeline` and `waapiTimeline` agree at every such instant.
