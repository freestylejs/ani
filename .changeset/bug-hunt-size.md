---
---

The final bug-validation fixes add guard code: timer leases with their creating `Timers` source and press/series generations in `@freestylejs/ani-gesture` Tap and LongPress, boundary validation in core, per-attachment ref ownership in Vue, presence attachment generations and React 19 ref cleanups in React, and used-radius normalization plus terminal refusal handling in layout. This changeset releases nothing; it carries the size approval for that code. The packages' own changesets describe the fixes.

size budget: gesture the Tap and LongPress timer leases (handle plus source) and press/series generation guards (L4-B2). Measured 11216 B gzip, 10099 B brotli; the budget was 11115 / 10032 with 7 B of gzip headroom before the fix. New budget at measured + 3 %.
size budget: react-gesture carries the gesture entry's growth. Measured 10696 B gzip, 9625 B brotli (budget was 10671 / 9615). New budget at measured + 3 %.
size budget: everything includes every fix of the bug validation across core, gesture, layout, react and vue. Measured 87726 B gzip, 76118 B brotli (budget was 87273 / 75873). New budget at measured + 3 %.
