---
"@freestylejs/ani-core": patch
"@freestylejs/ani-layout": patch
---

Motion starts for less. `ani.browser` tells most tries of its fitting from the one lane that shows most, and reads every lane only where that is within a rounding of the limit; a spring's settle time takes the closed form of its last peak where no rounding can move it; and a layout flush asks core only of the largest of the edges it lets go at rest. Keyframes, settle times and plans are the same to the bit. Measured in Node on the production bundle: starting 100 springs on the browser 4.3 → 2.9 ms, sending them elsewhere on the way 5.9 → 4.8 ms, the first start of 1,000 on a page 183 → 135 ms, a layout flush of 100 cards 1.6 → 1.3 ms, and of 100 that also change size, each with a child, 2.4 → 1.7 ms.

size budget: motion-browser the fitting tells of its tries from one lane.
size budget: motion-react-all the fitting tells of its tries from one lane.
size budget: motion-solid-all the fitting tells of its tries from one lane.
size budget: everything the fitting tells of its tries from one lane.
