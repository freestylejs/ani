---
"@freestylejs/ani-gesture": patch
---

- `Pinch` and `Rotation` build each event object once: their `onChange`, `onBegin` and `onEnd` events no longer copy a base event first (fewer allocations per pointer event). Fields and their order are unchanged.
- An `update()` whose options are all handlers (any function or `undefined`) or values equal to those last given (the same primitive, or an array of the same recognizers) swaps the handlers without revalidating the options or recomputing `touch-action`. The React hooks call `update()` after every render, so a render that only passes new closures costs a key walk. Any other change is validated and applied as before, an object option such as a per-pointer-type `slop` included even when the same object is given again.
- A move of two pointers allocates nothing of the package's own, whatever the engine inlines: the scale, the angle and the centroid reach their histories through typed memory, and the fingers' distance is a plain square root.
