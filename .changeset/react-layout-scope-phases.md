---
"@freestylejs/ani-react": patch
---

Changing a `LayoutGroup` scope option (`reducedMotion`, `threshold`, `maxNodes`, `retain`, …) still re-creates the scope, but the new scope now takes its participants' capture before its first flush. Running layout animations end at their layout as before; the commit no longer prints a capture-less development warning (whose remedy, calling `capture()`, a React app cannot follow) or reports a `capture-less-flush` diagnostic. A layout scope's capture and flush now follow one documented ordering rule: a flush never runs without the capture it owes.
