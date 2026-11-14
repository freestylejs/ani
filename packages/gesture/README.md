# @freestylejs/ani-gesture

Pointer-gesture ownership and the release-velocity contract for Ani. It owns the pointer
(capture, id, touch axis intent, cancel reasons) and measures the finger; it moves nothing.
Animation and geometry stay with Ani: feed the frames to a layout drive (`take`, `move`,
`release`) or to `follow()`.

Framework-free and dependency-free: it imports neither `@freestylejs/ani-core` nor
`@freestylejs/ani-layout`. React uses it through `@freestylejs/ani-react/gesture`.

```sh
npm install @freestylejs/ani-gesture
```

## Quick start

```ts
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { createPointerSession } from '@freestylejs/ani-gesture'

const card = document.querySelector<HTMLElement>('#card')!

const group = createLayoutGroup()
const remove = group.add(card, { layout: true }) // a drive takes registered participants only
let drive: ReturnType<typeof group.take> | null = null

const session = createPointerSession(card, {
    onStart() {
        drive = group.take(card)
    },
    onMove(frame) {
        // client px; convert here if an ancestor of the card is scaled (view-space CSS px)
        drive?.move({ x: frame.dx, y: frame.dy })
    },
    onEnd(frame) {
        void drive?.release(frame.velocity) // px/s, the value release() takes
        drive = null
    },
    onCancel() {
        void drive?.cancel()
        drive = null
    },
})

// teardown: the session first (a live gesture is cancelled with 'unmount'), then the participant
session.destroy()
remove()
```

Set `touch-action` on the element yourself (for example `touch-action: pan-y` for a horizontal
control): CSS stays the browser's scroll authority.

## API

### `createPointerSession(element, handlers)`

Binds a pointer gesture to `element`: its `pointerdown`, `pointermove`, `pointerup`,
`pointercancel`, `lostpointercapture` and `keydown` events, the window's `blur` and the document's
`visibilitychange`. Returns `{ active, update(handlers), cancel(reason?), destroy() }`.
`destroy()` removes every listener and cancels a live gesture with `'unmount'`; it is idempotent.

| Handler | |
|---|---|
| `onStart(frame)` | A primary-button press began a gesture (its pointer is captured). Return `false` to decline it. |
| `onMove(frame)` | The pointer moved (for a touch with `axis`, only once the intent is decided). |
| `onEnd(frame)` | The pointer was released. `frame.velocity` includes the release event. |
| `onCancel(frame, reason)` | The gesture ended without a release (reasons below). |
| `onKey?(event, frame)` | A `keydown` on the element, with the live frame or `null`: the keyboard path of the same control. |
| `disabled?` | While true no gesture starts, and a live one is cancelled with `'disabled'`. |
| `axis?` | `'x'` or `'y'`, touch only: the touch must move this way by `TOUCH_SLOP` (4 px) before the gesture claims it; moving across first cancels with `'axis'`. Below the slop a release is a tap. |

A frame is `{ element, pointerId, x, y, dx, dy, distance, velocity }`: client-pixel position,
displacement from the press, the largest displacement so far (an out-and-back drag is not a tap)
and the release velocity in px/s.

Cancel reasons: `'cancel'` (the browser cancelled the pointer, its coordinates became non-finite,
a handler threw, or you called `cancel()`), `'lost-capture'`, `'blur'` (window blur or hidden
page), `'disabled'`, `'unmount'` (the element left the document, or `destroy()`), `'axis'`.

Every terminal path ends a gesture exactly once, before your handler runs, so a handler that
re-enters (by releasing capture, or calling `cancel()`) cannot end it twice. A handler's error is
rethrown after the gesture is cancelled and its capture released; a failure in that cancellation
never replaces the original error.

### `createPointerGesture(handlers)`

The same gesture without the bindings, for adapters that already receive the events:
`down(event, element)`, `move(event)`, `up(event)`, `pointerCancel(event)`, `lostCapture(event)`,
`cancel(reason?)`, `update(handlers)`, `connect(window)` (returns the disconnect) and `active`.
`@freestylejs/ani-react/gesture` is built on it.

### The release-velocity contract

`createVelocityEstimator()` returns `{ add(sample), reset(), velocity(), last }`;
`recordSample(samples, sample)` and `sampleVelocity(samples)` are the same rules on a plain array.

- **Time domain.** Samples are the input events' own `timeStamp` (ms), never the time a listener
  ran or a frame time.
- **Window.** The velocity is the mean between the newest sample and the oldest sample at most
  `VELOCITY_WINDOW_MS` (80 ms) older and at least `VELOCITY_MIN_SPAN_MS` (8 ms) older. A shorter
  history reads `{ x: 0, y: 0 }`: no speed is invented from one timer bucket, and a finger that
  rests before lifting releases at rest.
- **Coalesced and final-up samples.** A gesture records each event's coalesced samples (of the same
  pointer, between the previous and the dispatched event) and the release event itself. Samples
  sharing a timestamp keep the latest position.
- **Clock discontinuity.** An event older than the previous one resets the speed, never the final
  position.
- **Memory.** At most `VELOCITY_MAX_SAMPLES` (32) samples are kept.
- **Output.** `{ x, y }` in px/s: the value a layout drive's `release(velocity)` and `follow()`'s
  `set(target, { velocity })` accept.

### Math

`finiteClamp(value, min, max)` clamps and throws `RangeError` on a non-finite value or an unordered
range. `rubberBand(distance, limit)` is `limit · d / (limit + |d|)`: odd, monotone, bounded by
`limit`, slope 1 at the edge; it throws `RangeError` on a non-finite distance or a non-positive
limit.
Both functions throw `RangeError` for any argument that is not a finite number, a wrong type (a string)
included: the package has no core dependency and deliberately keeps its own rule instead of core's
`TypeError` / `RangeError` split.

## Status

0.x: the API may change in a minor release. Gesture adapters for Vue, Solid and Svelte are not
provided yet; they can use `createPointerGesture` directly.
