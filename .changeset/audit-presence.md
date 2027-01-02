---
"@freestylejs/ani-react": patch
"@freestylejs/ani-solid": patch
---

- `mode="popLayout"` lifts an element to where it is in any kind of parent: a container query, `content-visibility`, `transform-style: preserve-3d`, `will-change`, `display: contents`, a slot of a shadow root, a grid area, a turned, skewed or zoomed block, a right-to-left scroller. What the browser counts from is now asked of the browser.
- An element with a CSS `transition` on `all` stays where it is as it is lifted out, and as its exit is turned back. It slid there from as far off as its margins, its padding or its offsets are. Its transitions of colors and the like go on.
- An exit that is turned back has the margins and the insets of the page's own `style` again: `marginBottom`, `inset` and their like were gone for good.
- CSS animations and transitions that go by a rule that counts children (`:last-child`) go on as another child is lifted out, in open shadow trees too, and the page gets no event of it. What is inside a closed shadow root cannot be seen, and starts again.
- It does so in Safari also while the element still comes in.
- An element that was never shown is not waited for when it leaves.
