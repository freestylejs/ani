---
"@freestylejs/ani-layout": minor
---

- Hard migration: the typed `LayoutGroup.captureAdded(element)` lifecycle replaces the hidden symbol protocol. Layout and the React adapter are released together under one version; there is no old-adapter compatibility bridge. Late-mount capture remains bounded to the same task's live, non-aged capture.
- Zero-duration timing jumps settle without an extra frame, including frozen/paused clocks, WAAPI and drive release. Descendants keep their independent residual motion when a parent landing ends first.
- View Transitions accept timing motion only and reject unsupported physical springs before effects. Reduced-motion duration caps apply even without explicit motion, override the ordinary minimum duration and remove native delays/repeats; a zero cap skips the transition while executing the update once.
- DOM capability helpers preserve scope-owned sequencing and exact read accounting. Native interaction examples use physical layout springs and LayoutDrive. Geometry/script qualification and browser proxies do not certify real iOS presentation or physical input.
