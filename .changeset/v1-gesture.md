---
"@freestylejs/ani-gesture": major
---

`@freestylejs/ani-gesture` 1.0.0: the first publication, versioned alone (it imports no other Ani package). Its public surface is pinned by the declaration snapshots `surface/gesture.txt` and `surface/gesture-testing.txt`.

- **Breaking: begin-relative values.** `GestureEvent.startTranslation`, `PinchEvent.startScale` and `RotationEvent.startRotation` are removed. `GestureEvent.travel`, `PinchEvent.zoom` and `RotationEvent.turn` replace them: each is 0 (zoom 1) at `onPress` and `onBegin` and measures the change since the recognizing event, so it does not step at `began`. A Pinch that begins with the fingers together (scale 0) has no ratio: `zoom` is `1 + scale` there.
- **Breaking: the lift.** A lift that moves the pointer is delivered through one `onChange` before `onEnd` (a Pan and every held LongPress); an unmoved lift dispatches `onEnd` only. The terminal repeats the geometry of the last delivered event and adds only the release velocity and the lift time (a Pinch or Rotation ending on its first lift also counts the one pointer left).
- **Breaking: seconds, and `Timers`.** `LongPress.duration`, `Tap.maxDuration`, `Tap.interval` and `ScrollModelOptions.bounceDuration` (was `bounceMs`) are seconds; a finite value above 30 throws "durations are in seconds". The `Clock` type is renamed `Timers` and the option `clock` is now `timers` (`Tap`, `LongPress`).
- **Breaking: trimmed exports.** `createVelocityEstimator`, `VelocityEstimator` and the `VELOCITY_*` constants are no longer exported; the estimator is an implementation detail with one contract (`velocity` on every event).
- **New entry `@freestylejs/ani-gesture/testing`:** `pointerEvent`, `Finger`, `stubPointerCapture` and `captures` for tests and beds; it is not part of the runtime graph.
- The package prints its own `ANI_DEV_GESTURE_*` warnings in development, in the form of every other Ani package and in every framework; `setDiagnostic` takes them in place of the console, and production prints nothing.
- **Opt-in press promotion.** The recognizer option `promote` names a `will-change` value (for example `'transform'`) set at the `pointerdown` that starts a press, before `onPress`, and removed at the press's end, cancel or failure, at a detach, and when the option is removed. Recognizers pressing one element share one write; it is never written over an inline `will-change` and is removed only while it is still the value written.
