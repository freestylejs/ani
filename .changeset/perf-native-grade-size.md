---
"@freestylejs/ani-core": patch
---

Size budgets for the native-grade performance work, measured on the production bundles (gzip, base 74d7b49 → this change). The import-time cleanup of the same change (C-1.4) takes back 3.1 KB of the core growth; the module-scope constants of the spring and Bézier code are literals, so an adapter that never times a curve drops them (about −60 B gzip per adapter entry); what remains pays for exact, bounded settle times in the bundles that settle a spring (layout) and for the per-frame savings.

size budget: core-raf-minimal the rounded frame-clock write path (C-12: the value plan and the writer's lane path, +432 B). This bundle carries no spring code: the shared spring registry (C-3.4) had pulled the settle regimes into it through module scope (+3095 B), and pure module scope (C-1.4) drops them again (−3144 B). Measured 13026 B gzip, 11812 B brotli (base 12643 gzip); budget at measured + 3 %.
size budget: layout core's exact settle regimes (+2013 B), the frame-clock write path (+391 B), the curve memo, arithmetic format, inlined solve, settled-node prune and promote, the opt-in `will-change` row (+998 B together), the ranked settle queries with their tight per-regime bounds (+1922 B, which take a spring flush from three or four exact settles per node to about one) and the in-place solved records (+295 B). Measured 71352 B gzip, 62201 B brotli (base 65670 gzip); budget at measured + 3 %.
size budget: react-layout carries the layout entry's growth. Measured 64351 B gzip, 56266 B brotli (base 59579 gzip); budget at measured + 3 %.
size budget: gesture-pan the opt-in press promotion (`promote`, +300 B) and the handler-only update fast path (+112 B with pure module scope). Measured 9515 B gzip, 8573 B brotli (base 9093 gzip); budget at measured + 3 %.
size budget: gesture the press promotion (+301 B) and, for Pinch and Rotation, one event build and the handler-only update (+202 B). Measured 11726 B gzip, 10560 B brotli (base 11216 gzip); budget at measured + 3 %.
size budget: react-gesture carries the gesture entry's growth. Measured 11178 B gzip, 10069 B brotli (base 10696 gzip); budget at measured + 3 %.
size budget: everything core, layout and react/layout with all of the above. Measured 93701 B gzip, 81215 B brotli (base 87726 gzip); budget at measured + 3 %.
