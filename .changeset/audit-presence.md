---
"@freestylejs/ani-react": patch
"@freestylejs/ani-solid": patch
---

- `mode="popLayout"` lifts an element to where it is in any kind of parent: a container query, `content-visibility`, `transform-style: preserve-3d`, `will-change`, `display: contents`, a slot of a shadow root, a grid area, a turned, skewed or zoomed block, a right-to-left scroller. What the browser counts from is now asked of the browser.
- An element with a CSS `transition` on `all` stays where it is as it is lifted out, and as its exit is turned back. It slid there from as far off as its margins, its padding or its offsets are.
- It does so in Safari also while the element still comes in.
- An element that was never shown is not waited for when it leaves.
