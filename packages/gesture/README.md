# @freestylejs/ani-gesture

Touch, pen and mouse input for Ani, built for iOS-native feel (see "Evidence" under the defaults):
one pointer tracker per document, UIKit-equivalent recognizers (`Pan`, `Tap`, `LongPress`, `Pinch`, `Rotation`), one arena that decides who owns each
finger, `touch-action` ownership that never overrides your CSS, and the kinematics of a release
(velocity, projection, deceleration, snapping). It moves nothing: feed its numbers to a layout
drive (`take`, `move`, `release`) or to a core follower.

Framework-free and dependency-free: it imports neither `@freestylejs/ani-core` nor
`@freestylejs/ani-layout`. React uses it through `@freestylejs/ani-react/gesture` (`usePan`,
`useTap`, `useLongPress`, `usePinch`, `useRotation`); Vue, Svelte and Solid use it directly (see "Other
frameworks"). The authority for every rule below is [`ARCHITECTURE.md`](./ARCHITECTURE.md).

Units: option durations are **seconds** (like core and layout); timestamps (`event.time`,
`PointerSample.time`) are milliseconds, as the platform's; velocities are per second.

```sh
npm install @freestylejs/ani-gesture
```

## Quick start

```ts
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { Pan } from '@freestylejs/ani-gesture'

const card = document.querySelector<HTMLElement>('#card')!

const group = createLayoutGroup()
const remove = group.add(card, { layout: true }) // a drive takes registered participants only
let drive: ReturnType<typeof group.take> | null = null

const follow = (event: { translation: { x: number; y: number } }) => {
    // the card was taken at `onPress`, so it stays under the finger from the first pixel:
    // `translation` (press-relative, slop included), in client px; convert here if an
    // ancestor of the card is scaled
    drive?.move(event.translation)
}
const handBack = () => {
    void drive?.cancel()
    drive = null
}

const pan = new Pan({
    onPress() {
        drive = group.take(card) // at touch-down: a moving card is caught where it is
    },
    onBegin: follow,
    onChange: follow,
    onEnd(event) {
        void drive?.release(event.velocity) // px/s, the value release() takes
        drive = null
    },
    onCancel: handBack,
    onFail: handBack, // the press ended before a drag: hand back what onPress took
})
pan.attach(card)

// teardown: end a live gesture now, detach, then the participant
pan.cancel()
pan.attach(null)
remove()
```

The library writes `touch-action: none` on the card (a free Pan) because its computed value was
`auto`. A value you declared yourself is never written over.

For an object that is *not* taken at the press (a slider thumb, a swipe row, a sheet), use `travel`:
it is `{ x: 0, y: 0 }` at `onBegin` and the finger's displacement since the Pan began afterwards, so
the object never steps by the slop.

```ts
import { Pan } from '@freestylejs/ani-gesture'

let start = 0 // the thumb's position at onBegin
const slider = new Pan({
    axis: 'x',
    onBegin: () => (start = thumb.x),
    onChange: (event) => (thumb.x = start + event.travel.x),
    onEnd: (event) => settle(thumb.x, event.velocity.x), // px/s, the value a spring release takes
})
```

## Recognizers

Every recognizer has `state`, a bound `attach(element | null)` (a valid React callback ref),
`update(options)` and `cancel()`. Handlers run synchronously in the DOM event that caused them.
Each press gets `onPress` once, then exactly one of `onEnd`, `onCancel`, `onFail` or `onRecognize`.

| Handler | When |
|---|---|
| `onPress(event)` | At touch-down, before recognition: catch a moving element, highlight, swell. |
| `onBegin(event)` | A continuous recognizer was granted (the arena excluded its rivals). |
| `onChange(event)` | Every later event while it is live. A Pan and a held LongPress also deliver a lift that moved the pointer here, once, before `onEnd`; a lift at the delivered position dispatches none. |
| `onEnd(event)` | Lift. Its geometry (`point`, `press`, `translation`, `travel`, and `scale`, `zoom`, `rotation`, `turn`, `focal` where they exist) equals the last `onBegin` or `onChange` the handler received, for a Pan, a held LongPress, a Pinch and a Rotation. It differs in `time` (the lift's), the velocities (`velocity`; `scaleVelocity`, `rotationVelocity`) and `pointers` (1, the one pointer down at the end). A Pan or LongPress release velocity includes the up sample; a Pinch or Rotation ends when its first finger lifts, takes the time of that event but not its coordinates, and reads its velocities from the samples before the lift (0 once they are stale). A Pan whose first movement past the slop is the up sample gets `onBegin` then `onEnd`. |
| `onCancel(event, reason)` | Ended after `began`: `'browser'`, `'lost-capture'`, `'blur'`, `'unmount'`, `'input'`, `'handler'`, `'owner'`, `'arbitration'`. |
| `onFail(reason)` | Ended before `began`: `'lifted'`, `'axis'`, `'slop'`, `'timeout'`, `'pointers'`, `'arbitration'`, or the pointer and owner reasons. |
| `onRecognize(event)` | Tap only: the taps completed. |

`CancelReason` and `FailReason` members change only in a major release; a handler may still treat an unknown reason like `'owner'` defensively.

An event carries `point` (the centroid of the recognizer's pointers), `press`, `translation`
(`point − press`, the slop included), `travel` (`translation` since the recognizing event: zero at
`onPress` and `onBegin`, so the slop never moves content), `velocity` (px/s), `pointerType`,
`pointers`, `target` and `time` (ms). Because the lift is delivered through `onChange` first, state
you build in `onChange` is as fresh as the event of `onEnd`; still, decide a release from `onEnd`'s
event (its `travel` and `velocity`) rather than from state your own code cached.

Common options: `enabled`, `simultaneousWith`, `requireFailureOf`, `shouldReceive(target)`,
`touchAction: false` and `promote`. `promote` names a `will-change` value (for example
`'transform'`) that is set at the `pointerdown` starting a press, before `onPress`, and removed at
the press's end, cancel or failure, so what your handlers move has its compositor layer before the
first moving frame. It is off by default, shared by the recognizers pressing one element, never
written over an inline `will-change`, and removed only while it is still the value written. It
promotes the element the recognizer is attached to: a handle that drags another element promotes the
handle, so promote the moved element yourself. An animation you start at the end (a fling)
promotes itself if it needs to, for example a layout drive with layout's `promote`.

### Defaults and where they come from

| Option | Default | Provenance |
|---|---|---|
| `Pan.slop`, touch | 4 px | Measured: 39 drags on iPad Pro; the object jumps at most 3.6 px at `began`. |
| `Pan.slop`, mouse | 6 px | Provisional: one trackpad click moved 4.87 px; 52 of 54 moved at most 0.7 px. |
| `Pan.slop`, pen | 4 px | No data: inherits touch. |
| `Tap.slop` | 10 px | At least every Pan slop, so a small drag never fails both. |
| `Tap.maxDuration` / `interval` | 0.5 s / 0.3 s | UIKit-like; `maxDuration: Infinity` for a highlight that lasts until lift. |
| `LongPress.duration` / `allowableMovement` | 0.5 s / 10 px | UIKit's documented 0.5 s and 10 pt. |
| `LongPress.native` | `'suppress'` | Callout, selection and context menu belong to the long press (touch and pen). |
| `Pinch.slop` | 4 px of distance change | Provisional: two recorded pinches ramp ×1.18 per event at most. |
| `Rotation.slop` | 4 px of relative travel across the fingers' line (`distance · |rotation|`) | Provisional: no rotation recording; the tangential twin of the Pinch slop. |
| Velocity window | 32 ms, fallback 100 ms | Measured on 39 drags at 120 Hz and subsampled 60/30/20 Hz; provisional until a real 60 Hz touch drag. |

Evidence: the defaults were tuned on nine iPadOS Safari 27 recordings taken on an earlier build
(touch at 120 Hz; mouse and trackpad at 120 Hz and Low Power 30 Hz), which replay through the
current tracker as tests. The iOS interaction beds of this repository, built on these recognizers,
were accepted on an iPad Pro on 2026-11-19. This version is verified in desktop Chromium (CDP touch
and multi-touch) and WebKit (synthetic pointers). Not verified: a real 60 or 30 Hz touch drag, the Maps
sheet by touch, the Messages long press on unmasked content (`ARCHITECTURE.md` §12), Apple Pencil,
Android, Firefox, a recorded rotation. Default thresholds are documented values, not API: retuning one
is a minor release with a changelog row.

### `Pan(options)`

A continuous drag of one or more pointers. `axis: 'x' | 'y' | null`, `slop` (a number or
`{ touch, mouse, pen }`), `maxPointers` (an integer of at least 1; the default `Infinity` means no cap). `translation` is measured from the press: the slop decides
when a Pan begins, never where from; `travel` is the part since it began. Adding or lifting a finger
re-anchors, so the content never jumps. A press that first passes the slop with its up sample
dispatches `onBegin` and then `onEnd`. Needs `touch-action`: `pan-y` for `axis: 'x'`, `pan-x` for `axis: 'y'`, `none` otherwise.

### `Tap(options)`

`taps`, `slop`, `maxDuration` and `interval` (seconds; a finite value above 30 throws, since a
millisecond value is the likely mistake; `maxDuration: Infinity` means no limit), `timers`, `onRecognize`. The slop is measured on the
largest displacement of the press. A Tap never captures and never touches the native `click`:
keep `onClick` on a `<button>`; use a Tap where `click` cannot do the job (several taps, waiting
for failure, a surface that is not a control).

### `Pinch(options)` and `Rotation(options)`

Two fingers on the element. `PinchEvent` adds `scale` (the fingers' distance over their distance when the
second finger landed), `zoom` (`scale` since the pinch began: 1 at `onBegin`), `scaleVelocity` (1/s) and
`focal` (their centroid); `RotationEvent` adds `rotation` (radians, unwrapped across ±π, from the second
finger's landing), `turn` (`rotation` since it began: 0 at `onBegin`) and `rotationVelocity` (rad/s). At
`onPress` (one finger) `scale` and `zoom` are 1, `rotation` and `turn` 0. Scale an object by its start size
times `zoom`, so the pinch's slop never steps it. A pinch that begins with the fingers together (`scale` 0) has
no ratio: `zoom` is `1 + scale` there, so it is 1 at `onBegin` and always finite. A third finger does not
join. Before `began`, a lift leaves fewer than two fingers and fails with `'pointers'`; after it, ends. Both need
`touch-action: none`. Combine them, or a Pan with either, through `simultaneousWith`:

```ts
import { Pinch, Rotation } from '@freestylejs/ani-gesture'

const pinch = new Pinch({ onChange: (e) => zoomAbout(e.focal, baseScale * e.zoom) })
const rotate = new Rotation({ simultaneousWith: [pinch], onChange: (e) => turnTo(baseAngle + e.turn) })
```

### `LongPress(options)`

`duration` (seconds; a finite value above 30 throws), `allowableMovement`, `track`, `native`, `timers`. After the hold
it is continuous: `onChange` on every move (the lift's own move included), `onEnd` at lift. `track: true` declares a drag after the hold
(drag-to-select) and needs `touch-action: none`. With `native: 'suppress'` the library sets
`-webkit-touch-callout`, `-webkit-user-select` and `user-select` to `none` on the element while it
is attached (only where your CSS left them at their defaults) and cancels `contextmenu` and
`selectstart` during a touch or pen press. `user-select: text` counts as a default (WebKit reports its
initial value that way). Text in that element is then not selectable with a mouse either; use
`native: 'keep'` where it must stay selectable.

### Arbitration

Recognizers on the elements under a pointer take part in it, innermost first. The first one whose
criteria are met wins and the others sharing that pointer fail or cancel with `'arbitration'`,
unless they are related by `simultaneousWith`. `requireFailureOf: [other]` holds a recognizer until
`other` fails (a single tap waiting for a double); a cycle throws `RangeError` with
`code: 'ANI_GESTURE_RELATION_CYCLE'`.

### The click after a drag

When a Pan, or a LongPress after its hold, ends with `pointerup`, the next pointer `click` inside
its element is cancelled (UIKit's `cancelsTouchesInView`). Keyboard clicks are never touched, so
a draggable card can stay a `<button>`.

## Kinematics

- `recordSample(samples, sample)`, `sampleVelocity(samples)`: the velocity contract over a
  `PointerSample[]` you own (`time` in ms). The velocity is the mean between the newest sample and the oldest one 8 to
  32 ms older; with none in that range, the nearest sample at least 8 ms older is used when it is
  at most 100 ms older; otherwise 0. Equal timestamps keep the latest position; an older timestamp
  resets the speed but keeps the position.
- `project(v, rate)` is the rest offset of a release, `−v / (1000 · ln rate)`; `rate` is per ms
  (UIScrollView: 0.998 normal, 0.99 fast; `DECELERATION_NORMAL`). The rest `T` seconds ahead is `project(v, Math.exp(-1 / (1000 * T)))`. Core has no
  second projection.
- `decayPosition(x0, v0, rate, ms)` and `decayVelocity(v0, rate, ms)` are the closed forms.
- `snapTarget(position, velocity, points, rate?)` picks the point nearest to the projected rest.
- `rubberBand(distance, limit)` is `limit · d / (limit + |d|)`; UIScrollView's resistance is
  `0.55 · rubberBand(d, dimension / 0.55)`. `finiteClamp(value, min, max)` clamps.
- `new ScrollModel({ min, max, size, rate?, bounceDuration? })` is one scroll axis as pure numbers: no
  Pan, no timer, no DOM. `drag(delta, { overscroll? })` applies what fits inside the bounds and
  returns the rest (with `overscroll`, past a bound through the rubber band); `release(velocity,
  now)` decelerates on the closed form, and a bound reached on the way bounces back critically
  damped (`bounceDuration`, 0.4 s; this response and the 0.998 rate are provisional until the device calibration of
  ARCHITECTURE.md G-7.4); `step(now)` is the offset at `now` at any frame rate; `stop()` freezes it (a
  finger lands); `set(offset)` restores one; `setBounds(min, max, now, size?)` follows a content
  or viewport resize. `settled` is true at rest and while dragging. See the sheet-plus-list recipe.

Every function throws `RangeError` with `code: 'ANI_GESTURE_INVALID_OPTIONS'` for a non-finite
argument or one outside its domain; so do the recognizers' constructors and `update()`, and a
duration option above 30 (`ScrollModel`'s `bounceDuration` included) throws with "durations are in
seconds". `Infinity` is accepted by one duration option, `Tap.maxDuration` (no limit); it is not a general
error elsewhere: `Pan`'s `maxPointers: Infinity` is valid.

## Diagnostics

In development builds (the `development` export condition) the package prints its own warnings, once
per document, code and subject, as `[ANI_DEV_GESTURE_<WHAT>] message <docs url>`; the production build
prints nothing. This holds in every framework and in vanilla code, with no setup.
`PointerTracker.for(document).setDiagnostic(sink)` receives the same diagnostics as `(code, detail)`
and replaces the default print (`setDiagnostic(null)` restores it). Codes: `ANI_DEV_GESTURE_DUPLICATE_COPY`,
`ANI_DEV_GESTURE_CAPTURE_REFUSED`, `ANI_DEV_GESTURE_TOUCH_ACTION`, `ANI_DEV_GESTURE_BROWSER_CANCEL`,
`ANI_DEV_GESTURE_SLOP_ORDER`, `ANI_DEV_GESTURE_NATIVE_UI` (see the error reference).

## Reduced motion

The library does not read `prefers-reduced-motion` and runs no animation: while a finger is down it
only reports numbers, and following the finger is direct manipulation, not decoration. Whatever
runs after the gesture (a spring, a coast, a snap, a swell on press) is your choice, and for that
motion `prefers-reduced-motion: reduce` means *land at once*. Read the preference when the
gesture ends (it can change at any time), keep following the finger as usual, and replace the
coast with the landing:

```ts
import { Pan, snapTarget } from '@freestylejs/ani-gesture'

const home = 0 // the card's resting x
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const points = [0, 300, 600]

const pan = new Pan({
    axis: 'x',
    onChange: (event) => place(home + event.travel.x), // direct: unchanged
    onEnd(event) {
        const here = home + event.travel.x
        if (reduced()) place(snapTarget(here, 0, points)) // no coast: the nearest point, at once
        else coastTo(snapTarget(here, event.velocity.x, points), event.velocity.x)
    },
})
```

Ani's own release paths already apply the clock's reduced-motion policy (`'jump'` by default): a
layout drive's `release(velocity)` and a core `follow().set(target, { velocity })` land at once, so
hand them the velocity as usual.

## Recipes

Each recipe names its non-drag alternative (a gesture is never the only way in) and what it does
under `prefers-reduced-motion: reduce`.

- **Draggable card** (the quick start).
  Non-drag alternative: a keyboard path in the card's own `onKeyDown` (arrow keys move it, Enter
  toggles); keyboard is not a pointer gesture.
  Reduced motion: the card still follows the finger. `drive.release()` goes through the layout
  group's policy, so with the default `'jump'` it lands at its slot at once and the velocity is
  unused. Release-time animation of your own follows the pattern above.
- **Long-press menu**: `new LongPress({ track: true, onBegin: open, onChange: (e) =>
  highlight(document.elementFromPoint(e.point.x, e.point.y)), onEnd: choose })`. Under capture the
  finger's element is found by hit-testing `point`.
  Non-drag alternative: a menu button that opens the same menu, with the keyboard to choose.
  Reduced motion: highlighting follows the finger directly; skip the swell in `onPress` and open
  the menu without its scale or fade (`if (!reduced()) swell(card)`).
- **Pinch-zoom and rotate**: `const pinch = new Pinch({ onChange: (e) => zoomAbout(e.focal,
  baseScale * e.zoom) })`, `const rotate = new Rotation({ simultaneousWith: [pinch], onChange: (e) =>
  turnTo(baseAngle + e.turn) })`, both attached to the element (see `Pinch` and `Rotation`).
  Non-drag alternative: zoom in, zoom out and rotate buttons, or `+`, `-` and `r` keys, calling
  the same `zoomAbout` and `turn`.
  Reduced motion: the fingers drive the values directly. The settle after the lift (back inside
  the zoom limits, or to the nearest quarter turn) lands at once: `if (reduced()) setScale(
  finiteClamp(scale, min, max)) else springTo(finiteClamp(scale, min, max))`.
- **Single tap waiting for a double tap**: `const double = new Tap({ taps: 2 })`,
  `const single = new Tap({ requireFailureOf: [double] })`, both attached to the element.
  Non-drag alternative: separate controls (a button for each action).
  Reduced motion: no motion of its own; the action each tap runs follows the policy of whatever
  animates it (the press highlight from `onPress`, if any, is skipped as above).
- **A press that must not move focus or reach what lies beneath**: WebKit delivers compatibility mouse
  events after a touch even when `pointerdown` was cancelled. On a non-interactive surface (a dialog's
  own backdrop, an overlay a tap removes) cancel both in the surface's handlers:
  `onPointerDown={(e) => { if (e.target === e.currentTarget) e.preventDefault() }}` and
  `onTouchEnd={(e) => { if (e.target === e.currentTarget) e.preventDefault() }}`. The library offers no
  option for this (ARCHITECTURE.md G-5.6).
  Non-drag alternative: the keyboard path of whatever the press dismisses (Escape, a close button).
  Reduced motion: none to apply.
- **Click after a drag**: a draggable `<button>` or link keeps its `click`; the click right after a
  drag is cancelled for you (see above).
  Non-drag alternative: the keyboard and assistive technology activate the control with its
  ordinary `click`, which is never touched.
  Reduced motion: none to apply; the cancelled click runs no motion.
- **Sheet plus list (G-7.5)**: the list stays a real `overflow: auto` element whose `touch-action:
  none` is author CSS on the scroller itself, and one `new Pan()` without an axis sits on the sheet
  (never a Pan with an `axis` on the scroller). Each `onChange` increment goes to two `ScrollModel`s
  in the G-7.2 order (finger up: the sheet to its top, then the list; finger down: the list to 0,
  then the sheet), the last one with `drag(rest, { overscroll: true })`. After the lift the model
  that took the last part gets `release(velocity, time)`, the other `stop()`, and a frame loop
  steps it and writes `scrollTop` at most once per frame, clamped to `[0, scrollHeight −
  clientHeight]`; the overscroll is a transform on the list's one content wrapper. A `scroll` more
  than 1 px from the last write, a `wheel`, or an arrow, Page, Home, End or Space `keydown` on the
  list stops the motion (`set(scrollTop)`, or `stop()` for wheel and keys), so native scrolling always wins. The
  package exports no scroller helper; the reference binding is
  `packages/web/src/components/ios/scroll_binding`.
  A sheet with detents never rests between them (G-7.2, D-G50): at the lift it springs to
  `snapTarget(offset, v, detents)` with its own velocity (0 when the list took the last part),
  and a press that ends without a drag lets it continue to the detent it was heading to.
  Non-drag alternative: the list scrolls natively by keyboard (arrows, Page, Home, End and Space
  when focused), wheel, scrollbar and assistive technology, none of which the binding intercepts;
  the sheet's grabber is a button that moves the sheet between its positions.
  Reduced motion: the finger still drives the sheet and the list directly; on the lift skip the
  momentum (`release(0, time)`) and land a rubber band on its bound at once, as the reference
  binding does when `matchMedia('(prefers-reduced-motion: reduce)')` matches.

## Testing

`@freestylejs/ani-gesture/testing` drives recognizers in jsdom without a private harness:
`pointerEvent(type, x, y, time, options?)` builds a `PointerEvent` with a position and a `timeStamp`
(jsdom has neither), `new Finger({ kind?, id?, clock? })` scripts `down`, `move`, `up`, `cancel` and
`lostCapture` on an element (the timestamp is the positional `time` argument of `down`, `move`, `up` and
`cancel`, else the injected `clock`'s `now()`; neither is a `TypeError`; `lostCapture` is the one synthetic
event, with a `timeStamp` of 0), and `stubPointerCapture()` installs a pointer-capture stub and returns its restore
function. Pass `ManualClock.timers` from `@freestylejs/ani-core/testing` as `timers` to run a Tap or a
LongPress on manual time.

```ts
import { createManualClock } from '@freestylejs/ani-core/testing'
import { LongPress } from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'

const manual = createManualClock()
const restore = stubPointerCapture()
const finger = new Finger({ kind: 'touch', clock: { now: () => manual.now } })
const longPress = new LongPress({ duration: 0.5, timers: manual.timers, onBegin: openMenu })
longPress.attach(card)
finger.down(card, 10, 10)
manual.advance(500) // the hold fires: 0.5 s on the manual clock, no fake global timers
restore()
```

## Other frameworks

There is no Vue, Svelte or Solid gesture adapter; none is needed. `attach` takes an element or `null`
and detaches on a microtask, so a re-attach to the same element keeps a live gesture:

- Vue: `<div :ref="(el) => pan.attach(el as Element | null)" />`.
- Svelte: `use:attach` with `const attach = (node: Element) => { pan.attach(node); return { destroy: () => pan.attach(null) } }`.
- Solid: `<div ref={(el) => { pan.attach(el); onCleanup(() => pan.attach(null)) }} />`.

## Does not do

No keyboard handling, no hover gestures, no swipe recognizer (a Pan with `project()` decides a
swipe), no animation and no DOM writes beyond `touch-action`, the long-press native-UI properties
and pointer capture.

## Evidence and open items

What verifies this version, and what is not verified, is stated under "Evidence" above
(`ARCHITECTURE.md` §12 lists the open recordings). A default threshold is a documented value, not
API: retuning one is a minor release with a changelog row.
