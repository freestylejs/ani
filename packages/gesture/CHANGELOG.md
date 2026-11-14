# @freestylejs/ani-gesture

## 0.1.0

### Minor Changes

- First release. Pointer-gesture ownership for one element: pointer capture, the pointer id, touch axis intent with a 4 px slop, the cancel reasons `'cancel'`, `'lost-capture'`, `'blur'`, `'disabled'`, `'unmount'` and `'axis'`, and a keyboard hook (`createPointerSession(element, handlers)`; `createPointerGesture(handlers)` for adapters).
- The release-velocity contract: the mean velocity in px/s between the newest sample and the oldest sample 8–80 ms older, on the input events' own timestamps, coalesced and release events included (`createVelocityEstimator()`, `recordSample`, `sampleVelocity`). Its output is the value a layout drive's `release(velocity)` accepts.
- Pure math: `finiteClamp` and `rubberBand`.
- No dependency on any other Ani package. React: `@freestylejs/ani-react/gesture`.
