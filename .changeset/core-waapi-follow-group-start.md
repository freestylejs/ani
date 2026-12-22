---
"@freestylejs/ani-core": patch
---

`waapiFollow` starts groups faster with the same keyframes. A leg's keyframes go to the browser as one list per property instead of one object per sample, followers that start the same run in one task sample it once, and their effects are copied from the first one parsed (`new KeyframeEffect(template)`) instead of each being parsed again. Every element gets the keyframes and timing it got before.

Measured on 150 followers set in one pointer event (Chromium 140, WebKitGTK 2.52, six interleaved rounds): the handler's script went from 53 to 16 ms in Chromium and from 53 to 22 ms in WebKitGTK, and the first moving frame came 42 ms after the input instead of 89 ms in Chromium and 79 ms instead of 124 ms in WebKitGTK.
