---
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
---

Opt-in compositor promotion, owned by the package that moves the element (core never writes `will-change`). Gesture's press promotion ships in `@freestylejs/ani-gesture` 1.0.0 (see its release note).

- `@freestylejs/ani-layout`: the participant option `promote` (default `false`) writes `will-change: translate, scale` with a node's first moving frame and removes it when the node rests, at a hold that ends without landing, on removal, abort and `dispose()`, and at the next frame after `promote` is turned off. A held node keeps it. An inline `will-change` the element already has is never written over, and a value someone else writes during the run is theirs to remove. The `'waapi'` engine ignores the option: the browser promotes its animations.
- `@freestylejs/ani-react`: `useLayout` forwards `promote`; a change of it alone does not restart a running animation.
