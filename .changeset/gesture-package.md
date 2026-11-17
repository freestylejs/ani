---
"@freestylejs/ani-react": minor
"@freestylejs/ani-core": minor
---

- New package `@freestylejs/ani-gesture` 0.1.0 (its first release, published at its manifest version; see its CHANGELOG): touch, pen and mouse input built toward iOS-native feel (device acceptance pending: the gesture README's "Evidence" line and `ARCHITECTURE.md` §12). One `PointerTracker` per document; the recognizers `Pan`, `Tap`, `LongPress`, `Pinch` and `Rotation` on one state machine (press phase, exactly one terminal per press, translation from the press, centroid re-anchoring); an arena that decides who owns each pointer (exclusive by default, `simultaneousWith`, `requireFailureOf`); a `touch-action` and native-UI lease that never writes over the author's CSS; the click after a drag cancelled; and pure kinematics (`project`, `decayPosition`, `decayVelocity`, `snapTarget`, `rubberBand`, `finiteClamp`) with the velocity contract (32 ms window, 100 ms fallback). It depends on no other Ani package.
- `@freestylejs/ani-react/gesture`: `usePan`, `useTap`, `useLongPress`, `usePinch` and `useRotation`, one stable recognizer per hook whose `attach` is the element's ref; gesture diagnostics are routed to the development warnings. It needs the new optional peer `@freestylejs/ani-gesture` (`^0.1.0`).
- `@freestylejs/ani-core`: the development-warning codes `ANI_DEV_GESTURE_DUPLICATE_COPY`, `ANI_DEV_GESTURE_CAPTURE_REFUSED`, `ANI_DEV_GESTURE_TOUCH_ACTION`, `ANI_DEV_GESTURE_BROWSER_CANCEL`, `ANI_DEV_GESTURE_SLOP_ORDER` and `ANI_DEV_GESTURE_NATIVE_UI` join `AniDevWarningCode`.

size budget: gesture the entry now measures the release-grade gesture structure (tracker, arena, lease, Pan, Tap, LongPress, Pinch, Rotation and the kinematics) instead of the former single drag helper, with the zero-allocation pointermove path (fixed sample ring, reused move buffers; ARCHITECTURE.md G-11.2) (10791 B gzip).
size budget: react-gesture the hooks `usePan`, `useTap`, `useLongPress`, `usePinch` and `useRotation` replace `usePointerDrag` and carry the same structure (10360 B gzip).
size budget: gesture-pan a Pan-only consumer carries the CP-G1 lifecycle fixes and the zero-allocation pointermove path (fixed sample ring, reused move buffers, closure-free dispatch; ARCHITECTURE.md G-11.2): 0 B per move against about 1.9 KB before (8935 B gzip).
size budget: gesture-scroll a new entry: `ScrollModel` alone, the pure scroll-axis model a scroller binding imports (G-7.1, G-11.2) (1736 B gzip).
