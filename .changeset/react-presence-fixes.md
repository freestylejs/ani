---
"@freestylejs/ani-react": patch
---

- An `AnimatePresence` inside a participant, or before the first participant in tree order, no longer queues the mount's first flush ahead of its initial capture. That flush was capture-less, which printed a false development warning on every such mount, emitted false `capture-less-flush` diagnostics in production, and left an orphan capture.
