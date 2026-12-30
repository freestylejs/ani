# Solid API

The adapter of Solid 2 is the one of React, name by name: `@freestylejs/ani-solid` is `@freestylejs/ani-react`, `/gesture` is `/gesture`, `/layout` is `/layout`. `__tests__/homology` holds it to that: the names are compared, and random programs are played by the same page in both, which must show the same elements with the same styles after every step. The page has a value with parts, a list with a count and drawing functions, layout with shared elements in a nested group, presence in all three modes, and `update` and `finish` of a group. `tests/browser/cases/solid.ts` does the same in a browser.

## What is said in another way

A component of React runs again; one of Solid runs once. Everything below follows from that.

| React | Solid |
| :--- | :--- |
| Options are said again at every render. | Options are an object, or a function that is asked again when what it reads changes: `useAni(initial, () => ({ to: isOpen() ? open : closed }))`. This holds for every hook. |
| `useAniValue(value, select)` gives what is said now. | It gives an accessor. |
| `useAniEngine(create, deps)` gives the engine. | `useAniEngine(create)` gives the engine; with `deps`, an accessor of what they say, it gives an accessor. |
| `rows.ref(i)` with the index of this render. | `rows.ref(i)` with a number, or the accessor `<For>` gives. |
| `useLayout({ ref })` | `ref={[own, useLayout()]}`: Solid takes several. |
| An error in a render reaches the error boundary. | Options are read in effects, and what is wrong in them reaches the `<Errored>` around the component all the same. |
| Every render of a `LayoutGroup` or a `useLayout` looks at the page before it changes. | `<LayoutGroup on={state()}>`, `useLayoutTrigger(() => state())` or options that read it say what moves elements. Elements that come or go, and children of `AnimatePresence`, are seen without it. |
| `AnimatePresence` holds on to the children it was given. | It makes them, as `<Show>` and `<For>` do: `when` with `keyed`, or `each` with `keyed`. |
| `onExitComplete(key)` | `onExitComplete(item)` |
| A child that leaves is the element that was rendered last. | It is alive, and reads what your state says now; its item stays as it was last given. |
| `usePresence().style` says where the element is at every render. | It says how the element enters, and is `{}` once it is at rest: the engine writes the element. |
| `UseLayoutOptions<E>` has the element's type for `ref`. | `UseLayoutOptions` has no `ref`, and `useLayout<E>()` has the type. |
| `AnimatePresenceProps` | `AnimatePresenceProps<T>`, by the type of an item. |

## Ownership and timing

- What a hook makes ends with the component, after everything else of it: a gesture that is cancelled as the component goes may still tell the value where to go. An element that goes before its component does lets go of its value, its gesture and its place in the layout as it leaves the page.
- Options are asked for before the page changes, so layout sees where elements were. What they say is done after it has changed.
- Options that wait for data (`async` memos) do not hold the component: the value is there with `initial`, and goes where they say once the data has come. `engine`, `clock`, `tolerance` and `reducedMotion` are read before that; a function that brings one of them late throws `ANI_INVALID_OPTIONS`.
- What a `LayoutGroup` is told by `on` may wait for data too. Until it comes, the group and its options work as they are.
- The elements in a `<Loading>` are made before their data is there and shown after it, and Solid has no hook before that change. They move what they push aside only where the group is told of the data (`on={data()}`); without it development says `ANI_DEV_LAYOUT_UNCAPTURED`.
- On a server a hook gives the `style` everything starts with, and nothing moves. A page that Solid takes over goes on from there.

## `useAni`

```ts
import type { AniValue } from '@freestylejs/ani-core'
import type { Initial, ValuesOf } from '@freestylejs/ani-core/adapter'
import type { AniElement, Said, UseAniOptions } from '@freestylejs/ani-solid'

function useAni<const I extends Initial, P extends string = never>(
  initial: I,
  options?: Said<UseAniOptions<ValuesOf<I>, P>>
): AniValue<ValuesOf<I>> & AniElement & { part(name: P): AniElement }
```

An `ani.value` with `ref`, `style` and `part(name)` (core `ARCHITECTURE.md` §6.6). `to`, `transition`, `render` and `parts` follow what they read; `initial`, `engine`, `clock`, `tolerance` and `reducedMotion` are read once. The signature is shortened: without a `render`, `ref` and `style` are there only where every key is a style; what `render` and `parts` return is held against the names of CSS; and with `engine: ani.browser` there is no `scrub`.

## `useAniList`

```ts
import type { AniList } from '@freestylejs/ani-core'
import type { Initial, ValuesOf } from '@freestylejs/ani-core/adapter'
import type { AniItems, AniParts, Said, UseAniListOptions } from '@freestylejs/ani-solid'

function useAniList<const I extends Initial, P extends string = never>(
  initial: I | ((index: number) => I),
  options?: Said<UseAniListOptions<ValuesOf<I>, P>>
): AniList<ValuesOf<I>> & AniItems & AniParts<P>
```

An `ani.list` with an item for each element. A function of the index is asked once the elements of a change are there, and only for the items there are.

## The rest

The [reference](https://ani.freestylejs.dev/en/docs/reference/solid) lists every signature, and the doc comments say what each does.
