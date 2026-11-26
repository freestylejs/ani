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

The host and the probe never take focus from the person at the machine. The
host is an accessory app that never asks to be activated over another app; its
window is undecorated, unfocusable, click-through, auxiliary (outside Stage
Manager) and ordered in with `orderFrontRegardless` at the bottom-left of the
work area. The probe's calibration window is a non-activating panel of a
`.prohibited` app. A focus watcher records every app activation during the
session; any activation of the host or the probe fails the run.

## How a session runs

1. **Calibration before.** The probe animates its own window from a display
   link at 120 Hz and at 60 Hz and measures them with the same instrument.
2. **Scenes.** The orchestrator serves a production bundle of `scenes.ts` to the
   host. For each job the page builds the scene at rest, the orchestrator starts
   a ScreenCaptureKit stream of the host window (1/120 s minimum frame
   interval, 2× scale, a 20 pt strip), and the page starts the motion.
3. **Calibration after**, then one verdict per scene.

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
- no activation of the host or the probe.

Q6 (`follow_catch_block`) also reports the presented path's step at the catch:
a cubic fitted to each side of the catch, compared at the split, in device px
and px/s, against the same release with no catch (`follow_mark_block`).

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
The capture runs at the window server, after composition, and does not see the
panel's own scan-out.
