# Solid API

The adapter of Solid 2 is the one of React, name by name: `@freestylejs/ani-solid` is `@freestylejs/ani-react/next`, `/gesture` is `/gesture`, `/layout` is `/next/layout`. `__tests__/homology` holds it to that: the names are compared, and random programs are played by the same page in both, which must show the same elements with the same styles after every step.

## What is said in another way

A component of React runs again; one of Solid runs once. Everything below follows from that.

| React | Solid |
| :--- | :--- |
| Options are said again at every render. | Options are an object, or a function that is asked again when what it reads changes: `useAni(initial, () => ({ to: isOpen() ? open : closed }))`. This holds for every hook. |
| `useAniValue(value, select)` gives what is said now. | It gives an accessor. |
| `useAniEngine(create, deps)` gives the engine. | `useAniEngine(create)` gives the engine; with `deps`, an accessor of what they say, it gives an accessor. |
| `rows.ref(i)` with the index of this render. | `rows.ref(i)` with a number, or the accessor `<For>` gives. |
| `useLayout({ ref })` | `ref={[own, useLayout()]}`: Solid takes several. |
| Every render of a `LayoutGroup` or a `useLayout` looks at the page before it changes. | `<LayoutGroup on={state()}>`, `useLayoutTrigger(() => state())` or options that read it say what moves elements. Elements that come or go, and children of `AnimatePresence`, are seen without it. |
| `AnimatePresence` holds on to the children it was given. | It makes them, as `<Show>` and `<For>` do: `when` with `keyed`, or `each` with `keyed`. |
| `onExitComplete(key)` | `onExitComplete(item)` |

## Ownership and timing

- What a hook makes ends with the component. An element that goes before its component does lets go of its value, its gesture and its place in the layout as it leaves the page.
- Options are asked for before the page changes, so layout sees where elements were. What they say is done after it has changed.
- On a server a hook gives the `style` everything starts with, and nothing moves. A page that Solid takes over goes on from there.

## `useAni`

```ts
import type { AniValue } from '@freestylejs/ani-core/next'
import type { Initial, ValuesOf } from '@freestylejs/ani-core/adapter'
import type { AniElement, Said, UseAniOptions } from '@freestylejs/ani-solid'

function useAni<const I extends Initial, P extends string = never>(
  initial: I,
  options?: Said<UseAniOptions<ValuesOf<I>, P>>
): AniValue<ValuesOf<I>> & AniElement & { part(name: P): AniElement }
```

An `ani.value` with `ref`, `style` and `part(name)` (core `ARCHITECTURE.md` §14.6). `to`, `transition`, `render` and `parts` follow what they read; `initial`, `engine`, `clock` and `tolerance` are read once.

## `useAniList`

```ts
import type { AniList } from '@freestylejs/ani-core/next'
import type { Initial, ValuesOf } from '@freestylejs/ani-core/adapter'
import type { AniItems, Said, UseAniListOptions } from '@freestylejs/ani-solid'

function useAniList<const I extends Initial, P extends string = never>(
  initial: I | ((index: number) => I),
  options?: Said<UseAniListOptions<ValuesOf<I>, P>>
): AniList<ValuesOf<I>> & AniItems<P>
```

An `ani.list` with an item for each element. A function of the index is asked once the elements of a change are there, and only for the items there are.

## The rest

The [reference](https://freestyle-ani.vercel.app/en/docs/reference/solid) lists every signature, and the doc comments say what each does.
