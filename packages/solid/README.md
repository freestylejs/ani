# `@freestylejs/ani-solid`

Ani for Solid 2: values, lists, gestures, layout and presence, by the names the React adapter has. What moves is written to the DOM by the engine; no component runs again.

## Install

```sh
npm install @freestylejs/ani-core @freestylejs/ani-solid
```

`solid-js` and `@solidjs/web` `^2.0.0` are peer dependencies (Solid 2 needs Node 22.12 or later for its server). `@freestylejs/ani-core` is a peer dependency too: install it beside the adapter, as above, so one copy of its clock and warning channel serves the page. `/layout` needs `@freestylejs/ani-layout`, `/gesture` needs `@freestylejs/ani-gesture`. `ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one version number; `@freestylejs/ani-gesture` is versioned alone. For Solid 1, stay on version 1 of this package and of `@freestylejs/ani-core`.

## Quick start

```tsx
import { ani } from '@freestylejs/ani-core'
import { useAni } from '@freestylejs/ani-solid'
import { createSignal } from 'solid-js'

const closed = { opacity: 0.4, translateY: 24 }
const open = { opacity: 1, translateY: 0 }

export function Card() {
    const [isOpen, setOpen] = createSignal(false)
    // asked again whenever a signal it reads changes
    const card = useAni(closed, () => ({
        to: isOpen() ? open : closed,
        transition: ani.spring({ duration: 0.4, bounce: 0.2 }),
    }))

    return (
        <button
            ref={card.ref}
            style={card.style}
            onClick={() => setOpen(!isOpen())}
        >
            Card
        </button>
    )
}
```

| Entry | What it has |
| :--- | :--- |
| `@freestylejs/ani-solid` | `useAni`, `useAniList`, `useAniValue`, `useAniEngine` |
| `@freestylejs/ani-solid/gesture` | `usePan`, `useTap`, `useLongPress`, `usePinch`, `useRotation` |
| `@freestylejs/ani-solid/layout` | `LayoutGroup`, `useLayout`, `useLayoutGroup`, `useLayoutTrigger`, `useLayoutDrive`, `AnimatePresence`, `usePresence`, `usePresenceControl` |

They are `@freestylejs/ani-react`, `/gesture` and `/layout`, name by name. [`src/API.md`](./src/API.md) lists where Solid is told something in another way.

What a hook makes ends with the component. On the server a hook gives the `style` an element starts with, and nothing moves.

## Say what changes as a function

A component of Solid runs once, so an option that changes is said in a function: `useAni(closed, () => ({ to: isOpen() ? open : closed }))`. It is asked again when a signal it read changes. This holds for the options of every hook, and an object does where nothing changes. Options may read an `async` memo: nothing waits, and the value goes where they say once the data has come. An option that is wrong reaches the nearest `<Errored>`.

## Gestures

Each hook makes one recognizer and gives it back. `ref={pan.attach}` binds it, and a live gesture is cancelled when its element goes.

```tsx
import { useAni } from '@freestylejs/ani-solid'
import { usePan } from '@freestylejs/ani-solid/gesture'

const home = { translateX: 0, translateY: 0 }

export function Draggable() {
    const card = useAni(home)
    const pan = usePan({
        onChange: ({ translation }) =>
            card.set({ translateX: translation.x, translateY: translation.y }),
        // back home, with the speed of the finger
        onEnd: ({ velocity }) =>
            void card.to(home, {
                velocity: { translateX: velocity.x, translateY: velocity.y },
            }),
        onCancel: () => void card.to(home),
    })

    return (
        <div ref={pan.attach}>
            <div ref={card.ref} style={card.style} />
        </div>
    )
}
```

Several recognizers on one element share its `ref`: `ref={[once.attach, twice.attach]}`. Relations are instances: `useTap({ requireFailureOf: [twice] })`. Options, events and reasons are in the [README of `@freestylejs/ani-gesture`](https://www.npmjs.com/package/@freestylejs/ani-gesture) and in [Input lifecycle](https://ani.freestylejs.dev/en/docs/gesture/input-lifecycle).

## Layout

An element with `useLayout` moves from where it was to where layout puts it.

```tsx
import { LayoutGroup, useLayout } from '@freestylejs/ani-solid/layout'
import { createSignal, For } from 'solid-js'

function Row(props: { name: string }) {
    return <li ref={useLayout({ layout: 'position' })}>{props.name}</li>
}

export function List() {
    const [items, setItems] = createSignal(['a', 'b', 'c'])

    return (
        <LayoutGroup on={items()}>
            <button onClick={() => setItems([...items()].reverse())}>Turn around</button>
            <ul>
                <For each={items()}>{(item) => <Row name={item} />}</For>
            </ul>
        </LayoutGroup>
    )
}
```

Layout looks at the page before it changes and after, and nothing renders in Solid that would tell it when. So say what moves elements: with `on` of the group, with `useLayoutTrigger(() => items())`, or by making the change in `useLayoutGroup().update(fn)`. Elements that come or go, and the children of `AnimatePresence`, are seen without it.

`AnimatePresence` takes the place of `<Show>` and `<For>`: `<AnimatePresence when={user()}>` and `<AnimatePresence each={items()}>` keep a child on the page, alive, until it has left.

The guides: [Layout](https://ani.freestylejs.dev/en/docs/solid/layout), [Shared elements](https://ani.freestylejs.dev/en/docs/solid/shared-elements), [Presence](https://ani.freestylejs.dev/en/docs/solid/presence), [Direct manipulation](https://ani.freestylejs.dev/en/docs/solid/direct-manipulation).

## Documentation

Visit [ani](https://ani.freestylejs.dev/en/docs/solid/use-ani) to read the documentation.
