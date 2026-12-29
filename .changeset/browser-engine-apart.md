---
"@freestylejs/ani-core": minor
---

`ani.browser` moves on the compositor whatever can move there.

- An element that moves a `transform` or an `opacity` beside a style only the page can draw (a `width`, a `border-radius`, a custom property) has them in separate animations. In one animation the browser drew all of it on the page's thread. A `clip-path` or a background color is apart from both, since some browsers take one that is alone, and a style that only stands has no animation.
- What a hand moves with `set` while something else of the value is in motion is drawn frame by frame, with no animation made anew for each move; the browser has it back once the hand rests or lets go with `to`.
- What a `render` draws is sampled for the frames to come, on one beat from the first of them, so each shows what the clock would have drawn. A style it gives only on the way starts from and ends at what the page's CSS gives the element, where the browser drew a line across the frames that lack it.

size budget: motion-browser separate animations for what the compositor takes, the hand, and styles worn only on the way.
size budget: motion-react-all it holds all of core, `ani.browser` with it.
