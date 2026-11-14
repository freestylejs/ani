# 3.A Tier-0 deterministic gates (director; moved from H-high's queue) — report

Branch `feat/ani-pg-p3e`. Module `tests/browser/cases/tier0.ts`, production build only (`productionOnly`, a new
runner marker: a development run skips the cases because its §7.5 checks read outside the counts), Chromium and
WebKit on every PR (`.github/workflows/test.yml`, browser job, two steps after the qualification proxies).

## Instrument
`DomWork` patches the DOM read and write entry points, as the bench's G9.floor audit does, and books every call to
the open phase (capture / flush / frame k). The test's own DOM mutation runs with no phase open.
- **Reads:** `getBoundingClientRect`, `offsetWidth`/`offsetHeight`, `getComputedStyle`/`computedStyleMap`, and
  every other layout read (`offsetLeft`/`offsetTop`/`offsetParent`, `scroll*`, `client*`, `getClientRects`).
- **Writes:** `setProperty`/`removeProperty`, with the serialized value compared before and after, so a write that
  changes nothing is visible.

The floor is the bench's own `auditFloor` (`bench/layout/gates.ts`), so the required counts have one source. WebKit's
Typed OM read follows `snapsReferenceBox` (`packages/layout/src/feature.ts`).

## Rows (production, measured 2026-11-14)
| Row | Chromium | WebKit |
|---|---|---|
| N30 | capture 30 rects / 30 offset pairs; flush 30 / 30, 30 computed, 60 pose declarations (30 poses); 24 steady frames 0 reads, 570 writes all changing | same, 60 computed (Typed OM) |
| N300 | capture 300 / 300; flush 300 / 300, 300 computed, 600 declarations; steady frames 0 reads, 5 700 writes all changing | same, 600 computed |
| N2000 (> `maxNodes`, snaps) | capture 2 000 / 2 000; flush 2 000 / 2 000; 0 computed, 0 writes; frames 0 writes (exactly 4N reads, 3.E) | same |
| REACT_COMMIT | 30 items reordered: 2 layouts, 2 style recalculations (the flush's forced one + the paint frame), budget 2 each; deterministic over 3 runs | skipped (CDP) |
| ALLOC_300 | commit 1 560 KiB (budget 1 765), frame 287.8 KiB (budget 316): 3.F's ratchet | skipped (CDP) |

`stats.rects`, `offsets`, `styles` and `reads` equal the DOM counts in every commit row (the engine counts every
production read, ARCHITECTURE §11).

## Mutation proof (`p3a_mutants.log`, scope.ts restored by shasum after each)
| Mutant | Killed by |
|---|---|
| M-A1 capture reads one extra rect | N30, N300, N2000 (capture rects N+1) |
| M-A2 flush reads one extra layout size | N30, N300, N2000 |
| M-A3 flush reads one extra computed style | N30, N300, N2000 |
| M-A4 a steady frame reads a rect | N30, N300 (steady frame 0) |
| M-A5 every write applied twice | N30, N300 |
| M-A6 stats under-count the capture rects | N30, N300, N2000 (stats against the DOM) |
| M-A7 layout thrash after the writes (outside the DOM instrument) | REACT_COMMIT (3 layouts, 3 recalcs) |
| M-A8 128 KiB garbage per frame | ALLOC_300 (frame 417 KiB) |
| M-A9 256 KiB garbage per flush | ALLOC_300 (commit 1 870 KiB) |

In round 1 two mutants did not regress the measured quantity (logged): a forced style update after transform-only
writes only moves the paint frame's own work, and 128 KiB of small integers sits under the commit budget's 10 %
margin, the gate's stated resolution. Both were re-expressed and are killed.

## Other acceptance points
- The dt-invariance oracle rows stay in jsdom (`time_origin.test.ts`, default vitest tier); there is no copy.
- The tests README "Evidence tiers" section lists Tier 0. ARCHITECTURE §11 (the read-count rule) cites the gates.
- 3.A-FF (the nightly Firefox S2 job) stays with H-high.
- Shared scene: `MoverGrid` (`cases/layout_kit.ts`) serves `tier0` and `layout_alloc`. 3.F's ALLOC_300 moved into
  `tier0` as the gate; `layout_alloc` keeps the advisory real-clock ALLOC_RAF.
