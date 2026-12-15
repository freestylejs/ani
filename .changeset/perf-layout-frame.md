---
"@freestylejs/ani-layout": patch
---

Layout's frame path does about half the JavaScript per frame, with the same output. Timing curves are evaluated once per frame for all four channels of a node, the six-decimal style values are formatted by arithmetic instead of `toFixed` (string-identical on every value), the plain solve path writes its records in place, and a frame allocates no per-frame sets, arrays or flag lists. Nodes that settled leave the frame in one batch on the frame they settle in, so a list with most of its items at rest costs only the moving ones. A spring flush asks for fewer settle times: a query whose closed-form decay bound cannot be later than the running latest is skipped, and the planned settle time is unchanged to the bit. Measured in Node on the production bundle: 300 timing nodes 353 → 184 µs per frame, 2000 timing nodes 2199 → 1235 µs, 300 spring nodes 291 → 226 µs, 1800 settled plus 200 moving nodes 760 → 152 µs.
