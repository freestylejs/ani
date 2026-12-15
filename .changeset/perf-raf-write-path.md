---
"@freestylejs/ani-core": minor
---

Frame-clock bindings write through one compiled value path and skip frames that would not change a pixel. `rafTimeline.bind`, `rafGroup.bind` / `bindAt` and `follow.bind` without a `resolver` now share the value plan `rafGroup` already used: a frame builds no value record, style object or lookup per binding, a binding whose rounded values held writes nothing and allocates nothing, and a moving one allocates only the text it writes. A timeline frame at 300 bound elements costs about half what it did.

`follow` handles commands per frame: the `set` calls given between two frames make one launch on the next frame, and a key whose target did not change and that got no `velocity` keeps its running motion instead of being relaunched. Its `value` and `target` records are built when read.

Behavior changes to know about:

- Without a `resolver`, a binding rounds each value before comparing it with the last write: lengths and translations to 0.001px, `scale` to 1e-6, angles to 1e-5deg, `opacity` to 1e-4, other numbers to 1e-6. Written text can differ from the exact value in those digits, and a settling tail stops writing once it no longer moves by a step. `createStyleSheet`, a resolver's input, `onUpdate` states and every WAAPI keyframe stay exact. `frameWritten(key, value)` in `@freestylejs/ani-core/testing` returns the number a binding writes for a key, for tests that compare a rendered style with an exact value.
- A `follow` with several `set` calls in one frame notifies `onUpdate` once on that frame, as before, but launches once: each replaced call still resolves `'interrupted'` at once and in order. A key left unchanged keeps its trajectory exactly; relaunching it used to re-round it in the last bits.
- `follow`'s `onUpdate` listeners share the timelines' notifier: a listener added during a notification is called in it, one removed before its turn is not (both used to see a copy taken when the notification began), and a listener that calls `jump` from its own notification nests at most two deep instead of without bound.
