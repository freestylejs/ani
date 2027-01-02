---
"@freestylejs/ani-react": patch
---

- An exit that ends while a transition is pending lets go of its own child only. `AnimatePresence` showed the children of the transition, which React still held back, and with them a `Suspense` fallback over the page.
- Two lists inside one `AnimatePresence` may use the same keys, as in React. Only the children of the last one were shown.
- A child without a key goes by its place, where what is not rendered (`{open && <Sheet />}`) counts too. The ones after it lost their state and their exit when it left.
