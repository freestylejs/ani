---
"@freestylejs/ani-core": major
"@freestylejs/ani-layout": minor
"@freestylejs/ani-gesture": minor
"@freestylejs/ani-react": minor
"@freestylejs/ani-vue": minor
"@freestylejs/ani-svelte": minor
"@freestylejs/ani-solid": minor
---

Less code and faster, with the same motion. A program that type-checks draws the same values on the same frames.

- What the types already say is no longer checked at run time: unknown option names, values of another type, removed arguments (`ANI_REMOVED_API` is not thrown any more). What the types cannot say still fails as before: numbers out of range or not finite, keys a value does not have, a motion after one that never ends. JavaScript without type checking sees a plain `TypeError`, or an ignored option, where it saw an Ani error.
- Followers and the entry of the first API weigh about a quarter and an eighth less; `useFollow` is 12.7 KB gzip (was 16.8).
- A spring's settling time is solved about twice as fast. A list whose items start alike is made in about half the time: its first styles are worked out once, and its items get their lanes when something is to move. `flush()` of a layout group takes about a quarter less, a `pointermove` of a Pan, Pinch and Rotation on one element about a third less, a render of `useLayout` that changes nothing about 70 % less.
- `Pan`: `onFail` is told once when a press fails while its handler detaches it.
- `@freestylejs/ani-core/adapter`: `optionsOf` is removed. No release had it; it is classified major by the surface lock's rule that a removed line is major, inside the fixed group's pending major release.
