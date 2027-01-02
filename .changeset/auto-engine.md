---
"@freestylejs/ani-core": major
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
"@freestylejs/ani-vue": minor
"@freestylejs/ani-svelte": minor
"@freestylejs/ani-solid": minor
---

Experimental: a value that names no engine is drawn by the browser where that is a gain.

- A motion of `transform`, `opacity`, `filter` or `backdropFilter` on HTML elements goes to the browser by itself. It needs no frame of the page then, and goes on while the page is busy.
- Whatever only frames can do keeps them: `onUpdate`, `scrub`, `render`, a clock of your own or with a `timeScale`, colors, sizes, custom properties, a value sent somewhere else many times a second, an element whose CSS has a `transition` of the same style, and a list of more than 30 elements. Of what starts in one frame the browser is given 30 elements, and the rest in the frames after, 30 a frame. Asked for on the way, the clock has the motion back from where it is, at the speed it has.
- `engine: ani.frames` is new: every frame of the clock draws, whatever moves, to the bit as before. `engine: ani.browser` is what it was.
- While the browser draws, `element.style` keeps what it had when the motion started, and a motion goes on in a page that is blocked or hidden.

size budget: motion a value that names no engine chooses between the clock and the browser, so it carries both.
size budget: motion-browser the choice, and handing over between the two.
size budget: motion-react it holds a value, and with it both engines.
size budget: motion-react-all the choice, and handing over between the two.
size budget: motion-react-layout a presence is such a value.
size budget: layout a presence is such a value.
size budget: motion-vue it holds a value, and with it both engines.
size budget: motion-svelte it holds a value, and with it both engines.
size budget: motion-solid it holds a value, and with it both engines.
size budget: motion-solid-all the choice, and handing over between the two.
size budget: motion-solid-layout a presence is such a value.
