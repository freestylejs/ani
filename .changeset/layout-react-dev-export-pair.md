---
"@freestylejs/ani-core": minor
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
---

- `@freestylejs/ani-layout` and `@freestylejs/ani-react` now ship a development and a production build, exactly like `@freestylejs/ani-core`: the `development` export condition resolves to `dist/dev`, every other condition to the production build, which folds `__ANI_DEV__` to `false` and carries none of the development text (warning prose, validation messages, support-check causes). Development messages are byte-identical. A production-conditions consumer needs no change; a bundler that sets the `development` condition (Vite, webpack, Next in dev) now loads `dist/dev` for these two packages as it already did for core.
- The production builds of all three packages fold their dead development branches in the shipped file itself (core gains the same `minifySyntax` step), so `dist/*.js` no longer contains `if (false) { ... }` blocks with message text.
- Production bundle size, esbuild minified with the production condition (gzip / brotli, bytes), before then after: ani-layout 65,570 / 57,498 then 59,514 / 52,496; ani-react/layout 59,565 / 52,091 then 53,332 / 47,007; core `ani` + `rafTimeline` 12,407 / 11,249 then 12,400 / 11,268 (unchanged within noise: core already folded its text); `@freestylejs/ani-react` hooks 1,571 / 1,435 then 1,562 / 1,428; core, layout and react/layout together 83,332 / 72,584 then 76,778 / 67,327.
