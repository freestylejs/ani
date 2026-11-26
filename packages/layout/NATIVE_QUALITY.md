# Ani Layout — Native interaction and quality qualification

This is the product-profile and qualification contract delegated by `ARCHITECTURE.md` v4.
It does not replace the engine equations or create a second implementation. The goal is
native-grade-capable web interaction, not an unconditional claim of iOS device certification.

## Profiles and ownership

The native-interaction showcase uses the full RAF layout engine with an explicit physical
`{ type: 'spring', duration, bounce }` profile. The engine's general default remains the timing
kind (ease-out, 0.35 s). Perceptual duration is not physical settle: input, focus and follow-up
UI must not be locked until a spring's completion promise resolves. Core `timing.spring` is
still a finite timing curve, suitable only where that authored timing behavior is intended.
It is not the native layout showcase's alternative/legacy backend.

The gesture package `@freestylejs/ani-gesture` (its authority is `packages/gesture/ARCHITECTURE.md`;
the React hooks are `@freestylejs/ani-react/gesture`) owns pointer tracking and capture,
recognition, arbitration, `touch-action` where the author left it `auto`, timestamped velocity
estimation with coalesced and final pointer-up samples, and the cancel and fail reasons; the
component owns key bindings and announcements. Gesture feel is proved by a recorded device session
under the gesture authority's §9 and §12. Layout owns `take → move → release(velocity)` and
`cancel`, projection and landing; `release`/`cancel` resolve how the hold ended. There is one drag path:
no extra authored `transform` writer competes with the layout drive. Cancel, lost capture,
unmount, runtime disable and invalidation must terminate idempotently and leave no live hold.

Surface owns geometry and radius. Size-invariant text/icons participate with `layout: 'position'`.
Image regions reserve dimensions/aspect ratio and choose an explicit crop. Hover/press transform
belongs to an inner layer, not layout's `translate`/`scale` declarations. A shared transition
with incompatible clipping must use a documented bounded recipe, not an unimplemented claim
of arbitrary CSS mask/clip/shadow correction. The current solver does not become clip-aware.

## Commit boundary

Automatic React layout requires a participant, `LayoutGroup`, presence owner or
`useLayoutTrigger()` caller to render in the changing commit. Use `useLayoutGroup().update(fn)` for
an imperative mutation. A layout change no capture covered is reported in development
(`ANI_DEV_LAYOUT_UNCAPTURED`).
A browser-driven reflow can move a running transformed box with its layout; that does not
mean an uncaptured image/font/resize shift is itself interpolated. Reserve intrinsic size or
use an explicit transaction. A ResizeObserver notification is not a historical presentation
snapshot. Aged/missing capture must continue to degrade truthfully rather than guessing B.

## Independent qualification dimensions

| Dimension | Required evidence | What it cannot prove |
|---|---|---|
| Geometry / continuity / lifetime | Existing independent oracle, real DOM geometry, analytic limits, exact restore/read-count tests | Physical pixels displayed at a deadline |
| Script cost | Existing real-clock callback/commit instrumentation, bounded workload and environment | Paint, raster, compositor and display cost |
| Browser frame/input proxy | Real-rAF cadence and event-to-observed DOM update in production mode, identified as proxies; the record states whether it bundled `src` with production defines or imported the packed artifact | Input-to-photon latency, physical 120 Hz presentation, or the published bytes (for a `src` proxy) |
| Actual presentation/input | Real iOS Safari device, OS/browser/build identity, actual cadence, presentation-capable trace/video method with limitations | Other unmeasured devices or unrestricted main-thread stalls |
| Content/accessibility | Real scene glyph/crop/clip/radius/coverage, focus/inert, reduced motion and keyboard checks | Arbitrary unsupported CSS geometry |

Keep existing G1–G7/G13 numerical/lifecycle thresholds and script-cost gates unchanged. A
physical spring's settle tolerance remains 0.1 px / 1 px/s; a 0.05 px oracle error compares the
implemented law against the reference, not a replacement settle tolerance.

A qualification record identifies revision (including uncommitted diff), source/dist path,
production/development mode, engine/version, OS/device, DPR, actual observed cadence, input,
scene and load. Use the same product components for browser tests and showcase. Separate
single-scene invocations from the complete existing benchmark's five-run certification.

No native-device PASS is issued when actual device presentation or input evidence is missing.
Record BLOCK and the unavailable measurement. Desktop Playwright WebKit is not branded Safari
on an iPhone. Browser rAF/DOM observations are useful proxies and must stay labeled as such.
The tentative input target is p95 within two observed refresh intervals, only when the
measurement can actually establish input-to-visible response; it is not an Apple web standard.

## Device qualification record

Decision O8: no iPhone, ProMotion display or 240 fps camera is available to this program, so
every row of the device record is **BLOCK** and names the instrument that is missing. A row may
read PASS only with a device record that carries the identity fields below (iOS and Safari build,
device model, DPR, refresh mode, Low Power Mode, thermal state, the page build or revision, and
the method with its limits). Desktop Chromium and Playwright WebKit, simulated refresh rates and
the production proxies below are not device evidence and cannot turn a row to PASS.

| Row | Device and instrument | Measurement the row needs | Status | Missing instrument |
|---|---|---|---|---|
| DQ-1 | iPhone with ProMotion (120 Hz), iOS Safari, Web Inspector attached | Actual `requestAnimationFrame` cadence (whether Safari delivers 120 Hz, and with Low Power Mode on and off), per-frame script cost, `event.timeStamp` to first DOM mutation, layout/paint/JS Timelines on the beds | BLOCK | A ProMotion iPhone that can load the lab page over the LAN, and a Mac with Safari Web Inspector attached to it |
| DQ-2 | 60 Hz iPhone, iOS Safari, Web Inspector attached | The same measurements at 60 Hz, Low Power Mode on and off (30 Hz, frame deltas up to 33 ms against the clock's lag smoothing) | BLOCK | A 60 Hz iPhone |
| DQ-3 | 240 fps external camera filming finger and screen | Input-to-photon latency and the release-frame stall (frames of no motion after lift), tolerance of plus or minus 4 ms, scored per bed | BLOCK | A 240 fps camera and a rig that films the finger and the screen together |

A claim of native-grade presentation, input-to-photon latency or 120 Hz behaviour has no
evidence until its row is filed; until then it is a drift finding, not a result.

### Production proxies (4.C)

What can be measured without a device is measured as a production proxy: `pnpm build` then
`pnpm qualification:proxies` packs and installs the tarballs into a temporary consumer and runs
the `qualification:*` cases in the production build against that packed artifact, in Chromium and
WebKit, once at the browser's own `requestAnimationFrame` and once with the runner's simulated
120 Hz (`--frame-rate 120`, a timer-driven replacement of `requestAnimationFrame`, labelled
"simulated" in every report). Eight beds over nine cases (`switch` has two cases, cadence and
event; then `folder`, `card`, `ios-app-folder`, `swipe-actions`, `drag-reorder` (the showcase drag
list on the layout drive), `app-store` and `messages-menu`); the gate counts beds, not cases. 30
trials each: event to first DOM write, release to first moving frame, and the observed frame
intervals, with p50 and p95. The release metric's authoritative source is the drag list (`take`,
`move`, `release`); the swipe row is the iOS beds' `SwipeRowEngine` (closed-form core `Channel` springs on the Ani clock, not the layout drive) and is labelled so. The Messages row
adds the drag-highlight write and a release whose "moving frame" is the bubble leaving the
lifted copy (a layout handoff, not the drive); its long-press hold (LongPress's 0.5 s default; the run holds 0.6 s) is a bed timer and is
not measured. The report is `bench/qualification/results/latest.md`.
These are wall-clock numbers: advisory (G4), never a gate, and the tentative two-interval input
target is reported beside them only as information. They do not fill DQ-1 to DQ-3.

## Tauri host record (macOS)

Track B, platform checkpoint B2 for **macOS Tauri**. These rows are their own identity: a Tauri app
on the system WKWebView, measured at the window server. They are not filled from Safari, Playwright
WebKit or the browser proxies, and they say nothing about iOS, where the device record above stays
BLOCK. Harness and method: `tests/native/README.md` (`pnpm test:native`). The numbers below
are historical window-capture observations, not a completed B2 qualification: the original
windows were forced to the front, and the session records did not retain the full dirty diff
or display refresh mode. A compliant rerun is required (trial 7).

**Host.** MacBook Pro 14" (Mac14,9, M2 Pro), built-in Liquid Retina XDR ProMotion display
(120 fps-capable; exact refresh mode not retained in the session JSON), DPR 2, macOS 27.2.1 (26B131), system WebKit
22625.2.8.11.9, Tauri 2 with its default web view (no preference, no private API), AC power, Low
Power Mode off, no thermal warning, load average 24 to 45. Recorded source revision
`ebd0a90a`, with a dirty layout realizer and untracked native harness (the later change
`9e4200b5` is consistent with the observations); production esbuild bundle. Exact dirty bytes
were not retained. Instrument: a
ScreenCaptureKit window stream at a 1/120 s minimum frame interval, 2× scale, a 20 pt strip; a
presented update is a complete frame whose marker edge moved more than 0.25 device px (luminance
0.2 for opacity).

**Rule.** Judged against the same session's controls: the instrument reads its own 120 Hz
display-link control at 103.8 and 106.7 Hz (before and after the scenes) and its 60 Hz control at
59.0 and 59.0 Hz. For the separate late-block pair the controls were 106.7/111.1 Hz and
59.6/59.5 Hz. A row's observed **120 Hz** class requires its median over five runs to be at least
90 % of the lower 120 Hz reading and 1.5 × the higher 60 Hz reading, with a median of at least
65 % of intervals at 8.33 ± 1 ms and at most 10 % at 16.67 ± 1 ms. The cited sessions recorded
zero activations of either tool; that is not evidence of window ordering or absence of focus
interference. **60 Hz** here labels the lower-cadence observations, not a separate formal pass
criterion; measured rates are given explicitly. **NOT MEASURED** names unavailable evidence.

| Row | Path | Scene (5 runs) | Median rate | At 8.33 ms | Status |
|---|---|---|---|---|---|
| TQ-1 | Raw `element.animate` on `transform`, 1/120 s keyframes (control) | `raw_animate_120` | 110.1 Hz | 71 % | 120 Hz |
| TQ-2 | Raw `element.animate`, 1/60 s keyframes (control) | `raw_animate_60` | 110.2 Hz | 72 % | 120 Hz |
| TQ-3 | CSS transition on `transform` (control) | `css_transition` | 110.0 Hz | 71 % | 120 Hz |
| TQ-4 | Core `waapiTimeline` | `waapi_timeline` | 110.6 Hz | 73 % | 120 Hz |
| TQ-5 | Core `waapiFollow` release with velocity (Q1) | `follow_release` | 108.7 Hz | 73 % | 120 Hz |
| TQ-6 | `waapiFollow`, 120 ms main-thread block after the first frame | `follow_release_block` | 107.9 Hz | 75 % | 120 Hz |
| TQ-7 | `waapiFollow`, 120 ms block after four frames: longest presented gap 17.3 to 27.3 ms, where the RAF follower holds 140.8 to 147.2 ms | `follow_late_block` | 108.3 Hz | 65 % | 120 Hz |
| TQ-8 | `waapiFollow` catch handled after a 120 ms block (Q6, scripted): longest detected interval near the estimated catch time 10.9 to 12.3 ms (not clock-synchronized) | `follow_catch_block` | 109.4 Hz | 71 % | 120 Hz |
| TQ-9 | Layout `engine: 'waapi'`, physical spring (Q2) | `layout_waapi` | 109.7 Hz | 73 % | 120 Hz |
| TQ-10 | `waapiFollow` on `opacity` (Q3) | `follow_opacity` | 110.2 Hz | 72 % | 120 Hz |
| TQ-11 | Marker left-edge cadence with `transform` mixed with `border-radius` or `width` in one effect (Q4) | `mixed_paint`, `mixed_layout` | 109.9, 110.0 Hz | 73, 74 % | 120 Hz |
| TQ-12 | Core `rafTimeline`; the measured web view's `requestAnimationFrame` runs at 60.0 Hz | `raf_timeline`, `raf_probe` | 56.3 Hz | 10 % | 60 Hz |
| TQ-13 | Core `follow` (RAF) release with a 120 ms block | `raf_follow_block`, `raf_follow_late_block` | 57.5, 46.0 Hz | 13, 9 % | 60 Hz |
| TQ-14 | View Transitions: raw browser transition explicitly retimed to `linear`, and layout's `viewTransition` | `vt_raw_linear`, `vt_ani` | 59.7, 54.4 Hz | 12, 8 % | 60 Hz |
| TQ-15 | Touch-to-photon latency and a finger's catch | — | — | — | NOT MEASURED: scenes are scripted; needs touch input and a camera |

**Outcome.** On this macOS Tauri host, window-capture cadence is consistent with 120 Hz for
core `waapiTimeline`, `waapiFollow` and flat layout `engine: 'waapi'` in the observed scenes.
The late-block pair strongly supports continued motion through a 120 ms main-thread block for
`waapiFollow` only; timeline and layout were measured without that block. Counts within the
exact JS block and catch continuity are not established by a synchronized clock. RAF-driven
scenes are consistent with the measured 60 Hz rAF limit on this host; View Transitions also
measured below 120 Hz, including the explicitly retimed raw browser control. Neither the
physical panel scan-out nor the rendering-thread attribution is directly measured. Other
hosts, properties, interaction beds and native-device input are not qualified. Recommending
native as a default path still needs the owner's acceptance of a bed.

**Layout finding.** The first three-run session (before `9e4200b5`) read layout's
`engine: 'waapi'` at 60.1 Hz. Two-run isolation diagnostics (not B2 verdicts) associate a CSS
`linear()` easing with 59–60 Hz versus about 110 Hz for `linear`; the tested `translate`,
`overflow-anchor` and paused-start controls also reached about 110 Hz. This supports the
keyframe change, but does not directly identify the rendering thread. The realizer now bakes
its curve into keyframes (same stop grid and ideal piecewise-linear path, up to serialization
rounding) and reads 109.7 Hz. The View Transition observations do not establish that no future
Ani or host change could improve that path.

Sessions (records stay outside the repository): the five-run evidence at `2026-11-26T10-42-04`
(TQ-1 to TQ-14) and `10-47-48` (TQ-7, the late-block pair); the pre-fix session `09-57-30`, the
isolation session `10-01-28`, a three-run post-fix session `10-35-55` and an invalid session
`10-40-12` (its 120 Hz control read 63.1 Hz before the scenes, so it judges nothing). In `10-35-55`,
`follow_mark_block` (the motion of TQ-6, kept as the catch's baseline) read 108.1 Hz but 59 % of
intervals at 8.33 ms, under the 65 % line; in the five-run session it reads 110.6 Hz and 75 %.
Q6's window was shortened after the earlier sessions (from catch + 400 ms to catch + 60 ms);
the invalid 10-40-12 session with the longer window read 92.1 Hz/62.5 %. The later result
uses the changed window and is not independent confirmation of the earlier criterion. The
initial 09-51-17 launch recorded a host activation and is excluded. The instrument samples
window content, not physical scan-out or necessarily an unobscured screen region.

## Required interaction matrix

Switch/tabs: rest start, repeated reversal and unequal distances. Create/folder/card: nested
surfaces, invariant content, radius, rapid open-close-open, explicit crop and scroll. Drag:
zero-speed release, flick, catch while moving, reorder/release race, other pointer ignored,
up/cancel/lost capture/unmount, runtime snap, reduced motion and keyboard reorder. Transactions:
React 18/19, StrictMode, late registration, memoized descendants, explicit update and documented
external-size changes. VT: timing-only validation, reduced caps including zero, default motion,
ready failure, interruption, exactly-once update and restoration.

## Release and hard migration

The current typed adapter port replaces the hidden symbol protocol; do not keep a fallback.
The native showcase replaces manual-transform drag and finite-timing layout spring examples;
no runtime flag re-enables them. Historical traces remain evidence only. Legitimate public
core timing APIs are not compatibility bridges and are not removed by this migration.

Report code/test readiness separately from device qualification. Failures must name the
requirement and the smallest repair. Profile before optimization: do not add workers, WASM,
new managers, stale geometry caches or a broad solver rewrite without a measured causal need.
