---
"@freestylejs/ani-core": major
"@freestylejs/ani-layout": major
"@freestylejs/ani-gesture": major
---

The public surface is frozen: each thing is reached one way.

- **Breaking: `ani.clock` is gone.** The page's clock is `defaultClock`, beside `createClock`, `Clock` and `resetDefaultClock`.
- **Breaking: `isAniError` is gone.** `error instanceof AniError` is the check, from any copy of Ani, and narrows a value of any type.
- **Breaking: `list.get(index, key)` is gone.** One number of one item is `list.at(index).get(key)`; many are `readInto`.
- **Breaking: `JUMP` is no longer exported from `/engine`.** A jump is `{ kind: 'jump' }`.
- **Breaking: the codec `color` of `/values` is gone, and `length` is `lengthIn`.** `colorIn(space)` and `lengthIn(unit)` are the codecs; `ani.color` and `ani.length` stay the values that read text.
- **Breaking: `AnimationClockInterface` is `ClockLike`**, what a value needs of a clock.
- **Breaking: `TapOptions` has no `onBegin`, `onChange`, `onEnd` or `onCancel`.** A tap is discrete and never called them.
- `Transition.endsAt` takes a `Tolerance`, and what `ani.keyframes` gives is named `Keyframes`: the same shapes under one name.
