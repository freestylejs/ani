# freestyle/ani

<img src="./assets/ani-banner.png" alt="Ani banner" style="width: 100%;" />

Ani is an animation library for TypeScript. You write a motion once, as a plain value, and play it on any element: in plain TypeScript or with React, Vue, Svelte and Solid, frame by frame or by the browser.

## Quick start

```sh
npm install @freestylejs/ani-core
```

```ts
import { ani } from '@freestylejs/ani-core/next'

// A motion is a plain value. Every duration is in seconds.
const enter = ani.sequence([
    ani.to({ opacity: 1, translateY: 0 }, ani.spring({ duration: 0.5, bounce: 0.2 })),
    ani.to({ scale: 1.05 }, ani.curve({ duration: 0.15 })),
    ani.to({ scale: 1 }),
])

// A value moves, and draws on an element.
const card = ani.value({ opacity: 0, translateY: 24, scale: 1 })
card.bind(document.createElement('div'))

// It goes from wherever it is, with the speed it has.
card.to(enter)

// Later: turn around, or end.
card.to({ opacity: 0, translateY: 24 })
card.dispose()
```

In a component, the same value comes from a hook:

```tsx
import { useAni } from '@freestylejs/ani-react/next'
import { useState } from 'react'

const closed = { opacity: 0.4, translateY: 24 }
const open = { opacity: 1, translateY: 0 }

export function Card() {
    const [isOpen, setOpen] = useState(false)
    const card = useAni(closed, { to: isOpen ? open : closed })

    return (
        <button ref={card.ref} style={card.style} onClick={() => setOpen(!isOpen)}>
            Card
        </button>
    )
}
```

A value goes to its end at once when the user prefers reduced motion. Pass `reducedMotion: 'ignore'` for motion that says something, like a spinner.

## Packages

| Package | Purpose |
| :--- | :--- |
| `@freestylejs/ani-core` | The engine: motions, values, timelines and the clock. |
| `@freestylejs/ani-react` | React hooks, with layout, presence and gestures. |
| `@freestylejs/ani-solid` | Solid 2 hooks, with layout, presence and gestures. |
| `@freestylejs/ani-vue` | Vue composables. |
| `@freestylejs/ani-svelte` | Svelte actions and stores. |
| `@freestylejs/ani-layout` | Layout animation, presence and view transitions, without a framework. |
| `@freestylejs/ani-gesture` | Pan, tap, long press, pinch and rotation, without a framework. |

## Documentation

Read the [documentation](https://freestyle-ani.vercel.app/en), or start with [getting started](https://freestyle-ani.vercel.app/en/docs/introduction/getting-started).

## Contributing

Please read [contributing guide](./CONTRIBUTING.md).

## License

Licensed under the [MIT](./LICENSE) License.
