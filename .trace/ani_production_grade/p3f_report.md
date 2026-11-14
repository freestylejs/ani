# 3.F Allocation: measure, then fix (director) — report

Branch `feat/ani-pg-p3e` (base c5a44ab, after 3.E's 2b8562b). Chromium (Playwright build 1248), this machine,
load-heavy (G4: every timing below is advisory; bytes and counts are not).

## Instruments (new, `tests/browser/memory_probe.ts`, exposed by `run.ts`, typed in `cases/assert.ts` `host`)
| Host call | CDP | Notes |
|---|---|---|
| `host.allocationStart/Stop` | `HeapProfiler.startSampling` (256 B, objects collected by minor **and** major GC included) | scaled, unbiased byte estimate + top allocating sites |
| `host.gcTraceStart/Stop` | `Tracing` category `v8` → `MinorGC`/`MajorGC` X events | `devtools.timeline` was dropped: its overhead inflated ms/scavenge (0.355 → 0.204 ms, same scene) |
| `host.domCounters` | `Memory.getDOMCounters` after two GCs | |
| `host.retained(match)` | heap snapshot, `detachedness = 2` native nodes, shortest strong retaining path grouped by holder | **not** `DOM.getDetachedDomNodes`: the DevTools DOM agent pins every node it reports (path `C++ Persistent roots → InternalNode…`), so a second read counts the first read's nodes as retained (measured: the count only ever grew) |

## Measurements (Chromium-only rows: ALLOC_300 is now the Tier-0 gate `tier0:ALLOC_300` (3.A); ALLOC_RAF stays in `layout_alloc`; retention rows are module `layout_soak`)
**ALLOC_300** — 300 movers, linear 2.2 s, manual clock (load-independent bytes), JIT-warm, `maxNodes` 400 (no headroom warning), `lastMovers` asserted 300:

| Build | Commit (capture + flush) | Per moving frame | Scavenges / frame |
|---|---|---|---|
| production | 1 583–1 604 KiB (≈ 5.4 KB/mover) | **286.6–287.4 KiB** (≈ 980 B/mover) | 0.167 |
| development | 2 845–2 927 KiB | 320.4–327.8 KiB | 0.19–0.20 |

Top per-frame allocation sites (production, bytes over 120 frames): `queuePose` 7.66 MiB (≈ 64 KiB/frame: pose
strings), `invert` 5.0 MiB, iterator `next` 4.8 MiB, `mapBox` 3.3 MiB, `onto` 3.0 MiB, `ownBox` 2.1 MiB.
ms/scavenge in this row (0.38–0.62 ms) runs under the sampling profiler and is not representative.

**ALLOC_RAF** — the same reorder on the real frame clock for 2 s (warm-up in its own short scope), GC trace only:

| Build | Frames | Scavenges | Per second | Per frame | ms each | Major |
|---|---|---|---|---|---|---|
| production | 122 / 2 011 ms | 19 | 9.45 | **0.156** | **0.187** | 0 |
| development | 121 / 2 011 ms | 35 | 17.40 | 0.289 | 0.204 | 1 (5.6 ms) |

**Fix trigger (p3_plan 3.F): scavenge > 0.3 ms or > 1 scavenge per frame at 300 movers — not met** (0.187 ms,
0.156/frame in production; 0.204 ms, 0.289/frame in development). Per the plan, the throughput fixes
(`queuePose` compare-before-format, scratch hoists, solve pooling, `descendantsOf` index) are **not** done; their
measured sizes above are the evidence for a later perf task.

**Ratchet input for 3.A (Tier-0, production):** 287 KiB per moving frame and 1.6 MiB per commit at 300 movers.
Run-to-run spread: production frame 0.3 %, commit 1.3 %; development frame 2 %, commit 3 %. Recommended
budget: measured + 10 % (sampling and V8-version noise), ratchet-only, in the production build.

## Retention: hypothesis confirmed, fixed failing-first
The heap snapshot names the holders (before the fix, production, the engine soak):

| Point | Detached participant elements | Holder |
|---|---|---|
| live, after 2 000 cycles | 20 | `lastSupport.list[i].element` (10), `captureScratch[slot].rectsMap` (10) |
| after the last participant leaves (capture, remove all, flush) | 40 | `lastSupport.list` (30), `captureScratch.rectsMap` (10) |
| after `dispose()`, group still referenced | 40 | the same (dispose released neither) |
| group unreachable | 0 | — |

`lastTree` was not a holder at any measured point (every flush rebuilds it). A third holder appeared once those
two were released: the frame layer memo `epochs` (one element after the last departure).

**Fix** (`packages/layout/src/scope.ts`, ARCHITECTURE §9.5 Retention, new):
- `releaseDeparted(p)` on `remove` and document mismatch: drops a support pass that holds `p` (it can never verify
  again: `supportMatches` compares participants element-wise and the registry no longer yields `p`, so the
  outcome is unchanged; the support carries its pass `index` for an O(1) membership test), marks the scratch, drops
  a dead layer memo, and releases everything when the registry empties outside a transaction.
- `flush()`'s `finally`: after the consuming flush, `forgetDeparted()` deletes participants with `removed` set from
  both capture-scratch slots (in place, no allocation; scratch reuse kept); an empty registry releases all.
  The open capture still keeps departed participants for the flush that consumes them (`fresh.scrolling`, §5.8).
- `dispose()`: `releaseScratch()` (both scratch slots, `lastTree`, `lastSupport`, the layer memo, `lastParent`).

**Gate** module `layout_soak` (Chromium):
- `ENGINE`: 1 000 warm + 2 × 1 000 measured cycles on one group (10 mounts, 10 unmounts, 1 move each), then a
  departure at rest, the last departure, and a populated mid-run `dispose()` whose elements the app then removes.
- `REACT`: 300 warm + 2 × 300 StrictMode commits through the adapter (5 unmounts, 5 mounts, one item moved to the
  end), then the last item leaving (group mounted) and the root unmounting.
- Both: zero detached participant elements at every point (heap snapshot, by id); DOM node and listener counts
  equal across the churn; heap ≤ 5 % past its earlier peak (a leak grows every segment). Whole-page node counts at
  the end points are reported, not gated: react-dom's module-level feature-detection `<div>` (found by its
  retaining path) adds or drops a single node independently of ani.
Heap trend (production, 1 000-cycle segments): 2 365 → 2 758 (warm-up) → 2 793 → 2 765 → 2 765 → 2 781 → 2 785 →
2 817 KiB: a plateau.

**Failing-first and mutants** (`p3f_retention.log`): unfixed (2b8562b) fails both rows — ENGINE "20 departed
participant elements still alive after 3000 cycles; held by lastSupport.list … captureScratch.rectsMap", REACT
10 after its commits (the adapter path leaked too); fixed passes. Six mutants, each killed at the point it guards
(ENGINE; REACT also kills M-R1, M-R2, M-R5, M-R6): M-R1 support kept (10 after the cycles), M-R2 no forget at flush end
(20), M-R3 dispose releases nothing (30 after dispose), M-R4 stale layer memo kept (1 after a departure at rest),
M-R5 empty scope keeps its scratch (29 after the last left), M-R6 release keeps the layer memo (1 after dispose).

## Verification
- layout + react jsdom: 653/653.
- full browser suites on p3e with the final engine (scope.ts 67f0a35): Chromium 285/285, WebKit 280 passed + 5 CDP
  skips (exit 0 both); the soak rows were then split into `layout_soak` and the REACT row added (tests only):
  `layout_soak:*` and `layout_alloc:*` pass in development and production (Chromium), skip in WebKit.
- biome (error level) clean on the changed files; `tsc -p packages/layout` clean.
- changeset `layout-retention.md` (ani-layout patch).

## Residual
- Retention while live is bounded by one flush: a participant removed with no later flush stays in the capture
  scratch until the next flush or until the scope empties (§9.5 states it).
- WebKit has no CDP: the allocation and soak rows are Chromium-only; the fix itself is engine-independent JS.
