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
- Followers and the entry of the first API weigh about a quarter and an eighth less; `useFollow` is 12.4 KB gzip (was 16.8).
- A spring's settling time is solved about twice as fast. A list whose items start alike is made in about half the time: its first styles are worked out once, and its items get their lanes when something is to move. `flush()` of a layout group takes about a quarter less, a `pointermove` of a Pan, Pinch and Rotation on one element about a third less, a render of `useLayout` that changes nothing about 70 % less.
- A frame of a value or a list spends up to a third less time in V8, and up to 45 % less in either engine where elements move alike: the text of a number is worked out once for all that show it. Turning to another place on a curve takes about 40 % less, a sequence about 15 % less.
- The first motion of a value takes about 60 % less time to start, and a component that shows one about 30 % less memory. 200 cards with `useAni` render, open and close 10 to 15 % faster in WebKit.
- `ani.browser` works a motion out faster, and hands its keyframes over in the shape the browser reads faster, one by one in WebKit and a list a style elsewhere: in WebKit, the frame that starts 100 values of four keys takes about a fifth less, one that turns them around about a quarter less, and one that staggers or turns around a list of 100 about a third less.
- One item of a long list costs what one value costs: with 1,000 items, `list.at(i).to()` for each of them takes about 90 % less time, and `list.at(i).value` no longer reads the others.
- A frame of a color takes about 35 % less in V8, the start of a list of colors about half, the start of a sequence about 30 % less.
- `useAni`: a render that says nothing new runs no effect of its own and takes about 20 % less time in WebKit; the first render takes about 13 % less.
- `createAni` of Solid and `useAni` of Vue and Svelte: a value moves as fast as `ani.value` in V8, where a frame took up to twice as long.
- The numbers the packages name are written in place in the published build, and members no one outside a package can name have short names there: `useAni` is 18.2 KB gzip, `Pan` 5 % smaller, the layout package 2 %. The development build keeps every name.
- What an application does not use of module scope is dropped by its bundler: `AniError` where it is not imported, and what the development checks of `@freestylejs/ani-layout` read from the page.
- `Pan`: `onFail` is told once when a press fails while its handler detaches it.
- `@freestylejs/ani-core/adapter`: `ComponentLink` says its `core` and whether it `asks`, and `styled` gives a value its `style`.
- `@freestylejs/ani-core/adapter`: `optionsOf` is removed. No release had it; it is classified major by the surface lock's rule that a removed line is major, inside the fixed group's pending major release.
