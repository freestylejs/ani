---
"@freestylejs/ani-layout": minor
"@freestylejs/ani-core": minor
---

The `maxNodes` cliff is observable before it is reached. `group.stats.lastMovers` reports the visible movers the last flush counted against `maxNodes` (held elements and their riders included), and every diagnostic's `metrics` carries `movers` (this flush's count, 0 outside a flush) and `maxNodes`. A flush that moves at least 80 % of `maxNodes` still animates, and development builds warn `ANI_DEV_LAYOUT_MOVER_HEADROOM` once per group; past `maxNodes` the whole change jumps as before (`'capped'`, `mover-cap`). Core's `AniDevWarningCode` gains the new code.
