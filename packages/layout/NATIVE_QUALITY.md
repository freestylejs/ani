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

### Optimization device gate (session C)

The native-grade optimization (`perf/native-grade-animation`, plan item 6) is re-measured on a
device by the native harness's `optimization` session, the head interleaved with its merge base:

```
node tests/native/run.ts --session optimization --base <merge-base> --profile promotion
node tests/native/run.ts --session optimization --base <merge-base> --profile low-end
```

`--base` checks the merge base out beside the head (`tests/browser/base_tree.ts`, the same
authority as `bench/perf/ab.ts --base`) and builds the same scenes against it; a scene that
needs an export the base lacks, or an option it ignores (`retarget: 'compose'`), reports it as
unavailable on that side. Each scene runs cold first (a freshly loaded page that has never
parsed the library) and then warm, and reports
p95 and maximum frame time, dropped frames at 60 Hz, 120 Hz and the page's own rate
(`raf_probe`), the command to the end of its first frame, and, on the macOS Tauri host, the
presented intervals and the command to the first presented update.

| Scene | What it drives | Desktop Node figure it should confirm on a device (before → after) |
|---|---|---|
| `opt_follow_drag_n1_b0`, `…_n50_…`, `…_n300_…` (bounce 0 and 0.2) | `follow` × N with translateX, translateY and scale, a new target every frame from a scripted finger | retarget at N=300: 7.8 → 1.8 ms (bounce 0), 6.1 → 2.7 ms (bounce 0.2) per frame |
| `opt_layout_shuffle_n300` | a layout group of 300, a shuffle with a size change in one flush | 39 to 56 → 12 to 20 ms per flush (cold) |
| `opt_raf_timeline_n300` | `rafTimeline` bound to 300 elements | 254 → 131 µs per frame |
| `opt_layout_settled_n2000` | 1800 settled and 200 live layout nodes | 811 → 138 µs per frame |
| `opt_parse_layout`, `opt_parse_core_raf_minimal` | the bundle's parse and first call (R4) | not measured yet |
| `opt_follow_retarget_replace_block{0,50,120}`, `opt_follow_retarget_compose_block{0,50,120}` | `waapiFollow` translateY, a 600 px reversal on a 0.35 s, bounce 0.3 spring retargeted 150 ms after its start, then a main-thread block of 0, 50 or 120 ms; `retarget: 'replace'` against `'compose'` (core §11.15 to §11.19) | not measured yet (Chromium and WebKit browser cases cover continuity, not cadence) |

Targets (derived from the goal, to be confirmed on hardware; **not results**):

- **promotion** (recent ProMotion iPhone, DQ-1): warm p95 main-thread frame time within one
  120 Hz frame (8.3 ms), no dropped frame in the steady window at the page's own rate, and the
  command to the end of its first frame within two refresh intervals.
- **low-end** (60 Hz iPhone, DQ-2): the same at 16.7 ms per frame.
- **parse**: the cold parse plus first call of each bundle within one frame of the profile.
- **retarget** (`opt_follow_retarget_*`): no presented step and no stall at the retarget under
  `'compose'` (the largest presented interval through the block within two refresh intervals of the
  profile), on iOS before and after 27.3 (core §13.2); `'replace'` is reported beside it.

Status: **BLOCK** for every scene, for the reasons of DQ-1 and DQ-2 above: no device has run
the session. The figures in the table are desktop Node measurements of the PR's own review, a
guide to what the device should show, never device evidence.

## Tauri host record (macOS)

Track B, platform checkpoint B2 for **macOS Tauri**. These rows are their own identity: a Tauri app
on the system WKWebView, measured at the window server. They are not filled from Safari, Playwright
WebKit or the browser proxies, and they say nothing about iOS, where the device record above stays
BLOCK. Harness and method: `tests/native/README.md` (`pnpm test:native`). Every number below comes
from the round-4 sessions: the evidence session `2026-11-27T16-39-56-091Z` (25 scenes × 5 runs) and,
for the layout finding, the diagnostic session `2026-11-27T16-49-10-805Z` (9 scenes × 5 runs), both
measured with the tool windows ordered behind every other window inside a free spot of the screen's
visible frame, under the two-way window guard, and judged by criteria fixed before either ran.

**Host.** MacBook Pro 14" (Mac14,9, M2 Pro), built-in Liquid Retina XDR ProMotion display in its
120 fps mode (`modeRefreshRate` 120, minimum refresh interval 8.33 ms), DPR 2,
macOS 27.2.1 (26B131), system WebKit 22625.2.8.11.9, Tauri 2.12.7 (wry 0.57.4, tao 0.37.3) with its default
web view (no preference, no private API), AC power, Low Power Mode off, thermal state 1 (fair) in
every run with no thermal warning, 1-minute load average 10.3 to 20.2 during the evidence scenes
(11.9 to 17.1 in the diagnostic session). Source revision `a418b5d8`, clean tree, production
esbuild bundle; each session records the SHA-256 of the bundle and of both native tools.
Instrument: a ScreenCaptureKit window stream at a 1/120 s minimum frame interval, 2× scale, a 20 pt
strip of a 480 × 40 pt window at a free spot inside the screen's visible frame (AppKit 4,57); a
presented update is a complete frame whose marker edge moved more than 0.25 device px (luminance
0.2 for opacity). Page instants (start call, block, catch) are mapped onto the capture's
display-time axis through a wall-clock reading bracketed by mach-clock readings before and after
each capture; each run keeps its uncertainty bound (the brackets, the two clocks' drift over the
capture and three 1 ms page-timer readings): 3.01–3.20 ms in all 125 evidence runs (3.02–3.03 ms in
the 45 diagnostic runs).

**Rule.** Judged against the same session's controls: the instrument reads its own 120 Hz
display-link control at 111.2 and 111.6 Hz (before and after the scenes) and its 60 Hz control at
59.4 and 60.0 Hz; a session is valid only with both 120 Hz readings at least 95 Hz and both 60 Hz
readings within 54–63 Hz, a complete run, a page visible throughout every job, no activation of
either tool, no active, key or main sample of the host (7,250 samples), and no window-guard problem
(4,271 checks every 100 ms: no window of another app over ours and none of ours over another app's,
ours in place, at the normal level, inside the visible frame and present, the screen unlocked, no
check missing or late); this one had none of any. A row's **120 Hz** class requires its median over
five runs to be at least 90 % of the lower 120 Hz reading (100.1 Hz) and 1.5 × the higher 60 Hz
reading (90.0 Hz), with a median of at least 65 % of intervals at 8.33 ± 1 ms and at most 10 % at
16.67 ± 1 ms, counted from the first presented update to the end of the scene's fast window.
**BELOW RULE** labels a row that meets both rate conditions and the 16.67 ms limit but has fewer
than 65 % of its intervals at 8.33 ms. **60 Hz** labels rows that fail both rate conditions and have
cadence near or below the 60 Hz control (a hold inside the window lowers the rate further), with
the measured rate given. **NOT MEASURED** names unavailable evidence. In this session the 120 Hz
control itself had 86.0 and 86.5 % of its intervals at 8.33 ms (round 3, at load 18–35: 66 and
72 %).

| Row | Path | Scene (5 runs) | Median rate | At 8.33 ms | Status |
|---|---|---|---|---|---|
| TQ-1 | Raw `element.animate` on `transform`, 1/120 s keyframes (control) | `raw_animate_120` | 112.4 Hz | 82 % | 120 Hz |
| TQ-2 | Raw `element.animate`, 1/60 s keyframes (control) | `raw_animate_60` | 112.9 Hz | 86 % | 120 Hz |
| TQ-3 | CSS transition on `transform` (control) | `css_transition` | 113.2 Hz | 87 % | 120 Hz |
| TQ-4 | Core `waapiTimeline` | `waapi_timeline` | 112.9 Hz | 87 % | 120 Hz |
| TQ-5 | Core `waapiFollow` release with velocity (Q1) | `follow_release` | 110.1 Hz | 86 % | 120 Hz |
| TQ-6 | `waapiFollow` started in a frame that then blocks 120 ms (first-frame control; see TB-9) | `follow_release_block` | 113.6 Hz | 86 % | 120 Hz |
| TQ-7 | `waapiFollow`, 120 ms block after eight rAF callbacks (see TB-1) | `follow_late_block` | 112.3 Hz | 86 % | 120 Hz |
| TQ-8 | `waapiTimeline`, 120 ms block after eight rAF callbacks (see TB-3) | `waapi_timeline_late_block` | 112.9 Hz | 85 % | 120 Hz |
| TQ-9 | Layout `engine: 'waapi'`, 120 ms block after eight rAF callbacks (see TB-5) | `layout_waapi_late_block` | 112.8 Hz | 80 % | 120 Hz |
| TQ-10 | `waapiFollow` catch handled right after a 120 ms block (Q6, scripted; see TB-7) | `follow_catch_block` | 109.2 Hz | 79 % | 120 Hz |
| TQ-11 | Layout `engine: 'waapi'`, physical spring (Q2) | `layout_waapi` | 112.6 Hz | 87 % | 120 Hz |
| TQ-12 | `waapiFollow` on `opacity` (Q3) | `follow_opacity` | 111.0 Hz | 86 % | 120 Hz |
| TQ-13 | Marker left-edge cadence with `transform` mixed with `border-radius` or `width` in one effect (Q4) | `mixed_paint`, `mixed_layout` | 112.3, 113.3 Hz | 84, 87 % | 120 Hz |
| TQ-14 | Core `rafTimeline`; the web view's own `requestAnimationFrame` runs at 60.0 Hz (`raf_probe`, five runs 60.0–60.1 Hz) | `raf_timeline`, `raf_timeline_late_block` | 55.1, 50.8 Hz | 9, 8 % | 60 Hz |
| TQ-15 | Core `follow` (RAF) release with a 120 ms block | `raf_follow_block`, `raf_follow_late_block` | 55.1, 42.2 Hz | 10, 7 % | 60 Hz |
| TQ-16 | Layout `engine: 'raf'`, 120 ms block after eight rAF callbacks | `layout_raf_late_block` | 44.2 Hz | 13 % | 60 Hz |
| TQ-17 | View Transitions: the browser's default transition, the raw transition retimed to `linear` and to CSS `linear()`, and layout's `viewTransition` | `vt_raw_default`, `vt_raw_linear`, `vt_raw_linearfn`, `vt_ani` | 60.0, 59.6, 52.6, 56.2 Hz | 11, 17, 0, 17 % | 60 Hz |
| TQ-18 | Touch-to-photon latency and a finger's catch | — | — | — | NOT MEASURED: scenes are scripted; needs touch input and a camera |

**Through a block.** A 120 ms main-thread block begins after eight rAF callbacks of motion
(TB-9 and TB-10: inside the start call's frame). The block judges nothing (`early`) unless the
median run presented at least 4 updates before it; every late block here had at least 5 in every
run. Updates during it are counted from one 60 Hz frame after the block begins; the longest
interval is over intervals overlapping the block. A path keeps presenting **through** it when the
median run presents at least 6 updates during the block with a longest interval of at most
33.4 ms; it **holds** when that interval is at least the block. A block in the starting frame runs
before WebKit commits the new animation, so those two rows report the start latency (start call
to first presented update) and the first update's step from rest instead.

| Row | Path | Scene (5 runs) | Updates before (median, range) | Updates during block (median, range) | Longest interval (range) | Outcome |
|---|---|---|---|---|---|---|
| TB-1 | `waapiFollow` | `follow_late_block` | 11 (10–12) | 11 (11–12) | 10.4–11.5 ms | through |
| TB-2 | `follow` (RAF) | `raf_follow_late_block` | 6 (6–6) | 0 (0–0) | 133.3–149.8 ms | holds |
| TB-3 | `waapiTimeline` | `waapi_timeline_late_block` | 13 (12–13) | 12 (11–12) | 9.5–11.1 ms | through |
| TB-4 | `rafTimeline` | `raf_timeline_late_block` | 7 (5–7) | 0 (0–0) | 140.6–142.6 ms | holds |
| TB-5 | Layout `engine: 'waapi'` | `layout_waapi_late_block` | 9 (9–10) | 12 (11–12) | 8.8–11.5 ms | through |
| TB-6 | Layout `engine: 'raf'` | `layout_raf_late_block` | 6 (5–6) | 0 (0–0) | 140.3–145.4 ms | holds |
| TB-7 | `waapiFollow`, catch right after the block (Q6): longest presented interval from 40 ms before to 60 ms after the catch 9.3, 17.5, 17.2, 17.9 and 17.4 ms, so a **held frame** by the criterion (at most 16.7 ms in every run) | `follow_catch_block` | 11 (10–11) | 11 (11–12) | 9.2–12.5 ms | through |
| TB-8 | `waapiFollow`, the same motion with no catch (Q6 baseline): 11.3, 10.3, 10.7, 11.1 and 11.5 ms around the mark | `follow_mark_block` | 11 (11–11) | 12 (12–12) | 10.3–12.2 ms | through |
| TB-9 | `waapiFollow` started in the blocking frame: first update 144.3 ms (139.6–155.9) after the start call, first step 298.1–319.4 device px | `follow_release_block` | — | 0 (0–0) | — | start latency |
| TB-10 | `follow` (RAF) started in the blocking frame: first update 146.7 ms (143.4–148.9) after the start call, first step 265.0–294.2 device px | `raf_follow_block` | — | 0 (0–0) | — | start latency |

**The Q6 catch.** The predetermined held-frame criterion fails: in four of five runs the longest
interval between detected updates is 17.2–17.9 ms, against 10.3–11.5 ms in all five baseline runs.
These four catch intervals start 46–51 ms after the catch and end 64–68 ms after it, near the
marker’s turn; each contains one complete capture with motion below the update threshold. The
interval spanning the catch itself is 8.4–9.3 ms in every run (baseline 8.5–11.3 ms). They
therefore do not establish a presentation pause at the retarget. The retarget pauses the new run
at its first frame, cancels the old one, and plays the new one from the next animation frame, but
that mechanism is not identified as the cause by these captures. The cubic step fit (reported in
the session, not judged) is not used for this verdict; the handoff's spatial error against the
analytic trajectory is not measured and stays unresolved.

**Start latency.** In the evidence session's fifteen scenes that start unblocked and are neither
layout nor View Transitions (`raw_animate_120`, `raw_animate_60`, `css_transition`, `raf_timeline`,
`waapi_timeline`, `follow_release`, `follow_late_block`, `raf_follow_late_block`,
`waapi_timeline_late_block`, `raf_timeline_late_block`, `follow_catch_block`, `follow_mark_block`,
`follow_opacity`, `mixed_paint`, `mixed_layout`), the first presented update follows the start call
by a median of 18.5–32.5 ms per scene (14.6–40.3 ms per run). Layout's scenes take longer:
`layout_waapi` 53.0 ms (47.7–65.4), `layout_waapi_late_block` 51.0 ms (50.0–67.0) and
`layout_raf_late_block` 40.5 ms (36.0–47.5); View Transitions 34.6–42.0 ms. Reported, not judged;
the instrument does not see what the layout start spends that time on. `setupMs` in the records
is the synchronous part of the scene's start function (for some scenes it includes the scene's
own bookkeeping), at 1 ms resolution.

**Outcome.** On this macOS Tauri host, window-capture cadence is in the calibrated 120 Hz class for
core `waapiTimeline`, `waapiFollow` (release, position, opacity and the Q6 catch scene) and flat
layout `engine: 'waapi'`, and all three keep presenting through a 120 ms main-thread block after
their motion has started, where their RAF counterparts hold for the whole block. A `waapiFollow`
catch right after the block fails the held-frame criterion (TB-7), but the longest gaps are near
the turn rather than an identified pause at the catch. Those runs used the default `retarget:
'replace'`; `retarget: 'compose'` (core §11.15), which keeps the motion on the animation engine
across the retarget, is the remedy under test in session C (`opt_follow_retarget_*`), unmeasured here. Every raw and CSS control is in the 120 Hz
class; the two BELOW RULE rows of round 3 (TQ-2, TQ-10), measured at higher load with a 120 Hz
control of 66–72 % at 8.33 ms, are not repeated here. A block in the same frame as the start call
delays the first update of the native and the RAF path alike (TB-9, TB-10). The RAF paths present
at the web view's own 60 Hz `requestAnimationFrame`, measured in the page (`raf_probe`); View
Transitions, including the browser's own default transition, present at about 60 Hz, indicating
host-level limits in these measured paths, not proving that no alternative could improve them.
Neither physical panel scan-out nor the rendering thread is directly measured. Other hosts,
properties, interaction beds and native-device input are not qualified. Recommending native as a
default path still needs the owner's acceptance of a bed.

**Layout finding.** Round 1 read layout's `engine: 'waapi'` at 60.1 Hz before `9e4200b5`. The
round-4 diagnostic session (`2026-11-27T16-49-10-805Z`, five runs each, controls 109.9/109.5 and
60.0/60.0 Hz, no activation, active, key or main host sample, or window-guard problem in 1,544
checks) runs one curve (an ease-out cubic at 41 evenly spaced stops) both ways: as keyframes at
those stops on `easing: 'linear'`, as the layout realizer bakes its curve, it presents at 112.2 Hz
(`transform`, 83 % at 8.33 ms) and 112.7 Hz (`translate`, 85 %), and as the same stops in a CSS
`linear()` easing at 57.0 and 55.0 Hz (51 and 46 % at 16.67 ms). A two-keyframe linear motion reads
112.5 and 112.6 Hz (85 and 84 %); `overflow-anchor: none` (112.9 Hz) and a paused start
(112.9 Hz) have comparable rates. In this session the baked diagnostics and the linear, anchoring
and paused controls all pass the full cadence rule (in round 3's diagnostic session, at 120 Hz control shares of 70 and 65 %,
all but baked `translate` fell below the interval-share requirement). Its `diag_linearfn_block`
blocks in the starting frame, so it reports only a start latency (150.2 ms) and says nothing about
the main thread. This is an association on this host: it supports the keyframe change but does
not identify which thread renders either path. The realizer bakes its curve into keyframes (same
stop grid and ideal piecewise-linear path, up to serialization rounding) and reads 112.6 Hz
(TQ-11). The View Transition observations do not establish that no future Ani or host change could
improve that path.

**Sessions** (records stay outside the repository, under `.trace/ani-native-execution/track_b/runs/`,
each with its console output and its raw window-guard checks, `guard.ndjson`). Round 4: the
evidence session `2026-11-27T16-39-56-091Z` and the diagnostic session `16-49-10-805Z` above, each
valid at its first attempt, after the guard's cover drills (`track_b/drill/`, every attempt kept)
passed at the same revision. Round 3 (`2026-11-27T09-13-41-216Z`, `09-39-20-638Z`) and round 2
(`2026-11-26T14-20-29-958Z`, `14-27-37-874Z`) are superseded: their window guard checked one overlap
direction only (round 2 also lacked the focus, visibility and clock records), and no row cites
them; their invalid attempts judge nothing.
Round 1 (`09-51-17` to `10-47-48`) is historical and is not cited by any row: its windows were
ordered to the front, which the no-pop-up rule forbids, and its block windows were estimated from
the first presented update rather than a synchronized clock. The instrument samples window
content, not physical scan-out; the guard samples the window server's list every 100 ms, not
pixels, so its zero problems mean none seen, not that none could occur.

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
