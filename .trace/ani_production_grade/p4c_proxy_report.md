# Production proxy report (4.C)

Generated 2026-11-14T03:42:39.489Z.

Command: `node tests/browser/qualification_report.ts --browsers chromium,webkit --rates native,120`

**Tier: production proxy.** Wall-clock numbers from the production build of the packed artifact (the installed tarballs, not `src`), in headless desktop Chromium and WebKit. They are advisory (G4) and are never a gate. They are not input-to-photon latency and not display presentation, and desktop Playwright WebKit is not Safari on an iPhone. Device qualification is BLOCK: see `packages/layout/NATIVE_QUALITY.md`, "Device qualification".

**How to read the metrics.** Input is scripted (`HTMLElement.click()`, Playwright's real mouse for drags). Event timestamps are the event's own `timeStamp` where the browser reports it in `performance.now()` time (Chromium) and the time the listener ran otherwise (WebKit, whose native event timestamps use another timebase; its timers are also 1 ms coarse), named per case as `input_timestamp`. `release_to_first_moving_frame_ms` is the first rAF frame whose box differs from the held box: an upper bound, at most one frame late; `release_to_first_dom_write_ms` beside it is the first write of any kind and is not motion. The authoritative source of the release metric is the layout-drive bed (`drag-reorder`: `take`, `move`, `release`); `swipe-actions` is a core `follow` row, labelled as such.

**Simulated refresh.** Runs labelled "simulated N Hz" replace `requestAnimationFrame` by a timer-driven pseudo-vsync (the runner's `--frame-rate`): they show cadence arithmetic and script cost at that rate, not what any 120 Hz screen or Safari delivers.

## chromium 140.0.7339.16, native browser rAF

revision `c780bcf8e3d13cd69def535a`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-qDQdSv; mode production; darwin arm64; load1 20.38818359375

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 1.60 | 2.00 | 3.70 |
| ios-app-folder | frame_interval_ms | 390 | 16.70 | 16.70 | 16.80 |
| card | event_to_first_dom_write_ms | 30 | 1.10 | 1.90 | 4.70 |
| card | frame_interval_ms | 390 | 16.70 | 16.70 | 16.80 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 11.70 | 16.00 | 16.80 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 0.50 | 0.80 | 1.80 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 13.60 | 14.00 | 14.10 |
| drag-reorder | frame_interval_ms | 390 | 16.70 | 16.70 | 16.80 |
| folder | event_to_first_dom_write_ms | 30 | 1.30 | 1.80 | 5.60 |
| folder | frame_interval_ms | 390 | 16.70 | 16.70 | 16.80 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 13.60 | 15.60 | 16.20 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 0.50 | 0.70 | 0.90 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 13.80 | 15.40 | 15.60 |
| swipe-actions | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| switch | event_to_first_dom_write_ms | 30 | 0.40 | 0.70 | 1.80 |
| switch | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| switch | frame_interval_ms | 90 | 16.70 | 16.80 | 16.80 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 2.00 | 33.40 | yes |
| card | 1.90 | 33.40 | yes |
| drag-reorder | 16.00 | 33.40 | yes |
| folder | 1.80 | 33.40 | yes |
| swipe-actions | 15.60 | 33.40 | yes |
| switch | 0.70 | 33.40 | yes |

8 passed, 0 failed, 0 known failures, 0 skipped (196.3 s)

## chromium 140.0.7339.16, **simulated 120 Hz**

revision `c780bcf8e3d13cd69def535a`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-qDQdSv; mode production; darwin arm64; load1 16.296875

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 1.60 | 1.80 | 2.90 |
| ios-app-folder | frame_interval_ms | 390 | 8.30 | 9.60 | 10.70 |
| card | event_to_first_dom_write_ms | 30 | 1.10 | 2.10 | 4.60 |
| card | frame_interval_ms | 390 | 7.70 | 10.20 | 10.80 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 10.80 | 13.30 | 15.30 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 0.50 | 0.80 | 1.60 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 15.80 | 16.80 | 17.40 |
| drag-reorder | frame_interval_ms | 390 | 7.90 | 9.70 | 11.10 |
| folder | event_to_first_dom_write_ms | 30 | 1.20 | 4.60 | 5.60 |
| folder | frame_interval_ms | 390 | 8.30 | 9.40 | 10.50 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 12.60 | 16.50 | 17.70 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 0.60 | 0.80 | 0.90 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 7.80 | 10.10 | 13.10 |
| swipe-actions | frame_interval_ms | 390 | 8.00 | 10.50 | 10.80 |
| switch | event_to_first_dom_write_ms | 30 | 0.40 | 0.80 | 1.90 |
| switch | frame_interval_ms | 390 | 5.40 | 9.20 | 10.60 |
| switch | frame_interval_ms | 90 | 7.70 | 10.70 | 11.00 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 1.80 | 16.60 | yes |
| card | 2.10 | 15.40 | yes |
| drag-reorder | 13.30 | 15.80 | yes |
| folder | 4.60 | 16.60 | yes |
| swipe-actions | 16.50 | 16.00 | no |
| switch | 0.80 | 10.80 | yes |

8 passed, 0 failed, 0 known failures, 0 skipped (177.2 s)

## webkit 26.0, native browser rAF

revision `c780bcf8e3d13cd69def535a`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-qDQdSv; mode production; darwin arm64; load1 38.55908203125

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 2.00 | 5.00 | 17.00 |
| ios-app-folder | frame_interval_ms | 390 | 17.00 | 19.00 | 23.00 |
| card | event_to_first_dom_write_ms | 30 | 2.00 | 4.00 | 9.00 |
| card | frame_interval_ms | 390 | 17.00 | 19.00 | 23.00 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 6.00 | 12.00 | 12.00 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 1.00 | 2.00 | 5.00 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 14.00 | 18.00 | 31.00 |
| drag-reorder | frame_interval_ms | 390 | 17.00 | 19.00 | 23.00 |
| folder | event_to_first_dom_write_ms | 30 | 2.00 | 4.00 | 10.00 |
| folder | frame_interval_ms | 390 | 17.00 | 19.00 | 21.00 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 0.00 | 1.00 | 1.00 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 0.00 | 1.00 | 1.00 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 15.00 | 16.00 | 16.00 |
| swipe-actions | frame_interval_ms | 390 | 17.00 | 18.00 | 21.00 |
| switch | event_to_first_dom_write_ms | 30 | 1.00 | 4.00 | 7.00 |
| switch | frame_interval_ms | 390 | 17.00 | 19.00 | 22.00 |
| switch | frame_interval_ms | 90 | 16.00 | 19.00 | 20.00 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 5.00 | 34.00 | yes |
| card | 4.00 | 34.00 | yes |
| drag-reorder | 12.00 | 34.00 | yes |
| folder | 4.00 | 34.00 | yes |
| swipe-actions | 1.00 | 34.00 | yes |
| switch | 4.00 | 34.00 | yes |

8 passed, 0 failed, 0 known failures, 0 skipped (201.5 s)

## webkit 26.0, **simulated 120 Hz**

revision `c780bcf8e3d13cd69def535a`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-qDQdSv; mode production; darwin arm64; load1 38.3681640625

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 2.00 | 6.00 | 6.00 |
| ios-app-folder | frame_interval_ms | 390 | 7.00 | 9.00 | 13.00 |
| card | event_to_first_dom_write_ms | 30 | 2.00 | 4.00 | 7.00 |
| card | frame_interval_ms | 390 | 8.00 | 10.00 | 12.00 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 4.00 | 8.00 | 9.00 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 1.00 | 2.00 | 2.00 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 6.00 | 12.00 | 16.00 |
| drag-reorder | frame_interval_ms | 390 | 7.00 | 10.00 | 11.00 |
| folder | event_to_first_dom_write_ms | 30 | 2.00 | 4.00 | 8.00 |
| folder | frame_interval_ms | 390 | 8.00 | 9.00 | 16.00 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 0.00 | 1.00 | 1.00 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 0.00 | 1.00 | 1.00 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 6.00 | 10.00 | 14.00 |
| swipe-actions | frame_interval_ms | 390 | 7.00 | 9.00 | 11.00 |
| switch | event_to_first_dom_write_ms | 30 | 1.00 | 2.00 | 4.00 |
| switch | frame_interval_ms | 390 | 5.00 | 9.00 | 10.00 |
| switch | frame_interval_ms | 90 | 7.00 | 9.00 | 10.00 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 6.00 | 14.00 | yes |
| card | 4.00 | 16.00 | yes |
| drag-reorder | 8.00 | 14.00 | yes |
| folder | 4.00 | 16.00 | yes |
| swipe-actions | 1.00 | 14.00 | yes |
| switch | 2.00 | 10.00 | yes |

8 passed, 0 failed, 0 known failures, 0 skipped (178.4 s)

