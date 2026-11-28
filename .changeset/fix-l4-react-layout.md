---
"@freestylejs/ani-react": patch
---

- `usePresence`: a host element replaced while the presence phase is unchanged now receives that phase (its exit, watchdog and completion).
- `useLayout`: a composed callback ref that returns a cleanup (React 19) has that cleanup run exactly once on detach or replacement; `ref(null)` remains the fallback for callbacks without a cleanup.
