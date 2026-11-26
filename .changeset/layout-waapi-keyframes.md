---
"@freestylejs/ani-layout": patch
---

`engine: 'waapi'` now bakes each track's curve into evenly spaced keyframes on a `linear` easing. On the measured macOS Tauri WKWebView, the original CSS `linear()` easing produced about 60 Hz window-capture cadence; the keyframed layout effect reached the calibrated 120 Hz class (`tests/native`, historical evidence pending compliant qualification). The ideal sampled path (up to serialization rounding), duration, delay and fill are unchanged. A track carries up to 1,001 keyframes instead of one easing string with as many stops.
