# React Animation Hooks API

These React hooks integrate the `@freestylejs/ani-core` animation engine with React. Element styling goes through the core (`bind`, `bindAt`, `machine.bind`, `follower.bind`), so frames are written to the DOM without rendering the component. DOM events are React's job: use `onClick` and friends and call the timeline from there.

**Ownership:** a primitive that receives a timeline, group or machine never disposes it. A creating primitive (`useTimeline`, `useAniStates`, `useFollow`, `useWaapiFollow`) owns its **committed** object and disposes it when the component unmounts or a replacement commits. Speculative renders cannot replace the committed owner. Disposal on unmount is deferred by one microtask: StrictMode's synchronous effect disconnect and reconnect cancels it, so the committed object keeps its identity and is never disposed by the replay. A dependency change disposes the previous object synchronously when the replacement commits. A hide longer than one microtask (React 19 `<Activity>`, a Suspense re-hide) disposes the object, and the reveal re-creates it from its initial value: correct, but not identity-preserving. `dispose()` is final. The objects Ani creates (timeline, group, state machine, follower, layout group, presence handle) expose a read-only `disposed`, for continuations that cannot key on identity; a plain object that only has `dispose()` is owned and disposed in the same way but has no `disposed` to read.

**External disposal (development).** `useTimeline` (and `useAniStates` and `useFollow`, which use it) observes its committed object where the commit is visible to it: in its layout effect after each commit, and at its next call, it reads `object.disposed`. When that is `true` and the hook did not dispose the object itself, it warns `ANI_DEV_DISPOSED_USE`, once per object, naming `useTimeline` and the cause "disposed outside the hook". The cases: (a) an object with a readable `disposed` that code outside the hook disposed: the warning comes at the next commit or call; (b) the hook's own disposal (unmount, a dependency change, a hide that outlasts a microtask) marks the object before it disposes it, so it never warns; (c) a plain `{ dispose() }` without `disposed`: nothing is observable, so there is no warning, and disposing it outside the hook is the caller's contract; (d) a `FrameEngine` woken after disposal warns from its own `wake()` (core `ARCHITECTURE.md` C-5.6) whether or not a hook owns it, and the two warnings are independent. Production builds read nothing.

**Pure construction:** factories run during render and must be pure, discard-safe constructors. Return an inert Ani timeline/group/follower/clock (or an equivalently inert object); do not start playback, subscribe, attach listeners, allocate external resources, or mutate the DOM in the factory. Start that work in a ref callback, effect, or event handler after commit. React may discard an uncommitted construction without calling `dispose()`, including Suspense, abandoned updates, StrictMode render replay, and SSR. Such constructions must therefore require no external cleanup. No compatibility mode permits resource acquisition during render.

**SSR:** `initialValue` becomes an initial inline `style` that is rendered on the server. Nothing subscribes to a clock or touches the DOM while rendering on the server.

| Hook | Purpose |
| :--- | :--- |
| `useTimeline(factory, deps?)` | Construct a discard-safe inert object; own and dispose its committed instance. |
| `useAni(timeline, initialValue)` | Re-render with the timeline value. |
| `useAniRef(timeline, options?)` | Animate one element, no renders. |
| `useAniGroup(group, options?)` | Animate many elements, one ref per index. |
| `useAniStates(config)` | Own a state machine and animate an element. |
| `useFollow(initial, options?)` | Own a spring follower and animate an element. |
| `useWaapiFollow(initial, options?)` | Own a native follower: inline while held, released to the browser's animation engine. |

---

## `useTimeline`

```ts
import type { DependencyList } from 'react'

function useTimeline<T extends { dispose(): void }>(
    factory: () => T,
    deps?: DependencyList
): T
```

Constructs an inert candidate on the first render. For unchanged committed dependencies, returns the same committed instance with its progress intact, even if an intervening speculative dependency change suspends and is abandoned. A changed dependency creates a render candidate; only a successful commit retires the preceding object. Disposes committed objects on unmount (one microtask later) or on replacement (synchronously). Under StrictMode effect replay the committed instance stays the same object and is not disposed. The pure-construction rule above applies to all candidates; `dispose()` is not a render-abort callback.

```tsx
import * as a from '@freestylejs/ani-core'
import { useTimeline } from '@freestylejs/ani-react'

const timeline = useTimeline(() =>
    a.rafTimeline(a.ani({ to: { x: 1 }, duration: 1 }))
)
```

---

## `useAni`

```ts
function useAni<G>(
    timeline: RafTimeline<G>,
    initialValue: AniGroup<G>
): readonly [AniGroup<G>, RafTimeline<G>]
```

Subscribes to `timeline` (with `useSyncExternalStore`) and re-renders on every update. `initialValue` is read on the first render only: it is the value shown until the timeline has one, and the value rendered on the server. The controller is stable per `timeline`. The hook never disposes the timeline. For high-frequency style updates use `useAniRef`.

```tsx
import * as a from '@freestylejs/ani-core'
import { useAni, useTimeline } from '@freestylejs/ani-react'

const timeline = useTimeline(() =>
    a.rafTimeline(a.ani({ to: { count: 100 }, duration: 5 }))
)
const [value, controller] = useAni(timeline, { count: 0 })
```

---

## `useAniRef`

```ts
import type { CSSProperties } from 'react'

function useAniRef<G>(
    timeline: RafTimeline<G>,
    options?: { initialValue?: AniGroup<G>; resolver?: Resolver<Record<string, number>> }
): { ref: (element: HTMLElement | null) => void; style: CSSProperties | undefined }
```

`ref` binds the element with `timeline.bind` and is stable per `timeline`. Attaching binds (and writes the current value), detaching or unmounting unbinds, a new `timeline` rebinds the current element. It works for elements rendered by child components and mounted later. `style` is the initial inline style from `initialValue` (`undefined` without it), stable across renders. The `resolver` is read when an element attaches.

```tsx
import * as a from '@freestylejs/ani-core'
import { useAniRef, useTimeline } from '@freestylejs/ani-react'

function Fade() {
    const timeline = useTimeline(() =>
        a.rafTimeline(a.ani({ to: { opacity: 1 }, duration: 0.4 }))
    )
    const { ref, style } = useAniRef(timeline, { initialValue: { opacity: 0 } })
    return <div ref={ref} style={style} />
}
```

---

## `useAniGroup`

```ts
import type { CSSProperties } from 'react'

function useAniGroup<G>(
    group: RafGroup<G>,
    options?: { initialValue?: AniGroup<G>; resolver?: Resolver<Record<string, number>> }
): { ref: (index: number) => (element: HTMLElement | null) => void; style: CSSProperties | undefined }
```

`ref(index)` returns the same function per index (while `group` is the same) and binds with `group.bindAt(index, element)`. Removing an element unbinds only its index; a new `group` rebinds the current elements.

```tsx
import * as a from '@freestylejs/ani-core'
import { useAniGroup, useTimeline } from '@freestylejs/ani-react'

function List({ items }: { items: string[] }) {
    const group = useTimeline(() =>
        a.rafGroup(a.ani({ to: { opacity: 1 }, duration: 0.3 }), { stagger: 0.05 })
    )
    const { ref, style } = useAniGroup(group, { initialValue: { opacity: 0 } })
    return items.map((item, i) => <li key={item} ref={ref(i)} style={style} />)
}
```

---

## `useAniStates`

```ts
import type { CSSProperties } from 'react'

function useAniStates<const S extends AnimationStateShape>(
    config: StateProps<S> & { resolver?: Resolver<Record<string, number>> }
): {
    ref: (element: HTMLElement | null) => void
    style: CSSProperties | undefined
    state: keyof S
    transitionTo: StateController<S>['transitionTo']
    machine: StateController<S>
}
```

Owns the machine (`createStates`); `config` is read on the first render only. `ref` binds the element with `machine.bind`, so it follows every timeline of the machine. `state` re-renders on transitions, including transitions made on `machine` directly. `transitionTo` is stable and returns the run's promise (`'disposed'` after unmount).

```tsx
import * as a from '@freestylejs/ani-core'
import { useAniStates } from '@freestylejs/ani-react'

const idleNode = a.ani({ to: { opacity: 0.7 }, duration: 0.3 })
const hoverNode = a.ani({ to: { opacity: 1 }, duration: 0.3 })

const { ref, style, state, transitionTo } = useAniStates({
    initial: 'idle',
    initialValue: { opacity: 0.7 },
    states: { idle: idleNode, hover: hoverNode },
})
```

---

## `useFollow`

```ts
import type { CSSProperties } from 'react'

function useFollow<G extends Record<string, number>>(
    initial: G,
    options?: FollowOptions & { resolver?: Resolver<Record<string, number>> | undefined }
): {
    ref: (element: HTMLElement | null) => void
    style: CSSProperties | undefined
    follower: Follower<G>
}
```

Owns the follower (`follow`); `initial` and the follower's options are read on the first render only. `ref` binds the element with `follower.bind`; the `resolver` is read when an element attaches (the latest render's) and stays that binding's until it detaches. `style` is built from the first render's `initial`. `follower` is one object for the component's lifetime (StrictMode's effect replay keeps it) and is disposed one microtask after unmount.

```tsx
import { useFollow } from '@freestylejs/ani-react'

const { ref, style, follower } = useFollow({ translateX: 0 })
// onPointerMove={(e) => follower.set({ translateX: e.clientX })}
```

---

## `useWaapiFollow`

```ts
import type { CSSProperties } from 'react'

function useWaapiFollow<G extends Record<string, number>>(
    initial: G,
    options?: WaapiFollowOptions & { resolver?: Resolver<Record<string, number>> | undefined }
): {
    ref: (element: HTMLElement | null) => void
    style: CSSProperties | undefined
    follower: WaapiFollower<G>
}
```

Owns a native follower (`waapiFollow`, core `ARCHITECTURE.md` §11) the way `useFollow` owns `follow`: `initial` and the follower's options are read on the first render only, `ref` binds the element with the `resolver` of the render it attaches in (fixed for that binding), `style` is built from the first render's `initial`, and `follower` is one object for the component's lifetime, disposed one microtask after unmount. The follower is created inertly in render, so a server render only emits `style` and needs no Web Animations API; binding needs it. The value must resolve to `transform` and/or `opacity`. Under the core option `retarget: 'compose'` (core `ARCHITECTURE.md` §11.15), a key other than a translation (`translate`, `translateX`, `translateY`, `translateZ`) makes the hook throw `ANI_INVALID_OPTIONS` and a `resolver` makes the binding throw it; keep the element's own `translate`, `rotate`, `scale` and `offset-path` at `none` and do not bind a layout participant.

```tsx title="Native follower drag"
import { useCallback, useRef } from 'react'
import { useWaapiFollow } from '@freestylejs/ani-react'
import { usePan } from '@freestylejs/ani-react/gesture'

function Sheet() {
    const { ref, style, follower } = useWaapiFollow({ translateY: 0 })
    const start = useRef(0) // survives a re-render during the drag
    const pan = usePan({
        axis: 'y',
        onPress: () => follower.jump({ translateY: follower.value.translateY }), // catch at scheduled state
        onBegin: () => (start.current = follower.value.translateY),
        onChange: (event) => follower.jump({ translateY: start.current + event.travel.y }), // held: inline
        onEnd: (event) => void follower.set({ translateY: 0 }, { velocity: { translateY: event.velocity.y } }), // released: px/s
        onFail: (reason) => {
            if (reason !== 'unmount') void follower.set({ translateY: 0 })
        },
        onCancel: (_event, reason) => {
            if (reason !== 'unmount') void follower.set({ translateY: 0 })
        },
    })
    const attach = useCallback((element: HTMLElement | null) => {
        ref(element)
        pan.attach(element)
    }, [ref, pan])
    return (
        <div
            ref={attach}
            style={style}
        >Drag to move the sheet</div>
    )
}
```

---

## Layout (`@freestylejs/ani-react/layout`)

The layout entry is optional (peer `@freestylejs/ani-layout`). Its contract is `packages/layout/ARCHITECTURE.md` §7.3; the guide is the Layout page of the documentation site.

| Hook / component | Purpose |
| :--- | :--- |
| `useLayout(options?)` | Mark an element as a layout participant; returns a ref callback (`options.ref` composes another ref). |
| `<LayoutGroup>` | Scope options (`clock`, `motion`, `reducedMotion`, `threshold`, `maxNodes`, `maxParticipants`, `retain`, `onSnap`, `engine`) and a `layoutId` namespace (`id`). Renders no DOM. A nested group joins the outermost group's scope; setting a scope option on it warns `ANI_DEV_LAYOUT_NESTED_GROUP_OPTION`. |
| `useLayoutGroup()` | `{ update(fn), finish() }`: `update` runs `capture()` → `flushSync(fn)` → `flush()` for an imperative change. |
| `useLayoutTrigger()` | Makes the calling component's commits animate the scope without rendering a participant: it captures in render and flushes from a layout effect. Use it in a state owner that renders no participant, group or `AnimatePresence`. |
| `useLayoutDrive()` | A dispatcher: `take(element)` routes to the scope that owns the element. `release()`/`cancel()` return `Promise<'ended' \| 'interrupted' \| 'invalidated' \| 'disposed'>`. |
| `<AnimatePresence initial? mode? custom? onExitComplete?>` | Keeps departing children mounted until their exit finishes. `mode` is `'sync'`, `'popLayout'` or `'wait'`. `custom` is data passed to every child's `usePresence().custom`, including a departing child whose props are frozen (use it for an exit direction that depends on the change that removed the child). It is data, not an exit-variant resolver: it is never called and names no variant, and the exit motion stays the one the child mounted with. |
| `usePresence(motion, options?)` | `{ ref, style, isPresent, custom }` for one element's enter and exit. |
| `usePresenceControl({ maxExit? })` | `{ isPresent, safeToRemove }` for a hand-written exit; its watchdog is `maxExit` seconds (default 10) of the presence clock. |

**Recipes.** The layout guide carries tested recipes for resizing cards (a `layout: true` surface, text as `layout: 'position'` participants, presence on an inner layer), the focus rule (`focus-in-follower`), `AnimatePresence` `custom`, and mount-then-raise (two flushes or a presence `enter`; there is no `layoutEnter`).

**Trigger contract.** A commit animates when it renders the group, an `AnimatePresence`, any participant of the scope, or a component calling `useLayoutTrigger()`. A layout change that no capture covered is reported in development by `ANI_DEV_LAYOUT_UNCAPTURED` (a participant's layout box moved by 1 px or more); its remedy is `useLayoutTrigger()` in the component that owns the state, a `LayoutGroup` inside it, or `useLayoutGroup().update(fn)`.

**Warnings.** Every development warning is coded (`[ANI_DEV_…] message <docs url>`, see the error reference) and printed once per (code, element). Production builds print none.

---

## Pointer gestures (`@freestylejs/ani-react/gesture`)

The gesture entry is optional (peer `@freestylejs/ani-gesture`, `^1.0.0`). It exports `usePan(options)`, `useTap(options)`, `useLongPress(options)`, `usePinch(options)` and `useRotation(options)`: each creates one `Pan`, `Tap`, `LongPress`, `Pinch` or `Rotation` lazily, calls `update(options)` after every render (handlers and thresholds are read at the next event), and returns that stable instance. Omitted options keep their previous value; pass the default to restore it. Bind it with `ref={recognizer.attach}`; React's `ref(null)` at unmount detaches it on a microtask, cancelling a live gesture with `'unmount'`, and a re-attach to the same element before that microtask keeps the gesture. Relations are instance references (`useTap({ requireFailureOf: [double] })`). The hooks move nothing: feed `onBegin`/`onChange` values to `useLayoutDrive()` or a follower and `onEnd`'s velocity to `release()`. Use `event.translation` (press-relative) for an element taken at `onPress`, and `event.travel` (`PinchEvent.zoom`, `RotationEvent.turn`) for an object that must not step at `onBegin`; a Pan or a held LongPress delivers a lift that moved the pointer through `onChange` before `onEnd` (none at an unchanged position), so `onEnd`'s geometry (`point`, `press`, `translation`, `travel` and, where they exist, `scale`, `zoom`, `rotation`, `turn`, `focal`) equals the last delivered one; it differs only in `time` (the lift's), the velocities and `pointers` (1, the one pointer down at the end; a Pinch or Rotation ends at its first lift, reading its velocities from the samples before it). Durations (`useLongPress({ duration })`, `useTap({ maxDuration, interval })`) are seconds, and `timers` replaces the former `clock` option. The entry also re-exports the gesture types (`GestureEvent`, `PinchEvent`, `RotationEvent`, `PanOptions`, `TapOptions`, `LongPressOptions`, `PinchOptions`, `RotationOptions`, `CancelReason`, `FailReason`, `Point`, `PointerKind`, `Velocity`, and the recognizer classes as types). The hooks wire no diagnostics: in development the gesture package prints its own `ANI_DEV_GESTURE_*` warnings, once per document, code and subject. Options, events, reasons, defaults and the velocity contract are those of `packages/gesture/README.md`; an example is in the React README ("Pointer gestures").
