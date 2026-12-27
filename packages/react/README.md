# `@freestylejs/ani-react`

Ani for React: values, lists, layout, presence and gestures. What moves is written to the DOM by the engine; the component does not render while it moves.

## Install

```sh
npm install @freestylejs/ani-core @freestylejs/ani-react
```

`react` `>=18.0.0` is a peer dependency. `@freestylejs/ani-core` is a peer dependency too: install it beside the adapter, as above, so one copy of its clock and warning channel serves the page. `/layout` needs `@freestylejs/ani-layout`, `/gesture` needs `@freestylejs/ani-gesture`. `ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one version number; `@freestylejs/ani-gesture` is versioned alone.

## Quick start

```tsx
import { ani } from '@freestylejs/ani-core/next'
import { useAni } from '@freestylejs/ani-react/next'
import { useState } from 'react'

const closed = { opacity: 0.4, translateY: 24 }
const open = { opacity: 1, translateY: 0 }
const soft = ani.spring({ duration: 0.4, bounce: 0.2 })

export function Card() {
    const [isOpen, setOpen] = useState(false)
    // goes where `to` says, from wherever it is, with the speed it has
    const card = useAni(closed, { to: isOpen ? open : closed, transition: soft })

    return (
        <button ref={card.ref} style={card.style} onClick={() => setOpen(!isOpen)}>
            Card
        </button>
    )
}
```

| Entry | What it has |
| :--- | :--- |
| `@freestylejs/ani-react` | `useAni`, `useAniList`, `useAniValue`, `useAniEngine` |
| `@freestylejs/ani-react/gesture` | `usePan`, `useTap`, `useLongPress`, `usePinch`, `useRotation` |
| `@freestylejs/ani-react/layout` | `LayoutGroup`, `useLayout`, `useLayoutGroup`, `useLayoutTrigger`, `useLayoutDrive`, `AnimatePresence`, `usePresence`, `usePresenceControl` |

What a hook makes ends with the component, and `StrictMode` sees one of it. On the server a hook gives the `style` an element starts with, and nothing moves.

## Gestures

Each hook makes one recognizer and gives it back. It takes the newest options after every render, so handlers see the newest props. An option you leave out keeps the value it had. `ref={pan.attach}` binds it, and unmount cancels a live gesture with the reason `'unmount'`.

```tsx
import { useAni } from '@freestylejs/ani-react/next'
import { usePan } from '@freestylejs/ani-react/gesture'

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

Several recognizers on one element share one `ref` that calls each `attach`. Relations are instances: `useTap({ requireFailureOf: [double] })`. Options, events and reasons are in the [README of `@freestylejs/ani-gesture`](https://www.npmjs.com/package/@freestylejs/ani-gesture) and in [Input lifecycle](https://freestyle-ani.vercel.app/en/docs/gesture/input-lifecycle).

## Layout

An element with `useLayout` moves from where it was to where layout puts it, whenever a render moves it.

```tsx
import { LayoutGroup, useLayout } from '@freestylejs/ani-react/next/layout'
import { useState } from 'react'

function Row({ name }: { name: string }) {
    return <li ref={useLayout<HTMLLIElement>({ layout: 'position' })}>{name}</li>
}

export function List() {
    const [items, setItems] = useState(['a', 'b', 'c'])

    return (
        <LayoutGroup>
            <button onClick={() => setItems([...items].reverse())}>Turn around</button>
            <ul>
                {items.map((item) => (
                    <Row key={item} name={item} />
                ))}
            </ul>
        </LayoutGroup>
    )
}
```

Layout looks at the page as something of it renders: a participant, a `LayoutGroup`, an `AnimatePresence`, or a component that calls `useLayoutTrigger()`. A change that renders none of them is not animated. Call `useLayoutTrigger()` in the component that owns the state, or wrap the change in `useLayoutGroup().update(fn)`.

The guides: [Layout](https://freestyle-ani.vercel.app/en/docs/guides/layout), [Shared elements](https://freestyle-ani.vercel.app/en/docs/guides/layout-shared-elements), [Presence](https://freestyle-ani.vercel.app/en/docs/guides/layout-presence), [Direct manipulation](https://freestyle-ani.vercel.app/en/docs/guides/layout-direct-manipulation).

## Documentation

Visit [ani](https://freestyle-ani.vercel.app/en/docs/react/use-ani) to read the documentation.
