# @freestylejs/ani-gesture: Architecture

This document is the authority for input in Ani: touch, pen and mouse pointers. The program's order applies:
this file outranks the README, the docs site and comments. `packages/layout/ARCHITECTURE.md` §5.10 stays the
authority for the drive seam that a gesture feeds.

## 1. Purpose and boundaries

The goal is iOS-native direct manipulation on the web. A finger on an element moves that element with no lag,
no jump and no lost velocity. Simultaneous gestures and native scrolling share one touch the way UIKit
arbitrates them.

**ani-gesture owns:**
- **Pointer tracking (§2):** every pointer of a touch sequence, its capture, samples and velocity.
- **Recognition (§3–§4):** UIKit-equivalent recognizers (Pan, Tap, LongPress, Pinch, Rotation) with one state
  machine.
- **Arbitration (§5):** which recognizers own which pointers, between gestures and against native scroll
  (`touch-action`).
- **Kinematics (§6):** the release-velocity contract, projection, deceleration over time, snap selection and
  rubber band, all as pure closed-form functions.
- **The scroll controller (§7):** a JS-driven scroll region with UIScrollView physics, used where a single touch
  must be handed between a scroll and an enclosing drag.

**It moves nothing (G-1.1):**
- A recognizer reports input. Motion stays with `@freestylejs/ani-core` (followers, springs) and
  `@freestylejs/ani-layout` (the drive seam).
- The scroll controller is the one component that produces positions. It writes them only through an injected
  port (§7.4).

**It is framework-free and dependency-free (G-1.2).**
- It imports no core or layout type. It declares structurally identical ports instead, as the drive seam
  already does.
- Adapters bind it to a framework (§9). They add no gesture logic.

## 2. Pointer tracking

### 2.1 Touch sequence
- **Start and end (G-2.1).** A touch sequence starts when a document with no live pointers gets a
  `pointerdown`. It ends when the last of its pointers ends.
- **What ends a pointer:**
  - `pointerup`;
  - `pointercancel` (reason `'browser'`: the browser took the touch, typically for a native pan or zoom);
  - `lostpointercapture` (reason `'lost-capture'`);
  - window `blur` or a hidden document (`'blur'`);
  - the detach or disconnection of every participating element (`'unmount'`);
  - unusable input (`'input'`: a non-finite coordinate or time).
- **Exactly once.** Each pointer ends exactly once. Its terminal state is recorded before any user code runs,
  so a handler that re-enters (by releasing capture, say) cannot end it again.

### 2.2 One tracker per document
- **Listeners (G-2.2).** Tracking listens once per document, in the capture phase: `pointerdown`,
  `pointermove`, `pointerup`, `pointercancel`, `lostpointercapture`, plus `blur` and `visibilitychange`. Bound
  elements add no listener of their own. A pointer's participants are fixed at its `pointerdown` from the event's
  composed path (§5.1).
- **Capture.** The innermost participating element takes pointer capture at `pointerdown`, so moves outside
  its box keep arriving. Capture is released at the pointer's end and never held past it.
- **Idle cost.** No listener or frame callback exists for a document with no bound element.

### 2.3 Samples and velocity
- **Per-pointer history (G-2.3).** Each pointer keeps a sample history under the release-velocity contract
  (§6.1):
  - its own `timeStamp`s;
  - coalesced samples of the same pointer between the previous and the dispatched event;
  - the final-up sample;
  - equal-time samples keep the latest position;
  - a clock discontinuity resets the speed, never the position.
- **Position is authoritative.** The latest dispatched position is the pointer's position, even when its timer
  bucket is old.

### 2.4 Centroid and re-anchoring
- **Centroid (G-2.4).** A recognizer that tracks several pointers reads their centroid.
- **Re-anchoring.** When a pointer joins or leaves a recognizer, the recognizer re-anchors: it shifts its
  origin by the centroid's jump, so its translation, and the history its velocity is measured on, stay
  continuous. Adding or lifting a finger never moves the content.

### 2.5 Retention
- **Nothing retained (G-2.5).** The tracker holds a pointer's participants only for that pointer's life, and a
  recognizer only while it is attached.
- **After detach, or when a sequence ends,** no element, recognizer or handler stays referenced by the tracker
  or the arena.
- **Gate:** a retention test with forced collection, as for layout §9.5.

## 3. The recognizer state machine

### 3.1 States (G-3.1)
- **Continuous recognizers** (Pan, Pinch, Rotation, and LongPress after its hold): `possible` → `began` →
  `changed`* → `ended`. From `began` or `changed` they can instead reach `cancelled`. From `possible` they can
  only reach `failed`.
- **Discrete recognizers** (Tap): `possible` → `recognized` or `failed`.
- **Reset.** After a terminal state (`ended`, `cancelled`, `failed`, `recognized`), the recognizer resets to
  `possible` when its pointers have all ended.

### 3.2 Handlers (G-3.2)
- **Press phase.** Every recognizer has `onPress(press)`, called at the `pointerdown` that makes it a
  participant, before recognition. It exists for work that cannot wait for recognition: catching a moving
  element (a layout `take`), highlighting, or swelling. It is a phase, not a state.
- **One terminal per press.** Every press is followed by exactly one terminal handler: `onEnd`, `onCancel`,
  `onFail` or `onRecognize`. Anything acquired in `onPress` is therefore always released, including when
  arbitration fails the recognizer.
- **Order.** Handlers run after the state change: `onBegin`, `onChange`, `onEnd`, `onCancel(reason)`,
  `onFail(reason)`, and for Tap `onRecognize`. Every terminal handler runs at most once per recognition.
- **A throw.** A throwing handler cancels the recognizer with reason `'handler'`. The handler's error stays
  authoritative and is rethrown, and capture is still released.
- **Freshness.** Handlers are read at call time, so `update()` takes effect on the next event.

### 3.3 Enabled (G-3.3)
- `enabled: false` fails a `possible` recognizer and cancels a live one with `'disabled'`.
- Disabled recognizers take no pointers.

### 3.4 Cancel and fail reasons (G-3.4)
- **`onCancel` reasons** (after `began`):
  - `'browser'`: `pointercancel`;
  - `'lost-capture'`;
  - `'blur'`;
  - `'disabled'`;
  - `'unmount'`;
  - `'input'`;
  - `'handler'`;
  - `'owner'`: an explicit `cancel()`;
  - `'arbitration'`: a winner that excludes it took a shared pointer.
- **`onFail` reasons** (before `began`): the recognizer's own criteria (`'axis'`, `'slop'`, `'timeout'`,
  `'pointers'`), `'arbitration'` and `'browser'`.

## 4. Recognizers
Thresholds are options with documented defaults. Per decision D-G4, defaults are fixed from evidence: the UIKit
documented defaults and recorded device traces. The values marked *provisional* are today's lab values until
CP-G1 records the measured ones.

### 4.1 Pan (G-4.1)
**Options:**

| Option | Default |
|---|---|
| `minPointers` | 1 |
| `maxPointers` | ∞ |
| `axis` | `null`, `'x'` or `'y'` |
| `slop`, touch | 4 px, *provisional* (UIKit's pan hysteresis is about 10 pt) |
| `slop`, pen | 2 px |
| `slop`, mouse | 0 px |

**Recognition:** the centroid has moved at least `slop` from the press. With `axis`, the movement along the
axis must reach `slop` before the cross movement does. Otherwise the recognizer fails with `'axis'`.

**Translation starts at recognition:**
- `translation = (0, 0)` at `began`. It accumulates from the centroid position at recognition, never from the
  press (decision D-G3).
- The press point stays available as `press`.
- The velocity is the centroid's velocity under §6.1. It is continuous through `began`, because the history
  includes the samples before recognition.

**End and cancel:**
- `onEnd` carries the final translation and the release velocity, including the up sample.
- Lifting one of several fingers re-anchors (§2.4) and does not end the pan.

### 4.2 Tap (G-4.2)
**Options:**

| Option | Default |
|---|---|
| `taps` | 1 |
| `slop` | 10 px |
| `maxDuration` | 500 ms per press |
| `interval` | 300 ms between taps |
| `pointers` | 1 |

**Recognition:** `recognized` at the last required up, with every press within `slop` and the durations and
intervals met. Otherwise the tap fails with `'slop'` or `'timeout'`. The slop is measured on the largest
displacement reached during the press, not the displacement at the up, so an out-and-back drag never reads as a
tap.

**A single tap that should wait for a double** uses `requireFailureOf` (§5.3). The arena then delays the single
tap's recognition until the double fails.

### 4.3 LongPress (G-4.3)
**Options:**

| Option | Default |
|---|---|
| `duration` | 450 ms, *provisional* (UIKit: 500 ms) |
| `allowableMovement` | 8 px, *provisional* (UIKit: 10 pt) |
| `pointers` | 1 |
| `commitOnLift` | false |

**Phases:**
- `onPress` fires at touch-down. It is a phase, not a state, and lets an element swell immediately.
- `began` fires when the duration elapses with the movement within bounds. After that the recognizer is
  continuous: `changed` on movement, with no slop (drag-to-select), and `ended` on lift.
- Movement past `allowableMovement` before `began` fails it with `'slop'`.

**`commitOnLift`:** a lift after a decision point recognizes anyway (islandcn's "decided even if lifted").

**Clock:** timers use an injectable clock, so tests are deterministic.

### 4.4 Pinch (G-4.4)
**Options:** `slop` (scale change 0.02, or a 4 px change in pointer distance; *provisional*).

**Values:**
- `scale` = distance / distance at recognition, which is 1 at `began`.
- `focal` = the centroid, re-anchored per §2.4.
- `velocity.scale` (1/s) is the derivative of scale, from the distance history under §6.1's window rules.

Pinch needs two pointers. When a pointer leaves and two or more remain, it re-anchors. When fewer than two
remain, it ends.

### 4.5 Rotation (G-4.5)
**Values:** `rotation` (rad, continuous: unwrapped across ±π) and `velocity.rotation` (rad/s).

Two pointers are required, with the same re-anchoring rules as Pinch. Pinch and Rotation are combined by
declaring them simultaneous (§5.2).

## 5. Arbitration

### 5.1 Participation (G-5.1)
A pointer's participants are the enabled recognizers attached to the elements on its composed path at
`pointerdown`, innermost first. A further pointer of a live sequence also joins a recognizer that is tracking
pointers and whose element contains the new pointer's target. That is how a second finger reaches a pinch.

### 5.2 Exclusive by default (G-5.2)
**Granting:**
- A recognizer whose criteria are met asks the arena to begin (or to recognize, for a discrete one).
- The arena grants the request when no granted recognizer shares a pointer with it, unless the two are related
  by `simultaneousWith`, which is symmetric.
- When the request is granted, every other participant sharing a pointer that is not simultaneous with it fails
  (`'arbitration'`) if it is `possible`, or is cancelled (`'arbitration'`) if it is live.

**Conflicts in one event:** requests in the same event are granted innermost first. The resolution is a
deterministic function of the participation order and the event order.

### 5.3 Waiting for failure (G-5.3)
- **`requireFailureOf: [other]`:** a request is held while `other` is `possible`. It is granted when `other`
  fails. It fails with `'arbitration'` when `other` begins or recognizes.
- **Held time is not lost:** a held continuous recognizer keeps sampling, so its translation and velocity are
  intact at the grant.

### 5.4 Native scroll and `touch-action` (G-5.4)
**The arena owns `touch-action` on bound elements.** The value is derived from the attached recognizers:

| Attached recognizers | `touch-action` |
|---|---|
| none that move | unchanged |
| a Tap or LongPress only | `manipulation` |
| Pan `axis: 'x'` | `pan-y` |
| Pan `axis: 'y'` | `pan-x` |
| Pan without an axis, Pinch or Rotation | `none` |

A value the author has declared inline is kept and wins. Detach restores the prior declaration.

**Mouse and pen presses:** a `pointerdown` whose participants include a recognizer that moves something (Pan,
Pinch, Rotation, the scroll controller) is `preventDefault()`ed, so text selection and the native drag image do
not start. A touch press is never `preventDefault()`ed; `touch-action` decides for touch.

**Pointer events after a native pan:**
- When the browser starts a native pan or zoom, it sends `pointercancel`. Every participant of that pointer
  then fails or cancels with `'browser'`.
- The browser never returns a pointer to script after a native pan. A single-stream handoff between a scroll
  and a drag therefore uses the scroll controller (§7) inside a `touch-action: none` region (decision D-G5).

## 6. Kinematics (pure functions)

### 6.1 Release-velocity contract (G-6.1)
This contract is carried over unchanged from 4.A and the CP2 velocity ruling:
- **Time:** samples use the events' own `timeStamp` (ms).
- **Window:** the velocity is the mean between the newest sample and the oldest sample at most
  `VELOCITY_WINDOW_MS` = 80 ms older and at least `VELOCITY_MIN_SPAN_MS` = 8 ms older. A shorter history reads 0.
- **Memory:** at most `VELOCITY_MAX_SAMPLES` = 32 samples are kept.
- **Samples:** coalesced and final-up samples are included. Equal times keep the latest position. A clock
  discontinuity resets the speed.
- **Output:** px/s.
- **Other quantities:** a scale or angle velocity applies the same rules to its scalar history.

### 6.2 Deceleration (G-6.2)
UIScrollView deceleration has rate `r` per ms: 0.998 normal, 0.99 fast. In continuous form:

- `v(t) = v₀·r^t`
- `x(t) = x₀ + v₀·(r^t − 1)/(1000·ln r)`, with `t` in ms and `v` in px/s.
- At rest: `x(∞) = x₀ − v₀/(1000·ln r)`.

`v(0) = v₀` exactly, so a release continues the finger's speed with no step.

### 6.3 Projection and snap (G-6.3)
- **Projection:** `project(v, r) = −v/(1000·ln r)` is the rest offset of §6.2.
- **Relation to core:** core's `decay(v, r) = (v/1000)·r/(1 − r)` is the discrete per-millisecond sum of the
  same deceleration. Their relative difference is about `(1 − r)/2`: 0.1 % at 0.998 and 0.5 % at 0.99. A test
  holds that bound.
- **Snap selection:** `snapTarget(position, velocity, points, r)` picks the snap point nearest to
  `position + project(velocity, r)`, with ties broken toward the direction of the velocity. It is a pure
  function.

### 6.4 Rubber band (G-6.4)
`rubberBand(d, limit) = limit·d/(limit + |d|)`, unchanged. UIScrollView's
`(1 − 1/(d·c/D + 1))·D` with `c = 0.55` and dimension `D` equals `rubberBand(d, D/c)`. The identity is
documented and tested.

### 6.5 Validation (G-6.5)
Every kinematic function throws `RangeError` for a non-finite argument, a wrong type, or a parameter out of its
domain (`r ∉ (0, 1)`, `limit ≤ 0`). This is the package's own rule, because it has no core dependency.

## 7. Scroll controller (G3)

### 7.1 Purpose (G-7.1)
The scroll controller is a scroll region driven by script, used where one touch must pass between scrolling
content and an enclosing drag: the sheet-with-list case. It has:
- a content offset, with bounds;
- a Pan of its own;
- deceleration (§6.2) and a rubber band past the bounds (§6.4);
- a bounce back to the bound with a critically damped spring of 0.4 s response (*provisional*);
- optional paging.

### 7.2 Handoff (G-7.2)
A scroll controller may name an enclosing Pan as its `handoff` partner. Within one touch:
- While the content is at its leading edge and the finger moves toward that edge, the partner drives. The
  partner's translation continues from the remaining finger travel, so the content does not move.
- When the finger reverses and the partner has returned to its own rest, the content scrolls again.
- Velocity is continuous across every switch, because one centroid history (§2.4) feeds both.

### 7.3 Native default (G-7.3)
Where no handoff is needed, native overflow scrolling is used. The controller is never a blanket replacement.

### 7.4 Motion port (G-7.4)
The controller computes offsets and writes them through `ScrollPort { write(offset: { x, y }): void }`. It
schedules through `FramePort { request(callback: (time: number) => void): () => void }`. In the browser that is
`requestAnimationFrame`; in tests it is a manual clock. A frame adds no DOM read.

## 8. Devices and evidence
- **Evidence tiers (G-8.1).** Feel claims follow the program's evidence tiers:
  - Desktop browsers and simulated input prove the contracts.
  - Only a recorded device session proves feel on that device (NATIVE_QUALITY device record).
- **Recorded traces as tests (G-8.2).** Lab-recorded device pointer traces (format `ani-device-trace@1`) are
  replayed by tests:
  - recognition points are asserted, not pixel paths;
  - velocities are asserted under §6.1.

## 9. Adapters (G-9.1)
`@freestylejs/ani-react/gesture` gives one hook per recognizer:
- `usePan`;
- `useTap`;
- `useLongPress`;
- `usePinch`;
- `useRotation`;
- `useScroll` (the controller);
- relations passed as options.

Hooks read the latest handlers on each event. They detach on unmount and cancel with `'unmount'`. Other
frameworks use the framework-free API directly until their adapters exist.

## 10. Migration (G-10.1)
There is no compatibility layer (program decision G1). `createPointerGesture`, `createPointerSession`,
`usePointerDrag` and `TOUCH_SLOP` are removed:

| Removed | Replacement |
|---|---|
| a drag | a Pan |
| `axis` | Pan `axis` |
| the tap/drag split | a Tap and a Pan, with the arena |
| `onKey` | the element's own `keydown` listener (keyboard is not a pointer gesture) |
| `distance` | Pan `onFail('slop')`, plus `press` |
