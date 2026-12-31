---
"@freestylejs/ani-core": minor
---

ani runs outside the page as an animation engine: `createClock({ frames: 'timer' | 'manual' })` for a worker, Node or a video export (`clock.frame(time)`, no gap shortened), and `clock.onFrame(fn)` to draw a canvas or a scene once a frame. `value.get(key)`, `readInto(buffer)` and `layout` read numbers with no object made, colors in sRGB; a transition's own `at`, `velocityAt` and `endsAt` give the same numbers with nothing stored. An `onUpdate` frame makes its value only when it is read, and is no longer a plain object: copy or send `frame.value` (a spread, `structuredClone` or `postMessage` of the frame itself is empty; `JSON.stringify(frame)` works). Retargeting one item of a long list no longer costs as much as the whole list. Without frames and outside a worker, a clock warns once in development.
