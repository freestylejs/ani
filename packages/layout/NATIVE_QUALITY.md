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
BLOCK. Harness and method: `tests/native/README.md` (`pnpm test:native`). Every number below comes
from the round-3 sessions: the evidence session `2026-11-27T09-13-41-216Z` (25 scenes × 5 runs) and,
for the layout finding, the diagnostic session `2026-11-27T09-39-20-638Z` (9 scenes × 5 runs), both
measured with the tool windows ordered behind every other window and judged by criteria fixed
before either ran.

**Host.** MacBook Pro 14" (Mac14,9, M2 Pro), built-in Liquid Retina XDR ProMotion display in its
120 fps mode (`modeRefreshRate` 120, minimum refresh interval 8.33 ms), DPR 2,
macOS 27.2.1 (26B131), system WebKit 22625.2.8.11.9, Tauri 2.12.7 (wry 0.57.4, tao 0.37.3) with its default
web view (no preference, no private API), AC power, Low Power Mode off, thermal state 0 (nominal)
or 1 (fair) per run with no thermal warning, 1-minute load average 17.8 to 35.3 during the
evidence scenes (14.2 to 17.3 in the diagnostic session). Source revision `ca6a7ec0`, clean tree,
production esbuild bundle; each session records the SHA-256 of the bundle and of both native
tools. Instrument: a ScreenCaptureKit window stream at a 1/120 s minimum frame interval, 2× scale,
a 20 pt strip of a 480 × 40 pt window at the screen's bottom-left free spot; a presented update is
a complete frame whose marker edge moved more than 0.25 device px (luminance 0.2 for opacity).
Page instants (start call, block, catch) are mapped onto the capture's display-time axis through
a wall-clock reading bracketed by mach-clock readings before and after each capture; each run
keeps its uncertainty bound (the brackets, the two clocks' drift over the capture and three 1 ms
page-timer readings): 3.00–3.58 ms in 123 of the 125 evidence runs, 4.51 and 6.19 ms in the other two.

**Rule.** Judged against the same session's controls: the instrument reads its own 120 Hz
display-link control at 99.8 and 106.5 Hz (before and after the scenes) and its 60 Hz control at
59.7 and 54.8 Hz; a session is valid only with both 120 Hz readings at least 95 Hz and both 60 Hz
readings within 54–63 Hz, a complete run, a page visible throughout every job, no activation of
either tool, no active, key or main sample of the host (7,627 samples), and no z-order violation
(this one: 0 of each). A row's **120 Hz** class requires its median over five runs to be at least
90 % of the lower 120 Hz reading (89.8 Hz) and 1.5 × the higher 60 Hz reading (89.6 Hz), with a
median of at least 65 % of intervals at 8.33 ± 1 ms and at most 10 % at 16.67 ± 1 ms, counted from
the first presented update to the end of the scene's fast window. **BELOW RULE** labels a row
that meets both rate conditions and the 16.67 ms limit but has fewer than 65 % of its intervals at
8.33 ms. **60 Hz** labels rows that fail both rate conditions and have cadence near or below the 60 Hz
control (a hold inside the window lowers the rate further), with the measured rate given.
**NOT MEASURED** names unavailable evidence. In this session the 120 Hz control itself had 66 and
72 % of its intervals at 8.33 ms (round 2: 88–92 %), so the 65 % condition sits close to the
instrument's own reading here; the rule is applied as fixed, not adjusted.

| Row | Path | Scene (5 runs) | Median rate | At 8.33 ms | Status |
|---|---|---|---|---|---|
| TQ-1 | Raw `element.animate` on `transform`, 1/120 s keyframes (control) | `raw_animate_120` | 110.4 Hz | 67 % | 120 Hz |
| TQ-2 | Raw `element.animate`, 1/60 s keyframes (control) | `raw_animate_60` | 110.0 Hz | 64.97 %, 0 % at 16.67 ms | BELOW RULE |
| TQ-3 | CSS transition on `transform` (control) | `css_transition` | 110.3 Hz | 69 % | 120 Hz |
| TQ-4 | Core `waapiTimeline` | `waapi_timeline` | 110.5 Hz | 71 % | 120 Hz |
| TQ-5 | Core `waapiFollow` release with velocity (Q1) | `follow_release` | 107.7 Hz | 70 % | 120 Hz |
| TQ-6 | `waapiFollow` started in a frame that then blocks 120 ms (first-frame control; see TB-9) | `follow_release_block` | 110.2 Hz | 73 % | 120 Hz |
| TQ-7 | `waapiFollow`, 120 ms block after eight rAF callbacks (see TB-1) | `follow_late_block` | 108.4 Hz | 72 % | 120 Hz |
| TQ-8 | `waapiTimeline`, 120 ms block after eight rAF callbacks (see TB-3) | `waapi_timeline_late_block` | 110.3 Hz | 66 % | 120 Hz |
| TQ-9 | Layout `engine: 'waapi'`, 120 ms block after eight rAF callbacks (see TB-5) | `layout_waapi_late_block` | 110.7 Hz | 70 % | 120 Hz |
| TQ-10 | `waapiFollow` catch handled right after a 120 ms block (Q6, scripted; see TB-7) | `follow_catch_block` | 105.4 Hz | 56 %, 0 % at 16.67 ms | BELOW RULE |
| TQ-11 | Layout `engine: 'waapi'`, physical spring (Q2) | `layout_waapi` | 110.5 Hz | 72 % | 120 Hz |
| TQ-12 | `waapiFollow` on `opacity` (Q3) | `follow_opacity` | 107.8 Hz | 71 % | 120 Hz |
| TQ-13 | Marker left-edge cadence with `transform` mixed with `border-radius` or `width` in one effect (Q4) | `mixed_paint`, `mixed_layout` | 110.4, 110.8 Hz | 70, 70 % | 120 Hz |
| TQ-14 | Core `rafTimeline`; the web view's own `requestAnimationFrame` runs at 60.0 Hz (`raf_probe`, five runs 60.0 Hz) | `raf_timeline`, `raf_timeline_late_block` | 57.2, 53.0 Hz | 9, 12 % | 60 Hz |
| TQ-15 | Core `follow` (RAF) release with a 120 ms block | `raf_follow_block`, `raf_follow_late_block` | 53.1, 45.0 Hz | 15, 7 % | 60 Hz |
| TQ-16 | Layout `engine: 'raf'`, 120 ms block after eight rAF callbacks | `layout_raf_late_block` | 44.4 Hz | 9 % | 60 Hz |
| TQ-17 | View Transitions: the browser's default transition, the raw transition retimed to `linear` and to CSS `linear()`, and layout's `viewTransition` | `vt_raw_default`, `vt_raw_linear`, `vt_raw_linearfn`, `vt_ani` | 61.9, 60.0, 53.1, 57.3 Hz | 22, 17, 6, 11 % | 60 Hz |
| TQ-18 | Touch-to-photon latency and a finger's catch | — | — | — | NOT MEASURED: scenes are scripted; needs touch input and a camera |

**Through a block.** A 120 ms main-thread block begins after eight rAF callbacks of motion
(TB-9 and TB-10: inside the start call's frame). The block judges nothing (`early`) unless the
median run presented at least 4 updates before it; every late block here had at least 4 in every
run. Updates during it are counted from one 60 Hz frame after the block begins; the longest
interval is over intervals overlapping the block. A path keeps presenting **through** it when the
median run presents at least 6 updates during the block with a longest interval of at most
33.4 ms; it **holds** when that interval is at least the block. A block in the starting frame runs
before WebKit commits the new animation, so those two rows report the start latency (start call
to first presented update) and the first update's step from rest instead.

| Row | Path | Scene (5 runs) | Updates before (median, range) | Updates during block (median, range) | Longest interval (range) | Outcome |
|---|---|---|---|---|---|---|
| TB-1 | `waapiFollow` | `follow_late_block` | 10 (9–10) | 11 (11–12) | 10.2–12.1 ms | through |
| TB-2 | `follow` (RAF) | `raf_follow_late_block` | 7 (5–7) | 0 (0–0) | 140.4–145.7 ms | holds |
| TB-3 | `waapiTimeline` | `waapi_timeline_late_block` | 12 (12–13) | 11 (11–12) | 11.1–11.6 ms | through |
| TB-4 | `rafTimeline` | `raf_timeline_late_block` | 7 (6–7) | 0 (0–0) | 128.5–146.9 ms | holds |
| TB-5 | Layout `engine: 'waapi'` | `layout_waapi_late_block` | 9 (9–10) | 11 (11–12) | 10.7–11.5 ms | through |
| TB-6 | Layout `engine: 'raf'` | `layout_raf_late_block` | 5 (4–5) | 0 (0–0) | 136.3–145.6 ms | holds |
| TB-7 | `waapiFollow`, catch right after the block (Q6): longest presented interval from 40 ms before to 60 ms after the catch 19.0, 18.0, 151.2, 16.7 and 18.0 ms, so a **held frame** (criterion: at most 16.7 ms in every run) | `follow_catch_block` | 10 (9–11) | 11 (1–12) | 10.5–151.2 ms | through |
| TB-8 | `waapiFollow`, the same motion with no catch (Q6 baseline): 11.3, 11.0, 10.8, 10.3 and 48.4 ms around the mark | `follow_mark_block` | 10 (9–11) | 11 (7–12) | 10.4–48.4 ms | through |
| TB-9 | `waapiFollow` started in the blocking frame: first update 146.4 ms (144.9–151.7) after the start call, first step 299.3–309.0 device px | `follow_release_block` | — | 0 (0–0) | — | start latency |
| TB-10 | `follow` (RAF) started in the blocking frame: first update 147.4 ms (146.6–150.2) after the start call, first step 20.0–288.0 device px | `raf_follow_block` | — | 0 (0–0) | — | start latency |

**The Q6 catch.** The predetermined held-frame criterion fails: in four of five runs the longest
interval between detected updates is 16.7–19.0 ms, against 10.3–11.3 ms in four baseline runs.
These four catch intervals start 45–50 ms after the catch and end 63–67 ms after it, near the
marker’s turn; each contains a complete capture with motion below the update threshold.
They therefore do not establish a presentation pause at the retarget. The retarget pauses the new
run at its first frame, cancels the old one, and plays the new one from the next animation frame,
but that mechanism is not identified as the cause by these captures. The 151.2 ms catch outlier and
48.4 ms baseline outlier contain no intervening delivered sample, so capture loss and a real
presentation stall cannot be distinguished. The cubic step fit (reported in the session, not
judged) is not used for this verdict; the handoff's spatial error against the analytic trajectory
is not measured and stays unresolved.

**Start latency.** In the evidence session's fifteen scenes that start unblocked and are neither
layout nor View Transitions (`raw_animate_120`, `raw_animate_60`, `css_transition`, `raf_timeline`,
`waapi_timeline`, `follow_release`, `follow_late_block`, `raf_follow_late_block`,
`waapi_timeline_late_block`, `raf_timeline_late_block`, `follow_catch_block`, `follow_mark_block`,
`follow_opacity`, `mixed_paint`, `mixed_layout`), the first presented update follows the start call
by a median of 19.8–31.3 ms per scene (15.0–46.4 ms per run). Layout's scenes take longer:
`layout_waapi` 57.4 ms (49.5–80.6), `layout_waapi_late_block` 62.3 ms (50.4–86.5) and
`layout_raf_late_block` 42.3 ms (34.6–63.8); View Transitions 39.9–48.0 ms. Reported, not judged;
the instrument does not see what the layout start spends that time on. `setupMs` in the records
is the synchronous part of the scene's start function (for some scenes it includes the scene's
own bookkeeping), at 1 ms resolution.

**Outcome.** On this macOS Tauri host, window-capture cadence is in the calibrated 120 Hz class for
core `waapiTimeline`, `waapiFollow` (release, position and opacity) and flat layout
`engine: 'waapi'`, and all three keep presenting through a 120 ms main-thread block after their
motion has started, where their RAF counterparts hold for the whole block. A `waapiFollow` catch
right after the block fails the held-frame criterion (TB-7), but the typical gaps are near the
turn rather than an identified pause at the catch. Its interval share is below the rule (TQ-10);
one raw control (TQ-2) is below the rule by 0.03 points. A block in the same
frame as the start call delays the first update of the native and the RAF path alike (TB-9,
TB-10). The RAF paths present at the web view's own 60 Hz `requestAnimationFrame`, measured in the
page (`raf_probe`); View Transitions, including the browser's own default transition, present at
about 60 Hz, indicating host-level limits in these measured paths, not proving that no alternative
could improve them. Neither physical panel scan-out nor
the rendering thread is directly measured. Other hosts, properties, interaction beds and
native-device input are not qualified. Recommending native as a default path still needs the
owner's acceptance of a bed.

**Layout finding.** Round 1 read layout's `engine: 'waapi'` at 60.1 Hz before `9e4200b5`. The
round-3 diagnostic session (`2026-11-27T09-39-20-638Z`, five runs each, controls 108.6/107.0 and
59.8/59.8 Hz, 0 activations, violations or active, key or main host samples) runs one curve (an
ease-out cubic at 41 evenly spaced stops) both ways: as keyframes at those stops on
`easing: 'linear'`, as the layout realizer bakes its curve, it presents at 110.4 Hz
(`transform`, 63 % at 8.33 ms) and 111.1 Hz (`translate`, 69 %), and as the same stops in a CSS
`linear()` easing at 56.1 and 54.2 Hz (23–26 % at 16.67 ms). A two-keyframe linear motion reads
110.1 Hz on both properties (62 and 64 %); `overflow-anchor: none` (110.6 Hz) and a paused start
(110.2 Hz) have comparable rates. The baked `translate` diagnostic passes the full cadence rule;
baked `transform` and the raw linear, anchoring and paused controls fall below its interval-share
requirement. Its `diag_linearfn_block` blocks in the starting frame, so it reports
only a start latency (146.7 ms) and says nothing about the main thread. This is an association on
this host: it supports the keyframe change but does not identify which thread renders either
path. The realizer bakes its curve into keyframes (same stop grid and ideal piecewise-linear path,
up to serialization rounding) and reads 110.5 Hz (TQ-11). The View Transition observations do not
establish that no future Ani or host change could improve that path.

**Sessions** (records stay outside the repository, under `.trace/ani-native-execution/track_b/runs/`,
each with its console output). Round 3: the evidence session `2026-11-27T09-13-41-216Z` and the
diagnostic session `09-39-20-638Z` above. Invalid round-3 attempts judge nothing: six with the
screen locked (`2026-11-26T16-01-09-302Z` to `18-24-34-166Z`), five under load or with a
calibration capture ended (`2026-11-27T03-49-29-185Z` to `05-47-57-505Z`, one of them also with a
z-order violation), and `08-56-14-221Z` (Screen Recording access withdrawn by macOS during the
session). Round 2 (`2026-11-26T14-20-29-958Z`, `14-27-37-874Z`, and the invalid `13-31-06-203Z`) is
superseded: it lacked the focus, visibility and clock records round 3 keeps, and no row cites it.
Round 1 (`09-51-17` to `10-47-48`) is historical and is not cited by any row: its windows were
ordered to the front, which the no-pop-up rule forbids, and its block windows were estimated from
the first presented update rather than a synchronized clock. The instrument samples window
content, not physical scan-out or necessarily an unobscured screen region.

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
