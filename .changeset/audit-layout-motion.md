---
"@freestylejs/ani-layout": patch
---

Where a layout animation starts from, and at what speed, in the cases a run of 40 000 generated sequences and an audit by hand still found wrong:

- An element that stands still when a change comes starts from rest, though its track has time left or only what is inside it moves. It could set off with a speed nobody saw.
- An element taken in flight and let go, or taken again, no longer jumps by what the author resized it, or by a `layoutKey` that changed, in between.
- An element that the author resizes on its way, with no capture, and that is then taken keeps the size it is drawn with. It went back to the size it had before for as long as it was held, and one taken again on its way home jumped.
- What is inside a held element stays where it is drawn when a change resizes that element.
- An element let go always lands. In Firefox, which rounds what it lays out to 1/60 px, a change on the way could leave it a hundredth of a pixel short for good: its promise never resolved, and the frames went on.
- An element on its way to a much smaller size no longer jumps when that size changes by less than a pixel on the way, as with a width in percent whose parent resizes. What changed was drawn as many times larger as the element still was.
- An element taken in the last frame of a resize goes on to its size at the speed it had. It could turn back for a moment.
- An element let go and taken again at once, inside a parent that moves, stays where it is. It jumped by what the pointer had moved it before.
- A page that scrolls while an element is held, in flight or on its way home no longer makes it jump. An element let go after a scroll jumped by the whole of it, one taken in flight after a scroll stood off by it for a frame, and so did one resized while held. A child on its way was squashed or stretched at once when its parent changed size after a scroll.
- What is inside a held element and is resized with no capture ends at its new size when a change comes. It went back to the old one for the rest of its time.
- What is inside a parent caught in flight stays where it is drawn. What had not moved by itself jumped by the distance the parent had left.
- A shared element that takes over from one that was not displayed appears in its place. It flew in from the corner of the window, out of nothing.
- The first change of a `createLayoutGroup()` may be one that hands a `layoutId` over.
- A handoff out of a scroller flies again 150 ms after its last `scroll` event. No browser sends `scrollend` where the page became shorter under it, and none flew from then on.
- An animation of an element's `::before` is none of the element.
- An element with a `translate` of a length and a percentage is animated. One that cannot be, with `zoom` in Safari too, is listed in `snapped` also where only its parent changes size, which stretches it.
- `viewTransition` and `retimeViewTransition` draw the curve they are given. The browser's own `ease` was drawn on top of it.
- `engine: 'waapi'`: a change that comes while an element moves no longer throws it back in Safari, which says of what it moves by itself where it was before.
