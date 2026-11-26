---
"@freestylejs/ani-layout": major
"@freestylejs/ani-react": patch
---

Accept physical spring motions for flat `layout: 'position'` participants on the explicit WAAPI engine. The native translate animation follows the spring from rest until physical settle, not perceptual duration. A retarget starts from the presented box at rest, dropping incoming velocity; the existing delay, reduced-motion and lifecycle rules and WAAPI shape restrictions remain in force.

`validateMotionLayers` (`@freestylejs/ani-layout/adapter`) takes only the layers: motion validation no longer depends on the engine, so its `engine` parameter is removed. The React adapter calls it accordingly.

A native track whose delay and motion fit within the capped first-frame advance now finishes in that callback instead of rewinding to the beginning when played.
