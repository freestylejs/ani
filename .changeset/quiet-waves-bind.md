---
"@freestylejs/ani-vue": patch
---

`useAniGroup` refs now own their individual attachments, so keyed removals and reorders release only the element still owned by that callback.
