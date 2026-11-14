# Layout performance bench: the scale envelope and the Tier-1 A/B gate

Two instruments for the layout engine, in real browsers. Pages are bundled from
`packages/*/src` with production defines through tests/browser
`bundleForBrowser`, the same source proxy as `qualification:*`.

- **Scale curve** (`scale.ts`, task 3.E): what N visible movers cost, where the
  `maxNodes` cliff and the `maxParticipants` cap fall, and what each one reports.
  The curve is published in `curve.json`. A deterministic test
  (`envelope.test.ts`) holds the default `maxNodes` to the throttled budget that
  the curve measured.
- **A/B gate** (`ab.ts`, task 3.B): merge-base and head, run interleaved, judged
  by a relative rule (see below).

Timing is never a hard gate on a loaded machine (decision G4).
- **Chromium:** the deciding number is the main thread's **CPU thread time**,
  read from a CDP trace (`tdur` of the commit task's `TimerFire` and of each
  engine frame's `FireAnimationFrame`). A preempted process does not inflate it.
- **WebKit:** it has no CDP, so it reports wall clock only. Its
  `performance.now()` ticks in 1 ms steps, and its rows are advisory.

## Requirements

Node 24 and the Playwright Chromium and WebKit used by tests/browser. No build
step, no server, no port.

## Scale curve (3.E)

```sh
node bench/perf/scale.ts                       # Chromium and WebKit, 3 fresh processes per row
node bench/perf/scale.ts --engine chromium --runs 1 --n 301
node --test bench/perf/envelope.test.ts        # the budget rule and the published curve
```

**Scene.** The viewport is 2560 × 1440 at DPR 1. N absolutely positioned tiles
(24–40 px) fill a square grid, so every tile is visible and none is culled. One
commit moves every tile one slot on, the last one to slot 0. That happens in
one task: `capture()`, then the app's style writes, then `flush()`. The tiles
then run a 2.5 s linear track on the real frame clock.

Each row runs three times, each in a fresh browser process, after a discarded
warm-up commit in a scope of its own. The tables show the median over the
three runs. The counts (status, movers, reads, diagnostics) must match in
every run, or the bench throws.

**Variants.**
- **default:** the layout defaults (`maxNodes` 300, `maxParticipants` 2 000).
  This row shows the cap status.
- **raised** (every N > 300): `maxNodes = N` and
  `maxParticipants = max(2 000, N)`. This row shows what the motion would cost
  past the budget.

**Columns.**
- **reads:** `stats` reads of the measured commit. Each is N rects and N
  offset pairs in the capture, the same in the flush, plus the computed styles
  of the active poses.
- **frame p95 / commit:** Chromium CPU thread time. The commit figure includes
  the app's own style writes and the browser's forced layout.
- **wall:** advisory (G4).
- **warnings:** the coded development warnings, from a development-build pass
  of the same row (N = 240, 300, 301, 2 000, 2 001).

Measured 2026-11-14: Chromium 140.0.7339.16 and WebKit 26.0 under Playwright
1.55, macOS 27.2 arm64, host load 28.7 → 51.6. These numbers are a desktop
proxy, not a device measurement.

### Chromium

| N | variant | tile | status | movers | reads | diagnostics | dev warning | frames | frame p95 (thread) | frame p95 (wall) | commit (thread) | commit (wall) |
|---:|---|---:|---|---:|---:|---|---|---:|---:|---:|---:|---:|
| 100 | default | 40 | animates | 100 | 500 | — | | 151 | 0.56 ms | 0.50 ms | 2.29 ms | 2.20 ms |
| 240 | default | 40 | animates | 240 | 1 200 | — | `MOVER_HEADROOM` | 151 | 0.55 ms | 0.50 ms | 5.32 ms | 5.50 ms |
| 300 | default | 40 | animates | 300 | 1 500 | — | `MOVER_HEADROOM` | 151 | 0.65 ms | 0.60 ms | 4.91 ms | 5.40 ms |
| **301** | default | 40 | **capped** (whole flush snaps) | 301 | 1 204 | `mover-cap` (movers 301, maxNodes 300) | `MOVER_CAP` | 0 | — | — | 3.26 ms | 2.50 ms |
| 301 | raised | 40 | animates | 301 | 1 505 | — | | 151 | 0.69 ms | 0.70 ms | 5.41 ms | 5.70 ms |
| 600 | default | 40 | capped | 600 | 2 400 | `mover-cap` | | 0 | — | — | 5.00 ms | 4.30 ms |
| 600 | raised | 40 | animates | 600 | 3 000 | — | | 151 | 1.04 ms | 1.00 ms | 9.19 ms | 9.30 ms |
| 1 000 | default | 40 | capped | 1 000 | 4 000 | `mover-cap` | | 0 | — | — | 6.50 ms | 5.40 ms |
| 1 000 | raised | 40 | animates | 1 000 | 5 000 | — | | 151 | 1.80 ms | 1.80 ms | 13.57 ms | 13.60 ms |
| 2 000 | default | 34 | capped | 2 000 | 8 000 (4N) | `mover-cap` | `MOVER_CAP` | 0 | — | — | 13.81 ms | 12.60 ms |
| 2 000 | raised | 34 | animates | 2 000 | 10 000 | — | | 151 | 3.09 ms | 3.00 ms | 25.77 ms | 26.20 ms |
| **2 001** | default | 34 | **capped** (reads nothing) | 0 | 0 | `participant-cap` | `PARTICIPANT_CAP` | 0 | — | — | 3.36 ms | 1.90 ms |
| 2 001 | raised | 34 | animates | 2 001 | 10 005 | — | | 152 | 2.72 ms | 2.70 ms | 25.11 ms | 26.50 ms |

### WebKit (wall clock only, advisory)

| N | variant | status | movers | reads | dev warning | frames | frame p95 (wall) | commit (wall) |
|---:|---|---|---:|---:|---|---:|---:|---:|
| 100 | default | animates | 100 | 600 | | 151 | 1 ms | 4 ms |
| 240 | default | animates | 240 | 1 440 | `MOVER_HEADROOM` | 152 | 1 ms | 5 ms |
| 300 | default | animates | 300 | 1 800 | `MOVER_HEADROOM` | 151 | 1 ms | 7 ms |
| **301** | default | **capped** | 301 | 1 204 | `MOVER_CAP` | 0 | — | 2 ms |
| 301 | raised | animates | 301 | 1 806 | | 151 | 1 ms | 6 ms |
| 600 | raised | animates | 600 | 3 600 | | 152 | 2 ms | 10 ms |
| 1 000 | raised | animates | 1 000 | 6 000 | | 150 | 2 ms | 26 ms |
| 2 000 | default | capped | 2 000 | 8 000 | `MOVER_CAP` | 0 | — | 26 ms |
| 2 000 | raised | animates | 2 000 | 12 000 | | 107 | 5 ms | 32 ms |
| **2 001** | default | **capped** (reads nothing) | 0 | 0 | `PARTICIPANT_CAP` | 0 | — | 2 ms |
| 2 001 | raised | animates | 2 001 | 12 006 | | 107 | 5 ms | 32 ms |

WebKit reads two computed values per active pose (Typed OM, `snapsReferenceBox`),
so its animating rows read 6N, not 5N. At 2 000 movers it draws about 107 of
the 151 frames on this host.

### What the curve says

- **The cliff is a budget, not a cost.** At 300 → 301 the whole flush snaps
  (status `'capped'`, one `mover-cap` diagnostic that carries movers and
  `maxNodes`, and `ANI_DEV_LAYOUT_MOVER_CAP` in development). The same 301
  tiles with a raised budget animate at the cost of 300. From 240 movers (80 %
  of the budget), every flush warns `ANI_DEV_LAYOUT_MOVER_HEADROOM` in
  development, and `stats.lastMovers` and diagnostics `metrics.movers` show
  the headroom in production.
- **The participant cap reads nothing.** At 2 000 participants a capped flush
  still reads 4N, the capture and the flush, exactly as tier0 `N2000` gates.
  At 2 001 the capture and the flush read nothing, and the flush snaps with
  `participant-cap`.
- **Reads, not frames, are the scale limit.** Frame cost grows slowly: 3 ms
  thread p95 at 2 000 movers. Commit cost grows with the 4N layout reads and
  the browser's layout of N boxes: 26 ms at 2 000. The engine keeps no
  geometry cache (NATIVE_QUALITY), so the lever is **scope partitioning**: one
  `LayoutGroup` per independent region. Each scope then reads, plans and caps
  only its own participants.

### Throttled budget (`envelope.ts`)

The model of a mid-tier phone is Chromium's 4× CPU slowdown (the CDP
throttling convention), applied to the measured desktop thread time:

- **Steady frame:** 8 ms, half a 60 Hz frame. 8 ms / 4 = 2 ms, the §11.5
  steady-frame gate.
- **Commit:** 50 ms, half the 100 ms input-response budget.

The envelope is the largest N up to which every animating Chromium row fits.
**Frames fit up to N = 1 000, commits up to N = 600.** The default
`maxNodes` = 300 is inside both, at about half the commit envelope.

`envelope.test.ts` fails in any of these cases:
- the default in `packages/layout/src/scope.ts` leaves the envelope;
- `curve.json` was recorded against another default;
- `curve.json` is missing a row, or its cliff or cap rows lose their status or
  diagnostics;
- the recorded envelope is stale.

Mutants are in `.trace/ani_production_grade/p3b_scale_mutants.log`. This is a
budget on a desktop proxy, not a device claim. The default stays a budget
(decision O6) until throttled-device data exists (P4).
