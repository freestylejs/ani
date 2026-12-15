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
the first spot, scanning from the bottom-left of the screen's **visible
frame** (which leaves out the Dock and the menu bar), that no other app's
window covers (`frame_probe spot`); with no free spot the session aborts: a
window is never raised, and no one's window is moved, to obtain a
measurement. The person keeps such a spot free while a session runs. Every
window of ours is ordered in and out without AppKit's zoom animation, so it
holds its spot from the first check on.

**The session stops at once** on the first problem, whatever is running (a
calibration, a capture, the host): every process it started is ended then
(`Lifetime` in `run.ts`), so a window of ours never stays where it should not
be until a session's end. The sources:

- **The guard** (`frame_probe focus-watch`, decided by `guard.ts`): every
  100 ms a raw check of the window server's list, archived line by line in
  `guard.ndjson`: the screen lock, the frontmost app, the visible frame and,
  front to back, every window of ours and every window overlapping one. A
  check fails when another app's window is **above** one of ours and overlaps
  it (covered), when one of ours is above an overlapping normal window of
  another app, when ours is off the normal level, not at its spot, outside the
  visible frame, or gone while its process runs, when the screen is locked, or
  when a check is skipped or more than 500 ms late (by the probe's own
  counter and clock; a timer of the orchestrator's that is itself held is not
  taken for a silent probe, and the longest such hold is recorded as
  `maxTickMs`). A window of ours goes only once released: the host's when the
  session ends, the calibration panel's after it asks (`closing` on stderr)
  and the orchestrator answers on stdin. The Dock's screen-wide
  layer-20 window is in every list; it draws only outside the visible frame,
  so it is ignored over a window of ours that lies inside it, and nowhere
  else. Every rule has a negative test (`guard.test.ts`).
- **Activations**: the watcher reports every app activation; one of ours
  fails the session. The person's own app switches are recorded, not ours.
- **The host's own state**, every 50 ms (`host_state.ndjson`): the app active,
  the window key or main, any time; not visible to macOS's occlusion test or
  off screen during a capture; or no sample for 500 ms.
- **The calibration panel's own state**, every 50 ms while it runs, archived
  per control (`calibration_<tag>_<hz>.self.ndjson`, with the probe's stderr in
  `.stderr.txt`): the first active, key, main or occluded sample ends the
  control at once (exit 5), which stops the session.

Nothing that runs while the guard does blocks the orchestrator: the host
record is collected before the guard starts, and per-run commands are
asynchronous.

The page also reports its visibility at the start and end of every job and any
change in between; anything but `visible` throughout fails the session, as does
a 30 s stall.

**What the guard can and cannot show.** It samples: a window that comes and
goes between two checks 100 ms apart is not seen, and zero problems in a
session are evidence that none was seen, not a proof that none could occur.
It reads the window server's list, not pixels: a window the list reports with
an alpha of 0 is ignored, and what a system overlay draws inside its frame is
not inspected. It cannot prevent another app from moving a window over ours;
it stops the session when one does.

**The drill** (`node tests/native/run.ts --drill host` or `--drill
calibration`) proves the stop path without disturbing anyone: a copy of the
probe under another name (`ani-guard-drill`, so to the guard "another app")
orders a 120 × 20 pt panel directly above our host window (or the calibration
panel), relative to that window only, so it covers nothing but ours. The drill
reports when the guard first saw the cover, when the session stopped and when
each process running at the stop exited (a window does not outlive its
process); it passes when the stop names the drill's window over ours, comes
within 500 ms of the check that first showed it, and every such process has
exited.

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
| `guard.ts` | The no-pop-up guard's decision on each raw check (`guard.test.ts`) |
| `scene_shapes.ts` | What each scene must report (signal, motion, block, mark), shared by the page and the orchestrator |
| `schedule.ts` | Which jobs a session runs and when the page is loaded afresh (`--base` interleaving, cold then warm rounds; `schedule.test.ts`) |
| `page_server.ts` | The page's HTTP side: the scenes and parse bundles of each side, the job protocol, shared by every host |
| `../browser/base_tree.ts` | The merge base checked out beside the head (`--base`), shared with `bench/perf/ab.ts` |
| `frame_probe/main.swift` | `capture`, `calibrate`, `spot`, `display`, `focus-watch`, `drill` |
| `tauri_host/` | The host: one Tauri window, Tauri's default web view, no private API; reports its own state |

## The optimization session

`--session optimization` is the device gate of the native-grade optimization
(`packages/layout/NATIVE_QUALITY.md`, "Optimization device gate"). Its `opt_*`
scenes carry a page-side frame probe (per frame: the rAF stamp, the script
time to the frame's last callback and the main-thread time to the task after
the frame's rendering update) and run cold, in a page that has never parsed
the library, then warm. With `--base <revision>` each job runs against the
merge base's sources too, the sides interleaved round by round; a scene that
needs an export the base lacks, or an option it ignores (`waapiFollow`'s
`retarget: 'compose'`), reports it as unavailable on that side. The six
`opt_follow_retarget_*` scenes mark the end of the retarget's task (its block
included): the capture's longest interval near it and the step fit are read
there, and their steady window starts there. They draw the follower's
translateY along the strip through a static `rotate(-90deg) scale(0.5)`
ancestor, so one device px of the capture is one px of the follower.
`--profile promotion|low-end` picks the targets the summary checks. The
probe is a main-thread proxy on the page clock; on the macOS host the capture
adds what was presented.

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
