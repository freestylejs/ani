---
"@freestylejs/ani-layout": patch
---

Numeric option errors follow the documented rule (a wrong type is a `TypeError`, a number out of range a `RangeError`, code `ANI_INVALID_OPTIONS`). A value that is not a number (a numeric string such as `'1'` included) for `motion.duration` / `delay` / `bounce`, `layoutAnchor.x` / `y`, `reducedMotion.maxDuration`, `threshold`, `maxNodes`, `maxParticipants`, `retain`, or a drive `move` / `release` vector now throws a `TypeError` (was `RangeError`). An out-of-range `reducedMotion.maxDuration` number (`0`, `-1`, `NaN`, `Infinity`) now throws a `RangeError` (was `TypeError`).
