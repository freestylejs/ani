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
BLOCK. Harness and method: `tests/native/README.md` (`pnpm test:native`).

**Host.** MacBook Pro 14" (Mac14,9, M2 Pro), built-in Liquid Retina XDR ProMotion display
(maximum 120 fps, minimum refresh interval 8.33 ms), DPR 2, macOS 27.2.1 (26B131), system WebKit
22625.2.8.11.9, Tauri 2 with its default web view (no preference, no private API), AC power, Low
Power Mode off, no thermal warning, load average 24 to 45 from other work on the machine. Source at
`ebd0a90a` with the layout realizer change of `9e4200b5`, production esbuild bundle. Instrument: a
ScreenCaptureKit window stream at a 1/120 s minimum frame interval, 2× scale, a 20 pt strip; a
presented update is a complete frame whose marker edge moved more than 0.25 device px (luminance
0.2 for opacity).

**Rule.** Judged against the same session's controls: the instrument reads its own 120 Hz
display-link control at 103.8 and 106.7 Hz (before and after the scenes) and its 60 Hz control at
59.0 and 59.0 Hz. A row reads **120 Hz** when its median over five runs is at least 90 % of the
lower 120 Hz reading and 1.5 × the higher 60 Hz reading, a median of at least 65 % of presented
intervals lies at 8.33 ± 1 ms and at most 10 % at 16.67 ± 1 ms, and neither the host nor the
probe was ever activated (0 activations in every session). **60 Hz** means the row presents at
the 60 Hz control's rate. **NOT MEASURED** names what the harness cannot do.

| Row | Path | Scene (5 runs) | Median rate | At 8.33 ms | Status |
|---|---|---|---|---|---|
| TQ-1 | Raw `element.animate` on `transform`, 1/120 s keyframes (control) | `raw_animate_120` | 110.1 Hz | 71 % | 120 Hz |
| TQ-2 | Raw `element.animate`, 1/60 s keyframes (control) | `raw_animate_60` | 110.2 Hz | 72 % | 120 Hz |
| TQ-3 | CSS transition on `transform` (control) | `css_transition` | 110.0 Hz | 71 % | 120 Hz |
| TQ-4 | Core `waapiTimeline` | `waapi_timeline` | 110.6 Hz | 73 % | 120 Hz |
| TQ-5 | Core `waapiFollow` release with velocity (Q1) | `follow_release` | 108.7 Hz | 73 % | 120 Hz |
| TQ-6 | `waapiFollow`, 120 ms main-thread block after the first frame | `follow_release_block` | 107.9 Hz | 75 % | 120 Hz |
| TQ-7 | `waapiFollow`, 120 ms block after four frames: longest presented gap 17.3 to 27.3 ms, where the RAF follower holds 140.8 to 147.2 ms | `follow_late_block` | 108.3 Hz | 65 % | 120 Hz |
| TQ-8 | `waapiFollow` catch handled after a 120 ms block (Q6, scripted): longest presented interval within 40 ms before to 60 ms after the catch 10.9 to 12.3 ms, no held frame | `follow_catch_block` | 109.4 Hz | 71 % | 120 Hz |
| TQ-9 | Layout `engine: 'waapi'`, physical spring (Q2) | `layout_waapi` | 109.7 Hz | 73 % | 120 Hz |
| TQ-10 | `waapiFollow` on `opacity` (Q3) | `follow_opacity` | 110.2 Hz | 72 % | 120 Hz |
| TQ-11 | `transform` mixed with a paint (`border-radius`) or a layout (`width`) property in one effect (Q4) | `mixed_paint`, `mixed_layout` | 109.9, 110.0 Hz | 73, 74 % | 120 Hz |
| TQ-12 | Core `rafTimeline` and every Ani frame-clock path: the web view's `requestAnimationFrame` runs at 60.0 Hz | `raf_timeline`, `raf_probe` | 56.3 Hz | 10 % | 60 Hz |
| TQ-13 | Core `follow` (RAF) release with a 120 ms block | `raf_follow_block`, `raf_follow_late_block` | 57.5, 46.0 Hz | 13, 9 % | 60 Hz |
| TQ-14 | View Transitions: the browser's own (`linear` easing 59.7 Hz) and layout's `viewTransition` | `vt_raw_linear`, `vt_ani` | 54.4 Hz | 8 % | 60 Hz |
| TQ-15 | Touch-to-photon latency and a finger's catch | — | — | — | NOT MEASURED: scenes are scripted; needs touch input and a camera |

**Outcome.** On macOS Tauri, Ani's native paths (core `waapiTimeline` and `waapiFollow`, layout's
`engine: 'waapi'`) present at the display's 120 Hz and keep presenting through a 120 ms main-thread
block. Every frame-clock (RAF) path presents at 60 Hz because the web view delivers
`requestAnimationFrame` at 60 Hz on this 120 Hz display, and View Transitions present at 60 Hz even
when the browser runs them unretimed. These are WebKit's cadences for that work, not an Ani choice. So
docs may claim above-60 Hz presentation and stall independence for the native paths on macOS Tauri,
and only there; recommending native as a default path still needs the owner's acceptance of a bed.

**Finding fixed by this checkpoint.** The first session (before `9e4200b5`) read layout's
`engine: 'waapi'` at 60.2 Hz. Isolating scenes showed that WebKit does not run an effect eased by a
CSS `linear()` function on the compositor (59 to 60 Hz, against 110 Hz for the same move on a `linear`
easing); `translate`, `overflow-anchor` and the paused first-frame start were each innocent. The
realizer now bakes the curve into keyframes (same stops, same drawn path) and reads 109.7 Hz.
Layout's View Transitions still retime with `linear()`, but the browser's own transition already
presents at 60 Hz there, so no Ani change can raise them.

Sessions (records stay outside the repository): the five-run evidence at `2026-11-26T10-42-04`
(TQ-1 to TQ-14) and `10-47-48` (TQ-7, the late-block pair); the pre-fix session `09-57-30`, the
isolation session `10-01-28`, a three-run post-fix session `10-35-55` and an invalid session
`10-40-12` (its 120 Hz control read 63.1 Hz before the scenes, so it judges nothing). In `10-35-55`,
`follow_mark_block` (the motion of TQ-6, kept as the catch's baseline) read 108.1 Hz but 59 % of
intervals at 8.33 ms, under the 65 % line; in the five-run session it reads 110.6 Hz and 75 %.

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
