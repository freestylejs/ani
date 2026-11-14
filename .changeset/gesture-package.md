---
"@freestylejs/ani-react": minor
---

- New package `@freestylejs/ani-gesture` 0.1.0 (its first release, published at its manifest version; see its CHANGELOG): pointer-gesture ownership (pointer capture, the pointer id, touch axis intent with a 4 px slop, cancel reasons `'cancel'`, `'lost-capture'`, `'blur'`, `'disabled'`, `'unmount'`, `'axis'`, and a keyboard hook) and the release-velocity contract: the mean velocity in px/s over the newest samples spanning 8–80 ms of the input events' own timestamps, coalesced and release events included, which is the value a layout drive's `release(velocity)` accepts. `createPointerSession(element, handlers)` binds an element; `createPointerGesture(handlers)` is the same gesture for adapters; `createVelocityEstimator()`, `recordSample`, `sampleVelocity`, `finiteClamp` and `rubberBand` are pure. It depends on no other Ani package.
- `@freestylejs/ani-react/gesture`: `usePointerDrag(handlers)`, the React form, with stable bindings and the disabled, blur and unmount cancels. It needs the new optional peer `@freestylejs/ani-gesture` (`^0.1.0`).
