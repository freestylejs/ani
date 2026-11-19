---
"@freestylejs/ani-core": minor
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
---

- Layout: the uncaptured-change development check now lives in the engine (ARCHITECTURE §7.5) and serves vanilla scopes and every adapter. It observes the participants' parents (child lists, text, `class`, `style`), sets aside Ani's own writes, and measures the participants' transform-free boxes against the last flush. `ANI_DEV_LAYOUT_UNCAPTURED` is printed once per participant that moved or resized by at least 1 px, naming the element. Paint-only changes and custom properties that feed only paint no longer warn, and text changes are now seen.
- Layout: new development warnings `ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM` (a non-participant ancestor with a non-translating transform) and `ANI_DEV_LAYOUT_FIXED_DESCENDANT` (a `position: fixed` descendant inside a participant). They are recorded at `add` and evaluated in the next read phase. No development check runs in production builds.
- React: `useLayoutTrigger()` makes a component's commits animate the scope without rendering a participant. Hard migration: the adapter's own trigger heuristic is removed, so warnings now come from the engine, one per moved participant.
- Core: an internal development-only write ledger (`noteOwnedWrite`, `ownedWritesOf`) records Ani's own style writes for the layout check. It is exported from `@freestylejs/ani-core/adapter` for Ani's own packages and is not an application API.
