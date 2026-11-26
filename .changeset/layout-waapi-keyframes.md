---
"@freestylejs/ani-layout": patch
---

`engine: 'waapi'` presents at the display's rate in WebKit. Each track's curve used to travel as a CSS `linear()` easing; WebKit does not run an effect eased by `linear()` on the compositor, so in a Tauri WKWebView on a 120 Hz display the layout animation presented at 60 Hz. The curve is now baked into the same evenly spaced stops as keyframes on a `linear` easing: the drawn path, duration, delay and fill are unchanged, and the effect presents at 120 Hz there (measured, `tests/native`). A track carries up to 1,001 keyframes instead of one easing string with as many stops.
