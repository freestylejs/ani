---
"@freestylejs/ani-core": patch
---

What a spring does past its goal is drawn as CSS can draw it:

- A number CSS does not take where it is written (a width, a `blur()` or a shadow's blur below 0, an opacity past 0 or 1) is drawn as the nearest it does, by every engine and in `ani.keyframes`. The frame engine wrote it as it was, the browser refused it, and the element stood still at the last one it had taken.
- That is asked of the number and the text around it, and no more of the name of the style alone: `` opacity: ani.css`${'p'}%` `` is no longer held below 1, nor `calc(100px - ${'x'}px)` above 0.
- An integer with text around it (`` order: ani.css`-${'p'}` ``) is written as one. The browser refused it on the way.
- `columns` is a count, written as an integer, unless a unit comes after the number. `webkitLineClamp` is given to the browser under the name its keyframes know.
- An integer (`zIndex`) the browser's engine draws is the one it is at or the next. It could be several off while it swung.
- A hue, a gradient and a `line-height` are sampled: the browser mixes them otherwise than their numbers go.
- A definition whose keys are other ones, and as many, is a change. It was taken for the same where one was `undefined`.
- A color on its way to or from `transparent`, or to one of another opacity, is mixed as CSS mixes colors, each number times its opacity. It went by way of a gray, out of a black nobody sees.
