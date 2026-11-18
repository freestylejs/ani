---
"@freestylejs/ani-layout": patch
---

A removed `layoutId` lead's retained box now lives `retain` seconds of the group's clock (as every other time in the layout engine), not of wall time. On the default clock nothing changes; on an injected or manual clock a retained handoff no longer depends on how long the page took between the removal and the next mount.
