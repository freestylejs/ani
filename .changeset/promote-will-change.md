---
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
"@freestylejs/ani-gesture": minor
---

Opt-in compositor promotion, owned by the package that moves the element (core never writes `will-change`).

- `@freestylejs/ani-layout`: the participant option `promote` (default `false`) writes `will-change: translate, scale` with a node's first moving frame and removes it when the node rests, at a hold that ends without landing, on removal, abort and `dispose()`, and at the next frame after `promote` is turned off. A held node keeps it. An inline `will-change` the element already has is never written over, and a value someone else writes during the run is theirs to remove. The `'waapi'` engine ignores the option: the browser promotes its animations.
- `@freestylejs/ani-react`: `useLayout` forwards `promote`; a change of it alone does not restart a running animation.
- `@freestylejs/ani-gesture`: the recognizer option `promote` names a `will-change` value (for example `'transform'`) set at the `pointerdown` that starts a press, before `onPress`, and removed at the press's end, cancel or failure, at a detach, and when the option is removed. Recognizers pressing one element share one write; it is never written over an inline `will-change` and is removed only while it is still the value written.
