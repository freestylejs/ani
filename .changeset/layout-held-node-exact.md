---
"@freestylejs/ani-layout": patch
---

A held node stays exact through three gestures that broke it. A held element whose box moves and resizes in the same task now takes the presented size too (the held size used to flicker and never shrink). A released or landing hold that leaves as a `layoutId` handoff's follower no longer keeps landing on its own, so the handoff has one lead, no duplicate-id warning and no double image. A descendant riding under a live hold now carries its drawn velocity, so a nested lead no longer starts one frame behind its parent and leaves an uncovered band.
