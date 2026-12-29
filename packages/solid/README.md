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

## Documentation

Visit [ani](https://ani.freestylejs.dev/en/docs/solid/use-ani) to read the documentation.
