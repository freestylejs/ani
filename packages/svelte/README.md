# `@freestylejs/ani-svelte`

Ani for Svelte: values and lists. What moves is written to the DOM by the engine; Svelte updates nothing while it moves.

## Install

```sh
npm install @freestylejs/ani-core @freestylejs/ani-svelte
```

`svelte` `>=4.0.0` is a peer dependency. `@freestylejs/ani-core` is a peer dependency too: install it beside the adapter, as above, so one copy of its clock and warning channel serves the page. `ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one version number; `@freestylejs/ani-gesture` is versioned alone. Node `>=18` is supported for `import`; CommonJS `require('@freestylejs/ani-svelte')` needs Node `>=22.12`, because the `svelte/store` of Svelte 5 is an ES module only.

## Quick start

```svelte
<script>
  import { ani } from '@freestylejs/ani-core/next'
  import { useAni } from '@freestylejs/ani-svelte/next'

  const closed = { opacity: 0.4, translateY: 24 }
  const open = { opacity: 1, translateY: 0 }

  let isOpen = $state(false)
  // asked again whenever the state it reads changes; Svelte 4 takes a store
  const card = useAni(closed, {
    to: () => (isOpen ? open : closed),
    transition: ani.spring({ duration: 0.4, bounce: 0.2 }),
  })
</script>

<button use:card.ref style={card.style} onclick={() => (isOpen = !isOpen)}>
  Card
</button>
```

| Function | What it is |
| :--- | :--- |
| `useAni(initial, options?)` | A value of the component, shown on its elements. |
| `useAniList(initial, options?)` | A list, with an item for each element. |
| `useAniValue(value, select?)` | What a value says now, as a store. |
| `useAniEngine(create)` | Owns anything with a `dispose()`. |

What a function makes ends with its component. On the server it gives the `style` an element starts with, and nothing moves.

Gestures and layout need no adapter: see [Gesture and layout in Svelte](https://freestyle-ani.vercel.app/en/docs/recipes/svelte).

## Documentation

Visit [ani](https://freestyle-ani.vercel.app/en/docs/svelte/use-ani) to read the documentation.
