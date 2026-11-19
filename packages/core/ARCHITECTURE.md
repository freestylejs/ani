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
- There is no automatic or hybrid engine: `rafTimeline` / `follow` / `FrameEngine` run on the frame clock;
  `waapiTimeline` runs on the document timeline. The caller chooses; core never hands one to the other.
- Developer warnings are measured facts (§9). A guess is never printed.

### 1.2 Entries (C-1.2)
| Entry | Holds | Guarantee |
|---|---|---|
| `@freestylejs/ani-core` | the product API: clock, physics, `Channel`, `FrameEngine`, `follow`, timelines, nodes, timing, style sheet values, errors | semver; exact declaration snapshot |
| `@freestylejs/ani-core/values` | value codecs | semver; snapshot |
| `@freestylejs/ani-core/testing` | `createManualClock`, `resetDefaultClock` | semver; snapshot |
| `@freestylejs/ani-core/adapter` | what sibling `@freestylejs/*` packages need (`devWarn`, `devKey`, `noteOwnedWrite`, `ownedWritesOf`, `DEV`, `createAniError`, `createTimelineController`, `createStyleSheet`, `normalizeRepeatCount`, `toIterationCount`) | stable within one release of the lockstep group only; not an application API |

`package.json` lists every entry explicitly; there is no wildcard subpath. Every other module is private.

### 1.3 Object model (C-1.3)
```
physics (pure)      spring · settleTime · perceptual                  no clock, no DOM
Channel (pure)      legs of closed-form motion on its owner's time    no clock, no DOM
Clock               frames, phases, time, reduced motion, visibility
FrameEngine         a numbers-first renderer on a Clock (abstract)    subscribes only while something moves
follow              keyed followers: one Channel per key on a private FrameEngine
timelines           rafTimeline / rafGroup / states (frame clock), waapiTimeline (document timeline)
```
Imports point downward only. `Channel` depends on physics; `FrameEngine` on the clock and `Channel`'s motion type;
`follow` on both.

## 2. Time

### 2.1 Domains (C-2.1)
`clock.now()` is milliseconds in the frame timestamps' domain. `update(dt)` receives seconds, lag-smoothed, capped
by `maxDeltaTime` and multiplied by `timeScale`. A time origin (when a motion's start state was true) is stamped with
`now()`; its first update advances `startDelta(origin)` (at most one ordinary frame).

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
`duration` is the perceptual duration in seconds (> 0; the undamped period, `ω₀ = 2π/duration`, mass 1), `bounce` is
in (−1, 1): 0 is critically damped, positive overshoots, negative is overdamped; `ζ = 1 − b` for `b ≥ 0` and
`ζ = 1/(1 + b)` for `b < 0`. `follow`, `Channel` and timelines take `SpringOptions` or a `Spring`. There is no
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

### 3.3 Projection is gesture's (C-3.3)
Core has no release projection. The one formula is `@freestylejs/ani-gesture`'s `project(velocity, rate)`.

## 4. Channel

### 4.1 Model (C-4.1)
`channel(initial, tolerance?)` returns one animated number as a list of legs on its owner's time (seconds). A leg
starts at a time, from a value and a velocity, and heads for a target by a closed-form spring, a tween, or at once.
Any time is evaluable exactly, so a manual clock replays bit for bit. `tolerance` (default `{ position: 0.01, speed:
0.5 }`) decides when a spring leg is settled. A `Channel` holds no clock and touches no DOM.

### 4.2 Motions (C-4.2)
```ts
type ChannelMotion =
  | { kind: 'spring'; spring: SpringOptions | Spring; delay?: number; reduced?: ChannelMotion }
  | { kind: 'tween'; duration: number; delay?: number }
  | { kind: 'jump' }
const JUMP: ChannelMotion
```
A `tween` moves by the quintic smootherstep `u³(6u² − 15u + 10)` from rest to rest; it is the shape of reduced-motion
substitutes. `reduced` is the motion's substitute under reduced motion (§5.5); a `Channel` itself never reads a
preference. `delay` is seconds (≥ 0).

### 4.3 Retarget (C-4.3)
`retarget(to, at, motion)` is a command. The new leg starts at `at + delay` from the state the channel has then
(value **and** velocity), so a command never drops momentum. It has no velocity parameter. Legs planned to start at or
after the new start are replaced; legs before it keep running (a delayed retarget continues the current motion until
its delay, J-002).

### 4.4 Launch (C-4.4)
`launch(to, at, motion, from)` starts from the explicit state `from = { value, velocity }`: a finger's release (its
velocity as delivered, never sign-clamped) or a swell folded into the change that ends it. Undelayed, the leg starts at
`at` from `from`. Delayed, the channel carries on from `from` toward its previous heading on the same spring until
`at + delay`, then turns toward `to` from the state it has then.

### 4.5 Jump and reading (C-4.5)
`jump(value)` lands at once and drops every planned leg. `valueAt(t)` and `velocityAt(t)` evaluate the leg running at
`t` (before the first leg: its start value, velocity 0; after a leg settles: its target, velocity 0); they allocate no
object (neither do `Spring.at`/`velocity`): what an engine reads every frame for every channel is garbage-free apart
from the numbers the compiler may box. `target` is the last planned leg's target; `settlesAt` its settle time (`-Infinity` with nothing planned);
`settledAt(t)` is `t ≥ settlesAt`.

### 4.6 Validation (C-4.6)
A non-finite value, target, time, delay or duration throws a `RangeError` (`ANI_INVALID_CONFIG`) and changes nothing; a
motion of an unknown kind throws a `TypeError`.

## 5. FrameEngine

### 5.1 Role (C-5.1)
`FrameEngine` is the abstract base of a numbers-first renderer: an object that owns channels, computes a frame in
`step(time)` (no DOM) and writes it in `draw(time)` (commit phase), on a `Clock` (default `defaultClock`). It
subscribes to the clock only while `moving(time)` is true or a scheduled callback is pending, so an idle engine costs
nothing. It reads no layout in a frame.

### 5.2 Time (C-5.2)
`now` is the engine's time in seconds. Awake inside a frame, it is the frame's time. Awake between frames, it is the last
frame's time plus `clock.startDelta(lastFrame)`, so an input handled between frames neither stalls nor lags. Asleep,
time stands still: a motion started then begins at that instant, and the first frame after the wake advances it by the
time since the wake. `wake(origin?)` subscribes (idempotent); `origin` (ms, the `now()` domain, default `clock.now()`)
is the instant the started state was true, e.g. the pointer event that released it.

### 5.3 Scheduling and timers (C-5.3)
`schedule(at, run)` runs `run(at)` on the first frame whose time is at or after `at` (seconds, engine time), in (at,
insertion) order, before `step`; it wakes the engine. `cancel(id)` drops it. `timers` is a `Timers` (§2.4) on this time:
`setTimeout(cb, ms)` schedules at `now + ms/1000`; `now()` is `clock.now()`. A recognizer given `engine.timers` decides
on the same frames as the motion it drives.

### 5.4 Frame (C-5.4)
`update(dt)`: advance time by `dt`, run due scheduled callbacks, `step(time)`; then sleep when nothing is pending and
`moving(time)` is false. `commit()`: `draw(time)`. A subclass may call `draw(this.now)` at once from a command (outside a
frame). Both are the clock's entry points, not the caller's.

### 5.5 Reduced motion (C-5.5)
`reduced` is `clock.reducedMotion`. `motion(m)` resolves a motion for the current preference: `reduced ? (m.reduced ??
JUMP) : m`. Engines pass every motion through `motion(m)`; the substitute's design is the engine author's.

### 5.6 Dispose (C-5.6)
`dispose()` stops for good: pending callbacks are dropped, the engine unsubscribes, nothing is drawn after it, and
`disposed` becomes `true`. A `wake` after dispose does nothing and, in development, warns `ANI_DEV_DISPOSED_USE` once per
engine, naming `useTimeline` (React) as the owner that keeps an engine alive across StrictMode replays.

## 6. follow

### 6.1 Shape (C-6.1)
`follow(initial, { spring?, tolerance?, clock?, reducedMotion? })` returns a keyed follower: `value`, `velocity`,
`target`, `status` (`IDLE` / `PLAYING`), `set(target, { velocity? })`, `jump(value)`, `bind(target, { resolver? })`,
`onUpdate(listener)`, `dispose()`, `disposed`. `spring` is `SpringOptions` (default `{ duration: 0.5, bounce: 0 }`);
`tolerance` is `{ position?, speed? }` in the keys' units (default `1e-3` each); `reducedMotion` is `'jump'` (default) or
`'ignore'` (a `{ maxDuration }` throws: a spring has no duration).

### 6.2 Motion (C-6.2)
Each key is a `Channel` on a private `FrameEngine`, closed form. `set` merges the target and launches every changed key
from its current state (value and velocity; `options.velocity` replaces the velocity of the given keys), so repeated
input builds on where the motion is heading. The promise resolves `'ended'` once every key settles, `'interrupted'` when
a later `set`/`jump` replaces the motion, `'disposed'` after `dispose()`.

### 6.3 Time origin (C-6.3, D9)
A velocity-seeded `set` from idle continues from the instant the value became true (construction, a `jump`, a landing,
or the frame that advanced it), at most one frame back (`startDelta`).

### 6.4 Reduced motion, bind, listeners (C-6.4)
Under `'jump'` with the clock's preference on, `set` lands at the next commit, velocity 0, and resolves `'ended'`. `bind`
writes changed declarations in the commit phase and the current value at once. `onUpdate` listeners get one frame per
clock frame while moving and the synchronous notification of `jump`; a throwing listener is reported on a microtask and
does not stop the others.

## 7. Timelines
`rafTimeline`, `rafGroup`, `createStates` and `waapiTimeline` are specified in `src/API.md`. Their spring timing input is
`{ duration, bounce }` (C-3.1); `timing.spring` / `timing.dynamicSpring` take no `{ m, k, c }`.

## 8. Reduced motion (C-8.1)
| Consumer | Policy |
|---|---|
| timelines | `reducedMotion: 'jump' \| 'ignore' \| { maxDuration }` read at play |
| `follow` | `'jump' \| 'ignore'` (§6.4) |
| `FrameEngine` subclasses | `motion(m)` with the motion's `reduced` substitute, `JUMP` by default (§5.5) |

## 9. Diagnostics (C-9.1)
Every development warning goes through `devWarn(code, message, key)`: a coded message with a docs anchor, printed once per
key; production builds carry no message text. A warning states a measured fact (an observed write, a disposed object
used, a conflicting writer); a heuristic is never printed.

## 10. Surface and versions (C-10.1)
The declaration snapshot of every entry is committed; a change to it requires a changeset whose bump is at least the
classified change (removed or changed = major, added = minor). Core, layout, react, vue, svelte and solid version in one
lockstep group; gesture versions independently. The adapters take core as a peer dependency.
