---
"@freestylejs/ani-core": minor
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
---

Every disposable now reports `disposed` (read-only, `true` once `dispose()` ran): `rafTimeline`, `rafGroup`, `createStates`, `follow`, `waapiTimeline`, the layout group (`createLayoutGroup`) and the presence handle (`createPresence`). `createTimelineController` forwards it.

`useTimeline`, `useFollow` and `useAniStates` keep one instance across React's StrictMode effect replay: an effect cleanup schedules the disposal for one microtask and a synchronous reconnect cancels it, so a mount-time `set`/`jump` reaches the live follower and `ANI_DEV_DISPOSED_USE` no longer fires. A dependency change still disposes the previous object synchronously, and an unmount, or a hide that outlasts a microtask (Suspense, `<Activity>`), disposes it; a reveal re-creates the object.
