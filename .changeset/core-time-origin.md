---
"@freestylejs/ani-core": minor
---

- Clocks expose `now()` (milliseconds, the domain of their frame timestamps) and `startDelta(origin)`: how far a motion whose start state became true at `origin` advances on its first update. That is the time since `origin`, at most one ordinary frame, capped by `maxDeltaTime` and scaled like `dt`.
- `follow()`: a `set()` from idle with a non-zero `velocity` continues the motion from the instant the value became true (construction, the last `jump()` or landing, or the frame that last moved it). Its first frame advances by `clock.startDelta()` of that instant. A drag fed by `jump()` and released with `set(target, { velocity })` no longer stalls for a frame when the release is dispatched just before a frame, and no longer lags when it lands mid-interval. A `set()` from idle without velocity still starts at the `set()` instant. A clock that only implements `subscribe`/`unsubscribe` keeps its own first delta.
