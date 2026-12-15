# `@freestylejs/ani-react`

React hooks for the FreestyleJS animation library. Frames are written to the DOM by the core engine, without rendering the component.

## Install

```sh
npm install @freestylejs/ani-core @freestylejs/ani-react
```

`react` (`>=18.0.0`) and `@freestylejs/ani-core` are peer dependencies: install core beside the
adapter so one copy of its clock and warning channel serves the page. `ani-core`, `ani-layout`,
`ani-react`, `ani-vue`, `ani-svelte` and `ani-solid` are released together under one version number;
`@freestylejs/ani-gesture` is versioned alone.

## Quick start

```tsx
import * as a from '@freestylejs/ani-core'
import { useAniRef, useTimeline } from '@freestylejs/ani-react'

export function Box() {
    // The component owns the timeline and disposes it on unmount.
    const timeline = useTimeline(() =>
        a.rafTimeline(a.ani({ to: { translateX: 300 }, duration: 0.5 }))
    )
    // `style` is the initial inline style, rendered on the server too.
    const { ref, style } = useAniRef(timeline, {
        initialValue: { translateX: 0 },
    })

    return (
        <div
            ref={ref}
            style={style}
            onClick={() => timeline.play({ from: { translateX: 0 } })}
        />
    )
}
```

| Hook | Purpose |
| :--- | :--- |
| `useTimeline(factory, deps?)` | Construct an inert object; own and dispose its committed instance. |
| `useAni(timeline, initialValue)` | Re-render with the timeline value. |
| `useAniRef(timeline, options?)` | Animate one element, no renders. |
| `useAniGroup(group, options?)` | Animate many elements, one ref per index. |
| `useAniStates(config)` | Own a state machine and animate an element. |
| `useFollow(initial, options?)` | Own a spring follower and animate an element. |

### Render and commit ownership

`useTimeline` factories must be pure, discard-safe constructors. Create inert Ani
objects here; start playback, subscriptions and external-resource acquisition in a
ref callback, effect or event instead. React may discard a candidate render without
an effect or disposal callback. An abandoned dependency render never replaces the
still-committed timeline or loses its progress. Only committed replacement/unmount
retires an owned object. Unmount disposal is deferred one microtask, so StrictMode's synchronous
effect reconnection keeps the committed object (same identity, never disposed by the replay); a
dependency change disposes synchronously; a hide longer than a microtask (`<Activity>`, a Suspense
re-hide) disposes it, and the reveal re-creates it from its initial value. Owned objects expose a
read-only `disposed`.
See `src/API.md` for the single ownership contract.

## Layout animation

`@freestylejs/ani-react/layout` animates layout changes on commits that render a participant,
group, presence owner or `useLayoutTrigger()` caller. It needs the optional peer
`@freestylejs/ani-layout` of the same release and uses its typed `captureAdded` lifecycle and its
`/adapter` entry directly; there is no symbol-protocol fallback. The base React entry does not
require layout:

```sh
npm install @freestylejs/ani-layout
```

```tsx
import { useLayout } from '@freestylejs/ani-react/layout'

function Item({ label }: { label: string }) {
    // animates whenever a commit moves this element
    const ref = useLayout<HTMLLIElement>({ layout: 'position' })
    return <li ref={ref}>{label}</li>
}
```

### `useLayout(options?)`

`useLayout` returns a stable ref callback that registers the element with the nearest
`LayoutGroup`, or with the implicit root group of its document. It animates on every commit that
moves or resizes the element; there is nothing to call. Options:

| Option | Default | Meaning |
| :--- | :--- | :--- |
| `layout` | `true` | `true` animates position and size. `'position'` keeps the size at its final value (counter-scaled under a scaling parent). `'size'` keeps the position at its final value. |
| `layoutId` | — | Shared identity within the group, for handoffs and crossfades. |
| `layoutAnchor` | — | `{ x, y }`, each 0–1. Keeps a point of the box on the same point of the parent participant. |
| `layoutCrossfade` | `true` | Crossfade with an exiting element of the same `layoutId`. |
| `layoutDependency` | — | When given and unchanged since the previous flush, the element jumps instead of animating (not reported). |
| `layoutKey` | — | Semantic identity. A change resets the participant to a fresh baseline instead of interpolating from its old box. |
| `radius` | `true` with a `layoutId`, else `false` | Keep the corners' on-screen radius while the box is scaled; blend it across a `layoutId` handoff. |
| `promote` | `false` | Hint the compositor (`will-change: translate, scale`) while layout moves the element, from its first moving frame until it rests, so the layer exists before the motion and is given back after it. An inline `will-change` the element already has is left alone; the `'waapi'` engine ignores it (the browser promotes its animations). |
| `motion` | — | `{ duration, delay, timing }` in seconds, or `{ type: 'spring', bounce }`. Merged by kind over the group's `motion`. |
| `ref` | — | Another ref that receives the element. |

Options are compared by effective value, so inline objects and inline timings with the same values
change nothing. A change of `layout`, `layoutAnchor`, `radius` or `motion` restarts a running
animation from where the element is drawn; a `layoutKey` change starts a fresh baseline.
`layoutId`, `layoutCrossfade`, `layoutDependency` and `promote` alone never restart a running animation.

### `LayoutGroup`

`LayoutGroup` renders no DOM. The outermost group owns the group options (`clock`, `motion`,
`reducedMotion`, `threshold`, `maxNodes`, `maxParticipants`, `retain`, `onSnap`, `engine`); nested
groups namespace `layoutId`s with `id` and supply `motion` defaults. A nested group that sets a
scope option prints a development warning. Without a `LayoutGroup`, participants join an implicit
root group per clock and document.

The default `'raf'` engine runs on Ani's clock. `engine: 'waapi'` accepts only top-level
`layout: 'position'` participants without `layoutAnchor`, `layoutId`, `radius: true` or a spring
motion; `add` / `set` throw `ANI_INVALID_OPTIONS`, a later nesting snaps as `'unsupported'`, and
missing CSS `linear()` support snaps. WAAPI retargets start at rest and use the document timeline,
so the clock's time scale does not apply; reduced motion still does. See the layout README for the
full engine contract.

### Trigger contract

A commit animates when it renders a participant, a `LayoutGroup`, an `AnimatePresence` or a
component that calls `useLayoutTrigger()`: that render captures the before-boxes, and one
microtask per group flushes after the commit's layout effects, before paint. A change that renders
none of them (for example, a reorder under memoized children) changes the DOM without a capture
and does not animate. In development the layout engine measures it: a participant whose layout
box moved by 1 px or more with no capture is reported once per element as
`ANI_DEV_LAYOUT_UNCAPTURED`.

Three fixes:

- Call `useLayoutTrigger()` in the component that owns the state.
- Put the `LayoutGroup` inside that component, so its render renders the group.
- Wrap an imperative change in `useLayoutGroup().update(fn)`. It captures, runs `fn` in
  `flushSync` and flushes, and resolves the layout report.

`useLayoutGroup()` returns the nearest group's controls: `update(fn)` and `finish()`. Under
`StrictMode`, replayed renders, effects and ref callbacks keep one group and each participant's
captured box; a same-task ref detach and re-attach preserves the registration and a live hold.
Transitions, deferred values and Suspense work as well: a render React restarts in a later task
captures again, and a capture that crossed a rendering opportunity is reported as `capture-aged`
rather than used as a wrong before-box.

### `useLayoutDrive()`

`useLayoutDrive()` returns a dispatcher for the direct-manipulation port. `take(element)` routes
to the live group that owns the registered element, otherwise to the implicit root of its
document, and throws `ANI_INVALID_OPTIONS` when no scope owns it.

```tsx
import { useLayout, useLayoutDrive } from '@freestylejs/ani-react/layout'

function Card() {
    const ref = useLayout<HTMLDivElement>()
    const drive = useLayoutDrive()
    return (
        <div
            ref={ref}
            onPointerDown={(event) => {
                const handle = drive.take(event.currentTarget)
                // your gesture (usePan below) owns pointer capture,
                // velocity, touch-action and cancel reasons; your component
                // owns key bindings and announcements;
                // layout owns the held styles
                void handle.release({ x: 0, y: 0 }).then((result) => {
                    // 'ended' | 'interrupted' | 'invalidated' | 'disposed'
                })
            }}
        />
    )
}
```

A hold survives a StrictMode same-task ref detach/re-attach. Map `pointercancel` and
`lostpointercapture` to `cancel()`, so a cancelled gesture never becomes a release. When the end
of the gesture changes the layout (a detent), commit that state first and release second in the
same event; a release while a capture is open and unflushed warns `ANI_DEV_DRIVE_RELEASE_ORDER`.
The drive is translate-only; a size change is real CSS size. The drive is
not available on `engine: 'waapi'` except for the kill switch's invalidated handle.

### Presence

`AnimatePresence` keeps a removed child mounted while it exits. It renders no DOM and never clones
its children; each child that should animate calls `usePresence(motion)`. `mode` is `'sync'`
(default), `'popLayout'` (the exiting child leaves the flow at once, so siblings move from the
first frame) or `'wait'` (the enter waits for the exit).

`AnimatePresence` also takes `initial` (`false` skips the first enter), `custom` (data every
child reads from `usePresence().custom`, including a departing child whose props are frozen; it is
data, never called and not an exit-variant resolver) and `onExitComplete(key)`.

`usePresence(motion, options?)` returns `{ ref, style, isPresent, custom }`. The motion has
`present`, a required `exit`, and optional `enter` and `initial`. Spread `style` after your own
styles: it carries `initial` from the first render (also on the server) until the enter has
finished, and the position of an exiting child under `popLayout`. Layout owns `inert` on an exiting
crossfade follower; `isPresent` is for your own inert/disabled states. `usePresenceControl()`
returns `{ isPresent, safeToRemove }` for an exit you run yourself; it takes no part in a
crossfade. Its watchdog (`usePresenceControl({ maxExit })`, seconds, default 10, `Infinity`
disables) uses the enclosing `LayoutGroup`'s clock or `defaultClock`. `usePresence` uses the same
precedence with an explicit `clock` taking priority. A new exit inherits the group's clock for its
starting commit. A running exit keeps its chosen clock. The watchdog follows `timeScale`, pause and
manual frames. At expiry, the control reports the exit as `safeToRemove()` would.

Your own engine on a participant owns `transform`, `filter`, `clip-path` and custom properties;
layout owns `translate`, `scale`, `border-radius` (radius on) and the opacity of a crossfade pair or
a presence element. The split and its measured warning are in the layout README, "Layout and your
own engine".

See the [Layout guide](https://freestyle-ani.vercel.app/en/docs/guides/layout) for the full
presence, accessibility and shared-element contracts.

### Migrating the layout entry

This entry replaces the earlier pre-release layout surface with no bridge or alias. The React
changes are: `useLayout` now accepts all `LayoutOptions` (not only `layout` and `layoutId`);
`layout: 'box'` / `'preserve-aspect'` are gone (`layout: true` plus `radius: true` replaces box);
`useLayoutGroup().update()` resolves `LayoutReport` (`{ status, snapped }`), not a `LayoutResult`
string; `useLayoutDrive` is new; there is no snapshot API, no `play()`, no `deps` and no facade.
The vanilla migration table is in the layout README.

### Evidence

The adapter claims what its current gates prove: the React layout rows of the browser suite in
Chromium and WebKit (React 18.3 and 19) and the unit suites. It makes no native-device claim; the
device qualification record (`packages/layout/NATIVE_QUALITY.md`, "Device qualification record": iPhone ProMotion, 60 Hz iPhone, 240 fps camera) is BLOCK until real-device evidence exists. The layout README carries
the evidence contract and the bench commands.

## Pointer gestures

`@freestylejs/ani-react/gesture` exports `usePan`, `useTap`, `useLongPress`, `usePinch` and `useRotation`, one hook per
recognizer of `@freestylejs/ani-gesture`. It needs that optional peer (`^1.0.0`, versioned alone):

```sh
npm install @freestylejs/ani-gesture
```

```tsx
import { useCallback, useRef } from 'react'
import type { LayoutDriveHandle } from '@freestylejs/ani-layout'
import { useLayout, useLayoutDrive } from '@freestylejs/ani-react/layout'
import { type GestureEvent, usePan } from '@freestylejs/ani-react/gesture'

function Card() {
    const drive = useLayoutDrive()
    const card = useRef<HTMLDivElement | null>(null)
    const held = useRef<LayoutDriveHandle | null>(null)
    // taken at the press, the card follows `translation` (press-relative) from the first pixel; an object
    // that is not taken at the press follows `event.travel` and never steps by the slop
    const follow = (event: GestureEvent) => held.current?.move(event.translation)
    const handBack = () => {
        void held.current?.cancel()
        held.current = null
    }
    const pan = usePan({
        onPress: () => {
            if (card.current) held.current = drive.take(card.current)
        },
        onBegin: follow,
        onChange: follow,
        onEnd: (event) => {
            void held.current?.release(event.velocity)
            held.current = null
        },
        onCancel: handBack,
        onFail: handBack,
    })
    const bind = useCallback(
        (element: HTMLDivElement | null) => {
            card.current = element
            pan.attach(element)
        },
        [pan]
    )
    const ref = useLayout<HTMLDivElement>({ ref: bind })
    return <div ref={ref} />
}
```

Each hook creates one recognizer on the first render and passes the latest options to it after
every render, so handlers always see the latest props. The returned instance is stable:
`ref={pan.attach}` is a valid callback ref, and React's `ref(null)` at unmount detaches it (a
live gesture is cancelled with `'unmount'`). Relations are instances:
`const double = useTap({ taps: 2 })` and `useTap({ requireFailureOf: [double] })`. Several
recognizers on one element share one callback ref that calls each `attach`.

The library writes `touch-action` for you (a free Pan needs `none`) unless your CSS declares one.
Handlers, events, reasons, defaults and the velocity contract are those of
`@freestylejs/ani-gesture` (see its README): durations are seconds, an event carries `travel` (and
`zoom`, `turn`) for values that must not step at `onBegin`, and a Pan or a held LongPress delivers a
lift that moved the pointer through `onChange` before `onEnd` (an unmoved lift dispatches no extra
`onChange`; `onEnd` adds only `velocity` and `time`). Tap and LongPress take a `timers` option (a core manual clock's `timers` in tests). The hooks
add no diagnostics of their own: in development the gesture package prints its `ANI_DEV_GESTURE_*`
warnings itself.

```tsx
import { useRef } from 'react'
import { useLongPress, usePan } from '@freestylejs/ani-react/gesture'

function Thumb({ thumb, openMenu }: { thumb: { x: number }; openMenu: () => void }) {
    const start = useRef(0)
    const pan = usePan({
        axis: 'x',
        onBegin: () => (start.current = thumb.x),
        onChange: (event) => place(start.current + event.travel.x), // no step at onBegin
    })
    const menu = useLongPress({ duration: 0.4, onBegin: openMenu }) // seconds
    return (
        <div
            ref={(element) => {
                pan.attach(element)
                menu.attach(element)
            }}
        />
    )
}
```

## Documentation

Visit [ani](https://freestyle-ani.vercel.app/en/docs/react/use-timeline) to read the documentation.

## Upgrading from 1.x

Run `npx @freestylejs/ani-codemod src` once on your 1.x code (commit before you do), read every warning, then follow the [migration guide](https://freestyle-ani.vercel.app/en/docs/guides/migration-v2). `useAniRef` and `useAniStates` changed their signatures and need manual updates.
