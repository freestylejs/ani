---
"@freestylejs/ani-core": patch
---

Size budgets for the engine efficiency work, approved by the maintainer. The growth pays for the per-element memory and per-frame savings at byte parity with c403e7a: the writer's exact-size record and its in-place value path, the lazily created binding list, compiled plans with shared tables, and the clock's quiet-tick skip.

size budget: core-raf-minimal the class writer with its exact-size record and in-place value path (+1.5 KB minified), the binding list created on first bind (+1.0 KB minified), and the timeline, plan runtime and clock changes (+1.6 KB minified together). Measured 14632 B gzip, 13341 B brotli (base 13026 gzip); budget at measured + 3 %.
size budget: everything carries core's growth. Measured 101820 B gzip, 88273 B brotli (base 97392 gzip); budget at measured + 3 %.
