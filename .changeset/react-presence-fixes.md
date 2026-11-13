---
"@freestylejs/ani-react": patch
---

- `usePresence().style` now routes `motion.initial` through the presence `resolver`, so a resolver key such as `blur → filter` no longer renders as a literal, invalid `blur` declaration in the server markup and on the first painted frame.
- An `AnimatePresence` inside a participant, or before the first participant in tree order, no longer queues the mount's first flush ahead of its initial capture. That flush was capture-less, which printed a false development warning on every such mount, emitted false `capture-less-flush` diagnostics in production, and left an orphan capture.
