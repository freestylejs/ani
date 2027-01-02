---
"@freestylejs/ani-layout": patch
---

Interrupted and held layout animations land where the specification says they do (found by the nightly generated-sequence tier):

- A held or released node whose size target changed while it was moving now animates its size to the new target: a timing motion over the remaining time of the motion it replaces, a spring by its own parameters (it could stop at a stale size).
- `take()` on a node whose track was kept by an earlier flush keeps animating its size instead of freezing it.
- A `layoutKey` restore is no longer read as camera motion by a live hold or the next take.
- The release of a hold that no frame drew starts from where the node was last seen, not from an unpainted pose.
- A held child resized in place under a parent animating in scale keeps its own size and origin.
- An undrawn residual re-planned before its first frame starts from rest, without sub-pixel timing or size drift.
- A running child whose own target did not move keeps its own track when its parent re-plans, on every axis, whatever the parent's `transform-origin` (it could follow the parent's new path).
- An element that left in a shared handoff and waits hidden for its unmount stays hidden. After reduced motion, a cap or `finish()` ended its crossfade away from its own place, the next flush flew it home and gave its opacity back.
