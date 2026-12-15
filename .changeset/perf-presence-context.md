---
"@freestylejs/ani-react": patch
---

`AnimatePresence` keeps each child's presence context value while nothing it carries changed (the child's presence, its exit callback, `custom`, `mode="popLayout"`). A render of `AnimatePresence` no longer re-renders every memoized child through its context: only children whose presence changed render again.
