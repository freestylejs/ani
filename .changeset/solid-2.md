---
"@freestylejs/ani-solid": major
"@freestylejs/ani-core": major
"@freestylejs/ani-react": minor
---

The Solid adapter is written anew for Solid 2 and does everything the React one does.

- **Breaking: Solid 2.** `solid-js` and `@solidjs/web` `^2.0.0` are the peers, and the package needs Node 22.12 or later, as they do. Version 2 of this package stays for Solid 1.
- **Breaking: the entries of before are gone**: `createAni`, `createAniRef`, `createAniGroup`, `createAniStates`, `createFollow`, `createWaapiFollow`, `createTimeline`, and all of `/next`.
- `@freestylejs/ani-solid` has `useAni`, `useAniList`, `useAniValue` and `useAniEngine`; `/gesture` has `usePan`, `useTap`, `useLongPress`, `usePinch` and `useRotation`; `/layout` has `LayoutGroup`, `useLayout`, `useLayoutGroup`, `useLayoutTrigger`, `useLayoutDrive`, `AnimatePresence`, `usePresence` and `usePresenceControl`. These are the names of `@freestylejs/ani-react/next`, `/gesture` and `/next/layout`, and random programs played in both show the same page after every step.
- What React says again at every render is a function here: `useAni(closed, () => ({ to: isOpen() ? open : closed }))`. `LayoutGroup` is told what moves its elements (`on`), and `AnimatePresence` makes its children, as `<Show>` and `<For>` do (`when`, `each`).
- There is a development build (the `development` condition), as in the other packages.
- `@freestylejs/ani-core/adapter`: `ComponentLink.say` takes what its goal was answered already, `askItems` asks it for a list, and `watchLooks` may be told what is about to be said. These lines change the surface of an entry that is stable within one release of the group only.
- `@freestylejs/ani-react`: nothing changes. What its layout and presence share with Solid moved to a private package that is built into both.
