# @freestylejs/ani-core: Architecture

Status: normative for `@freestylejs/ani-core` 3.0.0. Program authority: the Ani v1 strategy (P8). Order of authority
(program G2): this document > NATIVE_QUALITY.md > README / `src/API.md` / docs > comments. Each rule has an id
(`C-x.y`); tests name the rule they pin.

Units, everywhere in Ani: **durations, delays and intervals are seconds; timestamps are milliseconds** (the platform's
`performance.now()` / event `timeStamp` domain); velocities are units per second.

## 1. Purpose and boundaries

### 1.1 Numbers only (C-1.1)
Core computes numbers over time: springs, channels, timelines, followers and the frame clock that drives them. It
knows nothing about layout boxes or pointers. The only DOM it touches is the style a caller explicitly binds
(`bind`, timelines' `bind`) and the reduced-motion and visibility sources it is given.
- There is no automatic or hybrid engine. There are two execution backends: the frame clock (`rafTimeline`,
  `rafGroup`, `createStates`, `follow`, `FrameEngine`) and the document timeline (`waapiTimeline`,
  `waapiFollow`). The caller chooses; core never hands one to the other. `waapiFollow` is a primitive on the
  document-timeline backend: it writes a jump inline in the calling task (as `follow.jump` does), realizes every
  other motion as a run of one native animation per bound element, timed on the first of them (a targetless run
  clock only while no element animation can time it, C-11.5), uses one
  `requestAnimationFrame` per run only for the first-frame rule (C-11.7), and never subscribes to the frame
  clock (§11).
- Developer warnings are measured facts (§9). A guess is never printed.

### 1.2 Entries (C-1.2)
| Entry | Holds | Guarantee |
|---|---|---|
| `@freestylejs/ani-core` | the product API: clock, physics, `Channel`, `FrameEngine`, `follow`, `waapiFollow`, timelines, nodes, timing, style sheet values, errors | semver; exact declaration snapshot |
| `@freestylejs/ani-core/values` | value codecs | semver; snapshot |
| `@freestylejs/ani-core/testing` | `createManualClock`, `resetDefaultClock` | semver; snapshot |
| `@freestylejs/ani-core/adapter` | what sibling `@freestylejs/*` packages need (`devWarn`, `devKey`, `noteOwnedWrite`, `ownedWritesOf`, `createAniError`, `createTimelineController`, `createStyleSheet`, `normalizeRepeatCount`, `toIterationCount`, and for layout's settle bounds `sharedSpring`, `dampingGap`, `SETTLE_POSITION`, `SETTLE_SPEED`, `MAX_SETTLE`) | stable within one release of the lockstep group only; not an application API |
| `@freestylejs/ani-core/next` | Ani 3 beside the API it replaces (§14): `ani`, one name for everything, and `same` | semver; snapshot; goes away when the package root takes it over |
| `@freestylejs/ani-core/ani` | the names of `ani` one by one, for `import * as ani` where a bundler does not shake the members of a re-exported namespace (esbuild) | as `/next` |

`package.json` lists every entry explicitly; there is no wildcard subpath. Every other module is private.

### 1.3 Object model (C-1.3)
```
physics (pure)      spring · settleTime · perceptual                  no clock, no DOM
Channel (pure)      legs of closed-form motion on its owner's time    no clock, no DOM
Clock               frames, phases, time, reduced motion, visibility
FrameEngine         a numbers-first renderer on a Clock (abstract)    subscribes only while something moves
follow              keyed followers: one Channel per key on the follower’s frame time
waapiFollow         keyed native followers: one run of Channels per command on the document timeline
timelines           rafTimeline / rafGroup / states (frame clock), waapiTimeline (document timeline)
motion              ani.value / ani.list and their timelines on either backend (§14)
```
Imports point downward only. `Channel` depends on physics, and `FrameEngine` and `follow` each depend on the
clock and `Channel`. `waapiFollow` depends on `Channel`, the style writer and the Web Animations API; it reads
only the reduced-motion preference of a clock and never subscribes to one. `motion` depends on the clock, the closed
forms and settling of §3 and the style forms of `createStyleSheet`, and on nothing else of the API it stands beside.

### 1.4 Module scope (C-1.4)
Importing a module runs nothing a bundler must keep. A module-level binding is a literal, numeric arithmetic, or a
construction or call annotated `/*@__PURE__*/` (a typed scratch array, the shared registry and clock, a frozen
default, a table built by a function); there is no module-level loop, static class initializer or property read. So
a consumer bundles only what it reaches: `useAni` from a binding carries the controller, not the clock, the spring
regimes or the style tables. The annotations change no runtime value. Gate: `bench/size/size.test.ts` bundles a bare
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
| an explicit time origin (a timeline's `playFrom`, `follow`'s D9 seed, layout R1) | `startDelta(origin)`: the time from the origin to that frame, at most one ordinary frame, capped and scaled |
| a clock without `now`/`startDelta` (a bare `AnimationClockInterface`) | the `dt` it passes; no origin exists |

An explicit origin is used only where this document or layout's names it; an ordinary join never takes
`startDelta`.

### 2.2 Phases (C-2.2)
A frame runs queued `read` callbacks, then every subscriber's `read`, `update` and `commit` in that order. `read`
measures and must not write; `update` computes and must not touch the DOM; `commit` writes. A subscriber added during a
frame joins the next one.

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
entry). `follow`, `Channel` and timelines take `SpringOptions` or a `Spring`. There is no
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

### 3.3 Projection is gesture's (C-3.3)
Core has no release projection. The one formula is `@freestylejs/ani-gesture`'s `project(velocity, rate)`.

### 3.4 Shared springs (C-3.4)
`springOf(source)` (`physics/registry.ts`) is the one authority that turns a public `spring` option into a `Spring`,
for timelines, followers, channels and timing alike: a `Spring` passes as given, and `{ duration, bounce }` is the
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
const JUMP: ChannelMotion                                    // frozen { kind: 'jump' }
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
returns `m`; with it on, a `spring` becomes `m.reduced` (or `JUMP` without one), and a `tween` or a `jump` is returned
unchanged (both are already a substitute's shape). Engines pass every motion through `motion(m)`; the substitute's
design is the engine author's.

### 5.6 Dispose (C-5.6)
`dispose()` stops for good: pending callbacks are dropped, the engine unsubscribes, nothing is drawn after it, and
`disposed` becomes `true`. A `wake` after dispose does nothing and, in development, warns `ANI_DEV_DISPOSED_USE` once per
engine, naming `useTimeline` (React) as the owner that keeps an engine alive across StrictMode replays.

### 5.7 Sheets (C-5.7)
An engine may describe what it draws as a sheet: `sheet(time)` returns, for each element it draws, the declarations it
shows at `time` (camelCase `CSSStyleDeclaration` names or custom properties, CSS text; `''` removes an inline
declaration). A sheet is a pure function of the engine's time and lists the same elements in the same order, each with the same
declarations, at every time of one motion (a declaration an element wears only at times is `''` at the others). `drawSheet(time)` writes it inline, each declaration only when its text changes; such an engine's
`draw` is `drawSheet`. One sheet is what both backends draw, so the frame-by-frame and the native drawings cannot
disagree.

### 5.8 Native runs (C-5.8)
`playNative(until)` plays the sheet from `now` to `until` (engine seconds) on the browser's animation engine, as one
command's motion, needing no frame of the clock. The run samples the sheet on the shared grid (`SAMPLE_RATE`, C-11.6)
and bakes, per element, one animation for the declarations both engines composite (`transform`, `opacity`, `filter`,
`backdropFilter`, `translate`, `scale`, `rotate`) and one for every other interpolable declaration, so a main-thread
declaration (`borderRadius`, `clipPath`, `height`) never takes the composited ones off the compositor; a discrete
declaration (`visibility`, `pointerEvents`, `zIndex`, …) switches by exact steps placed by bisection; an interpolating
declaration whose value changes shape (`none` and a transform list) interpolates within each shape and switches between
them at a bisected instant, a keyframe pair at one offset; past eight switches of one declaration in a run a switch is
placed halfway between its samples. A declaration constant over the run is written inline once, when the run activates. All are prepared paused at the run's start and
started together at the first frame (C-11.7), with `fill: 'forwards'`, on the document timeline, with a targetless run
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

## 6. follow

### 6.1 Shape (C-6.1)
`follow(initial, { spring?, tolerance?, clock?, reducedMotion? })` returns a keyed follower: `value`, `velocity`,
`target`, `status` (`IDLE` / `PLAYING`), `set(target, { velocity? })`, `jump(value)`, `bind(target, { resolver? })`,
`onUpdate(listener)`, `dispose()`, `disposed`. `spring` is `SpringOptions` (default `{ duration: 0.5, bounce: 0 }`);
`tolerance` is `{ position?, speed? }` in the keys' units (default `1e-3` each); `reducedMotion` is `'jump'` (default) or
`'ignore'` (a `{ maxDuration }` throws: a spring has no duration). Each option accepts
`undefined` as not given, so a caller forwards an optional value as is (also under `exactOptionalPropertyTypes`).

### 6.2 Motion (C-6.2)
Each key is a `Channel`, closed form, on the follower's own time, which advances only by the clock's `dt` (the
follower is its own `Animatable`; it works on a bare `AnimationClockInterface`). `set` validates and merges the target
at once (C-4.6: same errors and codes, nothing changes on a throw); the next update launches, at the follower's current
time, every key whose target changed or whose velocity a command gave, from its current value with the carried velocity
(`options.velocity` replaces the velocity of the given keys), so repeated input builds on where the motion is heading.
A key with neither keeps its leg: a spring is time-invariant, so the same target from the same state is the same
trajectory, and keeping the leg keeps it to the bit. The commands given between two frames make one launch: their
targets merge in order, a later velocity for a key replaces an earlier one, and each replaced command's promise
resolves `'interrupted'` when it is replaced, in order. A `set` between frames on a running follower starts at the last
frame's time, as a timeline's run does, and the next update advances the ordinary `dt`. The promise resolves `'ended'`
once every key settles, `'interrupted'` when a later `set`/`jump` replaces the motion, `'disposed'` after `dispose()`.
`value` and `target` are frozen records built on read and kept until the state changes, so a frame nobody reads builds
none.

### 6.3 Time origin (C-6.3, D9)
A `set` from idle whose seed velocity is non-zero for some key, on a clock that measures time, continues from the
instant the value became true (construction, a `jump`, a landing, or the frame that advanced it): its first update
advances `startDelta(origin)`, at most one ordinary frame. A `set` from idle with a zero or omitted seed takes the
clock's ordinary join or first-frame delta (C-2.1). On a bare clock there is no origin: the first update advances the
`dt` the clock passes.

### 6.4 Reduced motion, bind, listeners (C-6.4)
Under `'jump'` with the clock's preference on, `set` lands at the next commit, velocity 0, and resolves `'ended'`. `bind`
writes changed declarations in the commit phase and the current value at once, through the frame-clock write path
(C-12). `onUpdate` listeners get one frame per clock frame while moving and the synchronous notification of `jump`; a
throwing listener is reported on a microtask and does not stop the others. Listeners share the timelines' notifier: a
notification walks the live set, so a listener added during it is called in it and one removed before its turn is not,
and a listener that re-enters through `jump` nests at most two deep.

## 7. Timelines
`rafTimeline`, `rafGroup`, `createStates` and `waapiTimeline` are specified in `src/API.md`.

### 7.1 The spring timing (C-7.1)
`timing.spring(spring, { tolerance? })` is the one spring timing: `spring` is `SpringOptions` or a `Spring` (C-3.1),
`tolerance` is `{ position?, speed? }` in the values' units (default `1e-3` each). A segment it drives moves from
`from` to `to` on `physics.spring` in closed form, in real time from the segment's start. In the RAF engine it is
seeded with the timeline's velocity (`play({ velocity })`, or the running velocity when a play interrupts a moving
spring); a `waapiTimeline` run starts from rest (WAAPI keeps position only across an interruption, `src/API.md`). It ends at
the first of two times and lands on `to` there:
- the exact settle time `Spring.settleTime(from − to, v₀, tolerance)`: the landing is a step of at most the
  tolerance;
- the segment's `duration`, a hard cap: the landing is a jump of whatever the spring had left (choose a `duration` at
  or above the settle time, which `Spring.settleTime` gives, for a landing within the tolerance).

The segment's `duration` is a cap, not a stretch: the spring's own `duration` sets its speed. The timing is stateful
(the runtime gives it a state slot and reads its velocity) and a pure function of the queried time: frame-rate
independent and exact under seek. The WAAPI compiler samples the same evaluation, every 1/120 s (`SAMPLE_RATE`,
`ani/waapi/sampling.ts`, shared with `waapiFollow`, C-11.6) and at every plan instant, so each keyframe equals
the RAF value at its time to 1e-9. The same constant is the `dt` the compiler hands to stepped timings
(`TimingFunctionContext.dt`): the built-in timings are pure functions of time, so only a custom timing that
reads `dt` sees the change from the former 1/60 s. Between samples WAAPI interpolates linearly (the
chord error of the curve), and a cap's landing is a left-hand keyframe followed by `to` at the same offset, so both
engines jump at the cap. The compiler checks the spring driving the lane just before the boundary. When that
spring ends there, its evaluation at the cap with the duration clamp disabled determines whether it lands.
If that value differs from the target, the compiler writes the lane's value `2 × END_TOLERANCE` before the cap
as the left keyframe, regardless of the lane's magnitude. A spring that settled before the cap reads its target
at the cap even with the clamp disabled. There is no second spring timing (`timing.dynamicSpring` is removed) and no
`{ m, k, c }` input. Layout's `type: 'timing'` takes stateless curves only; its physical spring is
`type: 'spring'` with the same `{ duration, bounce }`.

## 8. Reduced motion (C-8.1)
| Consumer | Policy |
|---|---|
| timelines | `reducedMotion: 'jump' \| 'ignore' \| { maxDuration }` read at play |
| `follow` | `'jump' \| 'ignore'` (§6.4) |
| `waapiFollow` | `'jump' \| 'ignore'`, read at each `set` (C-11.10) |
| `FrameEngine` subclasses | `motion(m)` with the motion's `reduced` substitute, `JUMP` by default (§5.5) |

## 9. Diagnostics (C-9.1)
Every development warning goes through `devWarn(code, message, key)`: a coded message with a docs anchor, printed once per
key; production builds carry no message text. A warning states a measured fact (an observed write, a disposed object
used, a conflicting writer); a heuristic is never printed.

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

## 11. waapiFollow: the native follower
`waapiFollow` is the document-timeline counterpart of `follow` (§6): Ani owns the trajectory, the browser only plays
it. Its terms: a **run** is what one `set` starts (its own Channels, its keyframes, one animation per bound element
and one run timer, C-11.5); its local time **τ** is in seconds, `τ = 0` at the launch state; a binding's **footprint** is the
set of declarations it writes. The rule ids `WF-n` of the native-execution proposal (revision 2) are `C-11.n`.

### 11.1 Shape and state (C-11.1)
`waapiFollow(initial, { spring?, tolerance?, reducedMotion?, retarget? })` returns a keyed follower: `value`, `velocity`,
`target`, `status` (`IDLE` / `PLAYING`), `set(target, { velocity? })`, `jump(value)`, `bind(element, { resolver? })`
(which returns its unbind), `dispose()`, `disposed`. `initial`, `spring`, `tolerance` and `reducedMotion` take
`follow`'s inputs, validation and defaults (C-6.1): the keys are fixed by `initial`, every value is a finite number,
and each option accepts `undefined` as not given. `retarget` is `'replace'` (the default: every `set` starts one
new run, §11.4 to §11.8) or `'compose'` (a `set` while a run flies adds to it, §11.15 to §11.19); any other value
throws `TypeError` `ANI_INVALID_OPTIONS`. There is no `onUpdate`, no clock option, no frame clock and no
delay; the reduced-motion preference is `defaultClock.reducedMotion` (C-11.10). `value`, `velocity` and `target`
are frozen records. The current run's Channels, one per key, are the only motion state (under `'compose'`, the Channels of the
composition's legs, C-11.16): the animations and the inline declarations are projections of them and are never
read back for physics. Computed style, `commitStyles()`
and a running animation's `currentTime` (frame time, frozen during a main-thread stall) are never read; the one
animation time read is the run timer's hold while its play is pending (C-11.5, C-11.7).

### 11.2 Phases (C-11.2)
`jump(value)` merges `value` into the current value (C-11.5), writes it inline on every binding in the calling task
and ends any run (**HELD**); with no binding it only updates the state. `set(target, { velocity })` merges `target`
into the current target and starts a new run that plays one animation per bound element (**FLYING**; under
`'compose'` a `set` while a run flies adds a step leg instead, one animation per bound element per leg, unless it
changes no key (no leg), gives a `velocity` or finds no slot (a new run), C-11.16, C-11.19); with no
binding the run proceeds on its clock alone. The end of a run writes the target inline and removes every animation
(**LANDED**). `status` is `PLAYING` while a run is current and `IDLE` otherwise; `target` equals `value` when idle.

### 11.3 Footprint and ownership (C-11.3)
A follower binds an element at most once (a second `bind` of a bound element throws `TypeError`
`ANI_INVALID_OPTIONS` and changes nothing; it can be bound again after its unbind), so a run (a leg, C-11.16) plays exactly one
animation per bound element. Each binding has one `createStyleWriter` and a footprint: the keys of the style sheet of the bound value
(`createStyleSheet(value, resolver)`, so transform keys such as `translateX` compose `transform`), a non-empty subset
of `{ transform, opacity }`, fixed at `bind`. A resolver must be pure, must not call back into the follower, and must
return exactly that set of declarations (the same names, no more, no fewer) for every value; `bind`, `jump`, every prepare and every inline write check it and throw
`TypeError` `ANI_INVALID_OPTIONS` otherwise. Ownership runs from `bind` to unbind or `dispose`, and `bind` writes the
current value inline at once, which registers the footprint with the development check. Every inline write of the
follower is an ownership handoff (bind, jump, landing, unbind), so it writes every declaration of the footprint
whatever the writer wrote before: a foreign inline write made while a run flew is overwritten at landing.
Exclusivity is Ani's promise for Ani's own writers only: in development builds a second registered Ani style
writer (any `createStyleWriter` of `follow`, a timeline or another follower) of the same declaration on the same
element is reported once per element and declaration as `ANI_DEV_CONFLICTING_WRITERS` on its inline write, naming
the declaration; an application or stylesheet write is
not detected, and nothing locks the footprint in production. While a run flies its animations sit above inline
style in the cascade, except under declarations the cascade ranks higher (an `!important` declaration, a running
CSS transition on the same property), which the caller must not combine with a binding.

### 11.4 Prepare, then commit (C-11.4)
A `set` validates its whole input first (C-4.6): an invalid target or velocity throws and changes nothing, whatever
the reduced-motion preference. It then reads `performance.now()` once, the command instant: the launch state is the
state at that instant (C-11.5) and it is the run's first-frame origin (C-11.7), however long preparing takes. It
then builds the new run without touching the current one: for each key
`channel(…).launch(to, 0, spring, state)` from the state at τ now (C-11.5), the given `velocity` replacing the
carried one per key; then the keyframes, each binding's resolved values (its keyframes and its target declarations,
kept for the landing) and every `KeyframeEffect` and `Animation`, the run clock included when the run has no binding. A throw anywhere in prepare
(a resolver, the horizon, construction) changes nothing. Commit runs no user code and constructs nothing: activate
the new animations paused at 0, cancel the old run's animations, swap the run and settle the old run's promise as
`'interrupted'`, in that order. Only activation can throw, and only on a platform fault: the follower then cancels the new
animations it had activated and rethrows, and the old run keeps playing. With no delay and no `velocity` given, a
fresh launch from the current state is exactly the trajectory `retarget` would give (C-4.3); a given velocity
replaces the carried one as `launch` does (C-4.4). Under `'compose'` a `set` while a run flies is prepared and
committed by §11.15 to §11.19 instead; a `set` from idle starts a run as above.

Three commands end in the target at once, with no run: a `set` from idle to the current value with no velocity
(nothing is written; it resolves `'ended'`), a `set` whose every Channel is already at rest on its target (its
horizon is 0), and a `set` under reduced motion (C-11.10). The last two write the target inline on every binding,
end any current run as `'interrupted'` and resolve `'ended'`.

### 11.5 Run timer and reading state (C-11.5)
Each run's **timer** is the animation that maps wall time to τ. All of a run's animations are started in one callback,
so the browser gives them one start time; the timer is the first bound element's animation. A targetless animation
(`new KeyframeEffect(null, null, { duration })`, the duration the run's horizon), the **run clock**, is the timer only
while no element animation can be: a run with no binding has one from its construction; the last binding's unbind
makes one at the run's start time before it cancels that animation; an element animation that is the timer and that
someone else cancels hands over to the next live element animation, else to a clock made at the run's start time
(the start the browser reported, else the time the run played minus its hold). A running targetless animation is
not composited: measured in Chromium 140, while one runs the compositor waits for a blocked main thread and drops one
frame at the start of every main-thread block, so a bound run keeps none. Only a timer's end lands the run (C-11.8).
`value` and `velocity` evaluate the run's Channels at:

| Phase of the run | τ |
|---|---|
| Prepared (paused at 0, until the first frame; for a step leg, C-11.17's first frame) | 0 |
| Pending (played, `startTime` null) | `timer.currentTime / 1000`, the hold the follower set (0 for a step leg, C-11.17) |
| Running | `(performance.now() − timer.startTime) / 1000`, at least 0 |
| Settled (τ ≥ the horizon) | the target exactly, velocity 0 |

With no run, `value` is the value last written inline and `velocity` is 0. A composition reads each leg this way
and sums them (C-11.18). The result is the state the native
timeline is scheduled to show at that wall instant, not a measured pixel.

### 11.6 Sampling (C-11.6)
Keyframes are taken every `SAMPLE_RATE` (1/120 s, the constant of C-7.1) of τ and at the horizon. Each equals
`Channel.valueAt` at its time to 1e-9, and the last is the target exactly. The horizon is the latest `settlesAt` of
the run's Channels; above 10 s (or a spring that never settles) prepare throws `RangeError` `ANI_INVALID_CONFIG` and
never degrades. Between keyframes the browser interpolates linearly. For the canonical set (400 px, 0.5 s, bounce 0,
from rest; 400 px, 0.5 s, bounce 0.2, launched at 2,000 px/s; 120 px, 0.35 s, bounce 0.3, from rest), on a key
mapped linearly to a declaration (a translation), the chord between consecutive keyframes stays within 0.5 px of the
Channel. The error scales as D·(Δt/T)², so this is an acceptance level for that set, not a bound for every spring,
and it says nothing about a non-linear resolver or about what a display presents.

With `keyframeTolerance` above 0 (0.1 by default; per key, a tenth of it on rotate and skew, a thousandth on scale, a
hundredth on opacity) the keyframes are thinned, extending each segment greedily from τ = 0. A kept segment is linear
where its chord stays within the limits at every dropped sample. Otherwise it is curved: the keyframe that starts it
takes the easing `cubic-bezier(1/3, y1, 2/3, y2)`, whose x is the segment's own time, so its y is the cubic Hermite in
τ of the segment's end values and Channel velocities on the key that moves most across it; that one progress drives
every key. A curved segment is kept only where it stays within the limits at every dropped sample and at the middle
of every sampling step it spans, against the Channels. Keys whose paths are proportional over a segment (every key of
a run launched from rest) take long curves; others take shorter segments. Kept keyframes keep their times and values,
and τ, the state, the velocity and the landing come from the Channels, unchanged. The browser draws far fewer
keyframes (a 0.6 s, bounce 0.25 spring over 400 px from rest: 135 samples, 57 chords, 10 curved keyframes), and its
cost to start an animation grows with their count.

### 11.7 First frame and joining (C-11.7)
A run's (a launch leg's, C-11.16) animations (and its clock, with no binding) are created paused at 0 in the command's task; a step leg
starts as C-11.17 says instead. In one `requestAnimationFrame`
callback the follower computes `h = min(max(0, ts − origin), 1000/60)` ms, where `origin` is the command instant (C-11.4;
layout's §10 rule; layout's copy is not shared). When `h` reaches the run's duration the run lands in
that callback (C-11.8), since `play()` from the end would rewind it to 0 (under `'compose'`, a launch leg with a step
flying beside it finishes there instead, paused at its end, and the composition lands when every leg has finished,
C-11.18); otherwise each animation gets
`currentTime = h` and then `play()`. A binding added during a run gets the run's keyframes: before the first frame it
is started with the run; when the clock's start time is resolved it takes that `startTime` and runs at once; while
the clock is pending it is held paused at the clock's `currentTime` and takes the clock's `startTime` when the clock
is ready, unless it was unbound or the run replaced in the meantime. A binding added during a composition joins
every leg this way (C-11.18). A hidden document runs no frame, so the run
stays Prepared until its first visible frame.

### 11.8 Landing and stale callbacks (C-11.8)
When the clock finishes, the follower writes the target declarations kept at prepare (no resolver runs) inline on
every binding and cancels every animation of the run, in one task. Element animations use `fill: 'forwards'`, so the
end is held if the callback runs late. Every frame, `ready` and `finished` callback checks that its run is still the
current one (under `'compose'`, that its leg still belongs to the current composition, C-11.18; and a joining
binding that it is still bound) and drops itself otherwise; the rejection `cancel()`
gives a `finished` promise is consumed.

### 11.9 Results (C-11.9)
The `set` promise resolves `'ended'` (landed, or ended at once per C-11.4), `'interrupted'` (a later `set` replaced the run
or composed onto it, or a `jump` ended it) or `'disposed'` (after `dispose()`), as `follow`'s (C-6.2). It never rejects: an invalid command
throws synchronously instead.

### 11.10 Reduced motion (C-11.10)
Read from `defaultClock.reducedMotion` at each `set`. Under `'jump'` (the default) with the preference on, the
follower ends any run, writes the target inline at once, starts no run and resolves `'ended'`. `'ignore'` plays
normally. A change of the preference during a run applies from the next `set`.

### 11.11 Unbind and dispose (C-11.11)
Unbind writes the scheduled state (C-11.5) inline, cancels that binding's animation and releases its writer; the run
continues for the other bindings, and with none left on its clock alone. `dispose()` does this for every binding,
cancels the clock and resolves `'disposed'`; the follower is then idle with `target` equal to `value`, the state it
wrote. A resolver that throws on that inline write is reported on a microtask,
and the animation is cancelled and the writer released all the same. `dispose()` is idempotent; `set`, `jump` or
`bind` after it warn `ANI_DEV_DISPOSED_USE` and do nothing (`set` resolves `'disposed'`, `bind` returns a no-op).

### 11.12 Properties (C-11.12)
Only `transform` and `opacity` are written inline (C-11.3). Under `'compose'` the follower also animates the
individual `translate` property (its second slot, C-11.16) and never writes it inline. `filter`, `rotate`, `scale`
and every other property wait for device evidence. Layout's ownership (layout §6.1) binds the caller, not core:
`scale` is never written or animated by the follower, `translate` only under `'compose'`, which therefore must not
bind a layout participant, and `opacity` must not be bound on an element whose opacity layout owns
(an element under presence or in a crossfade pair). Compositor eligibility is measured, never promised.

### 11.13 Held means jump (C-11.13)
Each `set` prepares a run, so calling `set` at input rate during a drag is outside the contract. Spring-smoothed
tracking under the finger stays on `follow`.

### 11.14 Platform and server rendering (C-11.14)
Construction validates its input and is otherwise inert: it touches no DOM and no Web Animations API, so a server
render or a discarded render is safe (`useTimeline`'s factory contract). The first `bind` or `set` checks for
`KeyframeEffect`, `Animation`, `document.timeline` and `requestAnimationFrame` and throws `TypeError`
`ANI_INVALID_OPTIONS` when one is missing; `jump` needs none of them. There is no frame-clock fallback (C-1.1). The
existing code fits, so no new error code is added.

### 11.15 Composition (C-11.15)
Under `retarget: 'compose'` a `set` while a run flies does not cancel the flying motion. It adds a **step**: a
from-rest spring of the follower's spring whose displacement is the change of target, `next − previous` per key,
on a second compositable property, so the browser draws the old motion and the step summed and keeps both moving
while the main thread is blocked. Ani's springs are linear in their state (C-3.2), so the sum equals the
velocity-carrying `retarget` of C-4.3 exactly: for a step committed at τ_s of the composition,
`x(t) = x_old(t) + Δ·(1 − S(t − t_s; 1, 0))` is `launch(next, t_s, spring, state(t_s))` with `S = Spring.at`
(property-tested to 1e-9 against `Channel.retarget` until the first landing that cuts a residual, of the
composition's Channels or of the `Channel` chain's, a Channel launched at rest on its target cutting none; after
that each landed Channel sits on its own target, so the composed state differs from the `Channel` chain by the residuals those
landings cut off, each within the tolerance and no larger than the step `'replace'`'s landing makes, C-3.2). Position and velocity are continuous at the step's start, so
the drawn motion has no step and no corner there, however late the main thread commits the command; the one
residual is the distance between the step's τ = 0 that the model assumes and the instant the browser's animation
engine starts it, at most the frame clock's lag (C-11.17), not the length of a main-thread block after the command.

**Eligibility.** A `'compose'` follower binds only a pure translation: every key is one of `translate`,
`translateX`, `translateY`, `translateZ` (checked at construction, which throws `TypeError` `ANI_INVALID_OPTIONS`
otherwise), and `bind` takes no resolver (so the footprint is `{ transform }`, C-11.3). The element is
an `HTMLElement`: Chromium does not run an individual transform property of an SVG element on its compositor, so an
`SVGElement` is refused until a browser case shows it composited (§13.2). `bind` of anything else throws
`TypeError` `ANI_INVALID_OPTIONS` and changes nothing; it never degrades to `'replace'`. The
caller guarantees what the follower cannot read without computed style (C-11.1): the element's authored
`translate`, `rotate`, `scale` and `offset-path` are `none` (an offset path keeps the element off the compositor;
CSS applies `translate · rotate · scale · transform`, so a rotation
or scale there would turn the `transform` slot and not the `translate` slot), and it is not a layout participant
(layout reserves `translate`, layout §6.1).

### 11.16 Slots and legs (C-11.16)
A **leg** is a run of Channels on one slot: its Channels, one animation per binding with `fill: 'forwards'` and its
own timer, started in one callback (C-11.5). Each binding has two slots: `transform` (absolute: it
carries the rest, written inline as today) and `translate` (an offset from 0, animated only, never inline). A slot's
keyframes are the follower's keys mapped per axis: on `transform`, the declaration of C-11.3; on `translate`,
`translate: <x>px <y>px` with `x = translate + translateX` and `y = translateY` (ani's `translate` key is CSS
`translate(v)`, an X translation), or `<x>px <y>px <z>px` with `z = translateZ` when the follower has a
`translateZ` key, the same arity in every keyframe. A composition is at most one leg per slot; while it lasts,
`transform` always holds a leg and the sum of the legs' targets is the follower's `target` to rounding.
- A **launch leg** starts a composition: a `set` from idle, a `set` with `options.velocity` (a replaced velocity is
  not a sum, C-4.4) and the fallback (C-11.19). It plays on `transform`, from the composed state with its velocity,
  and starts by the first-frame rule of C-11.7. Any leg on `translate` is cancelled in the same commit. A
  composition of one launch leg is exactly a `'replace'` run.
- A **step leg** plays from rest at its slot's held value `c` (a settled leg's target, or 0 on a free `translate`)
  to `c + Δ`, `Δ = next − previous` per key. The slot is `translate` when no leg of it flies, else `transform` when
  that leg has settled (a settled leg holds its target by its fill, so the new leg starts where it stands and
  replaces it in the commit), else there is none and the command falls back (C-11.19); it also falls back when the
  step would leave the two slots offsetting each other beyond `MAX_SLOT_OFFSET` (C-11.19). A key whose Δ is 0 gets a
  Channel at rest; a step whose horizon is 0 is a leg settled from its start (held at `c + Δ` by its fill).
- A `set` while composing whose Δ is 0 for every key and that gives no `velocity` adds no leg and changes no slot: it settles the previous
  `set`'s promise `'interrupted'`, and the composition's landing resolves the new one. The zero-horizon rule of C-11.4
  applies to launches only: a launch whose horizon is 0 (the composed state at rest on
  the target) lands at once.
- Every leg plans with the follower's tolerance. Each of a leg's Channels lands on its target exactly at its settle time
  (C-4.1, C-11.5), a step of at most the tolerance in position and speed, so each landing within a composition is no larger than a `'replace'`
  run's landing (C-3.2), and a composition without a step lands as `'replace'` does, at the same horizon.
- The commit of a step cancels nothing that flies: it activates the step's animations and clock, cancels only a
  settled leg it replaces on the same slot, swaps the target and settles the previous `set`'s promise as
  `'interrupted'`, in that order, running no user code. Prepare (Channels, keyframes, every `KeyframeEffect` and
  `Animation`) may throw and then changes nothing, as in C-11.4.

### 11.17 A step starts in the first frame after its command (C-11.17)
A step leg is created paused at τ = 0 in the command task. It is `play()`ed at τ = 0, with no first-frame hold and no
`startTime` written, in the first `requestAnimationFrame` callback whose timestamp is later than the command instant
(`origin`, C-11.7) and, once per leg, no more than 1/60 s older than `performance.now()` when the callback runs. A
callback whose timestamp is at or before `origin` asks for the next frame and plays nothing; the first callback whose
timestamp is more than 1/60 s old does the same and moves `origin` to that callback's `performance.now()`; a second
stale callback plays the leg, so a main thread late in every frame still starts it. The browser then gives the leg's
animations one start time when it commits them, and the model reads that start (C-11.5: τ = 0 until it is
reported). Until then the step holds its slot's value `c` at velocity 0, what that slot already showed, so the drawn
value moves by the flying leg alone: a main-thread block after the command, in the command's task or in the rest of
the frame it ran in, delays the step and moves nothing back.

The frame rule is what keeps the block out of τ. A browser stamps every animation played during a frame with that
frame's time. A command made inside a frame (a `requestAnimationFrame` callback, or an input event Chromium
dispatches at the start of a frame) runs after that time, so a step played in the command task would start before
its command, and a block later in that frame would count in its τ: the first frame after a 50 ms block would draw
the step 50 ms along, a jump of `Δ·(1 − S(0.05 s; 1, 0))`. A command made between frames (a click, a timer) and
followed by a block meets the same jump another way: Chromium runs the frame the block delayed with the time of a
vsync inside the block, so that frame's timestamp is later than the command and earlier than the block's end; its
age when the callback runs gives it away. Under the rule the step starts with a frame that began after the command
and is at most 1/60 s old, so τ holds at most the frame clock's lag (a frame's time can precede the end of a block
by up to 1/60 s), never the block. The once-per-leg bound is what lets an always-late main thread start the step,
and it has a price: the second stale callback plays the leg whatever its age, so that frame's own lateness (rAF
callbacks or input handlers that ran long before this one, or a second block that delayed that frame too) counts in
τ, as it does for any animation started in that frame. The cost of the rule is latency: a command made inside a
frame starts its step one frame later; a stale frame adds one more, and the frame after it may still be stamped at
or before the moved `origin`, so after a block the step waits at most two frames, besides any frame stamped at or
before the command; a command between frames with no block costs nothing, since its leg would start with that frame
either way.

A hold would add `Δ·(1 − S(h; 1, 0))` at the first frame (about 23 px for a 600 px reversal of a 0.35 s, bounce 0.3
spring at h = 1/60 s). A launch leg keeps C-11.7's hold and its bound: it replaces the motion on `transform`, so it
has no flying leg to superpose on, and the hold keeps its first frame where the command left the state (C-11.19).

### 11.18 State and landing of a composition (C-11.18)
`value` and `velocity` are the sum over the composition's legs of each leg's C-11.5 state at the same wall instant
(a settled leg contributes its target, velocity 0). `target` is the last `set`'s target. `status` is `PLAYING` from
the composition's first `set` until it lands. A leg owns no promise: the composition's promise is the last `set`'s,
and it resolves `'ended'` when the composition lands. The composition lands when every leg's timer has finished:
the follower writes the target declarations inline and cancels every animation of every leg, in one task (C-11.8);
each callback checks that its leg still belongs to the current composition. A leg that settles while another flies
is held by its fill and does nothing; a launch leg whose first frame is already past its end (C-11.7) finishes
paused at its end and is held the same way. `jump`, reduced motion, unbind and `dispose` act on the composition as C-11.2,
C-11.10 and C-11.11 do on a run: unbind writes the composed state inline and cancels that binding's animations on
both slots. A binding added during a composition takes the keyframes of every leg, settled legs included (a settled
leg's animation joins at its timer's `startTime`, past its end, and is held by its fill; one that finished in its
first frame joins paused at its end), each started with its own
leg's timer as C-11.7 joins a run; its inline `transform` (the composed value, written by `bind`) is then covered by
its `transform`-slot animation, so no offset counts twice.

### 11.19 Budget and fallback (C-11.19)
Two slots hold at most two flying legs. A `set` that finds no slot (both legs fly) re-launches: it reads the
composed state at the command instant and starts a launch leg on `transform` from it, velocity carried, cancelling
both legs in the commit, which is `'replace'`'s command applied to the composed state. Its first frame obeys C-11.7,
so the fallback carries C-11.7's bound on a block after the command (the first frame advances at most 1/60 s), the
behaviour of every `'replace'` retarget. A third retarget within one settle time of two others is the case that
pays it. The composed state it reads is C-11.5's: a leg the engine has started but not yet reported reads at its hold,
so a block between that leg's commit and the report adds to the step back (§13.5).

The slots' sum is the target, but each slot alone is not bounded by it: retargets that alternate direction at a
rhythm between half and one settle time find the older leg settled and the newer flying at every `set`, so they fold
onto each slot in turn (C-11.16), the composition never lands, and the two slots drift apart by about one Δ per fold.
The engines keep a translation in single precision, so the drawn sum of two large opposite slots would lose the
sub-pixel, then the pixel. A step that would leave the two slots' targets of opposite signs on a key, both beyond
`MAX_SLOT_OFFSET` (65,536 px, where a single-precision step is 2^-7 px), therefore re-launches as the fallback does
instead, which puts the whole composed state back on `transform`. A first step on a free `translate` reaches the
bound only when its Δ and the `transform` target are both beyond 65,536 px with opposite signs; the alternating
rhythm pays one re-launch per about 2 · 65,536 / |Δ| folds.

## 12. The frame-clock write path

### 12.1 One path (C-12.1)
`rafTimeline`, `rafGroup` and `follow` write a binding without a resolver through one path: a value plan compiled from
the key layout (`createValueStylePlan`: one lane per key, the transform parts and the other declarations) and the
writer's `writeValues(plan, values)`. The owner compiles the plan once per key layout and keeps it (a follower for its
life, a timeline or group run per layout); no frame looks a plan up. A binding with a resolver keeps the sheet path
(`createStyleSheet` and `write`): a resolver maps a value to any declaration and any text, which a plan cannot know
ahead, so it pays a record and a style object per frame by choice.

### 12.2 Rounding before the compare (C-12.2)
The writer rounds each value to its kind's grid before it compares it with the last written value, so a value that
moves less than its grid writes nothing. The grids (steps per unit) keep the drawn error at or below 5e-4 px within
1000 px of the origin: lengths and translations 1e3 (0.001 px), `scale` 1e6 (1e-6 of a 1000 px box is 0.001 px),
angles 1e5 per degree (1e-5 deg at 1000 px is 1.7e-4 px), `opacity` 1e4 (below one 8-bit level), other numbers and
custom properties 1e6. A value whose scaled magnitude reaches 2^52, and every non-finite value, passes through
unrounded. The grid belongs to the frame-clock writer alone: `createStyleSheet` and every WAAPI keyframe stay
`Channel.valueAt` to 1e-9 (C-7.1, C-11.6). `rafGroup`'s transform text, shared by the targets of one runtime, is
rounded on the same grid.

### 12.3 One cache authority (C-12.3)
A writer remembers what it wrote in one of two records: per declaration text for the sheet path, per lane rounded
value for the value path. Writing through one path clears the other's record, and a new plan layout clears the lane
record, so a binding that switches path or layout writes every declaration that differs from what it last wrote on
either; `forget` clears both. A transform text shared by the targets of one `rafGroup` runtime is recorded by its source
and revision, not by its lanes: writing it clears its parts' lane record, a lane write clears it, and a target whose
source did not build a new text compares one number and writes nothing.

### 12.4 Settled tails write nothing (C-12.4)
A binding whose rounded values did not change since its last write writes nothing and allocates nothing in that frame;
a binding that writes allocates the text it writes and no other object. A runtime of `rafGroup` builds its shared
transform text again only when a rounded part moved. The frame clock requests each frame with one callback bound to
its current request, so an empty steady loop allocates nothing either.

## 13. Open items
Work that the native-grade optimization and the compositor research (2026-12) proposed and deliberately left out,
with the evidence that decides it. An open item is not a contract: nothing in §1 to §12 depends on it, and it closes only by a change that adds its
contract and its proof.

### 13.1 Release handoff from `follow` to `waapiFollow` (open)
**Proposal.** When a drag releases, hand the motion from `follow` (main-thread frame clock) to `waapiFollow`
(document timeline) with the release velocity, `waapiFollow.set(target, { velocity })`, so the rest of the fling
plays on the compositor at the display's own rate instead of the frame clock's (on iOS Safari a page's rAF is
reported to run at 60 Hz on a 120 Hz ProMotion display, unmeasured here; layout §10 records the measured Tauri
WKWebView cadence).

**Why it is open.** Compositor eligibility is decided by measurement only (C-11.12), and no device has run the
optimization session yet (layout `NATIVE_QUALITY.md`, session C: Status BLOCK). The switch also crosses two
ownership footprints (C-11.3, C-12.3) in one frame, so a wrong frame shows as a visible jump at the moment the
finger lifts. Shipping it before the device shows a gain would trade a measured 60 Hz path for an unmeasured one.

**What closes it.**
1. Session C on a ProMotion iPhone and a 60 Hz iPhone shows the frame-clock fling missing the display's own rate
   (dropped frames at the page's rate in the `opt_follow_drag_*` steady window), and a release scene shows the
   document timeline holding it.
2. The adapter or layout policy that switches (core keeps both followers as they are, C-1.1), with a unit test of
   continuity in position and velocity at the switch (on the C-12.2 grid) and a browser case in Chromium and WebKit.

### 13.2 Native `composite: 'add'` for compositions (open)
**Proposal.** On engines that run additive effects on their animation engine (Safari 27.3 release notes: composed
animations of transform, the individual transform properties, opacity, filter and backdrop-filter run in the
remote layer tree), stack every step on `transform` with `composite: 'add'`: no slot budget (C-11.19), any
`transform` footprint including scale in log space, and opacity steps.

**Why it is open.** Chromium does not run an effect whose composite mode is not `replace` on its compositor
(`compositor_animations.cc`, failure `kEffectHasNonReplaceCompositeMode`), and WebKit before 27.3 takes the whole
element off its accelerated path when one effect adds. The capability is not detectable from script, so a wrong
guess moves every animation of the element to the main thread, the opposite of the goal. The same evidence decides SVG
targets, which C-11.15 refuses: Chromium keeps an individual transform property of an SVG element on the main
thread (`kSVGTargetHasIndependentTransformProperty`).

**What closes it.** Session C rows `opt_follow_retarget_*` on an iPhone with iOS 27.3 or later and one before it,
showing the additive stack holding its cadence through a 120 ms block where the earlier version does not, and a
capability policy (version table, with a development warning when it is unknown) that the browser cases pin.

### 13.3 Default `retarget` (open)
**Proposal.** Make `'compose'` the default for eligible bindings. **Why it is open.** A default must not depend on
an unmeasured device; the composition changes which property a binding animates. **What closes it.** Session C
shows the composition holding position and velocity through a retarget under a block on the device rows where
`'replace'` steps back (`opt_follow_retarget_*`).

### 13.4 Velocity across a `waapiTimeline` interruption (open)
A timeline interruption cannot compose: the old plan's later segments would keep playing under the step. Carrying
velocity there needs the compiler to seed a spring segment with the velocity of the interrupted plan, a re-launch
with C-11.7's bound (C-11.19); it waits for its own contract and browser cases.

### 13.5 Reading a leg the engine started but has not reported (open)
**Proposal.** C-11.5 reads a pending leg at its hold (0 for a step). An engine that starts an animation on its
compositor reports the start time to the main thread only with a later main frame (Chromium), so between the frame
that commits a leg and that report the model lags what the engine draws. A main-thread block in that window stretches
it: a read made after such a block and before the report (an input task the browser runs ahead of its next frame)
sees the leg at its hold. The drawn motion is unaffected, and so is a step, which reads only the legs' targets and
settledness (a leg not yet reported counts as flying); but a fallback (C-11.19), a `set` with `velocity`, `jump`,
unbind and `dispose` then start from, or write, a state up to the block's worth of that leg behind what is shown,
under `'replace'` as under `'compose'`. Proposal: while a played leg is pending, read it from the timestamp of the
first frame after its `play()` (the frame whose update commits it) instead of its hold.

**Why it is open.** Whether that frame's timestamp is the engine's start on every engine (Chromium's compositor
start, WebKit's update-the-rendering start and its Core Animation offset) is measured, not read from a
specification; a wrong estimate moves every pending read by a frame.

**What closes it.** A browser case in Chromium and WebKit that blocks the main thread right after the commit frame
of a step and of a launch and reads `value` before the start is reported, gating it against the drawn chords, and
the session C rows `opt_follow_retarget_*` extended with that block placement.

## 14. Motion: Ani 3
`src/motion` is the engine behind `ani`. It stands beside §4 to §12, with its own entries of the bindings and
of layout (`/next`), until the package roots take them over; nothing in §4 to §12 depends on it.

### 14.1 Three nouns (C-14.1)
- A **definition** (`ani.to`, `set`, `delay`, `sequence`, `parallel`, `stagger`, `loop`, `spring`, `curve`) is a plain
  value: checked and copied where it is written, frozen, and used any number of times, by anything. It knows no
  element, no clock and no playing. Values stand where a motion is expected: `{ x: 1 }` is `ani.to({ x: 1 })`.
- A **value** (`ani.value`, `ani.list`) is state: numbers, their speeds, and what draws them.
- A **timeline** (what `to`, `timeline` and `scrub` return) is time: one passage of a definition through a value, on a
  time of its own that starts at 0.

### 14.2 The laws of a timeline (C-14.2)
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

### 14.3 What moves (C-14.3)
A **lane** is one moving number: a leg (§3.2's closed form, or a curve) and its place in a plan, as a pure function of
its timeline's time in both directions. So `pause`, `seek` and `scrub` copy nothing and store nothing. An item's values
and its lanes' numbers live in one array of doubles. A **plan** is what a definition says about one key, read out of
the tree once and kept on it; a pose needs none, so an app that only sends poses ships no reader.
- A frame advances every playing timeline's time, then reads each lane that moves, once. A lane that settled is not
  read again. Nothing is allocated but the text of the styles that changed.
- A value that never moved has no lanes: they are made when something is to move. Items that start alike share their
  numbers and one look until then.
- Sending a value again to where it already goes, the same way, is the timeline that does it.
- Items of a list whose lanes hold the same numbers are worked out once and drawn from one look, until one of them is
  sent another way.
- An item whose every lane still waits (a staggered row before its turn) is not read until the first of them starts.
- Ways of moving are interned: "the same way" is one comparison.

### 14.4 Drawing (C-14.4)
Without a `render` function each key is the style of its name, transform functions joined in one, on the grids of
C-12.2; a number that did not move on its grid writes nothing,
and neither does the first look of an element whose page already shows it. `render(value)` is called once for elements that show
the same numbers; one that names a second parameter is called for each, with its index. What a `render` moves of its
own value is drawn after it. A style it no longer returns is the page's again. An array of numbers is not a style: it needs a `render`.

### 14.5 The browser's engine (C-14.5)
`engine: ani.browser` draws with Web Animations on the document timeline. It reads the same lanes, so a value, a
velocity and a status are the frame engine's to 1e-7.
- A call bakes nothing. The next frame draws every item that changed by then, once; until then the browser goes on
  with what it had. An item no call touched keeps its animations.
- A motion that starts while nothing else moves stands until its first frame, which advances it by at most one 60 Hz
  frame. One that joins others keeps their time; a key that goes on loses none to one that starts.
- A CSS easing is handed over as it is. Any other movement becomes the fewest `cubic-bezier` pieces that stay within
  0.1 px, 0.01 deg, 0.0001 of a scale and 0.001 of an opacity of it. A number the browser does not take (an opacity
  above 1, a width below 0) is drawn as the nearest it does. What `render` draws, colors, lengths and custom
  properties are sampled at 1/120 s. A jump is two keyframes at one offset.
- An endless loop becomes one animation with `iterations: Infinity` once its keys repeat with one period, however long
  it waits. Loops of different periods on one element, and movements longer than 60 s (10 s where sampled), are drawn
  piece by piece, each worked out before the one before it ends.
- A timer, not a frame, tells the end of a timeline, so `finished` resolves in a page that draws no frames. What came
  to rest is written inline as its animation is taken away.
- `onUpdate` is called when it starts, when everything stopped, and on `set`. `scrub` needs the frame engine.

### 14.6 Components (C-14.6)
A binding says what a component wants of a value after each of its commits; it holds no motion of its own. `Link` and
`ListLink` (`@freestylejs/ani-core/adapter`) are that, once for React, Vue, Svelte and Solid. What a framework adds is
when to say it, and how an element arrives and leaves.
1. `useAni(initial, options)` gives the value itself (§14.1) with `ref`, `style` and `part(name)`; `useAniList` the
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
   else are drawn at once, without a motion, and nobody is told: no value changed. `transition` follows the component
   where it says its options again (React, Solid) and is read once elsewhere. `engine`, `clock` and `tolerance` are read once.
7. Where a framework watches what a function reads (Vue, Svelte, Solid), `to`, `render` and `parts` may read state, and
   a goal may be a proxy that is changed in place: it is read, and kept, each time it is asked.
8. Solid works out what everything reads before the page changes. There a goal is asked first (`ask`, `askItems`) and
   handed over with what was said once the page has changed (`say(now, asked)`), so it is asked once.
9. A value lives as long as its component: it stops, and is disposed, with it. React's StrictMode sees one value.

### 14.7 Evidence (C-14.7)
`src/motion/__tests__/agreement.test.ts` runs random motions in two engines at once: `follow` and `rafTimeline`
against this one (values to 1e-9), a list against its items as values of their own, and the browser's drawing against
the frame clock's, item by item. `tests/browser/cases/motion.ts` holds and compares real pictures, and
`motion_bindings.ts` does with every binding and both engines.
`bench/size` measures `motion`, `motion-browser` and the three `motion-react` and `motion-solid` entries.
