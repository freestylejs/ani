---
"@freestylejs/ani-core": patch
---

- Validate structural Spring callbacks, finite Bezier y coordinates, and supplied `createClock` callback types at their public boundaries.
- Reject non-finite length/template parse results and decoded codec members, keep number formatting safe for very large finite values, and decode record keys as own data properties.
