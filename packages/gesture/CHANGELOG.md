# @freestylejs/ani-gesture

## 0.1.0

### Minor Changes

- First release: touch, pen and mouse input for Ani, built toward iOS-native feel; device acceptance of this version is pending (`ARCHITECTURE.md` §12; the README's "Evidence" line).
- `PointerTracker`: one per document, capture-phase listeners only while a recognizer is attached, every pointer ended exactly once, capture taken at recognition, stale pointers reaped per pointer type, cancel and capture events never read as positions.
- Recognizers `Pan`, `Tap`, `LongPress`, `Pinch` and `Rotation` on one state machine: `onPress` at touch-down, then exactly one of `onEnd`, `onCancel`, `onFail` or `onRecognize`; translation from the press with `startTranslation`; centroid re-anchoring when a finger joins or lifts; per-pointer-type slops (touch 4, mouse 6, pen 4 px); LongPress 500 ms and 10 px with `track` and `native`; Pinch (`scale`, `startScale`, `scaleVelocity`, `focal`) and Rotation (`rotation` unwrapped across ±π, `startRotation`, `rotationVelocity`) on one two-pointer helper, each with a 4 px slop of finger travel.
- Arbitration: participants innermost first, exclusive by default, `simultaneousWith`, `requireFailureOf` (a cycle throws `ANI_GESTURE_RELATION_CYCLE`); the click after a drag is cancelled; mouse and pen presses of a dragging recognizer are default-prevented.
- `touch-action` and LongPress native-UI lease: the computed value is read once, an author value is never written over, written values are restored at the last detach and never changed during a press.
- Kinematics: the velocity contract (32 ms window, 100 ms predecessor fallback, equal-time collapse), `project`, `decayPosition`, `decayVelocity`, `snapTarget`, `rubberBand`, `finiteClamp`; `ScrollModel`, a pure scroll axis (drag with the rubber band, closed-form deceleration, critically damped bounce, frame-rate independent) for a script-driven scroller beside a real `overflow: auto` list (recipe in the README); every `RangeError` carries `code: 'ANI_GESTURE_INVALID_OPTIONS'`.
- Development diagnostics through `PointerTracker.for(document).setDiagnostic(sink)`; the package writes nothing to the console.
- No dependency on any other Ani package. React: `@freestylejs/ani-react/gesture`.
