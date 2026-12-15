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
node_modules/.bin/biome format --write bench/perf/curve.json   # after a run: the repository's JSON format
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
1.55, macOS 27.2 arm64, host load 50.1 → 54.4. These numbers are a desktop
proxy, not a device measurement.

### Chromium

| N | variant | tile | status | movers | reads | diagnostics | dev warning | frames | frame p95 (thread) | frame p95 (wall) | commit (thread) | commit (wall) |
|---:|---|---:|---|---:|---:|---|---|---:|---:|---:|---:|---:|
| 100 | default | 40 | animates | 100 | 500 | — |  | 151 | 0.33 ms | 0.27 ms | 2.02 ms | 1.98 ms |
| 240 | default | 40 | animates | 240 | 1 200 | — | `MOVER_HEADROOM` | 151 | 0.55 ms | 0.47 ms | 3.93 ms | 3.93 ms |
| 300 | default | 40 | animates | 300 | 1 500 | — | `MOVER_HEADROOM` | 151 | 0.68 ms | 0.62 ms | 5.17 ms | 5.22 ms |
| **301** | default | 40 | **capped** (whole flush snaps) | 301 | 1 204 | `mover-cap` (movers 301, maxNodes 300) | `MOVER_CAP` | 0 | — | — | 3.22 ms | 2.61 ms |
| 301 | raised | 40 | animates | 301 | 1 505 | — |  | 151 | 0.69 ms | 0.64 ms | 5.02 ms | 5.20 ms |
| 600 | default | 40 | capped | 600 | 2 400 | `mover-cap` |  | 0 | — | — | 4.89 ms | 4.22 ms |
| 600 | raised | 40 | animates | 600 | 3 000 | — |  | 151 | 2.15 ms | 2.10 ms | 9.31 ms | 9.36 ms |
| 1 000 | default | 40 | capped | 1 000 | 4 000 | `mover-cap` |  | 0 | — | — | 7.41 ms | 6.63 ms |
| 1 000 | raised | 40 | animates | 1 000 | 5 000 | — |  | 151 | 3.79 ms | 3.69 ms | 15.07 ms | 15.27 ms |
| 2 000 | default | 34 | capped | 2 000 | 8 000 (4N) | `mover-cap` | `MOVER_CAP` | 0 | — | — | 18.41 ms | 17.52 ms |
| 2 000 | raised | 34 | animates | 2 000 | 10 000 | — |  | 151 | 6.19 ms | 6.13 ms | 25.91 ms | 26.08 ms |
| **2 001** | default | 34 | **capped** (reads nothing) | 0 | 0 | `participant-cap` | `PARTICIPANT_CAP` | 0 | — | — | 3.55 ms | 1.82 ms |
| 2 001 | raised | 34 | animates | 2 001 | 10 005 | — |  | 151 | 6.05 ms | 5.99 ms | 27.68 ms | 28.04 ms |

### WebKit (wall clock only, advisory)

| N | variant | status | movers | reads | dev warning | frames | frame p95 (wall) | commit (wall) |
|---:|---|---|---:|---:|---|---:|---:|---:|
| 100 | default | animates | 100 | 600 |  | 151 | 1 ms | 5 ms |
| 240 | default | animates | 240 | 1 440 | `MOVER_HEADROOM` | 151 | 1 ms | 6 ms |
| 300 | default | animates | 300 | 1 800 | `MOVER_HEADROOM` | 151 | 1 ms | 8 ms |
| **301** | default | **capped** (whole flush snaps) | 301 | 1 204 | `MOVER_CAP` | 0 | — | 4 ms |
| 301 | raised | animates | 301 | 1 806 |  | 152 | 1 ms | 5 ms |
| 600 | raised | animates | 600 | 3 600 |  | 147 | 3 ms | 12 ms |
| 1 000 | raised | animates | 1 000 | 6 000 |  | 144 | 3 ms | 23 ms |
| 2 000 | default | capped | 2 000 | 8 000 | `MOVER_CAP` | 0 | — | 43 ms |
| 2 000 | raised | animates | 2 000 | 12 000 |  | 110 | 5 ms | 32 ms |
| **2 001** | default | **capped** (reads nothing) | 0 | 0 | `PARTICIPANT_CAP` | 0 | — | 3 ms |
| 2 001 | raised | animates | 2 001 | 12 006 |  | 110 | 6 ms | 33 ms |

WebKit reads two computed values per active pose (Typed OM, `snapsReferenceBox`),
so its animating rows read 6N, not 5N. At 2 000 movers it draws about 110 of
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
- **Reads, not frames, are the scale limit.** Frame cost stays a few
  milliseconds: 6.2 ms thread p95 at 2 000 movers. Commit cost grows with the
  4N layout reads and the browser's layout of N boxes: 26 ms at 2 000. The engine keeps no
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
**Frames fit up to N = 301, commits up to N = 600.** The default
`maxNodes` = 300 is inside both.

**Thread time varies between runs on this host.** The previous run, 25 minutes
earlier at load 28.7 → 51.6, measured the raised rows at about half these
frame costs: 1.04, 1.80 and 3.09 ms at 600, 1 000 and 2 000. The frame
envelope reached N = 1 000 in that run; the commit envelope (600) and the
rows at or below 301 matched. CPU thread time is not inflated by preemption,
but on this Apple Silicon host it still depends on which core type ran the
thread and on contention, so the curve is advisory evidence. The deciding
use of thread time is relative, in the A/B gate below, where both sides
share the same conditions.

`envelope.test.ts` fails in any of these cases:
- the default in `packages/layout/src/scope/constants.ts` leaves the envelope;
- `curve.json` was recorded against another default;
- `curve.json` is missing a row, or its cliff or cap rows lose their status or
  diagnostics;
- the recorded envelope is stale.

Mutants are in `.trace/ani_production_grade/p3b_scale_mutants.log`. This is a
budget on a desktop proxy, not a device claim. The default stays a budget
(decision O6) until device data exists; the device record
(`packages/layout/NATIVE_QUALITY.md`, DQ-1 to DQ-3) is BLOCK (decision O8).

## Tier-1 A/B gate (3.B)

```sh
# CI (.github/workflows/test.yml, job perf-ab): the merge base, checked out beside the head
node bench/perf/ab.ts --base "$(git merge-base origin/main HEAD)"   # exit 1 iff a Chromium scenario fails

node bench/perf/ab.ts --base <revision|dir> --engine chromium --scenario 'reverse-*' --processes 5
node --test bench/perf/decide.test.ts                          # the decision rule
node bench/perf/inject.ts --factor 1.3                         # the negative control's head (.trees/slow)
node bench/perf/inject.ts --factor 1 --out bench/perf/.trees/copy   # an unchanged copy (a merge-base stand-in)
```

**Sides.** A is the merge-base. B is the head. A revision given to `--base` is
checked out once, detached, at `bench/perf/.trees/<commit>` by
`tests/browser/base_tree.ts` (the one place that makes such a tree; the native
harness's `--base` uses it too) and reused while it holds that commit; a
directory is used as it is. The page module (`ab_page.ts`)
is the head's for both sides; it is bundled against each side's
`packages/*/src` with production defines through `bundleForBrowser`. That build
includes React, so the adapter is the code path an app ships.

**Shape.** Each scenario runs in each engine as follows:
1. One discarded warm-up process.
2. Five fresh browser processes per side, interleaved A, B, A, B, and so on.
3. In every process, the scenario runs until it has drawn at least 200 engine
   frames. Scenarios that commit also need at least 20 commits.
4. Each process runs a fixed calibration spin (4 M LCG steps, about 20 ms)
   before the scenario and again after it.

Every commit and every spin is its own `setTimeout` task, so the trace reads
its CPU thread time.

**Scenarios** (1280 × 800 viewport, `{ duration: 0.2, linear }`):
- **List operations:** `reverse`, `remove-first`, `insert` and `reorder`, each
  at visible N = 30, 100 and 300, on a CSS grid of tiles that are all
  participants. N stays steady between commits: after a remove the bench
  appends a new last tile, and after an insert it removes the last tile. Both
  happen outside any capture.
- **`held-10`:** ten tiles of a 100-tile grid are taken and moved every frame
  for 60 frames, then released with velocity.
- **`presence-100`:** React `AnimatePresence` mounts and unmounts 100
  `usePresence` children (opacity enter and exit).
- **`react-list-100`:** a React `LayoutGroup` list of 100 `useLayout` tiles,
  reversed by `setState` under `flushSync`.

**Statistic.** Two metrics are computed: frames, and commits wherever the
scenario commits.
1. Each process yields one number per metric: the median of its samples.
   Chromium samples are CPU thread time (`tdur`). WebKit samples are the mean
   wall time, because its clock ticks in 1 ms.
2. The ratio is the median of the five paired ratios B_i / A_i.
3. A seeded percentile bootstrap (10 000 resamples) gives its 95 % interval.

**Decision.** A scenario fails iff, for one of its metrics, the ratio is
greater than 1.15 **and** the lower bound is greater than 1.05.
- An attempt whose calibration spins have a coefficient of variation above
  10 % is advisory. It is retried up to three times; if every attempt stays
  advisory, the scenario is advisory and does not fail (G4).
- **Chromium decides.** WebKit is printed as `REPORTED` and never fails the job.

The rule is pure (`decide.ts`) and is pinned by `node --test` (`decide.test.ts`).
Each clause is proven by a mutant that the tests kill:
`.trace/ani_production_grade/p3b_ab_rule_mutants.log`.

**Proof and limits.** The logs are in `.trace/ani_production_grade/`.
- **Negative control** (`p3b_ab_inject_1p3_r3.log`): `inject.ts --factor 1.3`
  slows the core clock's frame tick and the layout scope's `capture()` and
  `flush()`. It fails the gate: all 15 scenarios failed, with frame ratios of
  1.22–1.31 and frame lower bounds of at least 1.147. An earlier run
  (`p3b_ab_inject_1p3_r2.log`) failed 13 of 15. The other two, `insert-100`
  and `held-10`, had lower bounds of 1.04 and 0.95 and failed when repeated.
  With five pairs, one noisy pair can widen the interval past 1.05, so a
  single scenario can miss a 1.3× slowdown. The job as a whole still fails.
- **Unchanged head** (`p3b_ab_unchanged_ci_r{3..7}.log`): five consecutive
  CI-shaped runs passed, with no failing and no advisory scenarios. In each
  run the base was a `git worktree add --detach` checkout of the head commit,
  as in the `perf-ab` job. Each run took 32–44 min, at host load 7–57. The
  largest Chromium lower bound was 1.004. The largest median was 1.206
  (`reverse-30` frames in r5), but its interval was [0.726, 1.363]: one noisy
  pair, far from the 1.05 bound. Earlier unchanged runs used a copied base and
  do not count (`p3b_ab_unchanged.log`, `p3b_ab_unchanged_r2.log`).
- **`presence-100` commits are not covered.** Its frames run on the core
  clock, and the injected slowdown shows there (frame ratio 1.26 in r3). Its
  commits run React and the presence hooks, never the clock tick or a scope
  capture/flush, so the injection leaves them at a ratio of about 1.0. A
  regression in that commit path is measured but has no negative control.
- **The copies carry the build files.** `inject.ts` copies the root and
  package `package.json` and `tsconfig.json` files along with the sources, so a
  `--factor 1` copy bundles byte for byte like a worktree checkout of the same
  commit (`p3b_inject_fix.log`). Without the tsconfigs, esbuild resolves
  core's `~/*` imports through `bench/perf/tsconfig.json` to this checkout's
  core. The bundle then holds two cores, and `ani()` runs on the un-slowed
  one. Without the package.json files, `sideEffects` is lost and unused
  modules stay in the bundle.
