---
"@freestylejs/ani-core": major
"@freestylejs/ani-layout": major
"@freestylejs/ani-react": major
"@freestylejs/ani-solid": major
"@freestylejs/ani-gesture": major
---

The public surface is frozen before release: each thing is reached one way.

- **Breaking: `AnimationClockInterface` of 1.x is `ClockLike`**, what the `clock` option takes. `Clock` is a whole clock of Ani.
- **Breaking: `TapOptions` has no `onBegin`, `onChange`, `onEnd` or `onCancel`.** A tap is discrete and never called them: it has `onPress`, `onRecognize` and `onFail`. The `TapOptions` of the React and Solid gesture hooks are the same.
- Names that came in before release and are gone again, each with the one way that stays: `ani.clock` (`defaultClock`); `isAniError` (`error instanceof AniError`, from any copy of Ani); `list.get(index, key)` (`list.at(index).get(key)`, or `readInto` for many); `JUMP` of `/engine` (`{ kind: 'jump' }`); the codec `color` of `/values` (`colorIn(space)`), and `length`, now `lengthIn(unit)`.
- `Transition.endsAt` takes a `Tolerance`, and what `ani.keyframes` gives is named `Keyframes`: the same shapes under one name.
