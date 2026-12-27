# @freestylejs/ani-layout

Layout animation, presence and View Transition helpers for Ani.

Mark elements, change the DOM, and every marked element whose box changed animates from where
it was drawn to where layout put it. The default `'raf'` engine runs on Ani's clock and writes
only `translate` and `scale` (plus `opacity` for a shared-element crossfade and
`border-radius` when radius correction is on). It reads the DOM once before a change and
once after it; animation frames do no reads outside a drive hold.
Anything it cannot animate exactly jumps to its final layout; the reason is reported where the
contract names one (culled and reduced jumps are silent by design).
A kill switch and a versioned diagnostics stream let an app turn layout motion off remotely and
observe every degradation in production.

```sh
pnpm add @freestylejs/ani-core @freestylejs/ani-layout
```

`@freestylejs/ani-core` is a peer dependency: install it beside layout so one copy of its clock and
warning channel serves the page.

Entries: `@freestylejs/ani-layout` is the product API. `@freestylejs/ani-layout/adapter` holds the
helpers a framework adapter needs (motion merge and validation, presence reconciliation); it is not
application API and is stable only within one release of the version group.

Layout has adapters for React and for Solid 2 (`@freestylejs/ani-solid/layout`). In Vue and Svelte use
the vanilla API (`createLayoutGroup` from the component's lifecycle hook); a recipe and a smoke test
per framework are part of the documentation.

For React, use `@freestylejs/ani-react/layout` (`useLayout`, `LayoutGroup`, `useLayoutGroup`,
`useLayoutTrigger`, `AnimatePresence`, `usePresence`, `usePresenceControl`, `useLayoutDrive`). See the
[Layout guide](https://freestyle-ani.vercel.app/en/docs/guides/layout).

Versions: `@freestylejs/ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and `ani-solid`
are released together under one version number, so any one of them works with the others of the same
release. `@freestylejs/ani-gesture` imports none of them and is versioned alone.

## Quick start

```ts
import { createLayoutGroup } from '@freestylejs/ani-layout'

const list = document.querySelector<HTMLUListElement>('#list')!
const group = createLayoutGroup({ motion: { duration: 0.3 } })

for (const item of list.querySelectorAll<HTMLLIElement>('li')) {
    group.add(item, { layout: 'position' })
}

// capture → mutate → flush
const report = await group.update(() => {
    list.prepend(list.lastElementChild!)
})
console.log(report.status) // 'ended' once every item has settled
```

`update(mutate)` runs `capture()`, then `mutate()`, then `flush()`. Call them yourself when the
change happens somewhere else:

```ts
import { createLayoutGroup } from '@freestylejs/ani-layout'

const list = document.querySelector<HTMLUListElement>('#list')!
const group = createLayoutGroup({ motion: { duration: 0.3 } })

group.capture() // read the boxes before the change
list.prepend(list.lastElementChild!) // any synchronous DOM change
const run = await group.flush() // read the boxes after it and start the run
```

- `add(element, options?)` registers a participant and returns an idempotent remove function
  that restores its inline styles. `set(element, options)` replaces its options.
- An element added after the capture has no previous box: it appears in place, unless it takes
  over a `layoutId`. A framework adapter can call the typed `captureAdded(element)` after its
  mount refs attach. It snapshots a new eligible participant once into the same task's live
  capture; it never creates, refreshes or un-ages a capture. Ordinary vanilla mutations still
  use `capture()`/`flush()` or `update()`.
- `finish()` jumps every running animation to its end. `dispose()` cancels everything and
  restores every inline style the group wrote.
- `capture()` is valid until the next frame: take it in the same task as the change. A capture
  in a later task reads again.
- `stats` counts `captures`; the layout reads `rects`, `offsets` (layout-size pairs), computed
  `styles` and `layoutOffsets` (held rebase/support), with `reads` their sum; the scroll-anchoring
  `probes`; the `parents` (`offsetParent` reads of the viewport-fixed test); running `tracks`; live
  `holds`; and `lastMovers`, the visible movers the last flush planned (its headroom against
  `maxNodes`). `stats` counts production reads only: the development checks read outside it.
- `disposed` is `true` once `dispose()` ran.

## Options

`LayoutOptions`, per participant:

| Option | Default | Meaning |
| :--- | :--- | :--- |
| `layout` | `true` | `true` animates position and size. `'position'` keeps the size at its final value (counter-scaled under a scaling parent). `'size'` keeps the position at its final value. |
| `layoutId` | — | Shared identity in the group. A new element with the id starts from the box of the one that left. |
| `layoutAnchor` | — | `{ x, y }`, each from 0 to 1. Keeps this point of the box on the same point of the parent participant. |
| `layoutCrossfade` | `true` | Crossfade with an exiting element of the same `layoutId`. |
| `layoutDependency` | — | When given and `Object.is`-equal to its value at the previous flush, the element jumps instead of animating (not reported). |
| `layoutKey` | — | Semantic identity. A change resets the participant to a fresh baseline instead of interpolating from its old box. |
| `radius` | `true` with a `layoutId`, else `false` | Keep the corners' on-screen radius while the box is scaled. Between two elements with one `layoutId`, the corners blend from one radius to the other unless either sets `radius: false`. |
| `promote` | `false` | Hint the compositor (`will-change: translate, scale`) while layout moves the element, from its first moving frame until it rests, so the layer exists before the motion and is given back after it. An inline `will-change` the element already has is left alone; the `'waapi'` engine ignores it (the browser promotes its animations). |
| `motion` | — | `{ duration, delay, timing }`, merged by kind over the group's `motion` (see below). |

`LayoutMotion`: `duration` in seconds (default `0.35` for a timing curve, `0.55` for the spring);
`delay` in seconds (default `0`, applies to an element at rest when the change happens); `timing`
(default `timing.easeOut()`), or `{ type: 'spring', duration?, bounce? }` for the physical spring
(`bounce` strictly inside (−1, 1), default `0`, critically damped). The timing must be stateless and start with
a finite slope: `timing.spring` (stateful; use `type: 'spring'`) and a bezier with `x1 = 0` and `y1 ≠ 0` throw.

Layers merge by kind, outermost first: a layer that names `type: 'spring'`, `timing` or
`type: 'timing'` selects the kind; a kind switch keeps only `delay`; `duration`, `timing` and
`bounce` override within the chosen kind.

`LayoutGroupOptions`, for `createLayoutGroup(options?)`:

| Option | Default | Meaning |
| :--- | :--- | :--- |
| `clock` | `defaultClock` | Drives the default `'raf'` engine and supplies the reduced-motion preference read by both engines at every flush. |
| `motion` | — | Defaults for every participant's `motion`. |
| `reducedMotion` | `'jump'` | `'jump'`, `'ignore'` or `{ maxDuration }` in seconds. |
| `threshold` | `1` | Pixels a box must move to animate. |
| `maxNodes` | `300` | Visible moving elements per flush, a budget rather than a measured limit. Above it, the whole change jumps (`'capped'`); nothing animates partially. At 80 % of it, development builds warn (`ANI_DEV_LAYOUT_MOVER_HEADROOM`). |
| `maxParticipants` | `2000` | Connected participants. Above it, `capture()` and `flush()` read nothing and the whole change jumps (`'capped'`). |
| `retain` | `1` | Seconds a removed `layoutId` element's box stays available for a handoff. |
| `onSnap` | — | `(element, reason) => void`, called for every element that jumped. Each call is isolated: a throwing callback never changes the engine's state. |
| `engine` | `'raf'` | `'waapi'` runs flat position moves as compositor animations, smooth while the main thread is blocked. Requirements below. |

Invalid options throw a `TypeError` or `RangeError` with the code `ANI_INVALID_OPTIONS`, from
`createLayoutGroup`, `add`, `set` or `take`, never inside a frame. What a type already rules out
(an unknown option, a string for a number) is not checked again. The same code is thrown for
invalid `viewTransition` / `retimeViewTransition` motion and, from `@freestylejs/ani-react/layout`,
a `useLayoutDrive().take` that no scope can serve.

### `engine: 'waapi'`

Each move becomes one `Element.animate()` on `translate`. It never falls back silently:

| Requirement | If it is not met |
| :--- | :--- |
| Every participant sets `layout: 'position'` | `add` / `set` throws `ANI_INVALID_OPTIONS` |
| No `layoutAnchor`, `layoutId` or `radius: true` | `add` / `set` throws `ANI_INVALID_OPTIONS` |
| No participant inside another | `add` / `set` throws; a nesting that appears later in the DOM snaps as `'unsupported'` |
| CSS `linear()` easing is supported | The element snaps as `'unsupported'` |

A timing curve runs for its `duration`; a physical spring (`{ type: 'spring', duration, bounce }`)
runs from rest for its physical settle time, its position on the spring at each instant.

Differences from `'raf'`: a retarget starts from the drawn box at rest (no velocity); the
animations run on the document timeline, so the Ani clock's time scale does not apply (reduced
motion is still read from it at each flush); a retarget during main-thread jank reads the drawn
box from `currentTime` and can step back by the frames the main thread missed; no inline style
is written.

## Direct manipulation

A participant can be taken as the user's finger:

```ts
import { createLayoutGroup } from '@freestylejs/ani-layout'

const group = createLayoutGroup({ motion: { duration: 0.3 } })
const item = document.querySelector<HTMLLIElement>('#card')!
group.add(item, { layout: true })

const drive = group.take(item) // held
drive.move({ x: 12, y: -4 }) // view-space CSS px, from the take point
const result = await drive.release({ x: 0, y: 900 }) // incoming origin velocity, px/s (default 0)
// result: 'ended' | 'interrupted' | 'invalidated' | 'disposed'
// drive.cancel() hands back with zero velocity and returns the same kind of promise
```

When the end of the gesture changes the layout (a detent, a reorder, a dismissal), commit that
change first and release second, in the same task:

```ts
import { createLayoutGroup } from '@freestylejs/ani-layout'

const group = createLayoutGroup({ motion: { duration: 0.3 } })
const sheet = document.querySelector<HTMLElement>('#sheet')!
const item = document.querySelector<HTMLLIElement>('#card')!
group.add(item, { layout: true })
const velocity = { x: 0, y: 900 } // from the gesture

const drive = group.take(item)
void group.update(() => sheet.classList.add('expanded')) // moves A; do not await it here
void drive.release(velocity) // lands at the new A with the finger's velocity
```

A release while the group's capture is open and not yet flushed starts toward the old layout and
is retargeted by the flush; development builds warn `ANI_DEV_DRIVE_RELEASE_ORDER`.

`take` returns a `LayoutDriveHandle`:

```ts
type LayoutDriveState = 'held' | 'released' | 'cancelled' | 'invalidated'

interface LayoutDriveVector {
    readonly x: number
    readonly y: number
}

interface LayoutDriveHandle {
    readonly state: LayoutDriveState
    readonly velocity: LayoutDriveVector // drawn origin velocity at take, px/s
    move(offset: LayoutDriveVector): void // drawn origin = take point + offset
    release(velocity?: LayoutDriveVector): Promise<LayoutDriveResult>
    cancel(): Promise<LayoutDriveResult>
}

type LayoutDriveResult = 'ended' | 'interrupted' | 'invalidated' | 'disposed'
```

`release()` and `cancel()` resolve once, never reject, and return the same promise when called
again (or on a handle that is already terminal):

| Result | When |
| :--- | :--- |
| `'ended'` | The landing settled at the layout, or landed at once (reduced motion `'jump'`, a reduced no-fit, a zero-duration jump). |
| `'interrupted'` | A later flush retargeted the landing, or a new `take()` caught it. |
| `'invalidated'` | The hold ended without landing (unsupported geometry, the kill switch, removal, `finish()`, a handoff that made it a follower, a cap or an abort); the element is at its layout. A handle returned already `'invalidated'` resolves this at once. |
| `'disposed'` | The group was disposed. |

The drive is translate-only: it poses the element's origin, never its scale. A size the gesture
changes is real CSS size, which the hold reads every frame.

- `take` throws `ANI_INVALID_OPTIONS` before changing any state unless the element is registered in
  this group, connected, in the same document, on the `'raf'` engine, not held, has no held ancestor
  or descendant, and has supported geometry. One element belongs to at most one live group. Take
  under the runtime kill switch returns a handle already `'invalidated'` and emits
  `runtime-disabled`, even on a `'waapi'` group (the kill switch wins). An exiting crossfade
  follower is rejected with `ANI_INVALID_OPTIONS`, a `drive-rejected` diagnostic and the
  development warning `ANI_DEV_DRIVE_FOLLOWER_TAKE`: it is inert and is not a drive hold. A `take`
  during a released/cancelled landing settles the old landing at its current drawn box, invalidates
  the old handle (its promise resolves `'interrupted'`) and starts a new hold from that box.
- The drawn origin stays at the take point plus the offset every frame, under a scroll, a live
  ancestor scale, sticky positioning (the element or an ancestor) and re-layout. A frame adds one
  rect read per held element, in the clock's read phase before any write. When that rect moved,
  the hold also reads the element's integer `offsetLeft`/`offsetTop` (`stats.layoutOffsets`) to
  tell a re-layout from camera motion; a re-layout additionally verifies the held element's support
  and the animated-owned probe (a running CSS animation or transition on `translate`/`scale`
  invalidates). `stats.rects` counts the rect reads; `stats.holds` counts every live hold (`held`,
  `released` and `cancelled` until the hold finishes or is invalidated).
- The held node's size keeps its track under one hold-specific tolerance (0.5 px): a supported
  re-layout that changes the integer layout offsets is taken into the hold, a sub-threshold size
  difference is snapped, and release can always reach its finish rather than leaving the clock
  running. Because the re-layout test uses integer offsets, a fractional re-layout leaves the drawn
  origin within 1 CSS px of the take point plus offset (a one-off, non-accumulating bound,
  ARCHITECTURE §5.10). Descendants ride one inherited
  displacement `h(t)` with their own residuals, so their geometry relative to the held element does
  not depend on how fast the shared displacement decays. The release velocity enters exactly once,
  through the held node's origin track.
- `release` and `cancel` are terminal and idempotent. A `move` after a terminal state is a no-op
  (one `ANI_DEV_DRIVE_TERMINAL_MOVE` development warning per handle). Non-finite offsets and velocities throw synchronously.
  A released/cancelled landing is still a live hold: the kill switch, abort, cap, removal, support
  failure and dispose invalidate it (`invalidated` before the hold clears); only normal landing
  completion keeps the terminal `released`/`cancelled` state.
- A release under reduced motion obeys the policy at that moment: `'jump'` lands at A with no
  motion, `{ maxDuration }` clamps, `'ignore'` plays in full. A release that finds no fitting
  reduced-motion path becomes `released` and lands at A (a reduced jump), never `invalidated`; a
  refused spring emits `spring-timeout` and snaps. A policy change while held never interrupts the
  hold; a change while landing applies at the next flush.
- Removal, `ownerDocument` change, `layoutKey` change, `dispose()`, `finish()`, the kill switch, a
  failed held read or a `'failed'` abort invalidate the handle; the element follows that event's
  rule and the held read stops. A running CSS animation or transition on `translate`/`scale` on the
  held element, a participant ancestor, or any element in the held subtree invalidates with
  `unsupported-geometry`. A box-preserving 180° rotation/zoom that the support check cannot
  classify is a documented residual risk: the check may invalidate the hold rather than accept it.
  The authored inline style is restored byte for byte. A held node and its riding descendants are
  visible movers: a flush that would exceed `maxNodes` invalidates the holds, snaps the scope and
  reports `'capped'`; `onSnap` lists each held node and rider with reason `'capped'`.
- Under `'jump'`, a flush while held or landing settles every descendant residual at its own A (the
  descendant still rides `h` while held). A release that finds no fitting reduced-motion path emits
  the typed `reduced-no-fit` diagnostic and lands at A with the handle `released`.
- A `take` before an unflushed layout uses its own rect/computed reads for the new held geometry,
  not the stale last-flush geometry; if the current geometry cannot be supported it throws.
- A trackless participant child that is counter-projected to its own A under an animating
  participant ancestor still reports the ancestor's drawn origin velocity at `take`, so a
  caught card does not lose the ancestor's motion. The ancestor/descendant hold exclusion is
  scope-local. A participant registered in another group is outside this group's hold graph; a
  cross-scope nested hold is not prevented, and a driven cross-scope child does not ride the other
  group's `h` (a documented one-owner limitation).
- The gesture package `@freestylejs/ani-gesture` (recognizers `Pan`, `Tap`, `LongPress`; the React
  hooks are `@freestylejs/ani-react/gesture`), or your own pointer code, owns pointer capture,
  recognition and slop, arbitration, `touch-action` (written only where you left it `auto`),
  velocity estimation and the cancel reasons. Your component owns key bindings and announcements,
  the conversion to view-space CSS px, and maps the recognizer's handlers to `take` (`onPress`),
  `move` (the translation), `release` (`onEnd`'s velocity) and `cancel()` (`onCancel`, `onFail`). Layout owns every style it writes. The drive is not available on the `'waapi'`
  engine except for the kill-switch invalidated handle.

In React, `useLayoutDrive()` returns a dispatcher for the same port; its `take(element)` routes to
the live `LayoutGroup` (or the implicit root) that owns the registered element, and throws
`ANI_INVALID_OPTIONS` when no scope owns it. A StrictMode same-task ref detach/re-attach preserves a
live hold. A cancelled or failed gesture maps to `cancel()` (the recognizer's `onCancel` and
`onFail`), so it never becomes an accidental release; a box-preserving 180° rotation/zoom is the
same documented support residual risk as above. `dispose()`, abort and the kill switch remove the
scope's scroll listeners and clock subscription; `setMode('animate')` re-arms the scroll listeners
so a later handoff still sees an active scroll. The gesture owns pointer capture and listener
teardown for the pointer stream itself.

## Report

`flush()` and `update()` return a promise that never rejects. It resolves once per run with
`{ status, snapped }`:

| `status` | When |
| :--- | :--- |
| `'failed'` | An internal exception aborted a flush or frame. Every owned style and the crossfade follower's `inert` are restored byte-identically and every affected element is listed as `'failed'`; nothing is left running. |
| `'disposed'` | The group was disposed, or every element of the run was removed. |
| `'disabled'` | The layout runtime's kill switch was on: every mover jumped. |
| `'capped'` | More than `maxNodes` visible elements moved, or more than `maxParticipants` are connected: everything jumped. |
| `'interrupted'` | A later flush retargeted one of its elements. Its other elements keep running. |
| `'ended'` | Every element of the run settled, or `finish()` was called. |
| `'reduced'` | Reduced motion with the `'jump'` policy: everything jumped. |
| `'stale'` | The flush had no valid capture (none was taken, or it aged past a frame) and nothing animated. |
| `'no-change'` | Nothing moved. |

Statuses resolve in that precedence order (§9.3): `failed`, `disposed`, `disabled`, `capped`,
`interrupted`, `ended`, `reduced`, `stale`, `no-change`. `reduced`, `stale` and `no-change` apply
only when no track ran.

`'stale'` has exactly one meaning: no valid measurement of what was presented (no capture, or a
capture that aged past a frame). A flush with a valid capture never reports it, whatever scrolled
between the two reads. A scroll is measured, not a snap reason; `'stale'` is not the old
inner-scroll degradation.

`snapped` lists `{ element, reason }` for every element that jumped:

| Reason | Cause |
| :--- | :--- |
| `'culled'` | Both boxes are outside the viewport (plus 10 %). Silent. |
| `'capped'` | The change moved more than `maxNodes` visible elements, or more than `maxParticipants` are connected. |
| `'unsupported'` | `rotate`, skew, a non-translation transform on a non-participant ancestor, a CSS transition or animation on `translate`, `scale` or `all`, zero size, `display: contents` or `inline`, a size change beyond 50×, or a spring settling after 10 s. |
| `'stale'` | No valid measurement of what was presented: no capture, or an aged one. The element may have jumped by `threshold` or more; running animations keep going. |
| `'reduced'` | Reduced motion with the `'jump'` policy. Silent. |
| `'disabled'` | The runtime's kill switch was on. |
| `'failed'` | The transaction aborted on an internal exception; every owned style is restored. |

`'unsupported'`, `'capped'` and `'stale'` also print one coded development warning per element
(or per group for a group-wide condition). `'culled'`, `'reduced'`, `'disabled'` and `'failed'`
print nothing, except that a reduced-motion release or residual that no path can fit warns once
(`ANI_DEV_LAYOUT_REDUCED_NO_FIT`).

## Limits

- The default `'raf'` engine runs on the main thread on Ani's clock, so it does not advance on
  screen while the main thread is blocked. The optional `'waapi'` engine is the gated
  compositor-smooth exception.
- Layout never animates 3D transforms, rotation, skew, SVG or inline elements, scroll-linked
  layout without a scroll driver, shadow correction or curved paths.
- Capture reads the DOM during render. These are reads only, but a style change since the last
  layout can force one.
- Text inside a scaled element is re-rasterized and can look soft until the run ends. Use
  `layout: 'position'` on text.
- An authored `translate` or `scale` change during a run applies at settle, as one jump from the
  frozen composition to the author's value.
- A presence `transform` that animates during a layout run moves the element and its participants
  on top of their layout motion.
- A size channel whose carried velocity would take it below one pixel loses that part of the
  velocity; the channel still reaches its target.
- Nested layout motion is not compositor-smooth while the main thread is blocked. Under the WAAPI
  engine a jank retarget can step back by the frames the main thread missed.
- Scroll anchoring during a run is compensated only through non-driven content; with only driven
  nodes visible in a scroller the shift is presented uncompensated. A driven node is never the
  anchor.
- Scrollers inside an unknown closed shadow root hide their scroll events; registering any element
  inside that root makes it known.
- A non-participant ancestor moved into a viewport-fixed sheet while the document scrolls carries
  its participants without the viewport-fixed test; register the moved container as a participant
  to cover it.

## Layout and your own engine

An engine is any code that writes styles of an element every frame (a follower, a renderer of your
own). It shares a participant with layout through this split:

| Owner | Properties |
|---|---|
| Layout | `translate`, `scale`, `border-radius` while `radius` is on, `overflow-anchor` (S2 fallback), `will-change` while `promote` owns it, `inert` on an exiting crossfade follower, `opacity` of a crossfade pair or of an element under presence |
| Your engine | `transform`, `opacity` of any other element, `filter`, `clip-path`, custom properties, anything layout does not list |

The two compose multiplicatively: CSS applies `translate`, `rotate`, `scale`, then `transform`, so
your axis-aligned `transform` (translation and scale) sits inside layout's pose and is never
converted by layout. A rotation, skew or 3D transform snaps the subtree `'unsupported'`, and a
non-participant ancestor may only translate. There is no call that hands an element between layout
and an engine: input crosses through `take`, `move`, `release` and `cancel`. The `opacity` row is a
reservation: layout writes it only for a crossfade pair and presence writes a presence element's,
and your engine writes neither. In development, a foreign write on a participant with a live track
warns `ANI_DEV_LAYOUT_OWNED_WRITE` once per participant, in the forms that have no author path: a
change at layout's own `!important` priority, a change of the `opacity` presence animates, and a
change of a held follower's `inert`. A plain inline replacement of `translate`, `scale` or the
corner radius (a re-render of a `style` prop) is the author's value, layout takes it in at the next
flush, and it is not reported. The check reports what it measures: a foreign write that Ani's own
write overwrote in the same batch leaves nothing to report, an engine that writes a reserved
declaration plainly every frame is measured as that author replacement, and a batch where presence
and foreign code both write `opacity` supports no warning. The contract is `ARCHITECTURE.md` §6.1
and §7.6.

## Accessibility

- Layout never changes DOM order, never moves focus, and never owns `tabindex`, roles or ARIA. A
  keyed reorder and a re-render while an element moves keep the same element and `document.activeElement`.
- An exiting crossfade follower is `inert` from the first frame, so the pair does not expose a
  duplicate interactive or accessible target while it crossfades. If focus is inside a live
  follower (for example after its `inert` was removed), the pair is ended at once: both opacities
  return, the presence hold releases, the follower exits under presence alone, and
  `focus-in-follower` is emitted; a held follower is settled the same way. The authored `inert`
  value (present or absent, and its value) is restored byte for byte on reversal, unmount, abort
  and dispose.
- If focus is inside the exiting follower (in the flat tree, through open and closed shadow
  roots), the pair does not crossfade: the lead appears at its final layout, the follower exits
  under presence alone, and the `focus-in-follower` diagnostic is emitted with action `'none'`.
  Layout does not set `inert` in this case, because that would move focus; the author moves it.
- Reduced motion only shortens or removes the motion; these rules do not change.
- The drive seam is the direct-manipulation contract (see [Direct manipulation](#direct-manipulation)).
  The gesture (`@freestylejs/ani-gesture`) owns pointer capture and the velocity contract and does
  no keyboard handling; the component's own `keydown` handler maps keys to `take`, `move`,
  `release` and `cancel`, and owns key bindings and announcements; layout owns the styles and the
  hold state.

## Runtime and diagnostics

`layoutRuntime` is a module singleton for the installed package copy:

```ts
import { layoutRuntime } from '@freestylejs/ani-layout'

const stop = layoutRuntime.onDiagnostic((event) => {
    console.warn(event.code, event.element, event.metrics)
})
layoutRuntime.setMode('snap') // the kill switch
layoutRuntime.setMode('animate')
stop()
```

- `mode` is `'animate'` (default) or `'snap'`.
- `setMode('snap')` acts synchronously in every explicit and implicit scope: live tracks finish at
  identity with their styles restored, P3 crossfade/presence holds finish as a completed fade,
  drive holds are invalidated and restored, and pending reports resolve `'disabled'` with reason
  `'disabled'`. Later movers snap `'disabled'`. `setMode('animate')` restores normal planning from
  the next flush. It is distinct from reduced motion.
- `onDiagnostic(listener)` returns an unsubscribe. Payloads are built only when a listener exists;
  the stream works in production. Every listener runs after the engine's state is consistent,
  inside its own `try`. A throwing listener is reported as `callback-error` to the others only
  and rethrown asynchronously in development; it cannot change the engine's state.
- Each event is version 1 and carries `code`, a stable `scope` id, `run`, `engine`, `action`,
  `element` and `reason` where they apply, and `metrics` (`participants`, `rectReads`,
  `styleReads`, `springSettleMs`, and `movers`/`maxNodes`, the flush's mover headroom). A capture
  begun inside a clock frame prints `ANI_DEV_LAYOUT_IN_FRAME_CAPTURE` at capture; the flush that
  consumes the aged capture emits one `capture-aged` event per reported node (or one element-less
  event when none is reported).

Codes: `capture-less-flush`, `capture-aged`, `unsupported-geometry`, `handoff-scroll-active`,
`spring-timeout`, `participant-cap`, `mover-cap`, `document-mismatch`, `runtime-disabled`,
`focus-in-follower`, `drive-rejected`, `reduced-no-fit`, `callback-error`, `internal-error`. `measurement-unsupported` is reserved
for the engine's measurement fallback; `focus-in-follower` is emitted by the accessibility rule
with action `'none'` and is never a snap.

### Development warnings

Development builds print each warning through core's coded channel as
`[ANI_DEV_…] message <docs url>`, once per (code, element), or per handle, group or document for a
warning about no single element. The docs URL points at the code's entry in the
[error reference](https://freestyle-ani.vercel.app/en/docs/errors) (cause, consequence, remedy).
Production builds print nothing. The development checks also report a layout change that no
capture covered (`ANI_DEV_LAYOUT_UNCAPTURED`: a participant's layout box moved by 1 px or more),
a foreign write of a property layout owns, in a form with no author path, on a participant
with a live track (`ANI_DEV_LAYOUT_OWNED_WRITE`, see "Layout and your own engine"), a non-translating transform on a
non-participant ancestor (`ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM`) and a viewport-fixed descendant inside
a participant (`ANI_DEV_LAYOUT_FIXED_DESCENDANT`). Held
elements are excluded from the uncaptured check. These checks read outside `stats`, so a
production build's read counts are unchanged.

A flush and every frame callback run inside one transactional boundary: on an internal exception
the engine restores every owned declaration and the crossfade follower's `inert` byte-identically,
cancels WAAPI animations, clears pending writes, invalidates holds, releases presence holds,
disarms markers and listeners, stops the clock subscription, resolves every affected report
`'failed'` and emits `internal-error`. A failed report lists only the participants the transaction
touched and the affected run nodes; the style and `inert` restore remains conservative for the
whole scope. `flush()` never rejects.

## Reduced motion

The preference comes from the group's clock and is read at every flush. `'jump'` (the
default) starts nothing, finishes running animations at once and leaves the clock
unsubscribed. `{ maxDuration }` scales delay and duration down to fit. `'ignore'` plays in
full.

## Presence and View Transitions

- `createPresence(element, motion, options?)` gives one element an enter and an exit, with an exit
  watchdog; its `disposed` is `true` once `dispose()` ran. The watchdog runs on the presence's clock,
  not on wall time, so it follows `timeScale`, stops with a paused clock and is driven by a manual
  clock. `maxExit` is in seconds: the default is the exit's duration plus 1, or 10 when the exit is
  endless, and `Infinity` disables it. The clock is the explicit `clock` option, else `defaultClock` (a
  vanilla handle has no group association: pass a group's clock to share it); React's `usePresence`
  uses the enclosing `LayoutGroup`'s clock when no `clock` is given. While it exits, the participants at or inside that element
  count as exiting for a `layoutId` handoff and crossfade.
- `viewTransition(update, { share, types, motion })`, `shareElement(element, id)` and
  `retimeViewTransition(motion, names?)` wrap the browser's View Transitions for discrete swaps
  such as route changes. `ViewTransitionMotion` accepts only `type?: 'timing'`, `duration` and
  stateless `timing`; an invalid value is rejected before any update or naming side effect. Ordinary duration is bounded to 0.1–0.5 seconds. When reduced motion is
  active, `{ maxDuration }` overrides that minimum, applies even without explicit motion, and
  removes native delays/repeats; a zero cap skips. Incomplete native retiming skips the native
  transition rather than silently exceeding the cap. Without browser support the validated
  update runs once without a transition and resolves `'unsupported'`.

## Migrating from the earlier surfaces

The typed `LayoutGroup.captureAdded(element)` replaces the hidden symbol lifecycle of earlier
builds; there is no bridge. Custom adapters implement the same bounded mount contract in
`ARCHITECTURE.md` §7.1.
View Transition motion is timing-only; use the RAF layout engine for physical spring motion.
A zero-duration, zero-delay timing jump settles synchronously without an extra frame.

Earlier pre-release surfaces remain removed. There is no shim, alias or compatibility layer:
code written against those surfaces must use the final API below.

- **No page boxes.** The old surface assumed page coordinates and scroll markers. The engine now
  plans each flush in its own view space and moves kept tracks by their rest displacement. There
  is no `layoutScroll` or `layoutRoot`; a scroll is measured, not a stale trigger.
- **No inner-scroll `'stale'`.** `'stale'` now means only "no valid before-box". A flush with a
  valid capture never produces it, whatever scrolled between capture and flush.
- **No field-by-field merge.** Motion layers merge by kind (timing or spring), outermost first. A
  layer that names `type: 'spring'`, `timing` or `type: 'timing'` selects the kind; a kind switch
  keeps only `delay`; `duration`, `timing` and `bounce` override within the chosen kind.
  `duration` never switches the kind.
- **No legacy bridge.** Removed names have no aliases: `LayoutSnapshot` and `play(snapshot)` are
  gone (use `capture()` then `flush()`, or `update(mutate)`); `capture()` returns nothing;
  `update()` takes no `motion` argument; `active` is removed. `LayoutResult` is now
  `LayoutReport` (`{ status, snapped }`). `layout: 'box'` and `'preserve-aspect'` are removed
  (`layout: true` is the old box mode; `radius: true` keeps corners). `LayoutParticipantOptions`
  is `LayoutOptions`. `maxAnimated` is `maxNodes`; `maxBoxes`, `onError`, `deps`, `LayoutConfig`
  and `supportsFlip` are removed (`onError` is `onSnap`). `layout` now defaults to `true`, not
  `'position'`, so size animates unless you ask for `'position'`.

## Evidence

`ARCHITECTURE.md` v4 and `NATIVE_QUALITY.md` define the current contracts. The native-interaction
showcase uses physical layout springs and LayoutDrive. Code/test readiness, geometry/lifetime,
script cost, browser frame/input proxies, content/accessibility, and actual iOS presentation/input
are distinct results. A recorded measurement is not automatically an accepted quality result.

This package claims only what its current gates prove: the deterministic browser rows of
`ARCHITECTURE.md` §11 in Chromium and WebKit, and the unit suites. It makes no native-device
claim. Real-device presentation or physical-input evidence is BLOCK until it is measured, never
inferred from desktop WebKit, unit counts or DOM/rAF measurements, and the device qualification
record is BLOCK today: see the [device qualification record](NATIVE_QUALITY.md#device-qualification-record)
(iPhone ProMotion, 60 Hz iPhone, 240 fps camera), every row BLOCK with the missing instrument
named. Production proxies (`pnpm qualification:proxies`) are wall-clock evidence of a lower tier
and fill none of its rows. On macOS in a Tauri app (system WKWebView, 120 Hz ProMotion), the
[Tauri host record](NATIVE_QUALITY.md#tauri-host-record-macos) measured at the window server that
core `waapiTimeline`, `waapiFollow` and layout `engine: 'waapi'` reach the calibrated 120 Hz
window-capture cadence class and keep presenting through a 120 ms main-thread block that holds
their RAF counterparts; a `waapiFollow` retarget right after such a block fails the held-frame
criterion, but the captures do not identify a pause at the catch itself (those runs used `retarget:
'replace'`; `retarget: 'compose'` is the remedy under test, unmeasured on a device); the RAF paths follow the
web view's 60 Hz `requestAnimationFrame` and View
Transitions present at about 60 Hz, the browser's own transition included. That record covers
that host only. A mismatched source fingerprint, skipped required scene, missing metric or
weakened tolerance cannot earn a PASS.

Cost evidence is a wall-clock tier and advises: Chromium decides G9/G11/G12 on the pinned
instrument, WebKit cost rows are advisory, and its frame/scoring/shape/status rows decide. The
pinned instrument's OS has since been updated, so cost reports are advisory until it is re-pinned
(`ARCHITECTURE.md` §11.5).

## Checks

Run the release checks from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm ts:typecheck
pnpm check
pnpm --filter @freestylejs/ani-web build
pnpm test:browser --browser chromium
pnpm test:browser --browser webkit
pnpm bench:layout --runs 5 --engine chromium --engine webkit --check
```

The browser suite and the bench prove their defined code/geometry/script contracts. They do not
certify real-device presentation or physical-input latency. Firefox runs nightly: it gates the
scroll-anchoring fallback rows (`ARCHITECTURE.md` §11.4 S2) and is advisory elsewhere; a launch
failure is recorded as BLOCK, not counted as a pass.

`ARCHITECTURE.md` holds the full model and its contracts.
