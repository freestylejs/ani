---
"@freestylejs/ani-solid": patch
---

Solid: what the adapter did less well than React's.

- An option that becomes wrong, or whose function throws, reaches the `<Errored>` around the component. In `useAni`, `useAniList`, `useLayout`, `LayoutGroup`, `AnimatePresence` and `usePresenceControl` it was only printed, and the page went on without it. `usePresenceControl` says what is wrong with `maxExit` outside an `AnimatePresence` too.
- Data that a `<Loading>` or an `async` memo brings late moves the layout from where it is, and is no longer told to be a stale capture (`ANI_DEV_LAYOUT_STALE`).
- `on` of a `LayoutGroup` may wait for data: the other options of the group are followed in the meantime.
- What a hook made ends after everything else of its component, so a gesture that is cancelled by an unmount may still send its value (`ANI_DEV_DISPOSED_USE` was said of it).
- A page or a group that goes away reads no layout any more.

The documentation of Solid has pages for shared elements and direct manipulation, and every example of it is run and asserted as published.
