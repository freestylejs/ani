# @freestylejs/ani-gesture: Architecture

This document is the authority for input in Ani: touch, pen and mouse pointers. The program's order applies:
this file outranks the README, the docs site and comments. `packages/layout/ARCHITECTURE.md` §5.10 stays the
authority for the drive seam that a gesture's values feed.

Values marked *provisional* are thresholds under decision D-G4: they are replaced by measured values when the
recording named in §12 arrives. A rule's evidence note cites the owner's recordings in
`.trace/ani_native_gesture/device/` by the time in the file name (for example `09-51-30`, the Photos session
with two pinches). "Measured" means computed from those recordings; "UIKit" means UIKit's documented value.

**v1 revision (program P8).** The first publication of this package is 1.0.0. The v1 contract below was revised
under the P8 program strategy §3.2 (kept with the program records outside the repository): begin-relative
values on every event (`travel`, `zoom`, `turn`) and no `start*` fields (G-1.4, G-4); the lift contract and the
terminal-geometry invariant (G-3.2, G-4.1, G-4.3); seconds for every duration option and the `Timers` type that
replaces gesture's `Clock` (G-1.5, G-4.2, G-4.3, G-7.1); a gesture-owned development build (G-8.1); the
`@freestylejs/ani-gesture/testing` entry (G-1.6); and a trimmed public surface (G-1.4, G-11.2). Arbitration, the
velocity contract, capture, the lease and the scroll model's motion are unchanged. Rules that changed are
written as normative sentences in their own sections; nothing in a rule's evidence note is rewritten.

## 1. Purpose and boundaries

The goal is iOS-native direct manipulation on the web. A finger on an element moves that element with no lag,
no jump and no lost velocity. Simultaneous gestures and native scrolling share one touch the way UIKit
arbitrates them.

**ani-gesture owns:**
- **Pointer tracking (§2):** every pointer of a touch sequence, its samples, velocity and capture.
- **Recognition (§3–§4):** UIKit-equivalent recognizers (Pan, Tap, LongPress, Pinch, Rotation) on one state
  machine.
- **Arbitration (§5):** which recognizers own which pointers, `touch-action`, mouse and pen default prevention,
  and the click after a drag.
- **Kinematics (§6):** release velocity, projection, deceleration over time, snap selection and rubber band, as
  pure functions.
- **The scroll model (§7):** a pure numeric model of UIScrollView physics, for the one case where a single
  touch must pass between scrolling content and an enclosing drag. Its binding to a native scroller is a recipe
  (G-7.5), not an export.

**It moves nothing (G-1.1).**
- A recognizer reports numbers: translation, scale, rotation, velocity. Motion stays with
  `@freestylejs/ani-core` (followers, springs) and `@freestylejs/ani-layout` (the drive seam). The caller passes
  the values on (decision D-G15: gesture declares no drive port).
- The scroll model computes offsets when the caller steps it. It schedules no frame and writes no DOM.

**It is framework-free and dependency-free (G-1.2).**
- It imports no core, layout or framework type, and it declares no ports.
- The only injected collaborators are a `Timers` source (`now`, `setTimeout`, `clearTimeout`; the option `timers`
  of Tap and LongPress, default the platform's) and a diagnostic sink (§8). `Timers` is a structural type: any
  object with those three members is one, so `@freestylejs/ani-core`'s manual clock (`ManualClock.timers`) and a
  core frame engine's `timers` satisfy it, and neither package imports the other. The package has no type named
  `Clock`.
- Its only side effects are: document listeners, pointer capture, the lease's inline styles (`touch-action`, and
  a LongPress's native-UI properties), the opt-in press promotion (`will-change`, G-5.9), the one-shot click canceller, the `contextmenu` and `selectstart` cancel
  during a LongPress press, and timers.
- Importing a module runs nothing a bundler must keep (as core C-1.4): every frozen default, symbol and empty value
  at module level is annotated `/*@__PURE__*/`, so a consumer of the kinematics or of `ScrollModel` alone bundles no
  recognizer default or tracker slot. The size gate holds it (§11, `gesture-kinematics`, `gesture-scroll`).
- Adapters (§10) bind it to a framework and add no gesture logic.

### 1.3 Object model (G-1.3)
Imports point downward only, in this order: kinematics and `ScrollModel`, the lease, the tracker, the arena,
the recognizers, the adapters. Calls that go upward cross an interface the lower layer declares: the tracker
declares `ArenaSink` and the arena implements it; the arena declares `ArenaMember` and recognizers implement it.
An import-graph test holds the order.

```
adapters (ani-react/gesture)        usePan, useTap, useLongPress, usePinch, useRotation
Recognizer base ← Pan, Tap, LongPress, Pinch, Rotation    state machine, handlers, centroid
GestureArena                        participation, grants, relations          (pure: no DOM)
PointerTracker (per document)       listeners, pointer records, capture, click canceller
TouchActionLease (per element)      read-once, ref-counted touch-action ownership
kinematics + ScrollModel            pure functions and one pure class         (no DOM, no clock)
```

| Owner | Owns | Testable with |
|---|---|---|
| `PointerTracker` | document listeners, one record per live pointer, exactly-once pointer end, explicit capture, stale reaping, the click canceller, the LongPress `contextmenu`/`selectstart` cancel | jsdom `PointerEvent`s, a spied `setPointerCapture`, replayed traces |
| `GestureArena` | participation lists, grants, `simultaneousWith`, `requireFailureOf`, held requests | fake recognizers with scripted requests |
| `TouchActionLease` | the element's `touch-action`, and a LongPress's native-UI properties, while recognizers are attached | jsdom computed style, and a browser for the effective value |
| `Recognizer` and subclasses | the state machine, handler dispatch, one terminal per press, criteria and values | a fake arena, synthetic frames, fake `Timers` |
| kinematics, `ScrollModel` | every formula of §6 and §7 | nothing: pure |

### 1.4 Public surface (G-1.4)
```ts
export interface Point { readonly x: number; readonly y: number }
export type PointerKind = 'touch' | 'pen' | 'mouse'
// CancelReason and FailReason members change only in a major release (G-11.2); a handler may still treat an unknown reason like 'owner'.
export type CancelReason = 'browser' | 'lost-capture' | 'blur' | 'unmount' | 'input' | 'handler' | 'owner' | 'arbitration'
export type FailReason =
  | 'lifted' | 'axis' | 'slop' | 'timeout' | 'pointers' | 'arbitration'             // criteria and the arena
  | 'browser' | 'blur' | 'unmount' | 'input' | 'handler' | 'owner'                   // pointer or owner ended it before began
export type Velocity = Point
// Platform-shaped on purpose: `now()` and the `ms` of `setTimeout` are milliseconds, like the platform's. Option durations are seconds (G-1.5).
export interface Timers { now(): number; setTimeout(callback: () => void, ms: number): unknown; clearTimeout(handle: unknown): void }
export type DiagnosticSink = (code: string, detail: Readonly<Record<string, unknown>>) => void
export type GestureErrorCode = 'ANI_GESTURE_INVALID_OPTIONS' | 'ANI_GESTURE_RELATION_CYCLE' // `.code` of a thrown RangeError (G-5.3, G-6.5)

export interface GestureEvent {
  readonly point: Point            // centroid, client px, latest dispatched position
  readonly press: Point            // centroid at press: the translation origin
  readonly translation: Point      // point − press, re-anchored when the finger count changes; includes the slop
  readonly travel: Point           // translation − translation at the recognizing event: {0,0} at onPress and onBegin (G-4.1)
  readonly velocity: Velocity      // px/s, §6.1
  readonly pointerType: PointerKind
  readonly pointers: number        // pointers down at this event; at a lift terminal, the one still down (G-3.2, "Terminal fields")
  readonly target: Element         // composedPath()[0] of the pointerdown when an Element, else the nearest Element ancestor of event.target
  readonly time: number            // the event's timeStamp
}
export interface PinchEvent extends GestureEvent {
  readonly scale: number
  readonly zoom: number                                      // scale / scale at the recognizing event: 1 at onPress and onBegin; 1 + scale when that scale is 0 (G-4.4)
  readonly scaleVelocity: number; readonly focal: Point
}
export interface RotationEvent extends GestureEvent {
  readonly rotation: number
  readonly turn: number                                      // rotation − rotation at the recognizing event, rad: 0 at onPress and onBegin (G-4.5)
  readonly rotationVelocity: number; readonly focal: Point
}

export interface RecognizerOptions<E> {
  enabled?: boolean
  simultaneousWith?: readonly Recognizer<any>[]   // symmetric: declaring one side is enough
  requireFailureOf?: readonly Recognizer<any>[]
  shouldReceive?(target: Element): boolean        // at pointerdown; default: accept
  touchAction?: false                             // never write touch-action for this recognizer
  promote?: string | undefined                    // will-change held from pointerdown to the press's terminal (G-5.9); default none
  onPress?(e: E): void
  onBegin?(e: E): void
  onChange?(e: E): void
  onEnd?(e: E): void
  onCancel?(e: E, reason: CancelReason): void
  onFail?(reason: FailReason): void
}
export type Slop = number | { touch?: number; pen?: number; mouse?: number }
export interface PanOptions extends RecognizerOptions<GestureEvent> { axis?: 'x' | 'y' | null; slop?: Slop; maxPointers?: number }
export interface TapOptions extends Omit<RecognizerOptions<GestureEvent>, 'onBegin' | 'onChange' | 'onEnd' | 'onCancel'> {  // discrete: onPress, onRecognize, onFail
  taps?: number; slop?: number
  maxDuration?: number; interval?: number          // seconds (G-1.5)
  timers?: Timers
  onRecognize?(e: GestureEvent): void
}
export interface LongPressOptions extends RecognizerOptions<GestureEvent> {
  duration?: number                                // seconds (G-1.5)
  allowableMovement?: number; track?: boolean; timers?: Timers
  native?: 'suppress' | 'keep'                    // G-5.8; default 'suppress'
}
export interface PinchOptions extends RecognizerOptions<PinchEvent> { slop?: number }
export interface RotationOptions extends RecognizerOptions<RotationEvent> { slop?: number }

// Exported for typing: subclassing is unsupported (G-11.2).
export abstract class Recognizer<E, O extends RecognizerOptions<E> = RecognizerOptions<E>> {
  get state(): 'possible' | 'began' | 'changed' | 'ended' | 'cancelled' | 'failed' | 'recognized'
  readonly attach: (element: Element | null) => void   // a bound property: ref={pan.attach} is valid; null detaches (G-3.5)
  update(options: Partial<O>): void                     // every option, including thresholds
  cancel(): void                                        // reason 'owner'
}
export class Pan extends Recognizer<GestureEvent, PanOptions> { constructor(options?: PanOptions) }
export class Tap extends Recognizer<GestureEvent, TapOptions> { constructor(options?: TapOptions) }
export class LongPress extends Recognizer<GestureEvent, LongPressOptions> { constructor(options?: LongPressOptions) }
export class Pinch extends Recognizer<PinchEvent, PinchOptions> { constructor(options?: PinchOptions) }
export class Rotation extends Recognizer<RotationEvent, RotationOptions> { constructor(options?: RotationOptions) }
// Opaque: `for()` and `setDiagnostic()` are its whole surface.
export declare class PointerTracker { private constructor(); static for(document: Document): PointerTracker; setDiagnostic(sink: DiagnosticSink | null): void }

// kinematics (pure, §6)
export const DECELERATION_NORMAL: 0.998   // UIScrollView's normal rate per ms; the fast rate 0.99 is a value, not an export
export function project(velocity: number, rate: number): number
export function decayPosition(x0: number, v0: number, rate: number, ms: number): number
export function decayVelocity(v0: number, rate: number, ms: number): number
export function snapTarget(position: number, velocity: number, points: readonly number[], rate?: number): number // rate 0.998
export function rubberBand(distance: number, limit: number): number
export function finiteClamp(value: number, min: number, max: number): number
export interface PointerSample { readonly x: number; readonly y: number; readonly time: number }  // time in ms (a timestamp)
export function recordSample(samples: PointerSample[], sample: PointerSample): void
export function sampleVelocity(samples: readonly PointerSample[]): Velocity
// Not exported (v1): createVelocityEstimator, VelocityEstimator and the VELOCITY_* constants. They are the package's
// own storage and the constants of §6.1; a consumer needs `sampleVelocity` and `recordSample` only.

// scroll model (pure, §7)
export interface ScrollModelOptions { readonly min: number; readonly max: number; readonly size: number; readonly rate?: number; readonly bounceDuration?: number } // bounceDuration in seconds
export class ScrollModel {
  constructor(options: ScrollModelOptions)
  get offset(): number
  get settled(): boolean
  drag(delta: number, options?: { overscroll?: boolean }): number // applies what fits; returns the unconsumed delta
  release(velocity: number, now: number): void
  stop(): void                     // a finger lands during deceleration
  step(now: number): number        // the offset at `now`, closed form; no DOM
  set(offset: number): void        // a restored offset; stops any motion
  setBounds(min: number, max: number, now: number, size?: number): void // content or viewport resized; past a bound starts the bounce at `now`
}
```

Construction has no side effects. Importing the package touches no global (G-3.5). A committed export snapshot
test holds these names and their `.d.ts` (G-11.2).

- **Begin-relative values (v1).** `travel`, `zoom` and `turn` are the values that do not step at `onBegin`: the
  change since the recognizing event, so the slop never moves content. `translation` stays press-relative (it
  includes the slop) for the one consumer that needs it: an element taken at `onPress` that must stay under the
  finger from the first pixel (a layout drive `take`, G-4.1). `startTranslation`, `startScale` and `startRotation`
  do not exist. `travel` is continuous under G-2.5: adding or lifting a finger never steps it.
- **Surface trim (v1).** The velocity estimator class and its constants are not public. The public velocity
  functions are `recordSample` and `sampleVelocity` over a caller-owned `PointerSample[]`.

### 1.5 Time units (G-1.5)
- **Option durations, delays and intervals are seconds**, matching core and layout: `LongPress.duration` (0.5),
  `Tap.maxDuration` (0.5), `Tap.interval` (0.3) and `ScrollModelOptions.bounceDuration` (0.4). `Tap.maxDuration` may
  be `Infinity`, the duration's no-limit sentinel. `Infinity` is a duration value only: it is not an option error
  elsewhere (`Pan.maxPointers: Infinity` is valid and means no cap).
- **Timestamps are milliseconds**, because they are platform timestamps: `GestureEvent.time`, `PointerSample.time`,
  `Timers.now()`, the `now` argument of `ScrollModel.release/step/setBounds`, and the `ms` of `Timers.setTimeout`
  (which mirrors the platform's signature). **Velocities are per second** (px/s, 1/s, rad/s). The per-millisecond
  deceleration `rate` (0.998, UIKit's) and the elapsed `ms` of `decayPosition` and `decayVelocity` stay as UIKit
  states them.
- **Guard.** A finite duration option above 30 throws a `RangeError` with `.code` `ANI_GESTURE_INVALID_OPTIONS`
  whose message says "durations are in seconds" (G-6.5), so a millisecond value (`500`) fails loudly. A zero is
  allowed where it was allowed before; of the duration options only `Tap.maxDuration` accepts `Infinity`.
- A recognizer converts a duration option to milliseconds once, for `Timers.setTimeout`.

### 1.6 Testing entry (G-1.6)
`@freestylejs/ani-gesture/testing` is a separate, side-effect-free entry of about 150 lines. It is the one way to
drive recognizers in a test; no test in the repository imports `src/__tests__` from outside this package.
```ts
export interface PointerOptions {
  id?: number; kind?: string; button?: number; primary?: boolean; buttons?: number   // kind: the pointerType
  coalesced?: readonly { x: number; y: number; time: number; id?: number; kind?: string }[]
  failCoalesced?: boolean; noCoalesced?: boolean
}
// a PointerEvent with explicit position and `timeStamp` (jsdom has neither a PointerEvent nor creation-time control)
export function pointerEvent(type: string, x: number, y: number, time: number, options?: PointerOptions): PointerEvent
// a scripted pointer: down, move and up at explicit positions; `time` (ms) is the call's argument, else `clock.now()`
export class Finger {
  constructor(options?: { kind?: string; id?: number; primary?: boolean; clock?: { now(): number } })  // 'touch' (default), 'mouse', 'pen'
  down(at: EventTarget, x: number, y: number, time?: number, options?: PointerOptions): PointerEvent
  move(at: EventTarget, x: number, y: number, time?: number, options?: PointerOptions): PointerEvent
  up(at: EventTarget, x: number, y: number, time?: number, options?: PointerOptions): PointerEvent
  cancel(at: EventTarget, time?: number, options?: PointerOptions): PointerEvent   // carries (0, 0), as iPadOS (G-2.4)
  lostCapture(at: EventTarget): PointerEvent
}
// who holds which pointer, per element, under the stub
export const captures: WeakMap<Element, number>
// installs a pointer-capture stub on Element.prototype and returns its restore function; a framework-agnostic call
// (a test calls it in its own setup and teardown); `throwOnSet` makes `setPointerCapture` refuse
export function stubPointerCapture(options?: { throwOnSet?: () => boolean | string }): () => void
```
- Timestamps come from the call's positional `time` argument (the fourth of `down`, `move`, `up`; the second of
  `cancel`; `PointerOptions` has no `time`) or, when it gives none, from the injected `clock` (a core manual
  clock's `now`, or any `{ now() }`); a call with neither throws a `TypeError`, so a test never reads wall time by
  accident. `lostCapture` is the one synthetic exception: it takes no time and its event carries `timeStamp` 0. The entry exports `pointerEvent`, `Finger`, `stubPointerCapture`, `captures` and the types of their
  options; its declarations are held by their own committed snapshot (G-11.2).
- There is no gesture DSL and no recorded-trace player in the entry; the device traces stay internal fixtures (§9).
- The entry imports no test runner and no other Ani package.

## 2. Pointer tracking

### 2.1 Touch sequence and pointer end (G-2.1)
- A touch sequence starts at the first `pointerdown` of a document with no live pointers, and ends when the last
  of its pointers ends.
- A press runs from `pointerdown` to `pointerup` or `pointercancel` of one `pointerId`. A mouse reuses
  `pointerId` 1 and sends hover moves with `buttons === 0`: a hover `pointermove` is not a press sample and
  starts nothing.
- **A pointer ends at:**
  - `pointerup`;
  - `pointercancel` (reason `'browser'`: the browser took the touch for a native pan or zoom);
  - `lostpointercapture` (`'lost-capture'`), but only for a pointer on which the tracker holds an explicit
    capture, and only when the event's target is that capture element. Every other `lostpointercapture`,
    including those of implicit touch capture, is ignored;
  - window `blur` or a hidden document (`'blur'`);
  - the disconnection of every participating element (`'unmount'`, checked at every event of that pointer);
  - unusable input (`'input'`: a non-finite coordinate or time, or a stale pointer, G-2.6).
- **Exactly once.** Each pointer ends exactly once. Its terminal state is recorded before any handler runs, so a
  re-entrant handler cannot end it again.
- Evidence: a mouse reuses `pointerId` 1 and sends hover moves between presses (`09-53-53`, `09-56-52`).

### 2.2 The tracker (G-2.2)
- `PointerTracker` is an explicit class. `PointerTracker.for(document)` returns the document's one instance from
  a `WeakMap`. A recognizer's `attach` obtains it from `element.ownerDocument`.
- **Listeners:** one set per document, in the capture phase: `pointerdown`, `pointermove`, `pointerup`,
  `pointercancel`, `lostpointercapture`, `click` (only while armed, G-5.6), `contextmenu` and `selectstart`
  (only while a touch or pen LongPress press is live, G-5.8), plus window `blur` and `visibilitychange`. Bound
  elements add no listener of their own.
- Because the tracker listens in the capture phase on the document, it sees `pointerdown` before any element's
  own handler. A bed that needs the pressed element reads `GestureEvent.target`.
- **Idle cost:** a document with no attached recognizer has no listener and no timer.
- **A second copy of the package** on the same page is detected through a `Symbol.for` slot on the document and
  reported as a diagnostic (§8). It is never blocked: a blocked copy would leave its gestures dead.

### 2.3 Capture (G-2.3)
- No pointer is captured before recognition. Touch pointers are implicitly captured by the browser, and the
  document listener receives every event without capture.
- **At `began`,** the continuous recognizer that begins takes explicit capture of the pointers it owns, on its
  own element. Capture is released at each pointer's end and never held past it. Discrete recognizers (Tap) never
  capture.
- Capture is best-effort for every pointer type: a refused `setPointerCapture` is reported as a diagnostic and
  the gesture continues on the document stream. A `NotFoundError` means the browser no longer has the pointer:
  the tracker ends it with `'browser'`. Capture is taken when the arena grants, before the state becomes
  `began`, so that press fails with `'browser'` and no `onCancel` arrives without its `onBegin`.
- Under capture, events no longer reach elements under the finger. A recognizer reports `point` on every event;
  a drag-to-select consumer hit-tests `point` itself (for example with `document.elementFromPoint`).

### 2.4 Samples (G-2.4)
- **Position samples.** Only `pointerdown`, `pointermove` (with its `getCoalescedEvents()`, feature-detected) and
  `pointerup` carry a position. `pointercancel`, `gotpointercapture` and `lostpointercapture` carry (0, 0) on
  iPadOS Safari, which is finite and so not caught by the `'input'` rule: they are never read for a position, a
  velocity or a slop. `onCancel` reports the last sample. A mouse hover `pointermove` (`buttons === 0`) is not a
  sample (G-2.1).
- **History.** Each pointer keeps a history under the velocity contract (§6.1): the events' own `timeStamp`s, the
  coalesced samples, the final-up sample, and a clock discontinuity that resets the speed but never the position.
  The velocity history **collapses equal-time samples**; the latest position wins.
- **Criteria use every position.** Recognition criteria (Pan `slop`, Tap and LongPress displacement, Pinch
  distance, Rotation angle) use the position of every dispatched and coalesced event, not the collapsed history.
  The latest dispatched position is the pointer's position.
- Evidence: all 157 `pointercancel`, `gotpointercapture` and `lostpointercapture` events in the nine recordings
  carry (0, 0). In `09-51-30` the second finger of each pinch delivered 8 and 4 `pointermove`s stamped with its
  own `pointerdown` time while its position advanced (633 to 643 px). Timestamps are whole milliseconds on
  iPadOS. At 120 Hz a touch move carries one coalesced sample (3,650 of 3,652); at 30 Hz 37 to 58 % of mouse
  moves carry two samples, about 17 ms apart.

### 2.5 Centroid and re-anchoring (G-2.5)
- A recognizer that tracks several pointers reads their centroid.
- When a pointer joins or leaves a recognizer, the recognizer re-anchors in this order:
  1. compute the centroid with the old set of pointers;
  2. compute it with the new set; shift `press` (the origin of translation) and the centroid's sample history by
     the difference. The translation at the recognizing event (the quantity `travel` subtracts) is a translation,
     not a position, so it is not shifted: the translation is already continuous;
  3. only then record the new sample. A leaving pointer's final sample is excluded from the centroid.
- Translation, `travel` and velocity therefore stay continuous: adding or lifting a
  finger never moves the content.
- **Mandatory fixture test.** Both pinches of `09-51-30` are unit fixtures. With the shift removed, the centroid
  jumps 130.2 and 91.4 px at the first finger's lift (92.6 for the second in dispatch order) (half the distance between the fingers' last `pointermove`
  positions at or before the lift's `timeStamp`, the up sample being excluded as in step 3; the lifts come 25 and
  134 ms before the second finger's); the test names that mutation and must fail without the shift. It also
  asserts that `travel` and the centroid velocity are continuous across the lift, and
  that a Pan (simultaneous) with a Pinch through the real tracker and arena gets one grant each, with no
  `'arbitration'` and no lost event.

### 2.6 Stale pointers and pointer types (G-2.6)
- A `pointerdown` with `isPrimary === true` ends every tracked pointer of the same `pointerType` first
  (`'input'`). Pointer types are independent: a pen down does not end a finger.
- Only the event's `pointerType` decides the type. No code path reads the user agent (iPadOS Safari reports a
  desktop "Macintosh" string).

### 2.7 Retention (G-2.7)
- The tracker holds a pointer's participants only for that pointer's life, and a recognizer only while it is
  attached. Event objects passed to handlers are not kept by the library.
- After detach, or when a sequence ends, no element, recognizer, handler or event object stays referenced by the
  tracker, the arena, a lease or a recognizer (a recognizer keeps its attached element and its options only).
- **Gate:** a retention test with forced collection that covers recognizers, elements and handler arguments, as
  for layout §9.5 (program lesson DV-P5-3).

## 3. The recognizer state machine

### 3.1 States (G-3.1)
- **Continuous** (Pan, Pinch, Rotation, and LongPress after its hold): `possible` → `began` → `changed`* →
  `ended`. From `began` or `changed` they can instead reach `cancelled`. From `possible` they can only reach
  `failed`.
- **Discrete** (Tap): `possible` → `recognized` or `failed`.
- After a terminal state, the recognizer returns to `possible` once its pointers have all ended.

### 3.2 Handlers (G-3.2)
- **Press phase.** `onPress` runs once per recognizer per sequence, at the `pointerdown` of its first
  participating pointer, before recognition. It exists for work that cannot wait: catching a moving element (a
  layout `take`), a highlight, a swell. A second finger does not call it again. For a Tap with `taps > 1`,
  `onPress` runs at the first press of the series only, and the series ends in one terminal. For Pinch and
  Rotation, `onPress` runs at the first pointer with `scale` 1, `zoom` 1, `rotation` 0, `turn` 0, `focal` at that
  pointer and `pointers` 1. At `onPress` of every recognizer `travel` is `{ x: 0, y: 0 }`.
- **One terminal per press.** After `onPress`, exactly one of `onEnd`, `onCancel`, `onFail` or `onRecognize`
  follows. Anything acquired in `onPress` is therefore always released, including when arbitration fails the
  recognizer.
- **The lift (v1).** A press ends with the pointer's up sample, which can carry a position no earlier event
  delivered. The rules, each pinned by a named test (`packages/gesture/src/__tests__/lift.test.ts` unless stated):
  - **Scope.** The lift `onChange` applies to a **Pan** and to **every held LongPress**, with or without `track`:
    after its hold a LongPress is continuous and reports `onChange` on every move whatever `track` says (`track`
    only derives `touch-action`, G-4.3, G-5.4; `core.ts` emits `onChange` for every live recognizer; the test
    "after began it is continuous" in `long_press.test.ts` pins it). Pinch and Rotation take no lift sample (below).
    *Tests:* "a lift that moved the pointer arrives through onChange first"; "a lift that moved the pointer is
    delivered through onChange before onEnd" and "track: false is continuous after the hold too".
  - **Delivered geometry.** The *last delivered geometry* is the geometry the most recent `onBegin` or `onChange`
    handed to a handler. A finger that joins or leaves moves the centroid and re-anchors `press` (G-2.5) with no
    handler call, so it never changes the delivered geometry; the lift is compared with what a handler last
    received, not with the tracker's newest centroid.
  - **A moved lift.** When the up sample's position (`point`, hence `translation` and `travel`) differs from the
    last delivered geometry, the recognizer dispatches **one `onChange` with that geometry, then `onEnd`**. *Test:* the first two above, and the lift
    property over the 39 recorded device drags in `device_replay.test.ts`.
  - **An unmoved lift.** When the up sample is at the last delivered position, the recognizer dispatches `onEnd`
    only: no extra `onChange`, however late the lift, and whatever fingers joined or left in between. *Test:* "a lift at the delivered position dispatches no extra
    onChange; onEnd keeps the later timestamp" (Pan) and "a lift at the delivered position dispatches no extra
    onChange" (LongPress).
  - **Terminal fields (one list, every continuous recognizer: Pan, a held LongPress, Pinch, Rotation).** `onEnd`
    after a lift compared with the last delivered `onBegin` or `onChange`:
    - *identical:* `point`, `press`, `translation`, `travel`, `pointerType`, `target`, and where they exist `scale`,
      `zoom`, `rotation`, `turn`, `focal`. State a handler built from `onChange` is never staler than the event of
      `onEnd`;
    - *differs by rule:* `time`, the lift's own timestamp (later than the last delivered event when nothing moved;
      a Pinch or Rotation takes the time of the leaving pointer's event but not its coordinates, G-2.5);
      `velocity`, `scaleVelocity` and `rotationVelocity`, read at that time: a Pan and a held LongPress include the
      up sample (the release velocity), a Pinch and a Rotation derive them from the samples before the lift (the
      leaving sample is excluded) and read 0 once the newest sample is older than the fallback span (§6.1);
      `pointers`, the pointers down at the terminal: 1. A Pan or LongPress ends with its last pointer, so it is
      1 there; a Pinch or Rotation ends when fewer than two remain, so it counts the one still down, not the
      leaving one (it was 2 in the last delivered event).
    *Test:* "a Pan lift" cases compare `point`, `press`, `translation`, `travel`, assert `pointers` 1, `time` and
    `velocity`; the two-pointer cases (`describe.each` over Pinch and Rotation) compare every geometry field and
    assert `pointers`, `time` and the velocities, live inside the window and 0 once stale.
  - **Begin at the lift is a Pan rule only.** A Pan whose first movement past the slop is the up sample dispatches
    `onBegin` (with that geometry), then `onEnd`, and no `onChange` (G-4.1); `travel` is `{ 0, 0 }` in both. A
    LongPress begins on its timer, never at a lift; Pinch and Rotation take no up sample (below). *Test:* "a Pan that
    first passes the slop with its up sample dispatches onBegin then onEnd".
  - **Terminal-geometry invariant** is the *identical* line of the list above. A Pinch or Rotation ends when fewer
    than two pointers remain; the leaving pointer's final sample is excluded from the centroid (G-2.5) and the
    terminal is built while both pointers still stand, so it repeats the last delivered geometry and dispatches no
    extra `onChange`. *Test:* "repeats every geometry field of the last delivered event, counts the pointer left,
    and stamps the lift" (Pinch and Rotation), `pinch_fixture.test.ts` (both recorded pinches).
  - `onCancel` reports the last delivered geometry (G-2.4); it never adds an `onChange`.
  - One terminal per press is unchanged; `onChange` is not a terminal. *Test:* "one terminal per press: exactly one
    end and no cancel", and "a handler that throws on the lift change cancels with handler: no end follows".
  - **Named mutations** (each must fail a test): remove the extra dispatch; dispatch it at an unchanged position;
    end a Pinch or Rotation after removing the leaving pointer; compare the lift with the tracker's newest centroid
    instead of the last delivered geometry (a silent join or leave then adds or hides a change).
- **Synchronous.** Handlers run synchronously inside the DOM event that caused them. The only deferred calls are
  timers (the LongPress hold, the Tap interval and duration) and the detach microtask of G-3.5. This keeps
  layout's "commit before release" rule possible in one task. The extra `onChange` of the lift runs in the same
  `pointerup` event, immediately before `onEnd`.
- **Isolation.** Dispatch iterates a snapshot of the participants. Each handler runs in its own `try`/`catch`. A
  throwing handler cancels its recognizer with `'handler'`. The other recognizers still get their events and
  terminals. After the loop, the first error is rethrown, so the host reports it.
- **No criterion on silence.** Criteria evaluate on events. The only timers are LongPress `duration` and Tap
  `maxDuration` and `interval` (seconds, G-1.5; each runs on the `timers` source), so a delivery hold (iPadOS held the first moves of a pinch for 117 ms) can fail
  nothing.
- **Two pointers, one frame.** A two-pointer recognizer's `onChange` runs once per pointer event, so a handler
  can see half a step. The events of one frame are assumed to be dispatched before its rendering update. Frame
  grouping would break synchrony, so there is none; the Photos Pan plus Pinch bed asserts that no painted frame
  differs from the final state, which tests the assumption.
- **Freshness.** Handlers and options are read at call time, so `update()` takes effect on the next event.
  An `update()` whose options are all handlers (any function or `undefined`) or values equal to those last
  given (the same primitive, or an array of the same members) swaps the handlers in place
  and skips validation, the cycle check and the touch-action lease refresh: an adapter passes fresh closures
  after every render (§10), and nothing those steps read has changed. Any other update takes all of them, an
  object option (`slop`, `timers`) included even when it is the same object: validation keeps a copy of what it
  read, so an object changed in place and given again is read again.

### 3.3 Enabled (G-3.3)
`enabled: false` fails a `possible` recognizer (`onFail('owner')`) and cancels a live one
(`onCancel('owner')`). A disabled recognizer takes no pointers.

### 3.4 Reasons (G-3.4)
- **`onCancel`** (after `began`): `'browser'`, `'lost-capture'`, `'blur'`, `'unmount'`, `'input'`,
  `'handler'`, `'owner'` (an explicit `cancel()` or `enabled: false`), `'arbitration'` (an excluding winner took
  a shared pointer).
- **`onFail`** (before `began`, and for a discrete recognizer before `recognized`):
  - `'lifted'`: a Pan lifted before its slop, or a LongPress lifted before its duration;
  - `'axis'`: a Pan's cross movement won;
  - `'slop'`: a Tap or LongPress moved too far;
  - `'timeout'`: a Tap's duration or interval ran out;
  - `'pointers'`: fewer pointers remained than the recognizer needs;
  - `'arbitration'`;
  - a pointer or owner end before `began`, with the matching reason: `'browser'`, `'blur'`, `'unmount'`,
    `'input'`, `'handler'` (a throwing `onPress`), `'owner'`.
- `onCancel` is reachable only after `began`, and `onFail` only before it, so every press has exactly one
  terminal. A Tap waiting for its interval or its `requireFailureOf` partner that is detached or disabled fails
  with `'unmount'` or `'owner'`.
- `'axis'` and `'browser'` can race on touch: with `pan-y` the browser may take a vertical pan before the
  recognizer sees cross movement. Whichever arrives first is reported; both mean the recognizer will not claim
  the touch.

### 3.5 Attach lifecycle (G-3.5)
- `attach(element)` binds the recognizer to one element. `attach(null)` schedules the detach on a microtask; a
  re-attach to the same element before it runs cancels the detach, and a live gesture continues. This makes an
  unstable React callback ref safe, since it calls `null` and then the element on every render.
- Detach ends a pressed recognizer with `'unmount'` (`onCancel` when live, `onFail` before `began`) and releases
  its lease.
- A recognizer attached during a live sequence participates from the next `pointerdown`.
- Server rendering and window-less documents: construction and import touch no DOM. `attach` with an element
  whose `ownerDocument.defaultView` is null is a no-op.

## 4. Recognizers
Every threshold is an option with a documented default (D-G4).

### 4.1 Pan (G-4.1)
| Option | Default |
|---|---|
| `axis` | `null`, `'x'` or `'y'` |
| `maxPointers` | ∞ |
| `slop`, touch | 4 px |
| `slop`, mouse | 6 px, *provisional* |
| `slop`, pen | 4 px, *no data* |

Provenance of the slops: touch is measured (39 drags: the extra step at `began` is at most 3.6 px). Mouse: one
trackpad tap-to-click moved 4.87 px in 28 ms (`09-56-52`) while 52 of the 54 mouse presses moved at most 0.7 px;
at 3 px that click would become a Pan and the click canceller would swallow it, and 6 px matches the beds' own Tap
thresholds. Pen inherits touch until a Pencil session exists. Tap's `slop` (10 px) stays at least every Pan's, for
every type.

- **Recognition:** the centroid has moved, and at least `slop` from the press (with `slop: 0` any movement will do;
  a press that does not move stays a click). With `axis`, the movement along the
  axis must reach `slop` before the cross movement does; otherwise it fails with `'axis'`. A lift before the
  slop fails with `'lifted'`.
- **When it asks.** The criteria run on every sample of an event (coalesced samples, and the up sample), but the
  request to the arena waits for the event's last sample, so `onBegin` reports the dispatched position and the
  event that begins does not also call `onChange`. A movement past the slop that arrives only with the up
  sample begins and ends the Pan in that event: the Pan dispatches `onBegin` with that geometry and then `onEnd`,
  and no `onChange` (G-3.2, "The lift"). Its `travel` is `{ x: 0, y: 0 }` in both, since the recognizing event is
  the lift.
- **Translation from the press (decision D-G18).** `translation = point − press` at every event, including
  `began`. The slop decides when a Pan begins; it never offsets the geometry.
- **Travel (v1).** `travel = translation − translation at the recognizing event`: `{ x: 0, y: 0 }` at `onPress`
  and `onBegin`, and the finger's displacement since the Pan began at every later event, `onEnd` included. It is
  the value for an object that must not step at `began` (a slider thumb, a swipe row, a sheet): the object's
  position is its start position plus `travel`. Use `translation` only for an object taken at `onPress` that must
  stay under the finger from the first pixel (a layout drive `take`). `startTranslation` does not exist; the slop
  consumed before recognition is `translation − travel`. There is no origin option.
- **The lift (v1).** `onEnd` follows the lift contract of G-3.2: if the up sample moved the pointer, one `onChange`
  carrying the lift's geometry precedes `onEnd`, so the geometry of `onEnd` always equals the last delivered
  geometry. A handler that decides a release from state it built in `onChange` is never staler than the lift.
  Mutation: removing the extra dispatch must fail the lift property of the 39 recorded drags (below).
- **Bound at `began`.** The object's step in the recognizing event exceeds the finger's own step in that event by
  at most `slop`, and the object-to-finger offset is 0 at every event after it. A property test holds both over
  every recorded drag. This bound describes an object positioned from `translation`; an object positioned from
  `travel` does not step at `began` at all (`travel` is `{ 0, 0 }` there), and a second property holds that
  `travel` is `{ 0, 0 }` at `onPress` and `onBegin`, equals `translation − (translation at begin)` at every later
  event, and is continuous across a finger joining or leaving (G-2.5).
- **Lift property.** Over the 39 recorded single-finger drags (and the 54 mouse presses): the geometry of `onEnd`
  equals the geometry of the last `onBegin` or `onChange`; a lift whose up sample differs from the last delivered
  position is preceded by exactly one `onChange`; a lift whose up sample does not differ is not.
- **Test.** All 54 recorded mouse presses, with a Pan (6 px) and a Tap (10 px) on one element, give exactly one
  Pan (the 74 px drag), 49 Taps, and 4 Taps that fail with `'timeout'` (the holds of 749 to 855 ms).
- Evidence (39 single-finger drags): the first move arrives after a median 41 ms (p90 60, max 400) and is
  min 2.7, median 8.5, p90 12.0 px from the press; 4 of 39 are under 4 px. At slop 4 the extra step beyond the
  finger's own is median 0, p90 2.6, max 3.6 px (replayed in `device_replay.test.ts`: max 3.612); at 6 px max 5.8; at 10 px max 9.8. Recognition origin would
  keep a median 9.4 px (p90 12.0) offset for the whole drag.
- **Velocity** is the centroid's velocity under §6.1, continuous through `began`.
- `onEnd` carries the final geometry (identical to the last delivered one, G-3.2) and the release velocity,
  including the up sample. Lifting one of several fingers re-anchors (G-2.5) and does not end the Pan.

### 4.2 Tap (G-4.2)
| Option | Default |
|---|---|
| `taps` | 1 |
| `slop` | 10 px |
| `maxDuration` | 0.5 s per press; `Infinity` disables the limit (a press highlight that lasts until lift) |
| `interval` | 0.3 s between taps |
| `timers` | the platform's (G-1.2) |

- **Units (v1).** `maxDuration` and `interval` are seconds (G-1.5); a finite value above 30 throws
  `ANI_GESTURE_INVALID_OPTIONS` ("durations are in seconds"), so `maxDuration: 500` fails at construction and at
  `update()`. The timers run on the `timers` source, converted to milliseconds once.
- `recognized` at the last required up, when every press stayed within `slop` and the durations and intervals
  were met. Otherwise the Tap fails with `'slop'` or `'timeout'`.
- The slop is measured on the largest displacement reached during the press, so an out-and-back drag never reads
  as a tap.
- A single tap that waits for a double uses `requireFailureOf` (G-5.3).
- A Tap never cancels or arms anything on the native `click`. A `<button>` keeps its `click`; use a Tap where
  `click` cannot do the job (several taps, waiting for failure, or a surface that is not activatable).

### 4.3 LongPress (G-4.3)
| Option | Default |
|---|---|
| `duration` | 0.5 s |
| `allowableMovement` | 10 px |
| `track` | `false` |
| `native` | `'suppress'` (G-5.8) |
| `timers` | the platform's (G-1.2) |

`duration` and `allowableMovement` are UIKit's documented defaults (0.5 s, 10 pt); a bed passes its own values.
**Units (v1).** `duration` is seconds (G-1.5); a value above 30 throws `ANI_GESTURE_INVALID_OPTIONS` ("durations are
in seconds"), so `duration: 500` fails loudly instead of firing at once.
Evidence: in `09-55-11` a touch hold settled 6.1 px from the press 17 ms after down and then drifted 4.0 to
5.6 px, which leaves 3.9 px of margin under 10 px (1.9 under 8).

- `onPress` fires at touch-down (G-3.2), so an element can swell immediately.
- `began` fires when the duration elapses with the movement within bounds. Movement past `allowableMovement`
  before that fails it with `'slop'`.
- After `began`, the recognizer is continuous: `changed` on every move, with no slop, and `ended` on lift. The lift
  contract of G-3.2 applies: an up sample that moved the pointer is delivered as one `onChange` before `onEnd`, and
  the geometry of `onEnd` equals the last delivered geometry. Its `travel` is the displacement since `began`
  (`{ 0, 0 }` at `onBegin`); its `translation` is press-relative.
- `track: true` declares a drag after the hold (drag-to-select). It derives `touch-action: none` (G-5.4), so the
  slide is not taken by a native pan.
- The hold timer runs on the injectable `timers` source (G-1.2).
- `native` makes the library own the native long-press behaviour on touch and pen (G-5.8).
- Islandcn's "decided even if lifted" (`commitOnLift`) is reserved for P7, where the Dynamic Island needs it.

### 4.4 Pinch (G-4.4)
- **Options:** `slop`, a 4 px change in pointer distance (*provisional*).
- **Values:**
  - `scale` = the pointers' distance divided by their distance when the second pointer joined;
  - `zoom` = `scale / (scale at the recognizing event)`: 1 at `onPress` and `onBegin`, the change since the pinch
    began at every later event (v1). **Degenerate origin:** a Pinch can begin with the fingers together (the
    distance is 0 when the slop is met, so `scale` at the recognizing event is 0) and no ratio to 0 exists; there
    `zoom = 1 + scale` (1 at `onBegin`, finite at every later event, and continuous with the ratio's meaning "a
    factor of the size at begin"). A nonzero begin `scale` keeps the ratio. `zoom` is never `NaN` or infinite, and
    the terminal repeats the last delivered `zoom` (G-3.2). *Test:* "zoom is 1 at begin and a finite factor after"
    (coincidence, separation, lift) and "a nonzero begin scale keeps the ratio" in `lift.test.ts`. It is the value that does not step at `began`, as `travel` is for a Pan; an
    object's size is its start size times `zoom`. `startScale` does not exist;
  - `focal` = their centroid, re-anchored per G-2.5;
  - `scaleVelocity` (1/s) from the distance history, under §6.1's window rules.
- **Pointers:** Pinch needs two pointers on its element (G-5.1). A second pointer that lands outside the element
  does not join: the Pinch stays `possible`, and the page may zoom (open evidence, §12). `'pointers'` means fewer
  than two pointers remained before `began`. When a pointer leaves and two or more remain, it re-anchors. When
  fewer than two remain after `began`, it ends.
- Evidence (`09-51-30`): both fingers of each pinch went down on one timestamp; the first finger's first move
  came 117 ms later and the distance then rose in a ramp of four events, at most ×1.18 per event, to peaks of
  ×3.15 and ×3.56 against the distance at the join (`pinch_fixture.test.ts`). `touch-action: none` held both fingers: no `pointercancel`. Page zoom is not observable in v1 traces
  (recorder v2 adds `visualViewport.scale`, §9).

### 4.5 Rotation (G-4.5)
- **Options:** `slop`, a 4 px relative travel of the fingers across their line, `distance · |rotation|`
  (*provisional*): the tangential twin of Pinch's radial `|Δdistance|`, so both thresholds are finger travel in
  px (D-G43).
- **Values:** `rotation` in radians, unwrapped across ±π, measured from the second pointer's join;
  `turn = rotation − (rotation at the recognizing event)`, in radians: 0 at `onPress` and `onBegin`, the change
  since the rotation began at every later event (v1); and `rotationVelocity` in rad/s. `startRotation` does not
  exist.
- **Pointers:** the same rules as Pinch. Pinch and Rotation share one private two-pointer helper: it reads the
  first two pointers of the press (a third does not join), takes the base distance and angle at the second
  pointer's join (coincident fingers wait for a distance), and keeps `scale` and `rotation` at their last
  two-pointer values once a finger has left.
- The terminal fields of G-3.2 hold for both: `onEnd` repeats the last delivered `scale`, `zoom`, `rotation`,
  `turn` and `focal`; `pointers`, `time` and the velocities differ by the rules listed there. Rotation has no
  degenerate origin: `turn` is a difference, defined at any begin rotation.
- Combine Pinch and Rotation by declaring them simultaneous (G-5.2).
- No rotation recording exists (§12): the rule is proved by property tests only.

## 5. Arbitration

### 5.1 Participation (G-5.1)
- A pointer's participants are the enabled recognizers attached to the elements on its composed path at
  `pointerdown`.
- They are ordered innermost first. Recognizers on the same element are ordered by attach order.
- Participation never depends on timestamps. Pointers are processed in dispatch order, and two `pointerdown`s
  with equal `timeStamp` are two events (both pinch fingers in `09-51-30` went down on one timestamp).
- `shouldReceive(target)` runs once per participant at `pointerdown`. A refused pointer never joins that
  recognizer: no `onPress` and no terminal. Example: the Maps sheet refuses `input` and `textarea` targets.
- A further pointer of a live sequence also joins a recognizer that is tracking pointers and whose element
  contains the new pointer's target. That is how a second finger reaches a pinch.
- When a Tap and a Pan for the same pointer type participate together and the Tap's slop is smaller than the
  Pan's, a diagnostic is reported (§8).

### 5.2 Exclusive by default (G-5.2)
- **Requests.** A recognizer whose criteria are met asks the arena to begin, or to recognize for a discrete one.
- **Granting.** The arena grants the request unless a granted recognizer shares a pointer with it. Two
  recognizers related by `simultaneousWith` (a symmetric relation) never block each other.
- **On a grant,** every other participant that shares a pointer and is not simultaneous with the winner fails
  with `'arbitration'` if it is `possible`, or is cancelled with `'arbitration'` if it is live.
- **Determinism.** Requests in one event are granted in participation order (G-5.1). Resolution is a pure
  function of the participation order, the relations and the event order.

### 5.3 Waiting for failure (G-5.3)
- `requireFailureOf: [other]` holds a request while `other` is `possible`. The request is granted when `other`
  fails, and fails with `'arbitration'` when `other` begins or recognizes.
- A held continuous recognizer keeps sampling, so its translation and velocity are intact at the grant.
- A `requireFailureOf` cycle is a programmer error: `update()` throws a `RangeError` with `.code`
  `ANI_GESTURE_RELATION_CYCLE`.
- A related recognizer that is detached or disabled does not hold anyone.

### 5.4 `touch-action` (G-5.4)
- **Derivation.** A pure function `touchActionFor(needs)` over `TouchActionNeed` values (`'none' |
  'manipulation' | 'pan-x' | 'pan-y'`, a structural type the lease declares) gives the value an attached set
  needs; each recognizer exposes its `need`, as in this table. The function is internal, not exported:

  | Recognizer | Needs |
  |---|---|
  | Tap; LongPress | `manipulation` |
  | LongPress `track: true` | `none` |
  | Pan `axis: 'x'` | `pan-y` |
  | Pan `axis: 'y'` | `pan-x` |
  | Pan without an axis; Pinch; Rotation | `none` |

  Several recognizers combine to the stricter value:
  - `manipulation` yields to any other value, and a set of only Taps and LongPresses gives `manipulation`;
  - `none` beats `pan-x` and `pan-y`;
  - `pan-x` with `pan-y` gives `none`.

  The result is always one of `manipulation`, `pan-x`, `pan-y` or `none`.

- **Lease.** The element holds one ref-counted `TouchActionLease` while recognizers are attached.
  - At the first attach it reads `getComputedStyle(element).touchAction` once. A value other than `auto` belongs
    to the author (a stylesheet or an inline style) and is never written over.
  - When the value is `auto`, the lease writes the derived value inline. It recomputes it when the attached set
    or a recognizer's options change.
  - It never changes the value during a live press, because browsers read `touch-action` at touch start. A
    change requested during a press is applied once no pointer is down.
  - At the last detach it restores the previous inline value, but only if the inline value is still the one the
    lease wrote.
  - `touchAction: false` and `enabled: false` on a recognizer leave it out of the derivation, so the element of a
    gesture that is switched off scrolls and selects as the page has it; `native: 'suppress'` rests with it (§5.8).
- **Validation (development).** At `pointerdown` the tracker walks the composed path it already holds, from the
  target up to each participant; it reads computed style there and never on a move. When a scroll container lies
  on that path and its own `touch-action` is not at least as restrictive as the participant's derived value, it
  reports `ANI_DEV_GESTURE_TOUCH_ACTION` with `{ participant, scroller, declared, needed }`. An author value less
  restrictive than the derived one is reported the same way. The library does not claim to compute the
  browser's effective value.
- The table uses only `auto`, `none`, `manipulation`, `pan-x` and `pan-y`, which WebKit is believed to support.
  This is an assumption until a WebKit browser case writes each value and reads it back.

### 5.5 Mouse and pen presses (G-5.5)
- A mouse or pen `pointerdown` whose participants include a dragging recognizer (Pan, Pinch, Rotation, LongPress
  with `track`) is `preventDefault()`ed (D-G12). This stops text selection and the native drag image, and also
  suppresses the compatibility `mousedown` for other listeners. That side effect is documented, not hidden.
- A touch press is never `preventDefault()`ed; `touch-action` decides for touch.

### 5.6 The click after a drag (G-5.6)
UIKit's reference is `cancelsTouchesInView`.
- **Arming.** A pointer may be owned by a continuous recognizer in `began` or `changed`: a Pan, Pinch, Rotation,
  or a LongPress after its hold, with or without `track`. When such a pointer ends with `pointerup`, the tracker
  arms a one-shot `click` canceller. A `pointercancel` arms nothing, since no click follows it.
- **What it cancels:** one capture-phase `click` on the document with `detail > 0` whose composed path includes
  a participant element of that recognizer, or whose target contains one: a mouse that presses on an
  element and lets go outside it clicks, in WebKit, what holds both. It calls `preventDefault()` and `stopImmediatePropagation()`. A
  keyboard click (`detail === 0`) is never cancelled.
- **Disarming:** at the next `pointerdown`, after the one cancelled click, or 300 ms after the arming
  `pointerup`.
- **Compatibility mouse events after a touch (v1 position).** The library cancels the click after a drag only
  (above). WebKit also delivers compatibility mouse events after a touch, even when `pointerdown` was cancelled;
  a Tap has no option that suppresses them (`Tap.claim` is not part of v1). A press on a non-interactive element
  that must not move focus or reach what lies under a surface it just removed cancels `pointerdown` and
  `touchend` in its own handlers; the README carries this as a recipe, and a second consumer or a device
  reproduction in a minimal case is the gate for promoting it to an option.

### 5.7 Native scroll (G-5.7)
- When the browser starts a native pan or zoom it sends `pointercancel`, and every participant of that pointer
  fails or cancels with `'browser'`. A `'browser'` cancel after `began` is normal, never an error: up to three
  moves can arrive past about 10 px before the cancel, so a recognizer whose axis the `touch-action` in force
  does not reserve to script can reach `began` first.
- `ANI_DEV_GESTURE_BROWSER_CANCEL` is reported for touch and pen pointers only (a native pan never takes a
  mouse). It names a participant only when it is a dragging recognizer and the
  `touch-action` in force (derived, or the author's) reserved the cancelled pan's axis to script. A horizontal
  Pan under `pan-y` that loses a vertical page scroll reports nothing.
- The browser never returns a pointer to script after a native pan. A touch that must pass between a scroll and a
  drag is therefore owned by script from its first event, through a native scroller whose `touch-action` is a
  constant `none` (G-7.5).
- Evidence: the 3 recorded cancels (`09-51-30`, `09-52-23`) are touches on a `touch-action: auto` thumbnail
  inside the native Photos scroller, 52 to 86 ms after down, with 1 or 2 more moves delivered after the first
  move past 10 px (up to 33.5 px). They are the negative fixtures of the diagnostic.

### 5.8 LongPress native behaviour (G-5.8)
- `LongPressOptions.native` is `'suppress'` or `'keep'`, default `'suppress'`.
- With `'suppress'` the lease reads the computed style once per attach. For each of `-webkit-touch-callout`
  (default value `default`), `-webkit-user-select` and `user-select` (default values `auto` and `text`: WebKit
  reports its initial value as `text`, so both read as the default in every engine) whose computed value is the
  default, it writes `none` inline. An author's `text` is therefore not distinguishable from the default; text
  that must stay selectable uses `native: 'keep'`. At the last detach it restores the previous inline value, only if the
  value is still the one it wrote.
- An author's value is never overwritten. It is reported once as `ANI_DEV_GESTURE_NATIVE_UI`.
- The inline properties apply to all pointer types: a mouse user cannot select text inside the element while it
  is attached. Use `native: 'keep'` where text must stay selectable. A property the engine does not report in
  computed style is skipped.
- While a LongPress press of type touch or pen is live (`possible` within `allowableMovement`, or after
  `began`), `contextmenu` and `selectstart` are cancelled in the capture phase. A mouse's right-click menu stays
  native.
- `'keep'` writes and cancels nothing.
- Browser test, on both engines: on text, a link and an image inside the element, `getSelection()` stays
  collapsed, `contextmenu` is `defaultPrevented`, and the values are restored after detach.
- Device proof (§12): Messages with the bed's own masks removed, using `'suppress'` and `'keep'` as controls.
- Evidence: no recording exercises it. The Messages bed masks selection and callout in its own CSS, and its three
  touch holds of 793 to 950 ms ended in `pointerup` with no cancel (`09-55-11`). Until the device proof exists
  the rule is unverified on device.

### 5.9 Press promotion (G-5.9)
- `promote` (any recognizer, default none) names a `will-change` value, e.g. `'transform'`. Gesture moves
  nothing (§1.2); the option only lets what the handlers move have its compositor layer before the first moving
  frame, because layer creation in that frame is a visible hitch.
- **When.** Written at the `pointerdown` that starts a press, before `onPress`; given back at the press's
  terminal (`ended`, `cancelled`, `failed`, `recognized`), before the terminal handler runs, at a detach, and at
  an `update` that removes the option. A fling or landing animation after the end owns its own promotion (for a
  layout drive, layout's `promote`, layout §6).
- **Ownership.** One promotion per element, ref-counted over the recognizers pressing it: the first pressing
  member writes, the last one to end gives it back; a later member joins the value in force, whatever it names.
- **Exact restore.** It writes only where the element has no inline `will-change` (an author's value or another
  library's motion hint, such as layout's `!important` one, stays untouched), so its restore removes the
  declaration it wrote, and only while the declaration is still exactly that value with no priority, compared as the
  declaration read back after the write (a browser keeps a list as it serializes it, `'a,b'` as `'a, b'`, and
  drops a value it rejects, which then counts as no write). A value
  someone else wrote during the press is theirs. No writer therefore gives back a hint another writer already
  gave back, and no layer outlives the press.
- It reads no computed style: a stylesheet `will-change` is overridden inline for the press and back after it.
- **Which element.** The recognizer's own element, the one it is attached to and whose pointers it reads. A handle
  that drags another element (a sheet by its grabber) promotes the handle, not the sheet: the handlers own what
  they move, so they promote it themselves, or layout's `promote` does for a layout drive.
- Browser test, on both engines: the declaration is present at `onPress` and removed after `pointerup` and
  `pointercancel`, and the inline style serializes as before the press, for a single value and for a list the
  engine re-serializes (`'transform,opacity'`).

## 6. Kinematics (pure functions)

### 6.1 Velocity contract (G-6.1)
- **Time:** samples use the events' own `timeStamp` (ms). The constants named below (`VELOCITY_*`) are internal
  to the package (v1): the public velocity functions are `recordSample` and `sampleVelocity` (G-1.4), and the
  contract is the rule stated here, held by the contract tests.
- **Window:** the velocity is the mean between the newest sample and the oldest sample at least
  `VELOCITY_MIN_SPAN_MS` = 8 ms and at most `VELOCITY_WINDOW_MS` = **32 ms** older.
- **Fallback:** if no sample is in that range, the nearest sample at least 8 ms older is used when it is at most
  `VELOCITY_FALLBACK_MS` = **100 ms** older. Otherwise the velocity is 0: the pointer stopped, or its timestamps
  cannot be trusted.
- **Memory:** the history keeps every sample within 100 ms of the newest, at most `VELOCITY_MAX_SAMPLES` = 32.
- **Samples:** coalesced and final-up samples are included; equal times keep the latest position; a clock
  discontinuity resets the speed (G-2.4).
- **Output:** px/s. A scale or angle velocity applies the same rules to its scalar history.
- All three constants are *provisional* until a real 60 Hz touch drag is recorded (§12).
- **Contract tests:** the closed-form traces re-derived from their laws; timestamp jitter of ±4 ms; 5 % dropped
  events; 20, 30 and 60 Hz subsamples; rests of 100 ms and more; equal-time bursts. With the fallback the rule
  fails by under-reading, never by reading 0 while the pointer moves. The named mutation `VELOCITY_WINDOW_MS` = 80
  must fail a test.
- Evidence (39 single-finger drags, coalesced samples used; derivation and definitions in Appendix A):

  | Window + fallback | 120 Hz error / release ratio / roughness | 60 Hz error / release ratio / roughness |
  |---|---|---|
  | 24 ms | 1.22 px / 0.95 / 0.094 | 2.37 / 1.00 / 0.152 |
  | **32 ms** | **1.34 / 0.90 / 0.073** | **2.37 / 1.00 / 0.152** |
  | 40 ms | 1.54 / 0.86 / 0.072 | 3.11 / 0.90 / 0.130 |
  | 80 ms, no fallback (comparison) | 2.43 / 0.73 / – | 4.55 / 0.78 / – |

  At 120 Hz, 32 ms is as smooth as 40 ms and 29 % smoother than 24 ms, with lower error and a lower release
  under-read than 40 ms. At 60 Hz it holds one interval and equals 24 ms: error 2.37 against 3.11 px and
  release ratio 1.00 against 0.90, but roughness 0.152 against 0.130 and release jitter 0.21 against 0.18.
  Release jitter at 120 Hz is 0.103 to 0.107 for all three. On real 30 Hz hover streams 40 ms alone reads 0
  while moving in 12.6 % of dispatched-only events, and 0.2 % with the fallback.

### 6.2 Deceleration (G-6.2)
UIScrollView deceleration has rate `r` per ms: 0.998 normal, 0.99 fast. In continuous form:
- `v(t) = v₀·r^t`;
- `x(t) = x₀ + v₀·(r^t − 1)/(1000·ln r)`, with `t` in ms and `v` in px/s;
- at rest, `x(∞) = x₀ − v₀/(1000·ln r)`.

`v(0) = v₀` exactly, so a release continues the finger's speed with no step.

### 6.3 Projection and snap (G-6.3)
- **Projection:** `project(v, r) = −v/(1000·ln r)`, the rest offset of §6.2.
- **One projection (v1).** `project` is the only projection in Ani. Core's `physics.decay`, the discrete
  per-millisecond sum `(v/1000)·r/(1 − r)` of the same deceleration (0.1 % apart at 0.998, 0.5 % at 0.99, D-G14),
  is deleted from core (strategy §3.1); a consumer that wants "the rest `T` seconds ahead" uses
  `project(v, e^(−1/(1000·T)))`, and the documented rates are `DECELERATION_NORMAL` 0.998 and the fast 0.99.
- **Snap:** `snapTarget(position, velocity, points, r = 0.998)` picks the point nearest to
  `position + project(velocity, r)`. A tie breaks toward the velocity's direction, and at zero velocity toward
  the lower index.

### 6.4 Rubber band (G-6.4)
`rubberBand(d, limit) = limit·d/(limit + |d|)`. UIScrollView's `(1 − 1/(d·c/D + 1))·D`, with `c = 0.55` and
dimension `D`, equals `c · rubberBand(d, D/c)` (= `rubberBand(c·d, D)`): its slope at the edge is `c`, where
`rubberBand` alone has slope 1. The identity is documented and tested.

### 6.5 Validation (G-6.5)
Every kinematic function throws `RangeError` for a non-finite argument or a parameter outside its domain
(`r ∉ (0, 1)`, `limit ≤ 0`). Every thrown `RangeError` carries `.code` `ANI_GESTURE_INVALID_OPTIONS` (§8).
Constructors and `update()` of every recognizer validate their options and throw the same `RangeError` (for example
`taps: 0`, a negative slop, `duration <= 0`, `maxPointers < 1`, an empty `promote`). A finite duration option above 30
(`LongPress.duration`, `Tap.maxDuration`, `Tap.interval`, `ScrollModelOptions.bounceDuration`) throws the same
`RangeError` with the message "durations are in seconds" (G-1.5); of the duration options only `Tap.maxDuration`
accepts `Infinity` (no limit); `Pan.maxPointers` accepts `Infinity` as well (no cap). What the option types rule out
(an unknown `axis`, a handler that is no function, a partial `timers`) is the compiler's to report: it is not checked
at run time.

## 7. Scroll model (G3)

### 7.1 Purpose (G-7.1)
- `ScrollModel` is a pure numeric model of one scroll axis. Its state is the offset, the velocity and the phase
  (dragging, decelerating, bouncing, at rest), within the bounds `[min, max]`.
- It owns no Pan, no timer, no frame loop and no DOM. The caller feeds it a Pan's deltas, steps it from its own
  frame loop, and writes the offset wherever it wants, including a core follower.
- Between release and rest:
  - inside the bounds, `step(now)` is the closed form of §6.2;
  - past a bound, it is a closed-form critically damped return with a 0.4 s response (*provisional*).
- Paging is not provided; no bed needs it.
- **Options.** `rate` defaults to 0.998 and `bounceDuration` to 0.4 seconds (*provisional*; replaces `bounceMs`,
  G-1.5); `size` is the viewport extent used by the rubber band; `drag()` implies `stop()`. The initial offset is
  `min`.
- **Validation, by signature (G-6.5).** Every failure is a `RangeError` with `.code` `ANI_GESTURE_INVALID_OPTIONS`.
  - The **constructor**, which takes all the options: `min`, `max` and `size` finite and `min ≤ max`; `size > 0`;
    `rate` strictly inside `(0, 1)`; `bounceDuration` a finite number in `(0, 30]` (above 30 the message says
    "durations are in seconds").
  - **`setBounds(min, max, now, size?)`**, which takes neither `rate` nor `bounceDuration`: `min` and `max` finite
    with `min ≤ max`, `now` finite, and `size > 0` when given.
  - **`set(offset)`**: a finite offset. **`drag(delta)`**, **`release(velocity, now)`** and **`step(now)`**: finite
    arguments.
- **Exact motion (D-G47).** Units: offsets in px, velocities in px/s, times in ms of the caller's clock (the `now`
  arguments are timestamps, G-1.5). Inside the model `bounceDuration` is converted to milliseconds once.
  - *Drag.* While dragging the model keeps the finger's unresisted position `raw`; the offset is `raw` inside the
    bounds and `bound ± 0.55 · rubberBand(|raw − bound|, size / 0.55)` past one. `drag(d)` without `overscroll`
    moves `raw` toward `raw + d` within `[min(min, raw), max(max, raw)]`: not past a bound, except that an offset
    already past a bound moves back toward it, and through it into the content in the same call; it returns the
    part of `d` it did not take. `drag(d, { overscroll: true })` takes all of `d`.
    Since `raw` holds the finger's travel, a reversal returns to the offset it left exactly.
  - *Release.* `release(v, now)` from inside the bounds decelerates with the closed form of §6.2 from
    `(offset, v, now)`; from past a bound it bounces at once. A deceleration that reaches a bound continues as a
    bounce from that bound, starting at the exact crossing time with the velocity of the closed form there.
  - *Bounce.* The bound is the rest. All times are in ms and the model converts once: `ω = 2π / (1000 ·
    bounceDuration)` per ms (`bounceDuration` in seconds), `t` is the ms since the bounce started, `y₀` is the offset
    past the bound (px), `w₀ = v₀ / 1000` is the velocity at the start converted from px/s to px/ms, and
    `y(t) = (y₀ + (w₀ + ω·y₀)·t)·e^(−ωt)` px (critically damped). Its velocity in px/s is
    `1000 · e^(−ωt) · (w₀ − ω·(w₀ + ω·y₀)·t)`, which is `v₀` at `t = 0`: a release continues the finger's speed
    with no step. Worked values (`bounceDuration` 0.4, so `ω = 2π/400 = 0.0157080` per ms): from the bound with
    `v₀ = 1000` px/s (`y₀ = 0`, `w₀ = 1` px/ms), `y(16 ms) = 16 · e^(−0.25133) = 12.444` px; launched past the bound
    with `y₀ = 50` px and `v₀ = 0`, `y(16 ms) = 50 · (1 + 0.25133) · e^(−0.25133) = 48.66` px, and the initial slope is 0. It rests at the bound at the first `step` where `|y| ≤ 0.5` px and the
    speed is at most 1 px/s. A slow bounce can meet that band near its peak and leave it again, so the moment of
    rest (never the offset before it, and never by more than 0.5 px) depends on the step times.
  - *Rest.* A deceleration rests at the time its speed falls to 1 px/s, at the closed form's offset there (at the
    default rate the travel left is under 0.5 px); a release below 1 px/s rests at once.
  - *Frames.* `step(now)` is a function of `now` alone between transitions: stepping at any rate gives the same
    offset at the same time, up to the bounce's rest above; a `now` before the segment's start reads the start.
  - *Interruption.* `stop()` freezes the offset at the last value `step` returned (the one the caller wrote), so it
    needs no time, and the model is at rest; a later `drag` continues from it, past a bound through the rubber
    band's inverse. The band never shows `size` or more past a bound: an offset left there (a fast bounce, `set`
    or a shrinking bound) is taken as the band's edge. `set(offset)` stops and restores the offset as given, also
    past a bound. `setBounds(min, max, now, size?)` re-bases a deceleration at `now` against the new
    bounds; an offset at rest, decelerating or frozen that lies past a new bound starts a bounce at `now` (with the
    current velocity); while dragging, the offset is recomputed from `raw` and the new bounds. A given `size`
    replaces the rubber band's extent from then on (a viewport resize, such as an iPad rotation).
  - `settled` is true at rest and while dragging (nothing for a frame loop to step).

### 7.2 Handoff (G-7.2)
- **Deltas.** Per Pan `onChange`, the caller takes the finger's increment `d`, the difference of consecutive
  translations (equivalently of consecutive `travel` values, which differ from `translation` by a constant),
  starting from the translation `onBegin` reports. The slop therefore never moves content (as
  UIScrollView hides its hysteresis). `d` is continuous under G-2.5. With the lift contract (G-3.2) the last
  increment is the one carried by the lift's own `onChange`, so the consumer that takes the last non-zero delta
  (see Release) is decided from complete data.
- **Allocation.** The caller offers `d` to its consumers in a fixed order chosen by direction. Each consumer's
  `drag(d)` applies what fits and returns the rest to the next. For a sheet with a list:
  - finger up: the sheet until its top bound, then the list;
  - finger down: the list until offset 0, then the sheet.
- **Rubber band.** The last consumer calls `drag(d, { overscroll: true })`. The part past a bound is then added to
  its offset through `0.55 · rubberBand(over, size / 0.55)` (UIScrollView's resistance, G-6.4), and `release` starts the critically damped return from that
  offset.
- **Content changes.** `set(offset)` restores an offset, such as a list opened already scrolled. `setBounds`
  follows a content resize.
- **Release.** `release(v)` goes to the consumer that took the last non-zero delta (when one increment was shared,
  the later consumer in that increment's order); the others `stop()`. A press that ends without a drag releases
  every consumer at 0, so a consumer left past a bound still returns.
  Deceleration of the content never moves its partner.
- **Properties, tested as pure functions:**
  1. consumed plus overscroll equals the finger's travel at every event;
  2. offsets are monotone in the delta sum within a phase;
  3. a reversal inside the bounds returns to the state it left, when the consumer served first in the reversal
     has no travel of its own to give back (the list at 0 for a finger moving up, the sheet at its top for a
     finger moving down); otherwise the reversal takes that consumer's earlier travel first;
  4. the release velocity equals the Pan's end velocity.
- **Unconsumed delta.** A delta no consumer takes is dropped: a touch never chains to the page.
- **Resting points (D-G50).** A consumer with resting points (a detented sheet) never rests between them. At
  the lift it lands on `snapTarget(offset, v, points, rate)`, where `v` is its own release velocity: `sign · v` if
  it took the last non-zero delta, otherwise 0 (it was stopped). The caller animates the landing with a spring
  that starts at `v`. A press that ends without a drag returns it to the point it was heading to. Its
  `ScrollModel` supplies the drag only (bounds = the outermost points, the rubber band past them) and is `set` to
  the shown offset at each press. Without this rule a consumer stopped by the handoff could rest between two
  points (a finger that moves the sheet up, then the list down, then lifts).

### 7.3 Native default (G-7.3)
Native overflow scrolling stays the default wherever no handoff is needed. The model is never a blanket
replacement.

### 7.4 Gate (G-7.4)
`ScrollModel` and its binding ship in G3. Any claim about the Maps bed waits for this device recording:
- iPad, touch, at 120 Hz and in Low Power at 30 Hz, about 20 touches, with recorder v2.
- 0 `pointercancel`, and the `html` scroll position does not change.
- A slow down-drag across the top of the list into the sheet, with each step at most the finger's step + 1 px.
- Release velocity into the sheet within 10 % of the Pan's end velocity.
- rAF deltas during JS momentum.
- A trackpad wheel pass afterwards: the list still scrolls natively.
- A native-scroll calibration pass: flicks on an unbound copy of the list, recording `scroll` events, so that the
  0.998 deceleration is fitted rather than assumed.
- What stays open afterwards is listed in §12.

### 7.5 Native scroller binding (G-7.5)
A normative recipe, with a reference binding in the web package as a tested harness. The package exports no
scroller helper.
- **Shape.** The list stays a real `overflow: auto` element. `touch-action: none` sits on that scroller itself as
  author CSS, which is the recipe's only supported form (the reference binding ships it in its own stylesheet).
  The effective value is the intersection from the touched element up to and including the nearest scroller,
  and a constant value means nothing changes mid-touch. A recognizer attached to the scroller derives its own
  value (G-5.4), so the recipe forbids attaching a Pan with an `axis` to it. Script owns the touch from its first
  event.
- **Drive.** Per `onChange` the caller splits the finger delta between the sheet and `scroller.scrollTop`
  (G-7.2). After release the caller steps `ScrollModel` from its frame loop and writes `scrollTop` at most once
  per frame. Every write is clamped to the current `[0, max]` first, so the browser never clamps a write
  itself.
- **Overscroll.** Offset beyond `[0, max]` is a transform on one content wrapper, never in `scrollTop`.
- **External scroll wins, and the binding never cancels itself.**
  - Engines snap a written `scrollTop` to whole CSS px (rounded in Chromium, truncated in WebKit; measured at
    DPR 1, 2 and 3 by (b′): at most 0.5 px in Chromium, 0.978 px in WebKit), so the value read back differs from
    the value written by less than 1 px.
  - A `scroll` event counts as external only when its `scrollTop` differs from the last written value by more
    than `SCROLL_ECHO_PX` = 1 CSS px (a constant of the reference binding, not a package export). The comparison is always against the last write, never against an earlier
    read, so rounding cannot accumulate.
  - Wheel and scroll keys during deceleration are attributed directly: a `wheel` event, or a `keydown` of an
    arrow, Page, Home, End or Space key on the scroller, calls `stop()` at once, before any value comparison.
  - An external scroll (scrollbar, find-in-page, `scrollIntoView`, focus, assistive scrolling, a content resize
    the `ResizeObserver` has not yet reported) calls `model.set(scrollTop)`, which stops the model, and drops a
    shown overscroll; it never writes `scrollTop` back. A touch never starts from a stale offset.
- **Bounds.** `setBounds` follows `scrollHeight − clientHeight`, with `clientHeight` as the band's `size`, read
  once at attach, per press and on `ResizeObserver`.
  There is no per-frame layout read.
- **Native paths stay native:** wheel and trackpad, keyboard, scrollbars, find-in-page, `scrollIntoView`, focus
  scrolling and assistive scrolling act on the real scroll position.
- **Unsupported inside the binding:** CSS `scroll-snap`, and nested native scrollers (their own `overflow` resets
  the `touch-action` boundary again).
- **Cost.** JS momentum is main-thread, native momentum is compositor-driven. At Low Power 30 Hz the script-side
  event-to-update latency is 50 to 52 ms (against 3 ms at 120 Hz).
- **Browser case** (Chromium CDP touch and WebKit single touch; one Maps-like fixture):
  - (a) with `touch-action: auto` one `pointercancel` arrives during the drag (its latency, 77 to 120 ms in
    headless Chromium, is reported and advisory, never a wall-clock gate); with the binding there are 0 cancels
    and the Pan receives every move (Chromium: Playwright's WebKit has no touch drag, so the WebKit evidence for
    (a) is the device recording of G-7.4);
  - (b) after 60 frames written by script, `scrollTop` equals the clamped model within `SCROLL_ECHO_PX`;
  - (b′) **no self-cancel:** at DPR 1, 2 and 3 (Chromium device-metrics emulation; WebKit at the host's DPR),
    120 frames of momentum with fractional offsets (fractions .13, .37, .5, .77) produce 0 `set` or `stop`
    calls, and one external 2 px `scrollTop` change produces exactly one `set`. Mutation: strict equality
    (`SCROLL_ECHO_PX` = 0) must fail this case;
  - (c) `wheel` and PageDown still scroll the element natively, and the next touch resyncs with no jump;
  - (d) property: at every event, sheet delta + scroll delta + overscroll = finger travel within 0.5 px, and a
    reversal returns to the start;
  - (e) the per-event output step at a handoff is at most the finger's step + 1 px;
  - (f) a wheel during deceleration stops it;
  - (g) the lease restores on detach, and nothing writes while idle.
- Evidence: the only Maps recording (`09-53-53`) is a mouse. Its press chain is sheet head `auto`, sheet `none`,
  then the lab scroller `auto` with a scroll range of 323 to 393 px. The 3 recorded cancels (G-5.7) are the
  control for (a). The iPad trackpad scrolls by `wheel`, which a transform-driven region would break.

## 8. Diagnostics and errors (G-8.1)
- **A development build of its own (v1).** The package ships a production build and a development build, selected
  by the `development` export condition, as core does. The development build **owns its warning texts** (the one
  rule of what is written where is core's C-9.1) and prints each coded warning through **one whitelisted print site** (`src/diagnostics_console.ts`; the repository's
  "no raw console in package sources" test lists exactly this file and `core/src/dev.ts`). A line is
  `[ANI_DEV_GESTURE_<WHAT>] message <docs url>`, the format of core's channel, printed once per document, code and
  subject (§8's table), and never in the production build, which prints nothing and carries no message text (a
  release sentinel greps the production bundle).
- **The sink overrides the route.** `PointerTracker.for(document).setDiagnostic(sink)`, where `sink(code, detail)`
  receives a stable code and a plain object, replaces the default print in any build (a test or a custom tool);
  `setDiagnostic(null)` restores it. A diagnostic reported to a sink is the same call the print site receives, so
  the two cannot differ.
- Because the package prints for itself, no adapter wires it: a page of any framework, or of none, sees every
  gesture warning in development with no setup.
- **Diagnostic codes** are the keys of the texts, and exactly the `ANI_DEV_GESTURE_*` members of core's
  `AniDevWarningCode`: the package imports nothing of core, so its catalogue test holds the two types equal.
- **Thrown errors.** Every thrown `RangeError` carries `.code`: `ANI_GESTURE_INVALID_OPTIONS` (G-6.5) or
  `ANI_GESTURE_RELATION_CYCLE` (G-5.3).
- Every code, thrown or diagnostic, has an `errors.mdx` anchor, a fixed `detail` shape (below), a test that fires
  it, and a false-positive corpus (for `BROWSER_CANCEL`, the 3 recorded cancels of G-5.7).
- A diagnostic never changes behaviour. A test holds that the only `console` call in the package sources is the
  print site named above, and that the production bundle contains none of the message texts.
- The fixed `detail` shapes:

  | Code | Rule | `detail` |
  |---|---|---|
  | `ANI_DEV_GESTURE_DUPLICATE_COPY` | G-2.2 | `{ versions }` |
  | `ANI_DEV_GESTURE_CAPTURE_REFUSED` | G-2.3 | `{ participant, pointerType, error }` |
  | `ANI_DEV_GESTURE_TOUCH_ACTION` | G-5.4 | `{ participant, scroller, declared, needed }` |
  | `ANI_DEV_GESTURE_BROWSER_CANCEL` | G-5.7 | `{ participant, touchAction, movedPx }` |
  | `ANI_DEV_GESTURE_SLOP_ORDER` | G-5.1 | `{ participant, pointerType, tap, pan }` (`participant`: the Tap's element) |
  | `ANI_DEV_GESTURE_NATIVE_UI` | G-5.8 | `{ participant, property, value }` |

  `participant` and `scroller` are short element descriptions (`tag#id.class`). The development build prints each
  diagnostic once per document, code and `participant` (once per document for the duplicate copy).

## 9. Devices, evidence and tests (G-9.1)
- **Evidence tiers.**
  - Pure functions, recognizers and the arena are proved in unit tiers with fakes and fake `Timers` (a core manual clock's `timers`; a recognizer test drives pointers with the testing entry, G-1.6).
  - Capture and click retargeting, the effective `touch-action`, `pointercancel` after a native pan, multi-touch
    delivery and default prevention are proved in browser cases. Chromium covers multi-touch through CDP
    `Input.dispatchTouchEvent`; WebKit covers single touch.
  - Feel is proved only by a recorded device session (the NATIVE_QUALITY device record).
- **Test matrix.** Every rule family has a row in each tier that can prove it. A row run on mouse input never
  satisfies a touch row (D-G8).

  | Rule family | Unit (jsdom, fake `Timers`) | Property (seeded, counted) | Trace replay (real tracker) | Chromium | WebKit | Device |
  |---|---|---|---|---|---|---|
  | Kinematics and velocity (G-6) | formulas, constants | jitter, drops, rests | all recordings | – | – | – |
  | Samples, tracker (G-2) | exactly-once, retention | event orders | cancel (0, 0), bursts | capture and click retargeting | the same | Photos |
  | Recognizers, arena (G-3 to G-5.3) | state tables | random relation graphs | pinch fixtures, 54 mouse presses | multi-touch (CDP) | single touch | Photos pinch |
  | Lease, native UI (G-5.4, G-5.8) | computed-style reads | – | – | write and read back | write and read back | Messages unmasked |
  | Click after drag (G-5.6) | arm, disarm | – | – | drag across a button | the same | – |
  | Scroller binding (G-7) | `ScrollModel` | conservation, reversal | – | cases (a) to (g) | single touch, wheel | Maps touch |
  | Lift, travel, terminal geometry (G-3.2, G-4) | state tables, lift-only sample, begin-at-lift | `travel` zero at begin, terminal geometry equals last | all 39 drags + 54 mouse presses | – | – | – |
  | Units, timers (G-1.5, G-4.2, G-4.3) | `duration: 500` throws, `0.5` waits 0.5 s on a manual `timers` | – | – | – | – | – |
  | Development build, print site (G-8.1) | the sink overrides; one print per code and subject | – | – | production bundle sentinel | – | – |
  | Adapters (G-3.5, G-10) | lifecycle, StrictMode, inline-ref re-render | – | – | – | – | – |
  | Mouse default prevention (G-5.5) | – | – | 54 presses | selection, `dragstart` | the same | – |
  | Native-pan cancel (G-5.7) | – | – | 3 recorded cancels | CDP touch scroll | – | Maps touch |
  | Release (G-11.2) | export snapshot | – | – | allocation and read count | packed ESM and CJS | – |

  Not covered, and stated so in the README: Android, Firefox (waived), pen.
- **Named mutations.** Each must fail a test: delete the re-anchoring shift; read the cancel coordinates;
  `VELOCITY_WINDOW_MS` = 80; mouse slop 3; collapse equal-time positions in displacement; capture at press;
  remove the click canceller; (v1) remove the lift's extra `onChange`; compute `travel` from the press instead of
  the recognizing event; read a duration option as milliseconds; drop the `> 30` guard.
- **Recorded traces as tests.** All nine recordings are replayed through the real tracker with a manual clock and the testing entry's `Finger` where a trace is scripted (G-1.6).
  Tests assert recognition points and velocities under §6.1, not pixel paths. Fixtures are trimmed press windows
  listed in a manifest with a checksum and the recorded revision; full traces never enter the package.
- **Trace format.** `ani-device-trace@2` is additive. Recorder v2 also records:
  - `received`, the `performance.now()` in the listener, for each event;
  - the capture target of each `gotpointercapture` and `lostpointercapture`;
  - `hasPointerCapture` at down and at every move;
  - the scroll position of each chain entry at every `pointermove`;
  - `visualViewport.scale`.

  The reader accepts `@1` and `@2`, ignores unknown fields, and rejects an unknown major version with the coded
  error `unsupported-major` (any other malformed trace is `invalid-trace`; the upload route answers
  `400 { error, code }`). The nine `@1` files stay green and are never relabelled. v1 already records the
  `touch-action` chain at every press and the coalesced samples.
- **v2 field encoding (recorder 341efd8).**
  - `received` is required on every `@2` event; every other v2 field is optional and type-checked, so a
    recorder fault never turns an irreplaceable recording into a rejected upload.
  - The press chain at `pointerdown` is filtered (the target, plus the ancestors that set `touch-action`, scroll
    or are scrolled); its entries carry `scrollLeft` only when non-zero.
  - `scrollTops` (and `scrollLefts`, only when some entry is non-zero) are index-aligned to that press's chain
    and recorded on every `pointermove`, `pointerup` and `pointercancel` of a live press. A consumer indexes them
    by the press chain, so a trimmed fixture keeps the press's `pointerdown`.
  - `viewportScale` is recorded at every `pointerdown` and on any event where it changed; an event without it
    carries the value of the closest earlier event that has it.
  - `hasPointerCapture` is `false` where the API is missing.

## 10. Adapters (G-10.1)
- `@freestylejs/ani-react/gesture` has one hook per recognizer: `usePan`, `useTap`, `useLongPress`, `usePinch`,
  `useRotation`.
- Each hook creates one stable instance lazily, calls `instance.update(options)` on every render, and returns the
  instance. A render that changes only handlers costs a key walk (G-3.2 Freshness). `instance.attach` is a bound property, so `ref={pan.attach}` is a stable callback ref.
- Relations are instance references:
  `const double = useTap({ taps: 2 }); const single = useTap({ requireFailureOf: [double] })`.
- Several recognizers on one element share one ref: `ref={(el) => { pan.attach(el); tap.attach(el) }}`. This is
  safe because of G-3.5.
- On unmount the hook detaches, which cancels a live gesture with `'unmount'`.
- A hook adds no gesture logic and no diagnostics wiring: the package prints its own development warnings (G-8.1).
- There is no `useScroll`: `ScrollModel` is used directly.
- Vue, Solid and Svelte have no gesture adapter in v1 and need none: `attach` is a bound property that takes an
  element or `null`, and its microtask-deferred detach (G-3.5) makes a framework's ref or action lifecycle safe.
  Each framework has one documented recipe and one smoke test that mounts, drags with the testing entry (G-1.6) and
  unmounts.

## 11. Migration (G-11.1)
There is no compatibility layer (program decision G1). `createPointerGesture`, `createPointerSession`,
`usePointerDrag`, `TOUCH_SLOP` and `onKey` are removed. Every private gesture path in the beds and the showcase
moves onto the recognizers (D-G17). There is one structure, with no second path.
- **What counts as a gesture path.** Any code that follows a pointer after `pointerdown`: it reads later moves,
  holds a timer, captures the pointer, or pairs a down with a later up or click. Every such path uses a
  recognizer.
- **What does not count.** A one-shot `pointerdown` action with no follow-up (a scrim that dismisses on touch,
  a demo that plays on press), and hover tracking (`pointermove` with no press). These stay as DOM handlers.
- **Gate (G1, kept in CI).** A repo test fails on any removed symbol (`single_structure.test.ts`). It also fails on any `setPointerCapture`,
  `releasePointerCapture`, `pointerup`/`onPointerUp`, `pointercancel`/`onPointerCancel` or
  `lostpointercapture`/`onLostPointerCapture` outside `packages/gesture/src`. The only allow-listed file is the
  lab recorder, which observes and recognizes nothing. Mutation: re-adding one `onPointerUp` to a bed must fail
  the test.

| Removed | Replacement |
|---|---|
| a drag | a Pan |
| `axis` | Pan `axis` |
| the tap/drag split | a Tap and a Pan, with the arena |
| `distance` | Pan `onFail('lifted')`, plus `press` |
| `onKey` | the element's own `keydown` (keyboard is not a pointer gesture) |
| beds' `suppressClick` and `closest('button,a,input')` | G-5.6 and `shouldReceive` |
| beds' `v·0.12` and 0.998 projections | `project()` and `snapTarget()` |
| beds' long-press timers (`LONG_PRESS`, `longPress()`, the Island's `setTimeout`) | a LongPress |
| beds' press feedback with manual capture (`ios_pointer`) | the press phase (`onPress`, G-3.2) of a Tap |
| down/click pairing for a click outside (App Folder backdrop) | a Tap on the backdrop, with `shouldReceive` |
| the layout examples' hand-rolled reorder drag | a Pan |

**Other authorities.** G1 amends the following to this file's ownership (D-G10, D-G15, G-5.4) under the
zero-drift gate:
- layout `ARCHITECTURE.md` §5.10, "Surface" and "Responsibilities": its structural port, its keyboard hook, and
  "the component owns `touch-action`";
- `NATIVE_QUALITY.md`, on the release proxy;
- the layout README's seam text.

**The v1 revision (program P8, G-11.1).** Gesture 0.1.0 was never published, so the revisions below are not migrations: they are the first contract. Each is
a hard replacement with no alias, bridge or second path (program G1).

| Replaced | By |
|---|---|
| `Clock` (type), the `clock` option of Tap and LongPress | `Timers`, the option `timers` (G-1.2) |
| `GestureEvent.startTranslation`, `PinchEvent.startScale`, `RotationEvent.startRotation` | `travel`, `zoom`, `turn` (G-1.4) |
| beds' `translation − startTranslation` helpers; `scale / startScale` | `travel`; `zoom` |
| `onEnd` with geometry no `onChange` delivered (the P7 FJ-P7-001 trap) | the lift contract and terminal-geometry invariant (G-3.2) |
| `LongPress.duration`, `Tap.maxDuration`, `Tap.interval` in milliseconds; `ScrollModelOptions.bounceMs` | seconds; `bounceDuration` (G-1.5) |
| `createVelocityEstimator`, `VelocityEstimator`, `VELOCITY_*` exports | not public (G-1.4) |
| `react/src/gesture/diagnostics.ts` and its sink wiring | the package's development build (G-8.1) |
| `gesture/src/__tests__/pointer.ts`, `harness.ts` imported by path from `web` and `react` | `@freestylejs/ani-gesture/testing` (G-1.6) |
| `physics.decay` in core | `project` (G-6.3) |

The gate of §11 extends to this table, scoped to **removed public API**, not to words: `startTranslation`,
`startScale`, `startRotation` and `bounceMs` appearing in a source file fail it; `Clock`, `createVelocityEstimator`,
`VelocityEstimator` and the `VELOCITY_*` constants fail it only as **imports or re-exports from
`@freestylejs/ani-gesture`**. Core's own `Clock` type and this package's private velocity-estimator code and
constants (§6.1) stay legal. The public export snapshot (G-11.2) holds the absence from the entry itself.

### 11.2 Release requirements (G-11.2)
- **API freeze.** §1.4 is the surface. The committed snapshots of every entry (`.` and `./testing`: `surface/gesture.txt`,
  `surface/gesture-testing.txt`) and the release rule belong to core `ARCHITECTURE.md` C-10.1, applied here unchanged.
  `PointerTracker` is an opaque type with `for()` and `setDiagnostic()` only, and `Recognizer` is not subclassable.
  A handler treats an unknown `CancelReason` or `FailReason` like `'owner'`. **A default threshold value
  (a slop, a duration, a window) is a documented value, not API: retuning one is a minor release with a changelog
  row.** The manifest has explicit `exports` (`.`, `./testing`), no `"./*"`.
- **Version.** The first publication is **1.0.0** (strategy §3.2, §3.5), independent of every other Ani package: the
  gesture package imports none of them and is not in the lockstep group. The README lists the provisional rules and
  carries the evidence line (the 2026-11-19 owner iPad acceptance of the P7 beds, which exercised these
  recognizers). The §12 rows marked "named" stay open as stated evidence, not release blockers. Peer ranges
  `@freestylejs/ani-react` → gesture `^1.0.0` go in the changeset (D-G13).
- **Docs.** The README is rewritten for the final API and its quick start runs as a test; it carries no
  release-status prose (nothing that says what a "next release" will add). It has a defaults table
  with a provenance column (UIKit documentation, a recording file, or *no data*) and an evidence line that keeps
  apart the recordings the defaults were tuned on (iPadOS Safari touch and trackpad, with their build and rates),
  what verifies the current version (Chromium and WebKit desktop until the owner's device re-test), and what is
  unverified (the open §12 rows, Pencil, Android). Recipes: sheet
  plus list (G-7.5), pinch-zoom, long-press menu, click after drag. Every recipe shows the non-drag alternative
  (keyboard or buttons) and the `prefers-reduced-motion` behaviour. The README also has a "does not do" list.
- **Packaging.** The package joins the packed-artifact gate (ESM, CJS and SSR import of every export, `.` and
  `./testing`), with attw and publint. `sideEffects: false` is asserted by the Pan-only bundle check; the
  development build selected by the `development` condition prints nothing at import.
- **Size.** At the end of G1, three ratchet entries (program rule O4, with a changeset line): a Pan-only consumer,
  all recognizers, and `ScrollModel` alone. The Pan-only bundle is checked to exclude `ScrollModel`, Pinch,
  Rotation and LongPress. `ScrollModel` alone (`gesture-scroll`) measures 1736 B gz against a 1789 budget.
- **Hot path.** A `pointermove` performs no `getComputedStyle`, no layout read and no DOM write, and its
  allocation does not grow with history length: samples live in a fixed ring, and the only allocations are the
  handler's event with its `Point` values and the browser's coalesced array. A Tier-0 test counts reads and
  writes and asserts that the allocation per event is constant over 1, 100 and 10,000 events.
- **Support floor.** The evidence is iPadOS Safari 27. The `touch-action` tokens are limited to `none`,
  `manipulation`, `pan-x` and `pan-y`. `getCoalescedEvents` is feature-detected. A stylesheet that arrives after
  attach is not seen under the lease's inline write: the contract is attach after styles, or `touchAction: false`.

## 12. Open evidence (what can still change a rule)
At the first publication (1.0.0, G-11.2) these rows are **named open evidence, not release blockers**: each is listed
in the README as "not verified" and can change a default value in a minor release. A row marked "named" below was
marked "1.0" (a blocker) while the package was 0.x; "any Maps-bed claim" still blocks that claim.

| Recording or work needed | Can change | Blocks |
|---|---|---|
| A real 60 Hz and a real 30 Hz touch drag (Photos under Low Power) | G-6.1: the 32 ms window, the 100 ms fallback; G-2.4 coalescing at low rate | named |
| Maps, touch, as G-7.4 lists | G-5.7, G-7.5, the binding's feel | named, and any Maps-bed claim (recorded after G4 wires the binding into the bed; CP-G3 passed on browser evidence, D-G51) |
| Messages: press, hold and slide (drag after the hold) | G-2.3: target stability when the pressed bubble unmounts | named |
| Messages on unmasked text, a link and an image, with `'suppress'` and `'keep'` | G-4.3, G-5.8 | named |
| A Pencil session | pen slop (G-4.1), G-5.5 | – |
| Android (unavailable: a stated gap). Chromium touch evidence is CDP-synthetic only, so a Blink device trace is the first cross-engine recording to take | touch slop, `pointercancel` timing, `touch-action` boundaries and scroll chaining on Chromium Android | – |
| Rotation on any device | G-4.5 | – |
| A pinch whose second finger lands outside the element; a Pan plus Pinch bed | G-4.4, G-5.4: second-finger `touch-action`, page zoom | – |
| Browser cases for click retargeting under capture (Chromium, WebKit) | G-2.3, G-5.6 | – (the cases exist: GC1 to GC3, `tests/browser/cases/gesture.ts`) |
| A WebKit browser case: write and read back each `touch-action` token | G-5.4 table | – (the case exists: GL1, `tests/browser/cases/gesture.ts`) |
| Open scroll items: fractional `scrollTop` at DPR 2; main-thread writes against compositor smoothness (needs the O8 camera); sticky headers and scroll anchoring under the wrapper; status-bar scroll-to-top; URL-bar collapse; virtualized lists; Android scroll chaining; VoiceOver | G-7.5 | – |
| A WebKit trace of N recognizers attached to N elements in one commit (each `TouchActionLease.acquire` reads computed style, then writes `touch-action`, so a commit can force N − 1 style recalcs) | batching lease writes to one point per commit (G-5.4 unchanged); open since the 2026-12 optimization review, which could not run a browser | – |

## Appendix A. Velocity window derivation (G-6.1)
Method: the 40 touch presses with at least 4 moves in the nine recordings (the 39 single-finger drags plus one
pinch finger), each as a sample history with coalesced samples,
equal-time collapse and the final-up sample. Scripts: `load.py`, `velocity_rough.py`, `velocity_release.py`, `velocity_rule_check.py`,
copied to `packages/gesture/src/__tests__/fixtures/` with the manifest (G-9.1). The 24, 32 and 40 ms rows use
the 100 ms fallback; the 80 ms row is the comparison without it.
`velocity_rule_check.py` re-runs every row under the final G-6.1 fallback (the nearest sample at least 8 ms
older) and reproduces the table exactly.
- **Error:** the mean distance between the next sample and the position predicted from the estimate.
- **Release ratio:** on the releases whose last step is above 300 px/s, the median of
  |estimate| / |last-step speed|. The reference is local, so it favours short windows.
- **Roughness:** the median per-event |Δv| / |v| while the pointer moves faster than 300 px/s. It is the cost
  that next-sample error does not show.
- **60 Hz** is every second sample of the 120 Hz data. 30 and 20 Hz thin it further and drop the coalesced
  samples, so they are worst cases; real 30 Hz delivery carries 60 Hz coalesced samples.
- A window below 32 ms buys accuracy at 120 Hz with roughness (24 ms is 29 % rougher); 40 ms and above
  under-reads the release. The table in G-6.1 is the result.
