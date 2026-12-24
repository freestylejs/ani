---
"@freestylejs/ani-core": major
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
"@freestylejs/ani-vue": minor
"@freestylejs/ani-svelte": minor
"@freestylejs/ani-solid": minor
---

Ani 3 in components, beside what it replaces (core ARCHITECTURE C-14.6, layout ARCHITECTURE §7.7). `useAni(initial, { to, transition, ... })` and `useAniList` from `@freestylejs/ani-react/next`, `/ani-vue/next` and `/ani-svelte/next` (`createAni`, `createAniList` from `@freestylejs/ani-solid/next`) give the value itself with `ref`, `style` and `part(name)`; `useAniValue` renders from one, `useAniEngine` owns an engine. They are one hook where the package roots have one per engine: `engine: ani.browser` plays the same motion with Web Animations. A list counts the elements it was given, and rows that come later go where the others were sent.

`@freestylejs/ani-layout/next` and `@freestylejs/ani-react/next/layout` take `transition: ani.spring(...)` or `ani.curve(...)` and `delay` where the roots take `motion`, and presence takes `{ enter, exit, initial? }` in any definition, played by either engine.

A re-render, an opening card and a turn back each take less time than before, and no frame takes more. The entries are temporary: the package roots take them over in a later release. Nothing existing changes. What the bindings share is on `@freestylejs/ani-core/adapter`; `same` moved there from `@freestylejs/ani-core/next`, which no release had. The change is additive otherwise: it is classified major by the surface lock's rule that a removed line is major, inside the pending major release.
