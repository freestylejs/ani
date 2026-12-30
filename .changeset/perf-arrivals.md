---
"@freestylejs/ani-core": patch
---

Many springs that arrive in one frame no longer hold that frame up: a spring near its place is told settled or not from its speed and the next crest of it, and its exact settle time is solved only where those two cannot tell. The curve fitting of `ani.browser` reads a spring its lanes share once a probe, and a frame writes a transform in one go. What is drawn, and every keyframe handed to the browser, is the same to the bit. Measured in Node on the production bundle: the longest frame of 1,000 arriving springs 3.1 → 0.9 ms, starting 100 motions on the browser about 12% less once the engine has compiled it (4.9 → 4.3 ms; the very first start of a page is about 2% longer), a steady frame of 1,000 about 3% less. `/adapter` exports `decimal`, for the layout package.

size budget: motion settling told from a spring's speed, and the fitting's own loop.
size budget: motion-browser settling told from a spring's speed, and the fitting's own loop.
size budget: motion-react settling told from a spring's speed, and the fitting's own loop.
size budget: motion-vue settling told from a spring's speed, and the fitting's own loop.
size budget: motion-svelte settling told from a spring's speed, and the fitting's own loop.
size budget: motion-solid-all settling told from a spring's speed, and the fitting's own loop.
