---
"@freestylejs/ani-react": patch
---

`useFollow` and `useAniStates`: after a hide (`<Activity>`, Suspense) long enough to dispose the follower or state machine, a reveal whose component rendered while hidden now binds the element to the re-created instance. Before, the element stayed unbound and the new instance animated nothing.
