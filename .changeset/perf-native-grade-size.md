---
"@freestylejs/ani-core": patch
---

Size budgets for the native-grade performance work, measured on the production bundles (gzip, base 74d7b49 → this change). The import-time cleanup of the same change (C-1.4) takes back 3.1 KB of the core growth; what remains pays for exact, bounded settle times in the bundles that settle a spring (layout) and for the per-frame savings.

size budget: core-raf-minimal the rounded frame-clock write path (C-12: the value plan and the writer's lane path, +432 B). This bundle carries no spring code: the shared spring registry (C-3.4) had pulled the settle regimes into it through module scope (+3095 B), and pure module scope (C-1.4) drops them again (−3144 B). Measured 13026 B gzip, 11812 B brotli (base 12643 gzip); budget at measured + 3 %.
size budget: layout core's exact settle regimes (+2013 B), the frame-clock write path (+391 B), the curve memo, arithmetic format, inlined solve, settled-node prune and settle-query bound (+998 B together with promote, the opt-in `will-change` row). Measured 69030 B gzip, 60276 B brotli (base 65670 gzip); budget at measured + 3 %.
size budget: react-layout carries the layout entry's growth. Measured 62276 B gzip, 54521 B brotli (base 59579 gzip); budget at measured + 3 %.
size budget: gesture-pan the opt-in press promotion (`promote`, +300 B) and the handler-only update fast path (+112 B with pure module scope). Measured 9505 B gzip, 8567 B brotli (base 9093 gzip); budget at measured + 3 %.
size budget: gesture the press promotion (+301 B) and, for Pinch and Rotation, one event build and the handler-only update (+202 B). Measured 11719 B gzip, 10553 B brotli (base 11216 gzip); budget at measured + 3 %.
size budget: react-gesture carries the gesture entry's growth. Measured 11171 B gzip, 10056 B brotli (base 10696 gzip); budget at measured + 3 %.
size budget: everything core, layout and react/layout with all of the above. Measured 91422 B gzip, 79399 B brotli (base 87726 gzip); budget at measured + 3 %.
