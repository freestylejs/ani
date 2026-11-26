# Track B: real-host presentation (macOS Tauri)

Measures what macOS actually composites when Ani animates inside a Tauri app
(the system WKWebView) on a 120 Hz display. It is device evidence, not a
browser proxy: the numbers come from the window server's frames, not from
`requestAnimationFrame` or the DOM. The record it produces is the macOS Tauri
row of `packages/layout/NATIVE_QUALITY.md` (Track B).

```sh
node tests/native/run.ts [--runs N] [--scene name ...] [--out DIR]
```

Needs macOS with a ProMotion (120 Hz) display, Xcode command-line tools
(`swiftc`), a Rust toolchain (`cargo`) and Screen Recording permission for the
terminal that runs it. The two native tools are built on first use and rebuilt
when their sources change; neither binary is committed. Output goes to
`.trace/ani-native-execution/track_b/runs/<time>/` by default: one NDJSON frame
log per run and `results.json` (host record, calibration, per-scene verdicts,
app activations).

## Nothing pops up

The host and the probe never take anything from the person at the machine.
Both windows are 480 × 40 pt, borderless, click-through, never focused, at the
normal level and ordered **behind every other window** (`orderBack`). The probe
is a `.prohibited` app, which can never become active. The host launches
`.prohibited` too, so the activation request tao makes when an app finishes
launching cannot activate it; it becomes an accessory app (no Dock icon) only
once its event loop runs, and orders its window in 300 ms later. They open at
the first spot, scanning from the bottom-left, that no other app's window
covers (`frame_probe spot`); with no free spot the session aborts: a window is
never raised to obtain a measurement.

Three records guard it, and any fault in one fails the session:

- **The host's own state**, every 50 ms (`host_state.ndjson`): the app active,
  the window key or main, and whether macOS's occlusion test sees any part of
  the window (what WebKit's page visibility follows) and it is on screen. Any
  active, key or main sample fails; so does an occluded or off-screen sample,
  or a gap over 500 ms, during a capture.
- **The calibration panel's own state**, every 50 ms while it runs: active,
  key, main or occluded fails the calibration, and with it the session.
- **The watcher** (`frame_probe focus-watch`): every app activation, and the
  window list every 100 ms (one of our windows above the normal level, or
  above an overlapping window of another app, is a violation), with a 1 s
  heartbeat; an activation of ours, a violation, or a heartbeat gap over 2.5 s
  fails the session.

The page also reports its visibility at the start and end of every job and any
change in between; anything but `visible` throughout fails the session, as does
a 30 s stall.

## How a session runs

1. **Calibration before.** The probe animates its own window from a display
   link at 120 Hz and at 60 Hz and measures them with the same instrument.
2. **Scenes.** The orchestrator serves a production bundle of `scenes.ts` to the
   host. For each job the page builds the scene at rest, the orchestrator starts
   a ScreenCaptureKit stream of the host window (1/120 s minimum frame
   interval, 2× scale, a 20 pt strip), and the page starts the motion.
3. **Calibration after**, then one verdict per scene.

Each capture prints a wall-clock reading bracketed by two mach-clock readings
before the stream starts and again after it stops. The page reports its start
call, block and catch in its own clock (`performance.timeOrigin +
performance.now()`, 1 ms resolution in WebKit) and that clock's offset from
`Date.now()` at the start, so each instant is mapped onto the display-time
axis. Every result keeps both clock pairs, the raw page instants, the mapped
instants, the judged window and an uncertainty bound (brackets, the clocks'
drift over the capture, and three 1 ms timer readings), with the raw rAF stamps
of the RAF scenes and the run's display mode, power, thermal state and load,
so every derived number can be recomputed from the archive. A missing clock
pair, offset, start, block or catch instant fails the session; nothing is
estimated in its place.

From those: the start latency (start call → first presented update) and the
first update's step from rest; for a block, the updates presented before it,
those presented during it (from one 60 Hz frame after it began) and the
longest interval over it; at a catch, the longest presented interval around
it. `setupMs` is the synchronous part of the scene's start function (for some
scenes it includes the scene's own bookkeeping), at 1 ms resolution.

`frame_probe` reads, per captured frame, the marker's left edge (sub-pixel,
device px) and the strip's mean luminance. A **presented update** is a
complete frame whose edge moved by more than 0.25 px (or luminance by more
than 0.2). Cadence is judged from the first presented update to the end of the
scene's fast window, which the scene states from its start call (Q6: from the
catch).

## Decision rule

The instrument reads a known 120 Hz source at about 100–115 Hz (it drops a few
percent of frames) and a 60 Hz source at 57–60 Hz, so the rule is relative to
the same session's controls (`PLAN_B.md` in the trace folder):

- median rate over ≥ 3 runs ≥ 90 % of the lower 120 Hz control reading and
  ≥ 1.5 × the higher 60 Hz control reading;
- median share of intervals at 8.33 ± 1 ms ≥ 65 %, at 16.67 ± 1 ms ≤ 10 %;
- both 120 Hz controls must read at least 95 Hz and both 60 Hz controls
  must read 54–63 Hz;
- a complete session that passes every record above.
  Fewer than three runs produce diagnostics only.

Two more criteria, fixed before the round-3 sessions (`PLAN_B.md`):

- **Through a block** (the `*_late_block` pairs and Q6's scenes, a 120 ms block
  after eight rAF callbacks): the block judges nothing (`early`) unless the
  median run presented at least 4 updates before it. Otherwise a path keeps
  presenting through it when the median run presents ≥ 6 updates during the
  block and its longest interval over the block is ≤ 33.4 ms; it holds when
  that interval is at least the block. A block inside the first rAF callback
  (`follow_release_block`, `raf_follow_block`, `diag_linearfn_block`) runs
  before WebKit commits the animation, so those scenes report start latency
  and first step instead.
- **Q6 catch** (`follow_catch_block`): no held frame when every run's longest
  presented interval from 40 ms before to 60 ms after the catch is ≤ 16.7 ms,
  read from the presented updates directly. The cubic step fit is reported
  against `follow_mark_block` (no catch) and is not judged: its noise floor is
  several device px in the fast part of the spring, and no analytic reference
  trajectory is compared.

## Files

| File | Role |
|---|---|
| `run.ts` | Orchestrator: toolchain, host record, calibration, page server, capture, verdicts |
| `scenes.ts` | The scenes, run in the web view (`--scene` also accepts the `diag_*` scenes) |
| `analyze.ts` | Frame log reader, cadence, the Q6 step fit; `node analyze.ts <log> [position\|luma]` |
| `frame_probe/main.swift` | `capture`, `calibrate`, `spot`, `display`, `focus-watch` |
| `tauri_host/` | The host: one Tauri window, Tauri's default web view, no private API; reports its own state |

## What it does not prove

Touch-to-photon latency (scenes are scripted, not touched), other devices or
WebViews (iOS WKWebView, Android WebView, WebView2), energy and thermal cost.
The desktop-independent window capture samples window content at the window
server, not necessarily visible pixels of an unobscured screen region, and does
not see physical scan-out. Its edge/luminance threshold measures detectable
changes, not every refresh or the update cadence of every property. It cannot
identify the rendering thread. The records see their own apps' state and the
window list, not another app's key window; macOS's occlusion test passes while
any part of a window is visible.
