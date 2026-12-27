---
"@freestylejs/ani-core": minor
---

- Clocks expose `now()` (milliseconds, the domain of their frame timestamps) and `startDelta(origin)`: how far a motion whose start state became true at `origin` advances on its first update. That is the time since `origin`, at most one ordinary frame, capped by `maxDeltaTime` and scaled like `dt`.
