# `@freestylejs/ani-vue`

Ani for Vue: values and lists. What moves is written to the DOM by the engine; the component does not render while it moves.

## Install

```sh
npm install @freestylejs/ani-core @freestylejs/ani-vue
```

`vue` `>=3.0.0` is a peer dependency. `@freestylejs/ani-core` is a peer dependency too: install it beside the adapter, as above, so one copy of its clock and warning channel serves the page. `ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one version number; `@freestylejs/ani-gesture` is versioned alone.

## Quick start

```vue
<script setup lang="ts">
import { ani } from '@freestylejs/ani-core/next'
import { useAni } from '@freestylejs/ani-vue/next'
import { ref } from 'vue'

const closed = { opacity: 0.4, translateY: 24 }
const open = { opacity: 1, translateY: 0 }

const isOpen = ref(false)
// asked again whenever what it reads changes
const card = useAni(closed, {
    to: () => (isOpen.value ? open : closed),
    transition: ani.spring({ duration: 0.4, bounce: 0.2 }),
})
</script>

<template>
    <button :ref="card.ref" :style="card.style" @click="isOpen = !isOpen">
        Card
    </button>
</template>
```

| Composable | What it is |
| :--- | :--- |
| `useAni(initial, options?)` | A value of the component, shown on its elements. |
| `useAniList(initial, options?)` | A list, with an item for each element. |
| `useAniValue(value, select?)` | What a value says now, as a computed ref. |
| `useAniEngine(create)` | Owns anything with a `dispose()`. |

What a composable makes ends with its component or `effectScope`. On the server it gives the `style` an element starts with, and nothing moves.

Gestures and layout need no adapter: see [Gesture and layout in Vue](https://freestyle-ani.vercel.app/en/docs/recipes/vue).

## Documentation

Visit [ani](https://freestyle-ani.vercel.app/en/docs/vue/use-ani) to read the documentation.
