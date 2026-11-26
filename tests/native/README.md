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
normal level and ordered **behind every other window** (`orderBack`); the host
is an accessory app that never asks to be activated over another app, the
probe a `.prohibited` app. They open at the first spot, scanning from the
bottom-left, that no other app's window covers (`frame_probe spot`); where
another window covers them they are simply not seen. With no free spot the
session aborts: a window is never raised to obtain a measurement.

A watcher (`frame_probe focus-watch`) records every app activation and samples
the window list every 100 ms: one of our windows above the normal level, or
above an overlapping window of another app, is a violation. An activation, a
violation, a page that is not `visible` (a covered window is hidden to WebKit)
or a 30 s stall fails the session. The watcher cannot read another app's key
window; activation of our apps, which focus would need, is what it guards.

## How a session runs

1. **Calibration before.** The probe animates its own window from a display
   link at 120 Hz and at 60 Hz and measures them with the same instrument.
2. **Scenes.** The orchestrator serves a production bundle of `scenes.ts` to the
   host. For each job the page builds the scene at rest, the orchestrator starts
   a ScreenCaptureKit stream of the host window (1/120 s minimum frame
   interval, 2× scale, a 20 pt strip), and the page starts the motion.
3. **Calibration after**, then one verdict per scene.

Each capture prints one reading of the mach clock and wall time; the page
reports its start call, block and catch in wall time (`performance.timeOrigin +
performance.now()`), so they are placed on the display-time axis to about
±2 ms. That gives each run its start latency (start call → first presented
update), the updates presented during a block (counted from one 60 Hz frame
after it began) with the longest interval over it, and the held-frame check at
a catch. The synchronous cost of the start call is recorded as well.

`frame_probe` reads, per captured frame, the marker's left edge (sub-pixel,
device px) and the strip's mean luminance. A **presented update** is a
complete frame whose edge moved by more than 0.25 px (or luminance by more
than 0.2). Cadence is judged over the scene's fast window from its first
presented update.

## Decision rule

The instrument reads a known 120 Hz source at about 100–112 Hz (it drops a few
percent of frames) and a 60 Hz source at 57–60 Hz, so the rule is relative to
the same session's controls (`PLAN_B.md` in the trace folder):

- median rate over ≥ 3 runs ≥ 90 % of the lower 120 Hz control reading and
  ≥ 1.5 × the higher 60 Hz control reading;
- median share of intervals at 8.33 ± 1 ms ≥ 65 %, at 16.67 ± 1 ms ≤ 10 %;
- both 120 Hz controls must read at least 95 Hz and both 60 Hz controls
  must read 54–63 Hz (the lower bound is a conservative trial-7 validity
  correction; it cannot upgrade an earlier observation);
- a complete session with a valid watcher record, no tool activation and no
  z-order violation.
  Fewer than three runs produce diagnostics only.

Two more criteria, fixed before the round-2 sessions (`PLAN_B.md`):

- **Through a block** (the `*_late_block` pairs and Q6's scenes, a 120 ms block
  after four frames of motion): a path keeps presenting through it when the
  median run presents ≥ 6 updates during the block and its longest interval
  over the block is ≤ 33.4 ms; it holds when that interval is at least the
  block. A block inside the first rAF callback (`follow_release_block`,
  `raf_follow_block`) runs before WebKit commits the animation, so those scenes
  report start latency instead.
- **Q6 catch** (`follow_catch_block`): no held frame when every run's longest
  presented interval from 40 ms before to 60 ms after the catch is ≤ 16.7 ms.
  The cubic step fit is reported against `follow_mark_block` (no catch) and is
  not judged: its noise floor is several device px in the fast part of the
  spring.

## Files

| File | Role |
|---|---|
| `run.ts` | Orchestrator: toolchain, host record, calibration, page server, capture, verdicts |
| `scenes.ts` | The scenes, run in the web view (`--scene` also accepts the `diag_*` scenes) |
| `analyze.ts` | Frame log reader, cadence, the Q6 step fit; `node analyze.ts <log> [position\|luma]` |
| `frame_probe/main.swift` | `capture`, `calibrate`, `focus-watch` |
| `tauri_host/` | The host: one Tauri window, Tauri's default web view, no private API |

## What it does not prove

Touch-to-photon latency (scenes are scripted, not touched), other devices or
WebViews (iOS WKWebView, Android WebView, WebView2), energy and thermal cost.
The desktop-independent window capture samples window content at the window
server, not necessarily visible pixels of an unobscured screen region, and does
not see physical scan-out. Its edge/luminance threshold measures detectable
changes, not every refresh or the update cadence of every property. It cannot
identify the rendering thread.
