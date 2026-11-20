---
"@freestylejs/ani-layout": patch
---

Fixes for defects that the model-based sequence tests found in the layout engine:

- A frame no longer hangs or overflows the stack. A nested rider's layout change that was flushed while any element was held or landing used to hang the next frame. A take of a participant whose `layoutKey` changed during a crossfade used to abort that frame with a stack overflow.
- A held element stays on the pointer:
  - `move()` applies at the next frame even when `take()` of another element, or the element's own resize in place, happens in the same task.
  - A resize in place keeps the origin at the take point, including before a commit, when a later resize or re-layout follows it, and when the element was taken while a size re-plan was running.
- A release or cancel starts its landing at the last painted origin. That holds in the same task as a resize in place, and after an unpainted `move()` and an empty flush.
- A release or cancel in the same task as a re-layout that moves a held element at its own size lands at the new layout. It used to jump there at the next frame.
- A rider released while its parent's re-plan runs keeps its size.
- A hold that a `layoutKey` change invalidates is no longer counted after it ended.
- A held element's resize in place followed by a release in the same task no longer causes a false `ANI_DEV_LAYOUT_UNCAPTURED` warning.
- A nested element taken while its animation was kept across a later commit keeps animating its size toward its layout while it is held, from its presented size and size rate. Its hold reads one rect a frame; it no longer also reads the layout offsets and computed style every frame.
- A presence element whose exit already ended stays exiting until it re-enters or unmounts. A reduced-motion `layoutId` handoff flushed after that exit now pairs the old lead as the follower (held at opacity 0). It no longer warns `ANI_DEV_LAYOUT_DUPLICATE_ID` or `ANI_DEV_LAYOUT_STALE`.
- A shared-layout pair nested inside another crossfading pair keeps full coverage. It now runs on the enclosing pair's fade clock, so a long first frame no longer lets the two fades drift apart and show the background through both.
