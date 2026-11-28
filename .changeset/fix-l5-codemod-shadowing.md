---
"@freestylejs/ani-codemod": patch
---

Namespace rewrites (`a.timeline`, `a.sequence(...)` and qualified type names) apply only to references bound to the ANI import; a parameter or local binding with the same name is left unchanged.
