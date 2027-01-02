# @freestylejs/ani-core: Architecture

Status: normative for `@freestylejs/ani-core` 3.0.0. Program authority: the Ani v1 strategy (P8). Order of authority
(program G2): this document > NATIVE_QUALITY.md > README / docs > comments. Each rule has an id
(`C-x.y`); tests name the rule they pin.

Units, everywhere in Ani: **durations, delays and intervals are seconds; timestamps are milliseconds** (the platform's
`performance.now()` / event `timeStamp` domain); velocities are units per second.

## 1. Purpose and boundaries

### 1.1 Numbers only (C-1.1)
Core computes numbers over time and draws them on the elements it is given. It knows nothing about layout boxes or
pointers. The only DOM it touches is the style of a bound element and the reduced-motion and visibility sources it is
given.
- There are two engines: the frame clock (`ani.frames`), and the document timeline (`ani.browser`, §6.5). The caller
  names one, or core chooses, motion by motion (§6.8). Both read the same lanes, so a program does not change with its
  engine.
- Developer warnings are measured facts (§9). A guess is never printed.

### 1.2 Entries (C-1.2)
| Entry | Holds | Guarantee |
|---|---|---|
| `@freestylejs/ani-core` | `ani`, one name for everything a motion is written with (§6), the clock, errors | semver; exact declaration snapshot |
| `@freestylejs/ani-core/ani` | the names of `ani` one by one, for `import * as ani` where a bundler does not shake the members of a re-exported namespace (esbuild) | semver; snapshot |
| `@freestylejs/ani-core/engine` | `channel` and `FrameEngine` (§4, §5), for a renderer of your own | semver; snapshot |
| `@freestylejs/ani-core/values` | value codecs | semver; snapshot |
| `@freestylejs/ani-core/testing` | `createManualClock`, `resetDefaultClock` | semver; snapshot |
| `@freestylejs/ani-core/adapter` | what sibling `@freestylejs/*` packages need: the warning channel, `createAniError`, the links of a component (§6.6), `physics` and the timing functions of layout, and its settle bounds (`sharedSpring`, `dampingGap`, `SETTLE_POSITION`, `SETTLE_SPEED`, `MAX_SETTLE`), `decimal`, the text of a number (§6.4) | stable within one release of the lockstep group only; not an application API |

`package.json` lists every entry explicitly; there is no wildcard subpath. Every other module is private.

### 1.3 Object model (C-1.3)
```
physics (pure)      spring, its settle time · perceptual              no clock, no DOM
Channel (pure)      legs of closed-form motion on its owner's time    no clock, no DOM
Clock               frames, phases, time, reduced motion, visibility
FrameEngine         a numbers-first renderer on a Clock (abstract)    subscribes only while something moves
motion              ani.value / ani.list and their timelines on either engine (§6)
```
Imports point downward only. `Channel` depends on physics, and `FrameEngine` on the clock and `Channel`. `motion` depends
on the clock, the closed forms and settling of §3 and the grids of §7, and not on `Channel` or `FrameEngine`.

### 1.4 Module scope (C-1.4)
Importing a module runs nothing a bundler must keep. A module-level binding is a literal, numeric arithmetic, or a
construction or call annotated `/*@__PURE__*/` (a typed scratch array, the shared registry and clock, a frozen
default, a table built by a function); there is no module-level loop, static class initializer or property read. So
a consumer bundles only what it reaches: `ani.value` alone carries no list. It carries both engines, since it chooses between them (§6.8). The annotations change no runtime value. Gate: `bench/size/size.test.ts` bundles a bare
import of every production entry of core, gesture and the framework bindings with every module taken as having side
effects, and fails on anything beyond numeric constants; the size entries `adapter-*` and `gesture-kinematics` hold
the resulting bundles.

## 2. Time

### 2.1 Domains and first updates (C-2.1)
`clock.now()` is milliseconds in the frame timestamps' domain. `update(dt)` receives seconds, lag-smoothed, capped
by `maxDeltaTime` and multiplied by `timeScale`. The first update of a subscriber follows exactly one of these rules
(decisions D7/D9; layout's release and retarget rules R1 are layout's and unchanged):

| Case | First `dt` |
|---|---|
| arming an idle clock | the frame delta from the arming instant (an ordinary first frame) |
| joining a running clock (an ordinary join) | the time from the subscribe instant to the frame being run, lag-smoothed and scaled like any delta |
| an explicit time origin (a motion that starts at rest, layout R1) | `startDelta(origin)`: the time from the origin to that frame, at most one ordinary frame, capped and scaled. The part of a frame an idle clock starts in never makes that less |
| a clock without `now`/`startDelta` (a bare `ClockLike`) | the `dt` it passes; no origin exists |

An explicit origin is used only where this document or layout's names it; an ordinary join never takes
`startDelta`.

### 2.2 Phases (C-2.2)
A frame runs queued `read` callbacks, then every subscriber's `read`, `update` and `commit` in that order. `read`
measures and must not write; `update` computes and must not touch the DOM; `commit` writes. A subscriber added during a
frame joins the next one. One the clock lets go of by itself (`dispose()`, three frames in a row that threw) is told by
`dropped`, so the next command to a value, an engine or a layout scope subscribes it again.

### 2.3 Scale, pause, visibility (C-2.3)
`timeScale` multiplies animation time (0 freezes it while frames run). `pause()` stops frames and keeps subscribers;
`resume()` starts a fresh time base, so the paused gap is never applied. A hidden document stops frames the same way.

### 2.4 Timers (C-2.4)
Production `Clock` has no timers. Timers have one structural shape across Ani,
`Timers = { now(): number; setTimeout(callback, ms): unknown; clearTimeout(handle): void }` (identical to gesture's
`Timers`; neither package imports the other). Suppliers: the platform (gesture's default), `FrameEngine.timers` (§5.3)
and `ManualClock.timers` (§2.5).

### 2.5 Manual clock (C-2.5)
`createManualClock(options)` returns a real `createClock` fed by a hand-cranked frame and time source (`frame`,
`frames`, `advance`, `drop`, `setHidden`, `setReducedMotion`) and **`timers: Timers`** with `pendingTimers`.
`timers.now()` is the manual time. When `frame(ms)` or `advance(ms)` moves time, every timer whose due time is at or
before the new time fires, in (due time, insertion) order, before the frame's read phase; a timer scheduled by a firing
timer that is already due fires in the same call. A test therefore drives frames, recognizer timers and presence on one
clock, with no global timer faking.

## 3. Physics

### 3.1 One spring vocabulary (C-3.1)
`physics.spring({ duration, bounce })` is the only spring input of the public API (Apple's `.spring(duration:bounce:)`):
`duration` is the perceptual duration in seconds (in [2⁻⁶⁴, 2⁶⁴]; the undamped period, `ω₀ = 2π/duration`, mass 1; a
duration outside that range throws a `RangeError`, since its rates would overflow or underflow a reading), `bounce` is
in (−1, 1): 0 is critically damped, positive overshoots, negative is overdamped; `ζ = 1 − b` for `b ≥ 0` and
`ζ = 1/(1 + b)` for `b < 0`. The damping regime is the sign of `dampingGap(bounce, ω²)` (`ω²·(ζ² − 1)`, factored
so it keeps its bits as `ζ → 1`), the one formula for it: a spring reads it, and so do layout's settle bounds (adapter
entry). `ani.spring` and a `Channel`'s motion take the same two numbers. There is no
`{ m, k, c }` input and no conversion helper.

| SwiftUI `.spring(response:dampingFraction:)` | Ani |
|---|---|
| `response` | `duration` |
| `dampingFraction ζ ≤ 1` | `bounce = 1 − ζ` |
| `dampingFraction ζ > 1` | `bounce = 1/ζ − 1` |

### 3.2 Closed form (C-3.2)
`Spring.at(t, x0, v0)` and `velocity(t, x0, v0)` are exact closed forms of the displacement from the target.
`settleTime(x0, v0, tolerance)` is the last exit from the position and speed tolerances (defaults 0.1 and 1), exact,
`Infinity` beyond 10⁴ s. `perceptual(t, D)` is the bounce-free perceptual progress.

A spring holds one damping regime, chosen at construction (`physics/regime.ts`: underdamped, critical, overdamped),
which owns its readings and its exit search, so a reading or a settle query never branches on the regime. A response is
loaded as its value and slope at 0 (`a`, `a′`), so position and velocity share one evaluation and no coefficient is a
difference of nearly equal rates. The overdamped regime evaluates its two decay modes separately past `2γt ≥ 1`, its
slow rate as `ω²/(α + γ)`, so a heavily overdamped spring (bounce → −1) neither cancels nor grows after its slow peak.
The exit is found in bounded work, not by scanning the response:

- underdamped: every peak of `|f|` is `R·(β/ω)·e^(−αt)` high, so the last peak above the tolerance has a closed form in
  the log domain. It is confirmed on the evaluated curve: up to two peaks later, then back in doubling strides and
  halving to the last peak that exceeds (where `e^(−αt)` underflows to 0 before the closed form's peak, the evaluated
  curve is 0 from there on). The exit is the one crossing between it and the next zero of `f`, or the next zero, one,
  two, four, … half periods on, that is inside on the evaluated curve;
- critical and overdamped: `f` and `f′` each have at most one zero after 0 (closed forms, `log1p` for the overdamped
  modes), so `|f|` is monotone on at most three pieces, walked from the last;
- on that one decreasing crossing: safeguarded Newton on `ln|f| − ln eps` from a first guess on the slowest decay,
  then strides of 1, 2, 4, … ulps from its root past the step (a curve may stay level for some ulps of time where it
  meets its tolerance), and bisection to one ulp. Each end of the bracket keeps its side on the evaluated curve.

A reading multiplies the decay `e^(−αt)` in last, as `e^(−αt/2)` twice past `αt > 700`, so a reading whose value is a
normal double is exact to a few ulps however far the response has decayed, and carries no subnormal factor's
rounding. Each exit is searched on the readings as given, evaluated exactly as `at` and `velocity` are; only an exit
whose coefficients would pass 2¹⁰⁰⁶ (its readings overflow as given) is searched scaled down by an exact power of two,
as far as keeps every intermediate finite and no further.

The result is the settled end of a one-ulp bracket on the readings: within both tolerances there, outside one of them
one ulp before. It is the later of the two exits, each settled on its own tolerance, and it is the last exit up to the
readings' rounding: where a curve meets its tolerance nearly level, its readings may step outside again for a few ulps
of time after the result (about one interface query in 400, up to about a dozen ulps). Where one ulp of time moves an
underdamped phase by a sizeable angle (`β·t` beyond about 10¹³: picosecond durations at times of seconds), the
readings are noise: the result is then a one-ulp bracket of an exit on them, and they may be outside again after it for
as long as their envelope is above the tolerance. The later exit is checked on both tolerances there, and where the
earlier quantity is outside again, the search strides on from it to a time inside both (the cap the last it tries) and
bisects that bracket to one ulp. Where the first exit found leaves the other quantity under a falling envelope inside
its tolerance, that quantity's own exit is earlier and is not searched. Every loop is bounded: at most about 1,550
evaluations in all, typically 10 to 25 for an interface's springs and tolerances, up to about 50 where an exit grazes
its tolerance, and some hundreds where the readings are noise. `Infinity` is returned when the exit is beyond 10⁴ s (a peak or a piece already there needs no
search), or when a scaled exit's tolerance underflows to 0. A query allocates no object (C-4.5): it reads its inputs
from a module-wide `Float64Array` written by `Spring.settleTime`, its intermediate numbers live in one module-wide
typed scratch used by one query at a time, and no internal call takes or returns a computed number, so the engine
boxes at most the one result.

An underdamped query is first solved by the same steps on local numbers. That is a third of the work for code a page has
just loaded. It answers only where nothing about it is near a rounding (one clear last peak, a decay that needs no
split, a time past the basis' series); everywhere else the search above starts over, so the answer is its to the bit.
It still allocates no object, and boxes the few numbers its three calls hand over.

`settledAt(t)` tells whether a query is settled at `t` without solving its exit, where the reading at `t` is enough: not
while the speed is past its tolerance, and for an underdamped spring once its envelope is inside the position tolerance,
by the next crest of its speed, the highest still to come. It answers what `t >= settleTime` answers, or `null`, where only
the exit itself tells: too near it, slow on one of the other two regimes, or at a phase one ulp of time moves visibly.

### 3.3 Projection is gesture's (C-3.3)
Core has no release projection. The one formula is `@freestylejs/ani-gesture`'s `project(velocity, rate)`.

### 3.4 Shared springs (C-3.4)
`springOf(source)` (`physics/registry.ts`) is the one authority that turns a channel's `spring` option into a `Spring`: a `Spring` passes as given, and `{ duration, bounce }` is the
shared spring of its numeric pair. `sharedSpring(duration, bounce)` (adapter entry) reaches the same store for the sibling packages (layout), so one
pair is one `Spring` across the process. The store keeps two generations of 256 springs: a spring used again before a
full generation of others has passed through is never rebuilt, and at most 512 are held whatever streams through. An
omitted or −0 bounce is the pair of 0. Only a pair `spring()` accepts is stored, so a pair is accepted or
rejected the same way whatever ran before (C-4.6). No package keeps a spring cache of its own.

## 4. Channel

### 4.1 Model (C-4.1)
`channel(initial, tolerance?)` returns one animated number as a list of legs on its owner's time (seconds). A leg
starts at a time, from a value and a velocity, and heads for a target by a closed-form spring, a tween, or at once.
Any time is evaluable exactly, so a manual clock replays bit for bit. `tolerance` (default `{ position: 0.01, speed:
0.5 }`) decides when a spring leg is settled: a spring leg ends at its spring's exact `settleTime(from − to, velocity,
tolerance)` (C-3.2) and lands on its target there; a spring that does not settle within 10⁴ s (`settleTime` is
`Infinity`) never ends, so `settlesAt` is `Infinity`. There is no other horizon. A `Channel` holds no clock and touches
no DOM.

### 4.2 Motions (C-4.2)
```ts
type ChannelMotion =
  | { readonly kind: 'spring'; readonly spring: SpringOptions | Spring; readonly delay?: number; readonly reduced?: ChannelMotion }
  | { readonly kind: 'tween'; readonly duration: number; readonly delay?: number }
  | { readonly kind: 'jump' }
// a jump is the literal { kind: 'jump' }
interface ChannelTolerance { readonly position: number; readonly speed: number }   // finite, > 0
interface ChannelState { readonly value: number; readonly velocity: number }
interface Channel {
  readonly target: number
  readonly settlesAt: number
  valueAt(time: number): number
  velocityAt(time: number): number
  settledAt(time: number): boolean
  retarget(to: number, at: number, motion: ChannelMotion): void
  launch(to: number, at: number, motion: ChannelMotion, from: ChannelState): void
  jump(value: number): void
}
function channel(initial: number, tolerance?: ChannelTolerance): Channel
```
A `spring` leg carries the velocity it starts with. A `tween` moves by the quintic smootherstep `u³(6u² − 15u + 10)`
from rest to rest (it starts at velocity 0 whatever the channel had: it is the shape of reduced-motion substitutes,
not a physical motion); a zero-duration tween is a jump. A `jump` lands at once. `reduced` is a spring's substitute
under reduced motion (§5.5); a `Channel` itself never reads a preference. `delay` is seconds (≥ 0).

### 4.3 Retarget (C-4.3)
`retarget(to, at, motion)` is a command. The new leg starts at `s = at + delay` from the value the channel has at
`s`; a spring motion also takes the velocity it has at `s`, so a spring command never drops momentum (a tween starts
from rest, a jump lands). It has no velocity parameter. Legs planned to start at or after `s` are replaced; legs
before it keep running, so a delayed retarget continues the current plan, queued legs included, until its delay
(J-002).

### 4.4 Launch (C-4.4)
`launch(to, at, motion, from)` starts from the explicit state `from = { value, velocity }`: a finger's release (its
velocity as delivered, never sign-clamped) or a swell folded into the change that ends it. Undelayed, the leg starts at
`at` from `from` (a tween ignores `from.velocity`, a jump lands). Delayed by `d > 0`, every leg planned at or after `at`
is dropped and a carry leg starts at `at` from `from`: for a spring motion it heads, on that motion's spring, for the
channel's `target` read before the call (the last planned leg's target, a queued leg's included; the resting value of a
fresh or jumped channel); for a tween or a jump it holds `from.value` at velocity 0. At `at + d` the motion's leg
starts from the carry leg's state as `retarget` does.

| Case | Just before the turn | At the turn | After |
|---|---|---|---|
| delayed spring `retarget` | the running plan | its value and velocity | the new spring from that state |
| delayed spring `launch` on a moving channel | carry on the new spring from `from` toward the old `target` | the carry's state | the new spring toward `to` |
| delayed spring `launch` on a fresh or jumped channel | carry from `from` toward the resting value | the carry's state | the new spring toward `to` |
| delayed tween/jump `launch`, or a plan with a tween | `from.value` held (or the tween's own course) | that value, velocity 0 | the tween from rest, or the landing |

### 4.5 Jump and reading (C-4.5)
`jump(value)` lands at once and drops every planned leg. `valueAt(t)` and `velocityAt(t)` evaluate the leg running at
`t` (before the first leg: its start value, velocity 0; after a leg settles: its target, velocity 0); they allocate no
object (neither do `Spring.at`/`velocity`/`settleTime`): what an engine reads every frame for every channel is
garbage-free apart from the one result number the compiler may box. `target` is the last planned leg's target; `settlesAt` its settle time (`-Infinity` with nothing planned);
`settledAt(t)` is `t ≥ settlesAt`.

### 4.6 Validation (C-4.6)
A command is validated whole before the plan changes: target, time, delay, tween duration, `from`, and the spring
through `springOf` (C-3.1). A non-finite value, target, time, delay or duration throws a `RangeError`
(`ANI_INVALID_CONFIG`), and so does a spring out of range. A rejected command changes nothing: every leg, queued ones
included, stays as it was. Springs are shared per numeric `{ duration, bounce }` pair through the one bounded
cache (C-3.4), and a call is accepted or rejected the same way whatever ran before it.

## 5. FrameEngine

### 5.1 Role (C-5.1)
`FrameEngine` is the abstract base of a numbers-first renderer: an object that owns channels, computes a frame in
`step(time)` (no DOM) and writes it in `draw(time)` (commit phase), on a `Clock` (default `defaultClock`). It
subscribes to the clock only while `moving(time)` is true or a scheduled callback is pending, so an idle engine costs
nothing. It reads no layout in a frame.

### 5.2 Time (C-5.2)
`now` (a public read-only getter: callers and tests may read engine time; only the engine moves it) is the engine's time in seconds; it advances only by the clock's `dt` (C-2.1). Awake inside a frame, it is the
frame's time. Awake between frames, it is the last frame's time plus `clock.startDelta(lastFrame)`, so an input handled
between frames (a command, a release) neither stalls nor lags. Asleep, time stands still: a motion started then begins
at that instant. `wake()` subscribes (idempotent; protected, no parameter); its first update is an ordinary join or an
ordinary first frame (C-2.1), so it advances by the time since the wake. The millisecond `clock.now()` is the input
timestamp domain (pointer events); engine time is seconds.

| Observation | Expected |
|---|---|
| idle engine, command at `T`, first frame at `T + 16 ms` | the command starts at the asleep time `t₀`; the frame's `now` is `t₀ + 0.016` |
| awake, a command 6 ms after a frame at `t₁` | it starts at `t₁ + 0.006`; the next frame (10 ms later) is at `t₁ + 0.016` |
| a callback scheduled for `t` | runs on the first frame whose time is ≥ `t`, before `step` |

### 5.3 Scheduling and timers (C-5.3)
`schedule(at, run)` runs `run(at)` on the first frame whose time is at or after `at` (seconds, engine time), in (at,
insertion) order, before `step`; it wakes the engine. `cancel(id)` drops it. `timers` is a `Timers` (§2.4) on this time:
`setTimeout(cb, ms)` schedules at `now + ms/1000`; `now()` is `clock.now()`. A recognizer given `engine.timers` decides
on the same frames as the motion it drives.

### 5.4 Frame (C-5.4)
`update(dt)`: advance time by `dt` (while a native run plays, to the run's time, C-5.8), run due scheduled callbacks,
`step(time)`; then sleep when nothing is pending and `moving(time)` is false or a native run plays. `commit()`:
`draw(time)`, unless a native run draws. A subclass may call `draw(this.now)` at once from a command (outside a
frame). Both are the clock's entry points, not the caller's.

### 5.5 Reduced motion (C-5.5)
`reduced` is `clock.reducedMotion`. `motion(m)` resolves a motion for the current preference: with the preference off it
returns `m`; with it on, a `spring` becomes `m.reduced` (or a jump without one), and a `tween` or a `jump` is returned
unchanged (both are already a substitute's shape). Engines pass every motion through `motion(m)`; the substitute's
design is the engine author's.

### 5.6 Dispose (C-5.6)
`dispose()` stops for good: pending callbacks are dropped, the engine unsubscribes, nothing is drawn after it, and
`disposed` becomes `true`. A `wake` after dispose does nothing and, in development, warns `ANI_DEV_DISPOSED_USE` once per
engine, naming `useAniEngine` (React) as the owner that keeps an engine alive across StrictMode replays.

### 5.7 Sheets (C-5.7)
An engine may describe what it draws as a sheet: `sheet(time)` returns, for each element it draws, the declarations it
shows at `time` (camelCase `CSSStyleDeclaration` names or custom properties, CSS text; `''` removes an inline
declaration). A sheet is a pure function of the engine's time and lists the same elements in the same order, each with the same
declarations, at every time of one motion (a declaration an element wears only at times is `''` at the others). `drawSheet(time)` writes it inline, each declaration only when its text changes; such an engine's
`draw` is `drawSheet`. One sheet is what both backends draw, so the frame-by-frame and the native drawings cannot
disagree.

### 5.8 Native runs (C-5.8)
`playNative(until)` plays the sheet from `now` to `until` (engine seconds) on the browser's animation engine, as one
command's motion, needing no frame of the clock. The run samples the sheet every 1/120 s (`SAMPLE_RATE`)
and bakes, per element, one animation for the declarations both engines composite (`transform`, `opacity`, `filter`,
`backdropFilter`, `translate`, `scale`, `rotate`) and one for every other interpolable declaration, so a main-thread
declaration (`borderRadius`, `clipPath`, `height`) never takes the composited ones off the compositor; a discrete
declaration (`visibility`, `pointerEvents`, `zIndex`, …) switches by exact steps placed by bisection; an interpolating
declaration whose value changes shape (`none` and a transform list) interpolates within each shape and switches between
them at a bisected instant, a keyframe pair at one offset; past eight switches of one declaration in a run a switch is
placed halfway between its samples. A declaration constant over the run is written inline once, when the run activates. All are prepared paused at the run's start and
started together at the first frame (C-5.9), with `fill: 'forwards'`, on the document timeline, with a targetless run
clock. While a run plays, the run clock is the engine's time base (`now` is the run's time), the engine sleeps unless a
callback is scheduled, and `commit` draws nothing. At its landing the sheet at `until` is written inline, the run is
cancelled and the engine takes one ordinary frame, so `step` sees the motion settled (a command with nothing left to move
writes its sheet and takes that frame at once); a motion longer than `NATIVE_HORIZON` (10 s) plays as consecutive runs,
each starting at the wall instant the previous one ended, so the runs keep one time base (a continuing run's first
frame shows all the time since then, not one frame of it; if the clock has left the document timeline at a landing, no
run continues and the engine draws on frame by frame from the landing). A command mid-run bakes a new run from
the state shown now: its animations cover every declaration before the old ones are cancelled. `holdNative()` (a finger
that catches the motion) writes the sheet at the run's time inline and cancels the run; `dispose()` holds first. A declaration absent
(`''`) at the run's start or end is held at the nearest value given and taken off inline there (a clip worn only while
moving, a fade that has reached its rest); a discrete declaration absent past an end sample, a sheet that changes its elements or its declarations, or a declaration absent between two values, throws
`TypeError` `ANI_INVALID_CONFIG`: the playing run is held where it is drawn and the engine draws on frame by frame, so
nothing freezes (in a run that continues another, the error is reported asynchronously). A custom property interpolates only when registered (`@property`).

The run needs the clock's time to be the document timeline's: `clock.onDocumentTimeline` is `true` only for a clock on
the window's frames and `performance.now()` (nothing injected), with `timeScale` 1, not paused and no `maxDeltaTime`.
Otherwise, or without Web Animations, `playNative` wakes the engine and returns `false`: the same sheet is drawn frame
by frame. So a manual clock replays a native engine exactly as before. The clock is read when a run starts: a pause or a
time scale set while a run plays does not reach it (the run plays on at wall speed to its landing), and lag smoothing
does not apply to a run's frames, which show the wall time. An engine that must follow such a change holds its run.

| Observation | Expected |
|---|---|
| `playNative` on a document clock, transform and border-radius change | two animations on the element; the clock has no subscriber while it plays |
| a main thread busy for 200 ms mid-run | the run's animation time keeps advancing; the browser can keep the transform and opacity moving on its compositor; the border-radius waits for the main thread |
| a command 120 ms into a run | the new run starts from the sheet at 0.12 s past the old run's start |
| a sheet that throws while a run lands or is held | the run is cancelled, the engine draws on frame by frame |
| the same engine on a manual clock | frames drawn inline, no animation |

### 5.9 First frame of a native run (C-5.9)
A run's animations are created paused at 0 in the command's task, whose instant (`performance.now()`, read once, however
long preparing takes) is the run's origin. In one `requestAnimationFrame` callback the engine computes
`h = min(max(0, ts − origin), 1000/60)` ms, gives every animation `currentTime = h` and plays it, so the first painted
frame shows the time since the command and a block after it costs at most one frame of progress. When `h` reaches the
run's end the run lands in that callback instead, since `play()` from the end would rewind it. A hidden document runs no
frame, so the run stands until its first visible one. A throw while a run is prepared changes nothing; the old run is
cancelled only once the new one is activated.

## 6. Motion
`src/motion` is the engine behind `ani`: what an application writes, on the clock of §2 and the closed forms of §3.
`Channel` and `FrameEngine` (§4, §5) stand beside it, for a renderer of your own.

### 6.1 Three nouns (C-6.1)
- A **definition** (`ani.to`, `set`, `delay`, `sequence`, `parallel`, `stagger`, `loop`, `spring`, `curve`) is a plain
  value: checked and copied where it is written, frozen, and used any number of times, by anything. It knows no
  element, no clock and no playing. Values stand where a motion is expected: `{ x: 1 }` is `ani.to({ x: 1 })`.
- A **value** (`ani.value`, `ani.list`) is state: numbers, their speeds, and what draws them.
- A **timeline** (what `to`, `timeline` and `scrub` return) is time: one passage of a definition through a value, on a
  time of its own that starts at 0.

### 6.2 The laws of a timeline (C-6.2)
1. A key belongs to one timeline, the last that took it. One that lost a key is cut: `finished` is `'interrupted'`,
   and its other keys go on to their end, their remaining steps and loops included.
2. A timeline starts from the state its keys have then, position and velocity. `velocity` in `to` takes the place of
   the velocity they have.
3. A step takes up the `duration` it says. A spring goes on settling until the next step takes its key, and hands its
   velocity over; a curve is at its end.
4. A timeline is over when its last written step is and every key has settled. `duration` says when, before it plays.
5. The same time of a timeline is the same picture, however it was reached: played, sought, scrubbed or read back.
   Functions of a definition are asked once a start.
6. A rejected call changes nothing: everything is checked before the first number moves.
7. A function of the application (an ease, a `render`, a listener, an input, a style's setter) that throws is told as
   an uncaught error, and every motion and every other function goes on. An ease that gives no finite number counts as
   one that threw: the step goes straight there.

### 6.3 What moves (C-6.3)
A **lane** is one moving number: a leg (§3.2's closed form, or a curve) and its place in a plan, as a pure function of
its timeline's time in both directions. So `pause`, `seek` and `scrub` copy nothing and store nothing. An item's values
and its lanes' numbers live in one array of doubles. A **plan** is what a definition says about one key, read out of
the tree once and kept on it; a pose needs none, so an app that only sends poses ships no reader.
- A frame advances every playing timeline's time, then reads each lane that moves, once. A lane that settled is not
  read again. Nothing is allocated but the text of the styles that changed. A spring near its place is asked
  `settledAt` first, so many that arrive in one frame do not each solve their exit in it.
- A value that never moved has no lanes: they are made when something is to move. Items that start alike share their
  numbers and one look until then.
- Sending a value again to where it already goes, the same way, is the timeline that does it.
- Items of a list whose lanes hold the same numbers are worked out once and drawn from one look, until one of them is
  sent another way.
- An item whose every lane still waits (a staggered row before its turn) is not read until the first of them starts.
- Ways of moving are interned: "the same way" is one comparison.

### 6.4 Drawing (C-6.4)
Without a `render` function each key is the style of its name, transform functions joined in one, on the grids of
C-7.1. **One rule says what a number means** (`style/keys.ts`): it has no unit where its name matches `PLAIN`, the
list of React, or is a custom property, and is in px for every other style; a style CSS counts in integers is written as
the nearest one. What draws goes by it, whoever gave the number: a key, a `render`, the first paint of a component, the
browser's engine and `ani.keyframes`. A binding adds no unit of its own.

**Whether something can be drawn is a matter of types** (`motion/styles.ts`), which read the same list. `bind(target)`
without a function takes a value whose every key is a style, and a component's `ref` and `style` are there under the same
condition; a `render` is held against the names of CSS one by one, so a slip or a transform function given as a style
does not compile; a value on `ani.browser` has no `scrub`. Nothing of this is checked again at run time. What types
cannot tell, names worked out as the program runs, passes.

A number CSS does not take where it is written (an opacity above 1, a width or the radius of a `blur()` below 0) is
drawn as the nearest it does, by every engine and in `ani.keyframes`: a declaration refused as a whole would leave the
one before it on the screen. That is asked of the number and the text around it, so the `x` of `calc(100px - ${x}px)`
goes where it goes. A color moves in OKLab with each number times its alpha (`values/color.ts` `mixed`), as CSS mixes
colors, so a fade to `transparent` keeps its hue. A number that did not move on its grid writes nothing,
and neither does the first look of an element whose page already shows it. `render(value)` is called once for elements that show
the same numbers; one that names a second parameter is called for each, with its index. What a `render` moves of its
own value is drawn after it. A style it no longer returns is the page's again. An array of numbers is not a style: it needs a `render`.

### 6.5 The browser's engine (C-6.5)
`engine: ani.browser` draws with Web Animations on the document timeline. It reads the same lanes, so a value, a
velocity and a status are the frame engine's to 1e-7.
- A call bakes nothing. The next frame draws every item that changed by then, once; until then the browser goes on
  with what it had. An item no call touched keeps its animations.
- A motion that starts while nothing else moves stands until its first frame, which advances it by at most one 60 Hz
  frame. One that joins others keeps their time; a key that goes on loses none to one that starts.
- A CSS easing is handed over as it is. Any other movement becomes the fewest `cubic-bezier` pieces that stay within
  0.1 px, 0.01 deg, 0.0001 of a scale and 0.001 of an opacity of it. Lanes that all set off from rest on one spring draw one
  curve, each at its size, so a try is told near enough or not from the lane that shows most; what that cannot tell
  within a rounding is held against every lane, so the curves are the same to the digit. A launch, an item whose lanes
  were all let go at rest together, is fitted in one walk for all of them; one that has a lane of another kind, or two
  that end within a rounding of each other, takes the general walk. What `render` draws, colors, lengths, custom
  properties and what the browser mixes in a way of its own (a hue, a gradient, a `line-height`) are sampled at
  1/120 s. An integer is held to within three quarters of one: between two keyframes the browser rounds, so it shows
  the one it is at or the next. A jump is two keyframes at one offset.
- An endless loop becomes one animation with `iterations: Infinity` once its keys repeat with one period, however long
  it waits. Loops of different periods on one element, and movements longer than 60 s (10 s where sampled), are drawn
  piece by piece, each worked out before the one before it ends.
- A timer, not a frame, tells the end of a timeline, so `finished` resolves in a page that draws no frames. What came
  to rest is written inline as its animation is taken away.
- `onUpdate` is called when it starts, when everything stopped, and on `set`. `scrub` needs the frame engine.

### 6.6 Components (C-6.6)
A binding says what a component wants of a value after each of its commits; it holds no motion of its own. `Link` and
`ListLink` (`@freestylejs/ani-core/adapter`) are that, once for React, Vue, Svelte and Solid. What a framework adds is
when to say it, and how an element arrives and leaves.
1. `useAni(initial, options)` gives the value itself (§6.1) with `ref`, `style` and `part(name)`; `useAniList` the
   list, with the same three by index. Everything `ani.value` can do is there without another name. A `ref` is one
   element's; several elements that show one value are its `parts`.
2. `to` is the goal of the component as it stands, a definition or numbers. The same goal said again does nothing, and
   a goal where everything already rests starts nothing: no clock runs for a component that only mounted. Goals are
   compared by content. A function in one is compared by its answers, an ease of the application by seven of its
   values, so a function written in line is as good as one kept.
3. What `card.to(...)` started goes on until the component says something new.
4. `style` is what the initial numbers draw, for the first paint and the server. After that the engine owns the
   properties. A framework that writes a style again as elements are made or patched (Vue, Svelte, Solid) is given the
   style of now.
5. A list has as many items as elements were given to it, unless `count` says; items at the end leave with their
   elements. Items that come later go where the others were sent, by the same way, each in its turn among those that
   came with it. Functions of an index are asked for the items there are, never for one that left. When `to` is a
   function of the index, only the items it says something else of are sent.
6. `render` and `parts` are the component's last ones, whether they come, change or go. New ones that draw something
   else are drawn at once, without a motion, and nobody is told: no value changed. `transition` and `count` follow the
   component everywhere: as it says its options again (React, Solid), or as a getter, a ref or a store (Vue, Svelte). A
   new `transition` moves nothing by itself. `engine`, `clock` and `tolerance` are read once.
7. Where a framework watches what a function reads (Vue, Svelte, Solid), `to`, `render` and `parts` may read state, and
   a goal may be a proxy that is changed in place: it is read, and kept, each time it is asked.
8. Solid works out what everything reads before the page changes. There a goal is asked first (`ask`, `askItems`) and
   handed over with what was said once the page has changed (`say(now, asked)`), so it is asked once.
9. A value lives as long as its component: it stops, and is disposed, with it. React's StrictMode sees one value.

### 6.7 Evidence (C-6.7)
`src/motion/__tests__/agreement.test.ts` plays random motions and compares them, item by item: with what the followers
and timelines of version 2 drew (`recorded.json`, values to 1e-9), a list with its items as values of their own, and the
browser's drawing with the frame clock's. `tests/browser/cases/motion.ts` holds and compares real pictures, and
`motion_bindings.ts` does with every binding and every engine. `bench/size` measures the `motion*` entries.

### 6.8 The choice between the engines (C-6.8, experimental)
A value that names no engine is offered to the browser each time a timeline is sent, moved or played (`motion/auto.ts`).
The rule is one: the browser has what it draws at least as well as the clock, and nothing the application can ask for is
lost. `ani.frames` and `ani.browser` are asked nothing.
- **What moves.** Every lane that moves belongs to a declaration of `ACCELERATED`: `transform`, `opacity`, `filter`,
  `backdropFilter`. One width among them and the clock has all of the value, so its keys stay on one time.
- **What it moves.** HTML elements of this document, shown by their keys. A `render` may read what no engine sees.
- **Who watches.** No `onUpdate`, no `scrub`, and a clock that is `onDocumentTimeline`. The clock lends its time
  (`lend`) and takes it back (`reclaim`) when `timeScale`, `configure`, `pause` or `dispose` make it another.
- **How long.** One sent again within 50 ms after it was drawn follows a hand. It is the clock's until it is left alone.
  `pause` and `play` send it nowhere: however soon one comes after the other, the browser has what goes on.
- **How many.** 30 elements a frame, about 5 ms of work on a desktop: starting more would hold up the frame they start
  in. What does not fit starts with the clock and is offered again in the frames after, 30 a frame, from where it is. One
  value or list of more than 30 stays with the clock.
- **What the page says.** An element with a CSS `transition` of the same style would play the landing again. Its value is
  the clock's for good. This is read in the frame, before anything is written, so no call computes a style.

The stage is `BrowserStage` with one difference: its elements wear what does not move, so only what moves is animated.
Handing over is `sync`, then the other engine from there: to the browser at the last frame's instant, to the clock with
the numbers written inline in the same task as the animations are taken away. At rest a value has no stage, so `set` on
one costs what it did. Evidence: `motion/__tests__/auto.test.ts` asks a value and its twin on `ani.frames` the same
random things and holds them to 1e-6 at every step; `cases/motion.ts` M7 looks at the pictures; `pnpm bench:engine`
measures what is gained.

## 7. The grids of what is written (C-7.1)
A number is rounded to its kind's grid before it is compared with the last one written, so a value that moves less than
its grid writes nothing and allocates nothing in that frame. The grids (steps per unit) keep the drawn error at or below
5e-4 px within 1000 px of the origin: lengths and translations 1e3 (0.001 px), `scale` 1e6 (1e-6 of a 1000 px box is
0.001 px), angles 1e5 per degree (1e-5 deg at 1000 px is 1.7e-4 px), `opacity` 1e4 (below one 8-bit level), what CSS
counts in integers 1, other numbers and custom properties 1e6. A value whose scaled magnitude reaches 2^52, and every non-finite value, passes through
unrounded. The grid is the frame clock's: what `ani.browser` samples stays on the closed form to 1e-9, but for integers,
whose keyframes a browser drops where they have a fraction.

## 8. Reduced motion (C-8.1)
| Consumer | Policy |
|---|---|
| `ani.value`, `ani.list`, a binding | `reducedMotion: 'jump' \| 'ignore' \| { maxDuration }`, read when a motion starts |
| `FrameEngine` subclasses | `motion(m)` with the motion's `reduced` substitute, a jump by default (§5.5) |

## 9. Diagnostics (C-9.1)
Every development warning goes through `devWarn(code, message, key)`: a coded message with a docs anchor, printed once per
key; production builds carry no message text. A warning states a measured fact (an observed write, a disposed object
used, a conflicting writer); a heuristic is never printed. What a type can stop is no warning (§6.4).

This is the one rule of every package. Layout §7.5 and gesture G-8.1 add when a code of theirs is printed, and each part
of a warning has one place:

| Part | Its one place | Held by |
|---|---|---|
| the code | the union `AniDevWarningCode` (`src/error/ani_error.ts`) | the compiler at every `devWarn` |
| the words | the package that prints it: `core/src`, `layout/src/dev/warnings.ts`, `gesture/src/diagnostics_console.ts`, `binding/src` | layout's and gesture's words are typed by the codes: a code without words, or words without a code, does not compile |
| cause, consequence and remedy | the code's section in `packages/web/content/docs/errors.mdx`, where the docs anchor leads | `dev_warning_channel.test.ts`: a section per code, and no other |
| the subject, and the text no production file may hold | `spec/dev_warnings.json`, for every package (thrown texts: `spec/dev_errors.json`) | the `dev_catalogue.test.*` suites fire every row; `tests/release/dev_sentinel.test.ts` reads the builds |

A guide, a readme or a changeset names a code and links its section; it does not say it again. The words use the names an
application knows: a group, a participant, a jump.

## 10. Surface and versions (C-10.1)
This is the one release rule of every package. Layout §7.1, gesture G-11.2, `CONTRIBUTING.md` and the gates refer to it
and restate nothing.

**Basis.** The declaration snapshot of every public entry (`surface/*.txt`) is built by `scripts/surface.ts` from the
packed declarations, `packages/<dir>/dist/<stem>.d.ts`, the file a consumer's compiler reads, and never from source. It
holds every exported name with its kind and signature; each class's header and its public **and protected** members (the
subclass contract of `FrameEngine`; private members are not part of it); each exported type's declaration; and, as
`reached` lines, the declarations of the same bundle that those reach (the shape behind `LayoutMotion`). An alias keeps
its identity (`type SegmentNode<G> = SegmentNode$1<G>`). The snapshot is committed. `pnpm surface:check`, run after the
build in `test:ci`, fails when a build differs from it, and the packed-artifact gate, also in `test:ci` after the
build, proves that each packed entry exports exactly the snapshot's value names, under attw and publint.

**Bump floor.** A change to a snapshot requires a changeset, added or modified since the base, that names the package or
a package of its fixed group at least at: **major** for a removed or changed line and for a removed entry (a snapshot, or
an `exports` subpath of the manifest); **minor** for an added line, an added entry, and a string-literal union (a reason,
a development or an error code) that only gains members. A union that loses a member, a removed or renamed code, is
major. The warning catalogue also checks that registered development codes remain in their public unions and that their
documented paths still emit them. A default value does not change the declaration snapshot (gesture G-11.2).

**Base.** `--base`, else `ANI_SURFACE_BASE`, else `ANI_SIZE_BASE` (CI sets it: the pull request's merge base), else the
merge base with `origin/main`. With none, or a ref that does not resolve, the gate fails; it never passes for want of a
base. A base that predates the lock is compared with the first commit of the range that adds `surface/`, which is
accepted only if it changes nothing but lock tooling, so that it is a no-behavior introduction; every later edit of the
range is classified against it. A range with no such commit has no lock and fails.

**Versions and format.** Core, layout, react, vue, svelte and solid version in one lockstep group (`fixed` in
`.changeset/config.json`); gesture versions independently. The adapters and layout take core as a peer dependency.
Entries are explicit (`exports`, no `"./*"`); an `/adapter` entry is stable only within one release of the group.

| Change | What the checks see | Verdict |
|---|---|---|
| a function, constant or type is added to an entry | a snapshot line is added | minor |
| a signature, a class header, a public or protected member, or a reached type changes | a snapshot line changes | major |
| a reason or a code joins a union | the union line only gains members | minor |
| a development or an error code is removed or renamed | `scripts/surface_gate.ts` detects the missing union member. The package `dev_catalogue.test.ts` suites also check the development warning registry and emitters. | major |
| an entry is removed | its snapshot, or its `exports` subpath, is gone | major |
| a name is added to an `/adapter` entry | a snapshot line is added | minor |
| a default threshold changes | no declaration changes | no surface-gate bump. See G-11.2 for the gesture threshold release policy. |
