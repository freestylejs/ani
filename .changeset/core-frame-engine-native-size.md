---
"@freestylejs/ani-core": patch
---

Size budget for the frame engine's sheet backend (ARCHITECTURE C-5.7, C-5.8), measured on the production bundles (gzip). Only `everything` grows past its budget; the entries that do not reach `FrameEngine` are unchanged.

size budget: everything core's sheet backend: `drawSheet`, `playNative` and `holdNative`, the native run (per-element composited and main-thread animations, exact and bisected discrete steps, chaining past `NATIVE_HORIZON`, landing and holding), the sheet writer and `Clock.onDocumentTimeline`. Measured 97392 B gzip, 84479 B brotli (budget base 93828 gzip, 81367 brotli); budget at measured + 3 %.
