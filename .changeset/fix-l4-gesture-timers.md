---
"@freestylejs/ani-gesture": patch
---

Tap and LongPress clear each timer through the `Timers` source that created it, and a timer callback from an earlier press or series is ignored. Updating `timers` during a press can no longer recognize or time out a later press.
