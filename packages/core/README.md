# `@freestylejs/ani-core`

The engine of Ani: motions as plain values, numbers that move and draw themselves, and the clock that drives them.

## Install

```sh
npm install @freestylejs/ani-core
```

Core is a peer dependency of `@freestylejs/ani-layout` and of the framework adapters (`ani-react`,
`ani-vue`, `ani-svelte`, `ani-solid`): install it beside them so one copy of its clock and warning
channel serves the page. Core and those packages are released together under one version number, so
any one of them works with the others of the same release. `@freestylejs/ani-gesture` imports none
of them and is versioned alone.

## Quick start

```ts
import { ani } from '@freestylejs/ani-core'

// A motion is a plain value. Every time is in seconds.
const enter = ani.sequence([
    ani.to({ opacity: 1, translateY: 0 }, ani.spring({ duration: 0.4, bounce: 0.2 })),
    ani.to({ scale: 1.05 }, ani.curve({ duration: 0.2, ease: 'out' })),
])

// A value holds the numbers, and draws them on an element.
const card = ani.value({ opacity: 0, translateY: 24, scale: 1 })
card.bind(document.querySelector<HTMLElement>('.card')!)
card.to(enter)

// Send it elsewhere at any time: it keeps its speed.
card.to({ translateY: 0, scale: 1 })

// when the element goes away
// card.dispose()
```

- `ani.list` moves many elements by one motion, `ani.stagger` gives each its turn.
- `engine: ani.browser` lets the browser draw, with Web Animations.
- `prefers-reduced-motion` is respected unless you say otherwise.

| Entry | What it has |
| :--- | :--- |
| `@freestylejs/ani-core` | `ani`, the clock and errors |
| `@freestylejs/ani-core/ani` | What is in `ani`, name by name: `import * as ani` from here where esbuild bundles alone |
| `@freestylejs/ani-core/engine` | `channel` and `FrameEngine`, for engines of your own |
| `@freestylejs/ani-core/values` | Codecs for colors, lengths and CSS strings |
| `@freestylejs/ani-core/testing` | A clock you turn by hand |
| `@freestylejs/ani-core/adapter` | For Ani's own packages, not for applications |

## Documentation

Visit [ani](https://ani.freestylejs.dev/en) to read the documentation.
