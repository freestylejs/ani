---
"@freestylejs/ani-layout": patch
---

`engine: 'waapi'` now bakes each track's curve into evenly spaced keyframes on a `linear` easing. On the measured macOS Tauri WKWebView, the original CSS `linear()` easing presented at about 60 Hz window-capture cadence; the keyframed layout effect reaches the calibrated 120 Hz class and keeps presenting through a 120 ms main-thread block (`tests/native`, Track B; `NATIVE_QUALITY.md`, Tauri host record). The ideal sampled path (up to serialization rounding), duration, delay and fill are unchanged. A track carries up to 1,001 keyframes instead of one easing string with as many stops.
