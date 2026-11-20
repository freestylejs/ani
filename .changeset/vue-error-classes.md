---
"@freestylejs/ani-vue": patch
---

`useAniGroup` `ref(index)` follows the documented error rule, like core `bindAt`: a number that is not a valid index (`-1`, `1.5`, `NaN`, above the largest array index) now throws a `RangeError` (was `TypeError`); a value that is not a number still throws a `TypeError`. The code stays `ANI_INVALID_OPTIONS`.
