---
"@freestylejs/ani-layout": minor
---

- Every layout track starts at its time origin (ARCHITECTURE §4.5). A track from rest starts at the flush, so its first frame shows the time since the commit (at most one ordinary frame) instead of standing still. A track for a moving node and the release of a painted hold continue the last painted frame. A release of a hold no frame has drawn starts at the release instant. A 120 ms block after a commit still costs one late frame, not 120 ms of progress.
- `engine: 'waapi'` starts each animation, in its first animation frame, at the time since the flush that played it, at most one 60 Hz frame (§10). Before, it started at τ = 0.
