# Production proxy report (4.C)

Generated 2026-11-14T12:00:19.134Z.

Command: `node tests/browser/qualification_report.ts --browsers chromium,webkit --rates native,120`

**Tier: production proxy.** Wall-clock numbers from the production build of the packed artifact (the installed tarballs, not `src`), in headless desktop Chromium and WebKit. They are advisory (G4) and are never a gate. They are not input-to-photon latency and not display presentation, and desktop Playwright WebKit is not Safari on an iPhone. Device qualification is BLOCK: see `packages/layout/NATIVE_QUALITY.md`, "Device qualification".

**How to read the metrics.** Input is scripted (`HTMLElement.click()`, Playwright's real mouse for drags). Event timestamps are the event's own `timeStamp` where the browser reports it in `performance.now()` time (Chromium) and the time the listener ran otherwise (WebKit, whose native event timestamps use another timebase; its timers are also 1 ms coarse), named per case as `input_timestamp`. `release_to_first_moving_frame_ms` is the first rAF frame whose box differs from the held box: an upper bound, at most one frame late; `release_to_first_dom_write_ms` beside it is the first write of any kind and is not motion. The authoritative source of the release metric is the layout-drive bed (`drag-reorder`: `take`, `move`, `release`); `swipe-actions` is a core `follow` row, labelled as such.

**Simulated refresh.** Runs labelled "simulated N Hz" replace `requestAnimationFrame` by a timer-driven pseudo-vsync (the runner's `--frame-rate`): they show cadence arithmetic and script cost at that rate, not what any 120 Hz screen or Safari delivers.

## chromium 140.0.7339.16, native browser rAF

revision `8ac9e3b3dce4eeb2c8fe0390`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-C5xSVd; mode production; darwin arm64; load1 18.78662109375

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 1.60 | 2.10 | 8.10 |
| ios-app-folder | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| app-store | event_to_first_dom_write_ms | 30 | 2.20 | 2.60 | 6.80 |
| app-store | frame_interval_ms | 390 | 16.70 | 16.70 | 16.80 |
| card | event_to_first_dom_write_ms | 30 | 1.10 | 1.80 | 4.70 |
| card | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 12.40 | 13.70 | 13.80 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 0.60 | 1.60 | 1.80 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 13.70 | 14.30 | 14.40 |
| drag-reorder | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| folder | event_to_first_dom_write_ms | 30 | 1.20 | 2.60 | 4.80 |
| folder | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| messages-menu | event_to_first_dom_write_ms | 30 | 1.70 | 5.50 | 5.50 |
| messages-menu | drag_highlight_to_first_dom_write_ms | 30 | 16.20 | 17.90 | 18.30 |
| messages-menu | release_to_first_dom_write_ms | 30 | 0.90 | 1.20 | 1.20 |
| messages-menu | release_to_first_moving_frame_ms | 30 | 14.17 | 15.70 | 15.97 |
| messages-menu | frame_interval_ms | 780 | 16.70 | 16.70 | 16.80 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 12.10 | 14.40 | 14.80 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 0.60 | 1.10 | 1.40 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 14.10 | 15.70 | 25.30 |
| swipe-actions | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| switch | event_to_first_dom_write_ms | 30 | 0.40 | 0.80 | 2.10 |
| switch | frame_interval_ms | 390 | 16.70 | 16.80 | 16.80 |
| switch | frame_interval_ms | 90 | 16.70 | 16.70 | 16.80 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 2.10 | 33.40 | yes |
| app-store | 2.60 | 33.40 | yes |
| card | 1.80 | 33.40 | yes |
| drag-reorder | 13.70 | 33.40 | yes |
| folder | 2.60 | 33.40 | yes |
| messages-menu | 5.50 | 33.40 | yes |
| swipe-actions | 14.40 | 33.40 | yes |
| switch | 0.80 | 33.40 | yes |

10 passed, 0 failed, 0 known failures, 0 skipped (318.9 s)

## chromium 140.0.7339.16, **simulated 120 Hz**

revision `8ac9e3b3dce4eeb2c8fe0390`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-C5xSVd; mode production; darwin arm64; load1 21.05322265625

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 1.60 | 2.00 | 5.70 |
| ios-app-folder | frame_interval_ms | 390 | 7.50 | 10.20 | 10.90 |
| app-store | event_to_first_dom_write_ms | 30 | 2.20 | 2.80 | 6.40 |
| app-store | frame_interval_ms | 390 | 8.20 | 9.50 | 10.40 |
| card | event_to_first_dom_write_ms | 30 | 1.10 | 1.80 | 4.70 |
| card | frame_interval_ms | 390 | 7.60 | 10.10 | 10.90 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 12.60 | 18.10 | 23.20 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 0.50 | 1.00 | 1.80 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 15.70 | 17.00 | 17.00 |
| drag-reorder | frame_interval_ms | 390 | 7.80 | 9.50 | 10.60 |
| folder | event_to_first_dom_write_ms | 30 | 1.30 | 1.70 | 4.80 |
| folder | frame_interval_ms | 390 | 7.80 | 10.00 | 11.10 |
| messages-menu | event_to_first_dom_write_ms | 30 | 1.70 | 2.30 | 5.50 |
| messages-menu | drag_highlight_to_first_dom_write_ms | 30 | 3.00 | 12.10 | 16.40 |
| messages-menu | release_to_first_dom_write_ms | 30 | 1.00 | 1.20 | 1.50 |
| messages-menu | release_to_first_moving_frame_ms | 30 | 15.90 | 18.20 | 18.50 |
| messages-menu | frame_interval_ms | 780 | 8.00 | 9.50 | 10.80 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 13.10 | 14.70 | 16.30 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 0.60 | 0.80 | 1.10 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 7.90 | 9.30 | 10.00 |
| swipe-actions | frame_interval_ms | 390 | 8.10 | 9.90 | 11.00 |
| switch | event_to_first_dom_write_ms | 30 | 0.40 | 0.60 | 1.60 |
| switch | frame_interval_ms | 390 | 7.80 | 9.50 | 10.10 |
| switch | frame_interval_ms | 90 | 7.90 | 9.10 | 10.10 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 2.00 | 15.00 | yes |
| app-store | 2.80 | 16.40 | yes |
| card | 1.80 | 15.20 | yes |
| drag-reorder | 18.10 | 15.60 | no |
| folder | 1.70 | 15.60 | yes |
| messages-menu | 2.30 | 16.00 | yes |
| swipe-actions | 14.70 | 16.20 | yes |
| switch | 0.60 | 15.60 | yes |

10 passed, 0 failed, 0 known failures, 0 skipped (282.2 s)

## webkit 26.0, native browser rAF

revision `8ac9e3b3dce4eeb2c8fe0390`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-C5xSVd; mode production; darwin arm64; load1 18.99072265625

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 2.00 | 3.00 | 8.00 |
| ios-app-folder | frame_interval_ms | 390 | 17.00 | 18.00 | 20.00 |
| app-store | event_to_first_dom_write_ms | 30 | 4.00 | 5.00 | 14.00 |
| app-store | frame_interval_ms | 390 | 17.00 | 18.00 | 20.00 |
| card | event_to_first_dom_write_ms | 30 | 2.00 | 5.00 | 9.00 |
| card | frame_interval_ms | 390 | 17.00 | 18.00 | 22.00 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 10.00 | 13.00 | 15.00 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 1.00 | 1.00 | 4.00 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 14.00 | 16.00 | 17.00 |
| drag-reorder | frame_interval_ms | 390 | 17.00 | 19.00 | 24.00 |
| folder | event_to_first_dom_write_ms | 30 | 2.00 | 5.00 | 9.00 |
| folder | frame_interval_ms | 390 | 17.00 | 19.00 | 25.00 |
| messages-menu | event_to_first_dom_write_ms | 30 | 2.00 | 3.00 | 14.00 |
| messages-menu | drag_highlight_to_first_dom_write_ms | 30 | 1.00 | 3.00 | 3.00 |
| messages-menu | release_to_first_dom_write_ms | 30 | 1.00 | 2.00 | 3.00 |
| messages-menu | release_to_first_moving_frame_ms | 30 | 14.00 | 27.00 | 29.00 |
| messages-menu | frame_interval_ms | 780 | 17.00 | 19.00 | 32.00 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 0.00 | 1.00 | 1.00 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 1.00 | 1.00 | 1.00 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 15.00 | 17.00 | 17.00 |
| swipe-actions | frame_interval_ms | 390 | 17.00 | 19.00 | 26.00 |
| switch | event_to_first_dom_write_ms | 30 | 1.00 | 1.00 | 2.00 |
| switch | frame_interval_ms | 390 | 16.00 | 19.00 | 22.00 |
| switch | frame_interval_ms | 90 | 16.00 | 19.00 | 20.00 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 3.00 | 34.00 | yes |
| app-store | 5.00 | 34.00 | yes |
| card | 5.00 | 34.00 | yes |
| drag-reorder | 13.00 | 34.00 | yes |
| folder | 5.00 | 34.00 | yes |
| messages-menu | 3.00 | 34.00 | yes |
| swipe-actions | 1.00 | 34.00 | yes |
| switch | 1.00 | 32.00 | yes |

10 passed, 0 failed, 0 known failures, 0 skipped (320.3 s)

## webkit 26.0, **simulated 120 Hz**

revision `8ac9e3b3dce4eeb2c8fe0390`; packed tarballs installed in /var/folders/x6/l7qs54m50blbxn2wj8_dbm8m0000gn/T/ani-consumer-C5xSVd; mode production; darwin arm64; load1 15.4248046875

| Bed | Metric | Samples | p50 ms | p95 ms | max ms |
|---|---|---:|---:|---:|---:|
| ios-app-folder | event_to_first_dom_write_ms | 30 | 2.00 | 4.00 | 8.00 |
| ios-app-folder | frame_interval_ms | 390 | 7.00 | 9.00 | 11.00 |
| app-store | event_to_first_dom_write_ms | 30 | 4.00 | 7.00 | 12.00 |
| app-store | frame_interval_ms | 390 | 7.00 | 9.00 | 13.00 |
| card | event_to_first_dom_write_ms | 30 | 2.00 | 7.00 | 10.00 |
| card | frame_interval_ms | 390 | 6.00 | 9.00 | 10.00 |
| drag-reorder | event_to_first_dom_write_ms | 30 | 2.00 | 7.00 | 7.00 |
| drag-reorder | release_to_first_dom_write_ms | 30 | 1.00 | 2.00 | 3.00 |
| drag-reorder | release_to_first_moving_frame_ms | 30 | 5.00 | 11.00 | 21.00 |
| drag-reorder | frame_interval_ms | 390 | 5.00 | 9.00 | 10.00 |
| folder | event_to_first_dom_write_ms | 30 | 2.00 | 6.00 | 7.00 |
| folder | frame_interval_ms | 390 | 7.00 | 9.00 | 10.00 |
| messages-menu | event_to_first_dom_write_ms | 30 | 2.00 | 5.00 | 9.00 |
| messages-menu | drag_highlight_to_first_dom_write_ms | 30 | 1.00 | 3.00 | 6.00 |
| messages-menu | release_to_first_dom_write_ms | 30 | 1.00 | 2.00 | 7.00 |
| messages-menu | release_to_first_moving_frame_ms | 30 | 14.00 | 20.00 | 20.00 |
| messages-menu | frame_interval_ms | 780 | 6.00 | 9.00 | 13.00 |
| swipe-actions | event_to_first_dom_write_ms | 30 | 0.00 | 1.00 | 1.00 |
| swipe-actions | release_to_first_dom_write_ms | 30 | 0.00 | 1.00 | 2.00 |
| swipe-actions | release_to_first_moving_frame_ms | 30 | 7.00 | 9.00 | 9.00 |
| swipe-actions | frame_interval_ms | 390 | 8.00 | 9.00 | 11.00 |
| switch | event_to_first_dom_write_ms | 30 | 0.00 | 2.00 | 2.00 |
| switch | frame_interval_ms | 390 | 8.00 | 9.00 | 11.00 |
| switch | frame_interval_ms | 90 | 5.00 | 9.00 | 10.00 |

Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.

| Bed | event p95 ms | 2 x median interval ms | within |
|---|---:|---:|---|
| ios-app-folder | 4.00 | 14.00 | yes |
| app-store | 7.00 | 14.00 | yes |
| card | 7.00 | 12.00 | yes |
| drag-reorder | 7.00 | 10.00 | yes |
| folder | 6.00 | 14.00 | yes |
| messages-menu | 5.00 | 12.00 | yes |
| swipe-actions | 1.00 | 16.00 | yes |
| switch | 2.00 | 16.00 | yes |

10 passed, 0 failed, 0 known failures, 0 skipped (278.4 s)

