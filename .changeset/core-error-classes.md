---
"@freestylejs/ani-core": patch
---

Error classes now follow the documented rule everywhere in core: a wrong-typed numeric argument throws a `TypeError`, a number out of range (including `NaN` and a disallowed `Infinity`) a `RangeError`. Coercible strings are no longer accepted where a number is expected (`timing.bezier` `'0.5'`, `timing.spring` / `dynamicSpring` `m: '1'`, `loop(child, '2')`, `stagger` `offset: '0.1'`, clock `timeScale: '1'` now throw a `TypeError`), and several non-finite numbers that threw a `TypeError` (`from`, `velocity`, `follow` values, a `bindAt` index such as `-1` or `1.5`, `clock.startDelta`) now throw a `RangeError`. Bad `play()` `keyframes` / `durations` overrides are rejected before anything changes and carry `ANI_INVALID_CONFIG` (was `ANI_INVALID_NODE`); a length mismatch is a `RangeError` (was a plain `Error`).
