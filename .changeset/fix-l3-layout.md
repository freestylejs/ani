---
"@freestylejs/ani-layout": patch
---

- Keep presence state consistent after watchdog disposal, finalize refused hold retargets without stale frame or rider state, and release terminal hold indices atomically.
- Apply CSS overlap normalization only to painted corner geometry while retaining authored radius lengths for restoration.
