# @freestylejs/ani-layout

Elements move to where layout puts them, from where they were drawn. Also here: elements that enter and
leave, and View Transitions of the browser.

Mark elements and change the page. Every marked element whose box changed moves to its new place. The engine
reads the page once before the change and once after it, and writes only `translate` and `scale` on each frame
(and `opacity` for a crossfade between shared elements, `border-radius` where you ask for it). What it cannot
move exactly is at its place at once, with a reason you can read.

```sh
pnpm add @freestylejs/ani-core @freestylejs/ani-layout
```

`@freestylejs/ani-core` is a peer dependency, so one clock serves the page.

| You use | Import |
| :--- | :--- |
| React | `@freestylejs/ani-react/layout`: `useLayout`, `LayoutGroup`, `useLayoutGroup`, `useLayoutTrigger`, `useLayoutDrive`, `AnimatePresence`, `usePresence`, `usePresenceControl` |
| Solid 2 | `@freestylejs/ani-solid/layout`: the same names |
| Vue, Svelte, no framework | `@freestylejs/ani-layout`: `createLayoutGroup`, `createPresence` |

The [Layout guide](https://freestyle-ani.vercel.app/en/docs/guides/layout) is the full documentation.
[`ARCHITECTURE.md`](./ARCHITECTURE.md) is the contract. `@freestylejs/ani-layout/adapter` holds what a
framework adapter needs. It is no application API and may change with every release.

`ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one
version number. `@freestylejs/ani-gesture` imports none of them and has its own.

## Quick start

```ts
import { ani } from '@freestylejs/ani-core'
import { createLayoutGroup } from '@freestylejs/ani-layout'

const list = document.querySelector<HTMLUListElement>('#list')!
const group = createLayoutGroup({ transition: ani.spring({ duration: 0.4 }) })

for (const item of list.querySelectorAll('li')) {
    group.add(item, { layout: 'position' })
}

const report = await group.update(() => {
    list.prepend(list.lastElementChild!)
})
console.log(report.status) // 'ended' once every item has settled
```

`update(change)` is `capture()`, the change and `flush()`. Call them yourself where the change happens somewhere
else. A capture is good until the next frame, so take it in the task of the change.

`add` returns a function that takes the element out again. `set(element, options)` gives it other options.
`finish()` takes everything that moves to its end. `dispose()` ends the group and gives every inline style back.

## How it moves

`transition` is `ani.spring(...)` or `ani.curve(...)`, and `delay` is in seconds. Say them for the group, or for
one element in `add`. An element's `transition` takes the place of the group's as a whole. Without one, layout
moves in 0.35 seconds and eases out.

A change while something moves sends it on from where it is drawn, as fast as it moves.

## Options

For an element (`add`, `set`, `useLayout`):

| Option | Default | Meaning |
| :--- | :--- | :--- |
| `layout` | `true` | `true` moves place and size. `'position'` keeps the size final, also inside a parent that is scaled: use it for text. `'size'` keeps the place final. |
| `transition`, `delay` | the group's | How it moves. |
| `layoutId` | | One identity for several elements: the new one starts from the box of the one that left. |
| `layoutCrossfade` | `true` | Fade between the two while the old one is still leaving. |
| `layoutAnchor` | | `{ x, y }`, each 0 to 1: keep this point of the box on the same point of the parent participant. |
| `layoutDependency` | | Move only when this value changes. |
| `layoutKey` | | What the element stands for. When it changes, the element does not come from its old place. |
| `radius` | `true` with a `layoutId`, else `false` | Keep the corners round while the box is scaled. |
| `promote` | `false` | Set `will-change` while layout moves the element. |

For a group (`createLayoutGroup`, `LayoutGroup`):

| Option | Default | Meaning |
| :--- | :--- | :--- |
| `transition`, `delay` | 0.35 s, eases out | How its elements move. |
| `clock` | `defaultClock` | What moves time on, and says whether the user prefers reduced motion. |
| `reducedMotion` | `'jump'` | `'jump'`, `'ignore'` or `{ maxDuration }` in seconds. Read at every change. |
| `threshold` | `1` | How many pixels a box has to move to be animated. |
| `maxNodes` | `300` | How many visible elements may move at once. Above it the whole change is there at once. |
| `maxParticipants` | `2000` | How many elements a group may have. Above it nothing is read and nothing moves. |
| `retain` | `1` | Seconds for which the box of an element that left is kept for its `layoutId`. |
| `onSnap` | | `(element, reason) => void`, told of every element that did not move. |
| `engine` | `'raf'` | `'waapi'` lets the browser move flat lists, also while the main thread is busy. |

A number out of range throws `ANI_INVALID_OPTIONS` where it is given, never in a frame.

`engine: 'waapi'` takes elements with `layout: 'position'` only, none inside another, and without `layoutId`,
`layoutAnchor` or `radius: true`. Its motions run on the document's time and start at rest when they are
interrupted. See [Compositor engine](https://freestyle-ani.vercel.app/en/docs/guides/layout#compositor-engine).

## Under the finger

`take(element)` holds an element of the group. `move` puts it, `release` lets it go to its place with a velocity.

```ts
import { createLayoutGroup } from '@freestylejs/ani-layout'

const board = document.querySelector<HTMLElement>('#board')!
const card = document.querySelector<HTMLElement>('#card')!
const group = createLayoutGroup()
group.add(card)

const hold = group.take(card)
hold.move({ x: 120, y: 0 }) // px of the screen, from where it was taken

void group.update(() => board.append(card)) // the change first, not awaited
const result = await hold.release({ x: 900, y: 0 }) // px/s
console.log(result) // 'ended' | 'interrupted' | 'invalidated' | 'disposed'
```

`cancel()` lets go at rest. The finger itself belongs to `@freestylejs/ani-gesture` or to code of yours. See
[Direct manipulation](https://freestyle-ani.vercel.app/en/docs/guides/layout-direct-manipulation).

## Presence

```ts
import { createPresence } from '@freestylejs/ani-layout'

const toast = document.querySelector<HTMLElement>('#toast')!
const presence = createPresence(toast, {
    enter: { opacity: 1, translateY: 0 },
    exit: { opacity: 0, translateY: 16 },
})

await presence.enter()
if ((await presence.exit()) === 'exited') toast.remove()
presence.dispose()
```

`enter` and `exit` are motions of `ani`. The element comes in from where `exit` ends, or from `initial`. An exit
that is turned back goes on from where the element is. `maxExit` ends one that hangs: by default one second after
its own length. See [Presence](https://freestyle-ani.vercel.app/en/docs/guides/layout-presence).

## View transitions

`viewTransition(change, { share, transition })` runs a change inside a View Transition of the browser, exactly
once, with or without support for it. `transition` takes an `ani.curve(...)`, kept between 0.1 and 0.5 seconds.
`shareElement(element, id)` names what `share` may pair. `retimeViewTransition(curve, names?)` gives the one under
way another curve. See [View transitions](https://freestyle-ani.vercel.app/en/docs/guides/layout#view-transitions).

## Reports

`update()` and `flush()` resolve with `{ status, snapped }` and never reject. `snapped` lists each element that was
put at its place without moving:

| Reason | Cause |
| :--- | :--- |
| `'culled'` | Out of sight before and after the change. |
| `'capped'` | More than `maxNodes` or `maxParticipants`. |
| `'unsupported'` | Rotation, skew, an ancestor that is scaled, a CSS transition of `translate` or `scale`, no size, a size change beyond 50 times, a spring longer than 10 seconds. |
| `'stale'` | No capture before the change, or one from an earlier frame. |
| `'reduced'` | The user prefers reduced motion. |
| `'disabled'` | `layoutRuntime.setMode('snap')`. |
| `'failed'` | An error inside the engine. Every style is as you wrote it. |

`layoutRuntime.setMode('snap')` turns all layout motion of the page off at once, and
`layoutRuntime.onDiagnostic(listener)` tells of everything that went another way than planned. Both work in
production. Development builds also warn in the console, each warning with a code and
[a section of its own](https://freestyle-ani.vercel.app/en/docs/errors#development-warnings).

## Your styles and layout's

| Owner | Properties |
|---|---|
| Layout | `translate`, `scale`, `border-radius` while `radius` is on, `overflow-anchor` where scrolling needs it, `will-change` with `promote`, `opacity` and `inert` in a crossfade |
| You, `ani.value` and presence | `transform`, `opacity` of any other element, everything else |

CSS applies `translate` and `scale` before `transform`, so the two sides add up. Your own `translate` and `scale` are
kept and given back. The contract is `ARCHITECTURE.md` §6. For readers:
[Who writes what](https://freestyle-ani.vercel.app/en/docs/guides/who-writes-what).

## Accessibility

Layout never reorders the page, never moves focus and sets no ARIA. In a crossfade the element that leaves is
`inert`. If focus is inside it, there is no crossfade, and the focus stays: move it as you open the new surface.

## Limits

- The default engine runs on the main thread. While that is blocked, nothing moves.
- Text in a scaled element can look soft until it is over. Give text `layout: 'position'`.
- A change of your own `translate` or `scale` during a motion shows when it is over.
- A speed that would take a size below one pixel is cut.
- Where only moving elements are visible in a scroller, a shift by the browser's scroll anchoring is not made up for.
- Scrollers inside a closed shadow root are unknown until an element inside it is added.
- An ancestor that is moved into a `position: fixed` sheet while the page scrolls has to be an element of the group.
- Not animated: 3D transforms, rotation, skew, SVG and inline elements, shadows, curved paths.

## Evidence

This package claims what its gates prove: the browser rows of `ARCHITECTURE.md` §11 in Chromium and WebKit, and
the unit suites. It makes no claim about a real iPhone or iPad. The
[device qualification record](NATIVE_QUALITY.md#device-qualification-record) is BLOCK in every row until it is
measured, and names the missing instrument. The
[Tauri host record](NATIVE_QUALITY.md#tauri-host-record-macos) holds what was measured in a WKWebView on macOS, for
that host only. Costs are measured in wall-clock time and advise (`ARCHITECTURE.md` §11.5).

## Checks

From the root of the repository:

```sh
pnpm test
pnpm ts:typecheck
pnpm test:browser --browser chromium
pnpm test:browser --browser webkit
pnpm bench:layout --runs 5 --engine chromium --engine webkit --check
```
