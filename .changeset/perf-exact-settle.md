---
"@freestylejs/ani-core": minor
---

`Spring.settleTime` is exact to the ulp and costs bounded work. Each spring now holds its damping regime (underdamped, critical or overdamped) and finds the last exit from the tolerance in closed form plus a few safeguarded Newton steps on the one crossing that holds it, instead of scanning the response for every zero. A settle query is about 2.5 to 10 times faster and allocates no object apart from the number the engine may box for its result, so retargeting many springs in one frame no longer stalls the frame. The returned time is the settled end of a one-ulp bracket of the last exit on the readings `at` and `velocity`: inside the tolerances there, outside one of them one ulp before (where a curve meets its tolerance nearly level, the rounded readings may step outside again for a few ulps after it).

Behavior changes to know about:

- `settleTime` results can differ from the previous version in the last bits. Some slowly decaying springs that used to report `Infinity` now report their exact finite settle time, and some heavily overdamped springs (bounce near −1) that used to report a finite time now report `Infinity`, because their exact exit is beyond 10⁴ s.
- `Spring.at` and `Spring.velocity` readings of every regime can differ in the last bits: they are now computed without cancellation, so a heavily overdamped displacement no longer grows after its slow peak.
- `physics.spring` now requires a duration in [2⁻⁶⁴, 2⁶⁴] seconds and throws a `RangeError` outside it, where the readings used to overflow or come out as `NaN`.
- A spring named by `{ duration, bounce }` is now one shared instance per numeric pair across the process, layout included (C-3.4). Every place that accepts a `spring` option accepts and rejects the same inputs.

New on the adapter entry: `sharedSpring(duration, bounce)`, the one bounded store of springs by `{ duration, bounce }` that core and the sibling packages share, the settle defaults `SETTLE_POSITION` (0.1 px), `SETTLE_SPEED` (1 px/s) and the cap `MAX_SETTLE` (10⁴ s), and `dampingGap(bounce, ω²)`, the one formula for a spring's damping regime, so layout's settle bounds read core's values and regime rather than copies.
