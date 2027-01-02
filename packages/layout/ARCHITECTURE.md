# ANI Layout — Architecture

**Status:** authority for `@freestylejs/ani-layout` and `@freestylejs/ani-react/layout`.
**Version of the design:** v4 (native-interaction product integration and explicit quality
qualification), authorized for hard migration on 2026-11-04. The measured-layout model,
physical spring and drive seam from v3 remain. This file is the current engine/adapter authority;
`NATIVE_QUALITY.md` is its delegated product-profile and qualification contract. Historical
`.trace` design/release records are evidence, not alternative runtime specifications.

**v4.1 (P8, 2026-11-19)** revises the public surface, the presence watchdog, the ownership
statement and the release shape under the P8 program strategy (§3.3–§3.5). §2.5 lists the
revisions; §6.1, §7.1, §7.6 and §9.6 carry their rules.

The programs' plans, decisions and checkpoint judgments are kept with their records outside the
repository (`.trace/`, ignored); this file restates every rule they settled and is the authority.

---

## 1. Decision

ani-layout is **one pure layout solver** fed by **measured presentation**. The default `'raf'`
realization runs it on Ani's own clock; the optional `'waapi'` realization is the §10 exception and
runs flat position tracks on the document timeline.

At each commit it learns where every marked box *was presented* (B, measured, never predicted) and
where layout *put it* (A). The engine's model supplies only what cannot be measured: velocity.
With `'raf'`, every frame re-solves every animating box top-down, parent before child, and writes
only `translate` and `scale` (plus `opacity` for a crossfade pair, `border-radius` when radius
correction is on, and `inert` on an exiting crossfade follower).

- **Exact by construction.** Nesting at any depth, `layoutAnchor`, shared `layoutId`, crossfade and
  a held (dragged) element are one equation per node. No keyframe sampling, no error budget, no
  depth limit. Scroll containers, sticky, fixed, the top layer, pinch zoom, dynamic toolbars and
  every browser-driven layout change are correct with no markers and no classification (§4).
- **Two motion kinds.** A timing curve (default: ease-out, 0.35 s) or a physical, velocity-native
  spring set by perceptual duration and bounce (§5.1–§5.3). With 'raf', every retarget, handoff
  and release is continuous in position and velocity. The flat WAAPI realization starts each
  track from rest (§10).
- **The drive seam.** A gesture (`@freestylejs/ani-gesture`, or the application's own pointer code)
  takes an element, moves it 1:1, and releases it with the finger's velocity; layout lands it in its
  slot (§5.10). The gesture side imports no layout type and declares no port: the caller hands its
  numbers to the drive.
- **Ani's moat.** Reads happen once per commit and never interleave with writes. Steady frames do
  zero DOM reads (a held element reads one rect per frame, plus its integer layout offsets when its
  presented box moved, §5.10). The `'raf'` scope is one
  `Animatable` on the core clock, so it shares frame time, time scale, reduced motion and
  ownership with every other Ani animation.
- **Declarative.** In React you mark an element with `useLayout()`. It animates whenever its box
  changes across a commit. No `deps`, no capture or play calls.
- **Snap, never wrong motion.** Every visible frame is either the exact specified motion or a
  defined, reported degradation (§9). A path the solver cannot do exactly jumps to the real layout
  and is reported with a typed reason; an internal fault restores every owned style and reports
  `'failed'`; nothing ever throws inside a frame.
- **Operable.** A kill switch and a versioned diagnostics stream (§7.2) let an app turn layout
  motion off remotely and observe every degradation in production.

Presence and View Transitions stay. Jank resilience (compositor-only motion while the main thread
is blocked) is not promised for layout; it exists only as the optional WAAPI engine of §10.

## 2. Constraints, decisions and support

### 2.1 Constraints

- Dependency direction: `ani-layout → ani-core`; `ani-react/layout → ani-layout + ani-core`. Core
  knows nothing of layout. Core is a peer dependency of `ani-layout` and of every adapter, so one
  copy of its singletons (`defaultClock`, `AniError`, the warning channel) serves the page.
- Layout uses only core's exports: the clock (`Animatable { read?, update(dt), commit? }`, `Clock`,
  `defaultClock`, `Clock.inFrame`, `Clock.read`), `ani.value` (presence), and, from
  `@freestylejs/ani-core/adapter` (the entry for sibling packages, not an application API), the timing
  functions and their classes, the `physics` module, `createAniError` and the development-warning
  channel (`devWarn`, `devKey`, `noteOwnedWrite`, `ownedWritesOf`).
- Core gains exactly two additive surfaces (D2): the pure numeric `physics` module (§5.3) and the
  read-only `Clock.inFrame` flag (true while the clock runs a frame: read callbacks, update and
  commit). Core gains no DOM or layout types.
- The vanilla API must not block later Vue, Svelte and Solid adapters: an adapter uses
  `add`, `set`, `capture`, `captureAdded`, `flush` and, for gestures, `take`.
  `captureAdded` is a public typed lifecycle operation (§7.1), not a symbol-based SPI.
- Out of scope: 3D, rotation and skew projection, arc paths, shadow correction, SVG and inline
  layout, cross-document scopes and handoffs, iframes as one scope, clip-aware crossfade (D4),
  drives and velocity-carrying retargets on the WAAPI engine, a "quiet window" upgrade of aged captures, a
  perceptual-completion promise, a detectable presentation token for third-party rendering
  callbacks.

### 2.2 Owner's decisions (2026-10-27)

| # | Decision | Ruling |
|---|---|---|
| D1 | Spring as the default motion | Deferred: the spring is opt-in; the default stays ease-out, 0.35 s |
| D2 | Core additions | Approved: `physics`, and the read-only `Clock.inFrame` that §4.1 needs |
| D3 | Visual continuity (an unpresented scroll is part of the change) | Approved (§4.1) |
| D4 | Clip-aware crossfade | Deferred |
| D5 | Qualification gate | §11.5 Chromium/WebKit verifies geometry and script cost; actual iOS presentation/input qualification is separate and mandatory for a device-certified claim (`NATIVE_QUALITY.md`) |
| D6 | New public surface: `layoutKey`, `maxParticipants`, `layoutRuntime`, diagnostics, `'failed'`/`'disabled'` | Approved as specified in §7 |

### 2.3 v4 implementation contracts (2026-11-04)

- Timing `duration: 0, delay: 0` is an intentional synchronous jump at flush: the target
  and all independent-track cleanup are applied without waiting for a clock frame, including
  paused clocks and `timeScale: 0`. Promise reactions still run as JavaScript microtasks.
  Positive delay holds B strictly before its boundary, and jumps at that boundary. A node
  under a still-moving ancestor retains only the compensation needed by that dependency.
- Native-interaction showcase layout uses explicit physical springs and the existing
  `LayoutDrive` seam. Core timing functions remain valid for authored choreography, but no
  parallel authored-transform drag or compatibility showcase path remains.
- `LayoutGroup.captureAdded(element)` is the typed adapter lifecycle port for a newly mounted
  participant in an open capture. It records the post-mount baseline without refreshing other
  participants' B. It is not a general substitute for capture/update. The hidden
  `Symbol.for('ani-layout.capture-added')` protocol is removed, not supported as a bridge.
- View Transition motion is timing-only by its type (`type?: 'timing'`, duration and timing). An
  invalid value is rejected before transition effects or the update callback.
  An active reduced-motion `{ maxDuration }` cap applies with or without explicit motion and
  overrides the ordinary 100 ms minimum; a zero cap skips animation, updating exactly once.
  These semantics do not promise physical-spring View Transitions.
- Browser geometry, script cost, real-rAF proxies and actual screen presentation are distinct
  evidence classes. A missing device result cannot become a PASS by passing a DOM oracle.

### 2.4 Support matrix

| Area | Exact | Defined degradation | Not supported (documented) |
|---|---|---|---|
| Packages | `@freestylejs/ani-layout` (vanilla), `@freestylejs/ani-solid/layout` (Solid 2), `@freestylejs/ani-react/layout` (React 18.3, 19; the manifest's `react >= 18.0.0` peer admits 18.0–18.2, which no gate exercises) | React 19 `<Activity>` and a Suspense re-hide longer than a microtask: correct but not identity-preserving (owned objects are disposed and re-created from their initial value) | Vue and Svelte layout bindings |
| Engines | Chromium, Gecko, WebKit | — | — |
| Scroll | Page and nested scrollers, scroll anchoring, smooth scroll, scroll snap, momentum, rubber-band, sticky | A shared handoff out of an actively scrolling container → presence enter (§5.8) | — |
| Roots | Fixed, top layer (dialog, popover), transformed containing blocks | — | A viewport-fixed descendant *inside* a posed participant is re-contained by the pose (development warning `ANI_DEV_LAYOUT_FIXED_DESCENDANT`; the fix is a portal, §4.6) |
| Viewport | Pinch zoom, visual-viewport pan, dynamic toolbars, on-screen keyboard | — | — |
| DOM | Open and closed shadow roots, `display: contents` parents | — | Cross-document scopes and handoffs |
| Geometry | 2D translate and scale poses; author translate and scale on participants; translate-only non-participant ancestors | Box-changing rotation, skew, 3D, CSS `zoom` on or between participants → `'unsupported'` | — |
| Reuse | Keyed React lists; vanilla remove + add | `layoutKey` change → fresh baseline (§4.7) | Recycling a node without remove + add or `layoutKey` |
| Capture timing | A capture read in the flush's rendering interval | An aged or missing capture → `'stale'` (§4.4) | A capture from a third-party rendering callback (§4.1) |
| Engine option | `'raf'` (everything) | `'waapi'` flat position tracks, timing or spring from rest | `'waapi'` with drives, nesting, `layoutAnchor`, `layoutId`, `radius: true` (rejected at validation) |

### 2.5 P8 revisions (2026-11-19, program authority `strategy_v1.md` §3.3–§3.5)

| # | Revision | Where |
|---|---|---|
| P1 | The presence exit watchdog is an `Animatable` accumulator on the group's clock; `maxExitMs` becomes `maxExit` (seconds); no wall `setTimeout` remains in layout or its React binding | §9.6 |
| P2 | The ownership of one element between layout and an engine is a public statement: layout-owned and engine-owned properties, multiplicative composition, one measured diagnostic, one browser row (X-COMPOSE), no bridge API | §6.1, §7.6 |
| P3 | `@freestylejs/ani-layout/adapter` carries the adapter-only helpers; the root entry exports an explicit list of values and types (no `export type *`) | §7.1, §7.4 |
| P4 | Release shape: core, layout, react, vue, svelte and solid move together (one version group, first lockstep release 3.0.0); gesture is independent (1.0.0); peers `^3.0.0` and `^1.0.0`; the declaration snapshot of each entry pins the surface under the one shared release rule of core `ARCHITECTURE.md` C-10.1 | §7.1 |
| P6 | v1 framework scope: layout has adapters for React and Solid 2 (§7.7); Vue and Svelte use the vanilla API through a recipe and one smoke test each | §7.1 |
| P5 | `physics.decay` leaves core (gesture `project` is the one projection) | §7.4 |

### 2.6 Open items from the optimization review (2026-12)

Not contracts; each closes only with its own contract and proof.

- **WAAPI engine for drives and velocity-carrying retargets.** §2.1 keeps them out of scope and §10 accepts flat,
  from-rest moves only. The optimization review proposed extending the engine so a moving layout keeps its
  velocity on the document timeline. It stays open until the
  device session C (`NATIVE_QUALITY.md`) shows the frame-clock engine missing the display's own rate where the
  document timeline holds it; until then `engine: 'raf'` stays the default and §10 is unchanged.
  Layout's own track plays on `translate`, so adding a from-rest step to it needs a second compositable
  translation: `composite: 'add'` (which Chromium does not run on its compositor) or a wrapper element (rejected:
  it changes stacking and containing blocks). It waits for the same device evidence.
- **Bundle parse cost on low-end Safari.** The optimization raised the layout bundle (`bench/size/budget.json`). Session C measures parse and first call (`opt_parse_layout`); if it misses one
  frame of the low-end profile, a layout-only settle entry (layout needs only the spring regime's settle) is the
  first remedy.

## 3. Model

The real DOM after a commit is the only layout truth. The engine never decides where anything
ends; it only animates the visual difference back to that truth.

### 3.1 Platform facts the model rests on

- **Rendering order.** HTML's *update the rendering* runs the scroll steps (scroll events) before
  `requestAnimationFrame` callbacks, and presents afterwards. A scroll whose event fired is
  presented no later than the frame the engine is about to produce.
- **Scroll anchoring** applies its correction when the suppression window ends, or before an
  operation that depends on scroll position, such as `getBoundingClientRect()`. For Ani that is the
  flush's first rect read, so the user never sees the pre-correction offset.
- **Measured boxes.** `getBoundingClientRect()` of a participant includes its own inline
  `translate`/`scale`, every ancestor transform, sticky offsets and every browser-driven layout
  change. During asynchronous (compositor) scrolling it can trail the screen by up to one frame;
  that lag is uniform inside the scrolled layer, so it matters only when content leaves that layer
  (§5.8, §5.10).
- **Visual viewport.** Pinch zoom and visual-viewport panning transform the whole layout viewport.
  Rects, scroll offsets and the engine's transforms are layout-viewport coordinates, so the visual
  viewport is a uniform camera. Toolbars and the on-screen keyboard that move fixed elements are
  browser layout changes, which measurement captures.
- **`scrollend`** is in Chromium, in Firefox and in Safari from 26.2. The design uses it only to clear the
  "actively scrolling" state, and does not wait for one that does not come (§5.8).

### 3.2 Spaces and maps

Every flush plans in **its own view space**: layout-viewport coordinates at the flush instant,
which are the screen coordinates the user sees (modulo the uniform visual-viewport camera). B and A
are both taken in it, so no scroll offset or root offset enters a plan. Every axis is independent,
and every map is an axis-aligned affine map `x ↦ k·x + b` per axis.

For a participant `n`:

| Name | Meaning |
|---|---|
| **Local frame** | The coordinates the element's own transforms act in: its parent participant's frame before that parent's transforms (the view space for a top-level participant; non-participant ancestors may only translate, §6). |
| **CSS box Lₙ, origin Oₙ** | The element's border box and its `transform-origin` point, in the local frame. |
| **Inner map Qₙ** | The element's own authored `translate`/`scale` and its inline `transform` (presence), about `Oₙ`. Not owned by layout; frozen at the flush. |
| **Box Xₙ = Qₙ(Lₙ)** | What layout's pose moves, in the local frame. |
| **Pose Pₙ** | Layout's own `(t, s)` per axis, about `Oₙ`. Owned by layout. |
| **Full map Mₙ** | `Mₙ = Mπ ∘ Pₙ ∘ Qₙ`, where `Mπ` is the parent participant's full map (identity for a top-level participant). |
| **Visual box** | `Mₙ(Lₙ)`: what the user sees, in view space. |

CSS composes `translate · rotate · scale · transform`. Layout writes the *outer* map
(`translate = t + s·authoredTranslate`, `scale = s·authoredScale`) and presence's `transform`
stays inside, so `Pₙ ∘ Qₙ` is exactly what the browser applies.

**Track space is the visual space.** Every track runs between two visual boxes:

- **B** is the presented visual box, measured by the capture (§4.1) as it is: the rect, nothing
  divided out, for every participant, driven or not.
- **A** is the visual box at rest: the rect at the flush with only the poses the engine last wrote
  divided out, outermost first (`Mπ` and `Pₙ` as last written). Inner maps stay in, so no owned
  style is touched before a read.
- **Projection** draws the track's box `V(t)` exactly: `Pₙ` solves `Pₙ(Xₙ) = Mπ⁻¹(V)` with `Mπ`
  the parent's *full* map: its frozen inner map and its current pose (§5.5).

**Between flushes nothing is converted.** A pose is a translate and scale relative to the element's
own layout box, so whatever moves the box (a scroll, sticky, a toolbar, an image loading above)
moves the drawn box with it, exactly as it moves every non-participant. Frames read nothing. A
track's B and A stay in the view space of the flush that planned it; the next flush re-expresses a
kept track in its own view space (§5.7).

At the end of a run `V = A` for every node, so every pose is the identity: the settle is exact even
if an inner map or the camera changed during the run.

**Inner maps that change during a run.** An authored `translate`/`scale` change applies after
settle (§6). A presence `transform` that animates during the run is a visual layer: the browser
applies the current matrix where the projection assumed the flush-time one, to the element and to
everything inside it, exactly as to non-participant children. It ends with the presence motion and
never leaves a pose behind.

A track lives in the visual space of the flush that planned it: its B and A were measured through
the presence matrices of that flush, so `Mπ` composes the ancestors' poses with their inner maps
*as of that flush*, and only a change since then is a layer over it. Each node records its
participant ancestors' matrices when it is planned; a node planned later than a kept ancestor (a
child retargeted under a parent whose layer changed) composes that ancestor with the newer matrix,
while the ancestor's own track keeps its older one. A kept track (and a continuing crossfade
follower, §5.8) keeps those matrices, its own and its ancestors', but not its CSS box: `Lₙ` and
`Oₙ` are read again at every flush.

### 3.3 Data

| Data | Owner | Lifetime |
|---|---|---|
| Capture: per participant rect, layout size, the computed values §4.1 lists, the read instant `t_k`, the frame marker, the task stamp | Scope | One epoch (until `flush()` consumes it) |
| Measured state per running node: B, presented layout box `L_k`, analytic velocity `v` at `t_k` | Scope (capture) | One epoch |
| After box A per participant | Scope (flush) | One flush |
| Track per animating node: kind (timing or spring), B, A, delay, parameters, velocity seed, start, settle time | Engine | Until it settles or is replaced |
| Hold per held node: take point, offset, handle state | Scope (drive) | Until a terminal state |
| Pose per node per frame | Solver output | One frame |
| Registry: element → options and `layoutKey`; `layoutId` → lead and exiting follower; retained boxes; the scope's document | Scope | Until removal (+ `retain`) |
| Active scroll containers (event targets from `scroll` to `scrollend`, or to 150 ms without another) | Scope | While the scope has a shared participant at the end of a task; cleared by a real disarm (§5.8) |
| Presence state: present / entering / exiting / exited | Presence handle | Until exit settles |

### 3.4 Invariants

1. **P1 — first frame.** The first frame after a change equals the last presented scene, modulo
   camera motion presented no later than that frame. It holds for every flush whose capture was
   read in the flush's rendering interval; every other flush degrades as §4.4 states, reported.
2. **Final frame.** The final frame is the real layout: identity pose, inline styles and the
   `inert` attribute byte-identical to before the run, no clock subscription, frame marker,
   listener or hold left.
3. One owner per CSS property on a participant (§6).
4. With `'raf'`, retarget, handoff and release are continuous in position and velocity (§5.2 states
   the single physical limit: a size channel never drops below one pixel). WAAPI deliberately drops
   retarget velocity (§10).
5. A node whose target did not move is never retargeted: an unrelated re-render or a presented
   scroll cannot restart anything (§5.7). The one exception is a kept track whose translation
   cannot be proven exact (a live ancestor scale, §5.7 path 3): it restarts from its measured
   `(B, v)`, continuous in position and velocity.
6. Anything the solver cannot do exactly snaps, with a typed reason; anything that fails restores
   and reports `'failed'` (§9).
7. Steady frames read nothing, except one rect per held element per frame, read before any write.

## 4. Commit and frame model

Each commit costs one batched read before the mutation (the capture) and one after (the flush).
With the default `'raf'` engine, every animation frame after that is arithmetic plus writes,
inside the clock's `update` and `commit` phases. WAAPI realization follows §10.

The one write-then-read of the engine is a capability probe, once per document when a scope binds
to it (outside every flush and frame): whether the browser applies a percentage `transform-origin`
to the border box snapped to device pixels (§5.5).

### 4.1 Capture (B)

**Reads.** If the scope's connected participants exceed `maxParticipants`, the capture reads
nothing and is marked capped (§9.1). Otherwise `capture()` reads every connected participant,
driven ones included, in one batch:

1. one `getBoundingClientRect()` and one `offsetWidth`/`offsetHeight` pair each;
2. for a participant whose layout-size check (§4.2) does not match on the known scales alone, its
   computed `translate`, `scale`, `rotate` and `transform`;
3. after every rect, for each participant with a `layoutId` and radius on, one computed-style read
   of its four corner radii, resolved against its CSS border box at B and stored as B's radius.

A participant without a `layoutId`, or with `radius: false`, adds no radius read.

**Time.** A capture is read in a task, after the last frame's writes. It reflects the state
presented at that frame, time `t_k`, and the engine's analytic state (velocity) is evaluated at the
same `t_k`: the instant its last written pose describes.

**Lifetime.** A scope has at most one capture. It belongs to the open epoch, which `flush()`
closes:

| Event | Effect |
|---|---|
| `capture()` with no capture | Read; stamp the capture with the current task; arm the frame marker. |
| `capture()` in the task that took the capture | Reuse (StrictMode's second render, every further participant render of that pass). |
| `capture()` in a later task | Read again (refresh), restamp, re-arm the marker. |
| A rendering opportunity passes (the marker fires) | The capture is **aged** (below). |
| `flush()` | Consume the capture (if any), disarm the marker, close the epoch. |

The task stamp expires at the end of the task that took it (a microtask queued by the capture), so
every render pass that starts in a later task re-reads the DOM it is about to change.

**Aging.** Arming a capture subscribes a one-shot **frame marker**: the scope clock's `read(fn)`
callback and the owner document's window `requestAnimationFrame`, whichever runs first; the marker
reads and writes nothing, and the other half is cancelled. If the marker fires before the flush, a
rendering opportunity has passed and the capture is aged. A rendering opportunity may have
presented changes the capture cannot see (a scroll, a layout change, a mutation by a later
animation-frame or observer callback), so **an aged capture never supplies B**. The re-read rule
above replaces an aged capture with a fresh one; in React this happens whenever any participant
renders in the slice that commits. A flush that consumes an aged capture degrades as §4.4 states,
with diagnostic `capture-aged`.

A capture is aged only when no participant renders in the task that commits: in React, a render
longer than one time slice whose last slice renders no participant; in vanilla code, an
asynchronous gap between `capture()` and `flush()`. Both get the diagnostic, and the docs give the
fix (render the group in the committing slice, or call `update()`/`capture()` immediately before
the mutation).

**Rendering-callback bound.** A capture must begin in an ordinary task, not inside a
rendering-update callback (`requestAnimationFrame`, `ResizeObserver`): an earlier callback of the
same frame may already have changed the scene without presenting it, and the marker cannot fire
before a synchronous flush. `capture()` or `update()` called while the scope's clock runs a frame
(`clock.inFrame`) is aged at once, with development warning `ANI_DEV_LAYOUT_IN_FRAME_CAPTURE`. Third-party callbacks cannot be detected,
so calling from them is outside the supported contract, and the docs say so. The React adapter
never captures from such callbacks.

**Visual continuity (D3).** A change made in the commit's own task (a script scroll, the anchoring
correction, the mutation itself) was never presented, so it is part of the change: each
participant starts where it was last seen. After an instant, unpresented scroll in the commit (an
accordion followed by an instant `scrollIntoView`), participants glide from where they were seen
while non-participant content jumps by the scroll. An app that wants the scroll to glide uses
`behavior: 'smooth'`, which is presented, and therefore camera.

**Hand-off.** React's scheduler can run a commit and the start of the next render in one task, so
the flush microtask runs after that render has already touched (and reused) the capture the flush
consumes. The React adapter sees layout effects, so it knows when a participant rendered after the
commit's last layout effect. In that case it calls `capture()` right after `flush()`, in the same
microtask. That read sees every participant as the flush drew it: a new track at its t = 0 pose
(its B), a continuing track at `t_k`, a resting node at A. Until a rendering opportunity passes,
that is exactly the scene the next frame starts from, so the capture is valid under the same aging
rule. The scope needs no hidden hook, and the extra read happens only in this interleaving.

In React, the first render of a `useLayout` participant, a `LayoutGroup` or an `AnimatePresence`
in an epoch calls `capture()`. React has not mutated the DOM yet, so this is the true before-box,
not a remembered one.

### 4.2 Measured state, the support check, and the presented layout box

**Support check** (production, every participant, at capture and at flush). It never treats a
scale derived from a rounded layout size as exact, and it never derives an expected scale from a
measurement. Each node's measurement is compared with the exact model of its total scale.
Top-down, parent before child, per axis, with `R` the rect size and `O` the integer layout size
(`offsetWidth`, `offsetHeight`):

- **Measured interval.** The true layout size `W` satisfies `|W − O| < 1 px` (`offsetWidth` rounds
  or pixel-snaps a LayoutUnit size). So the true total scale `S = R / W` lies in
  `M = [R / (O + 1), R / (O − 1)]` for `O > 1`. A **degenerate axis** (`O ≤ 1`) is not left
  unproven: the check reads that participant's exact computed border-box size `W` on the axis
  (counted in `stats.styles`) and uses `M = [R / W, R / W]`. A zero `W` is a zero-size box, which
  snaps `'unsupported'` (`zero size`) like today.
- **Measurement error.** `M` is widened for what the engines actually return:
  - **Rect.** `R` is used as `R ± ε_R` with `ε_R = 1/30 px`. Firefox quantizes the rect edges of
    transformed boxes to 1/60 px app units, and Chromium's 1/64 px LayoutUnit is finer.
  - **Exact size.** A read exact size `W` is used as `W·(1 ± 1e-5)`, since Chromium serializes
    computed lengths to six significant digits.
  - **Floating point.** Both ends are then widened by a relative `1e-6` for single-precision
    arithmetic.
- **Expected scale.** `E = E_π · p · q` is a number per axis, not an interval:
  - `E_π` is the parent participant's expected scale (1 at the top level, since non-participant
    ancestors only translate, §6);
  - `p` is the node's own pose scale as last written (known exactly);
  - `q` is its inner-map scale, assumed 1 until read. At flush, the active node's computed values
    are read anyway (§9.1), and their scale is used.
- **Pass** when `E ∈ M` on both axes.
- **Verification before a snap.** A node fails only after verification.
  - When `E ∉ M`, the check reads the computed values (item 2 of §4.1) of the node and of every
    participant ancestor whose `q` is still assumed, top-down. It then recomputes `E` along the
    chain with the scales read.
  - The classifier below runs on every node read. A rotation, skew or 3D component in an ancestor
    makes that ancestor unsupported, with its subtree.
  - **Order independence.** When verification reads an ancestor's scale, every node under that
    ancestor already compared with the assumed scale is compared again with the read one. The
    result therefore does not depend on the order of the nodes.
  - The node snaps only when `E ∉ M` still.
  - Reads happen only on a failing chain. Each is counted in `stats.styles` and reused for the rest
    of that check, never across a capture and its flush: the commit may change computed values.

On a supported tree with every `q` read, `E` is the true total scale, which lies in `M`.
- **No false positive.** An assumed `q` that hides inside its own node's `M` can make a
  descendant's first comparison fail; verification reads it, and the descendant passes. So the
  check has **no false positive** at any scale, size or nesting depth.
- **No accumulation.** `E` is never derived from a measurement, so an unsupported map that escapes
  one node's interval is not inherited: every participant is compared with the exact model. An
  unsupported map (a skew, a rotation, `zoom`, a non-translating non-participant ancestor) is
  detected as soon as its composed effect on any participant's box exceeds that node's own
  measurement interval (under 1 px of its own size). It cannot accumulate across a chain, at any
  depth. Smaller effects are drawn as their box, like the small rotations below.
- **Values already read.** A computed value already read in the same check is that node's `q`, and
  it is not read again. At flush this includes every active node's values (§9.1).

- A mismatch, or computed values with a rotation, skew or 3D component, means a map the engine
  does not own (a box-changing rotation or skew, 3D, CSS `zoom`). The node and its participant
  subtree snap `'unsupported'`, with diagnostic `unsupported-geometry`.
- **Bounding-box-preserving author rotations** (180°, or 90° of a square) present at capture and
  removed by the commit are not detected, and need not be: the bounding box *is* the box, so the
  box's motion is exact, and the orientation change is the author's own instant change in that
  commit, like a colour or text change. Rotations too small to change the box by the tolerance are
  likewise drawn as their box. Both are documented.
- **Non-participant ancestors** must only translate (§6). Development builds check this with a
  memoised computed-style walk recorded at `add` and evaluated in the next capture or flush read
  phase, and again at the first flush (the development check of §7.5), and warn
  `ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM` once per participant. Production does not read ancestors.
- The flush additionally runs the computed-value classifier of §9.1 on active nodes.

**Presented layout box.** For a node with a running track, the capture gives its presented drawn
box B at `t_k`. The scope recovers its **presented layout box** `L_k` top-down: it divides out the
engine's own pose as last written and the presence matrices of that capture, through the parents'
maps at the same instant. This is exact for the supported 2D model (verified on 10,000 random
nested cases to 1.4e-13). `L_k` is where the node's previous target is drawn now, camera included;
the keep test of §5.7 compares the new A with it.

**Velocity.** The pose velocity at `t_k` is analytic and exact. The layout box is static between
frames, so `(B, v)` is the true presented state. Nested parents and children come from one capture,
so they cannot shear. An analytic box never substitutes for a measured B.

### 4.3 Flush (A, plan, t = 0 pose)

`flush()` consumes the capture synchronously and reads before it writes. It runs inside the
transactional boundary of §9.2.

1. **Gate.** If the runtime mode is `'snap'`, every mover snaps `'disabled'` (§7.2). If connected
   participants exceed `maxParticipants`, the flush reads nothing and snaps the whole scope
   (`'capped'`).
2. **Read A** for every participant (one layout): the rect and the layout size; for active nodes
   the inline `transform` and the computed `translate`/`scale`/`rotate`/`transform-origin`/corner
   radii, which give `Lₙ`, `Oₙ` and `Qₙ` (frozen for the run); where the browser snaps the
   reference box, also the Typed OM value of `transform-origin` (§5.5). Only the poses the engine
   last wrote are divided out (§3.2); nothing is restored or stripped first. Then the support check
   (§4.2).
3. **Plan** (§5): pure. B per node comes from the consumed capture when it is fresh; §4.4 applies
   otherwise.
4. **Write.** With `'raf'`, write the pose of every engine node at its current time (the t = 0 pose
   of a new track reproduces B), then subscribe the scope's `Animatable` if any track or hold
   exists. With `'waapi'`, commit the flush writes and install the held track animations (§10).

In React, a layout effect of every participant, group and `AnimatePresence` queues **one** microtask
per scope and commit that calls `flush()`. It runs after every layout effect (presence has lifted
its `popLayout` exits by then) and before paint. Several commits before one flush coalesce: B from
the first capture, A from the last commit.

### 4.4 Capture-less or aged flush

A flush with no capture, or with an aged capture, has no valid measurement of what was presented:

| Node | Outcome | Report |
|---|---|---|
| Undriven | Appears at A (no track). | Reported `'stale'` when its A differs by at least `threshold` from its **last known box**: the aged capture's box when there is one, else its A at its previous flush (that flush's view space). A node with no last known box (registered since its last flush) is reported. |
| Driven (a running track) | Keeps its track whatever moved. Its pose stays relative to its layout box, so it moves with its layout like any non-participant and still ends at identity (the track is translated by `δ = A_new − A_old`, §5.7; with no valid B there is nothing to retarget from). | Reported `'stale'` when its screen displacement bound `β` (below) reaches `threshold`, or reaches 0.01 px while the translation is not exact (path 2's condition fails). |

**A node without a valid B in a fresh capture** follows this table as if its flush had no capture,
and so does its participant subtree. Such a node was disconnected at capture, or an owned
declaration was replaced by the author (§6). Its report and its `onSnap` call are those of the
table. The rest of the flush plans normally.

**The screen displacement bound `β`.** It holds for any affine map above the node, supported or
not, so no undetected skew or rotation can make it too small.
- **Layout change.** `d` is the change of the node's layout box in its parent participant's local
  frame, in CSS px, between the previous flush and this one: `Δx`, `Δw` per axis (`Δy`, `Δh`).
- **Own pose.** With its own pose scale `s` and transform-origin fraction `f` per axis held, an edge
  of its drawn box moves in that frame by at most `e = |Δx| + (1 + 2·s)·max(1, |f|)·|Δw|` per axis.
- **Map above.** The parent's presented linear map at this flush is bounded by its own raw rect,
  read at this flush under its unchanged pose. Any linear map that takes a `w × h` box to a
  bounding box of size `(R_x, R_y)` has row sums `|a| + |c| ≤ R_x / min(w, h)` (and likewise for
  `y`). The bound uses the parent's rounded sizes less one (`W > O − 1`), or its exact sizes on a
  degenerate axis.
- **The parent's frame.** Every point of the parent participant's local frame moves on screen by
  one vector: its layout moved, and its pose stays relative to its layout box. That vector is at
  most `β_π`:
  - for a driven parent, its own `β`;
  - for an undriven parent, the displacement of its box between its last known box and its A
    (any edge, unbounded when it has no last known box).
- **The bound.** `β = β_π + max over axes of (R_axis / min(w, h))·max(e_x, e_y)`, computed top-down.
  At the top level `β_π = 0` and the factor is 1, with `d` taken in view space (non-participant
  ancestors only translate, §6).

The rule is **exhaustive and conservative**: every node that may have jumped by `threshold` or more
is reported, and a node that only moved with a scroll since its last known box may be reported too
(there is no measurement to tell them apart). The same rule fills `report.snapped`, the `onSnap`
calls and the diagnostics. The flush emits one `capture-less-flush` or `capture-aged` event **per
reported node**, with that node's `element` and `reason: 'stale'`; when no node is reported it emits
one element-less event for the condition. The number of per-node events is the count of reported
nodes. `'stale'` has this meaning only: **no valid measurement of what was presented**. A flush with
a valid capture never produces it, whatever scrolled.

### 4.5 Frames

This subsection is the default `'raf'` frame contract; WAAPI timing is §10.

- **Time origin.** Every track has a time origin `t₀`: the instant at which its start state (B
  and its velocity) was true. After its first update, a track advances by the clock's `dt`
  (lag-smoothed, time-scaled), exactly like every other Ani animation.
- A track **from rest** (a node at rest at the flush): `t₀` is the clock's `now()` at the flush.
  Its first update advances by `clock.startDelta(t₀)`: the time since the origin, at most one
  ordinary frame (lag-smoothed, `maxDeltaTime`-capped and time-scaled like `dt`). A commit between
  frames therefore shows the time since the commit on its first painted frame, and a 120 ms block
  after the commit costs one late frame, not 120 ms of progress.
- A track planned for a node **moving** at the flush (a retarget, a reduced-motion re-plan, a
  handoff from a moving node, all carrying a velocity) continues the time of the last painted
  frame: its B and velocity are the presented box and velocity of that frame, so its first update
  advances by the frame's `dt` like every running track. A track that no frame has drawn yet (two
  flushes in one frame) keeps that track's origin and its start velocity: a from-rest track
  re-planned before its first frame stays from rest.
- **Still is at rest.** A node whose drawn box moves no faster than 0.001 px/s on any channel at the
  flush or the take stands still, whatever time its track has left and whatever moves inside it: it
  starts from rest, at the time of the flush. What is written is rounded, so a node that holds its
  place under a parent drawn resizing is measured with a rate of its own far below that. The slope of a
  from-rest curve at its start was never presented, so a track no frame has advanced has no velocity
  either.
- A track started by a **release** (§5.10) carries the release velocity. A hold is **painted**
  when a clock frame has drawn it, or when it was taken from a node presented moving (its take
  velocity is non-zero: the frame that drew that motion is its last painted frame). The release of
  a painted hold continues that frame's time: B is the presented origin of the last painted frame,
  and the first update advances by that frame's `dt`. The release of a hold that is not painted (a
  take of a node at rest, released before any frame) starts from rest at the release instant: `t₀`
  is the clock's `now()` at `release()`, and the first update advances by `clock.startDelta(t₀)`.
  A flush that retargets a landing no frame has drawn yet re-plans it from that landing's own start
  box and incoming velocity and keeps its origin: the capture's rect shows only poses no frame
  painted.
- Fades, held size continuations and release origins take their pair's origin, so they stay in
  step; a crossfade's timeline starts with its lead's.
- The read phase is used only by held elements (§5.10); `update` solves; `commit`
  writes only declarations whose value changed. Every restore (a settle, a lead giving back its
  opacity, a follower's `inert`) is queued in `update` and written in `commit`; in a flush, every
  restore is written after the last read.
- A node settles when its own track ended, no hold is live on it, and no ancestor still animates:
  its saved inline declarations are restored byte for byte (with the author's latest inline values,
  §6). The scope unsubscribes after the commit of the frame in which no track and no hold is left.
- **Settled nodes leave the frame.** A frame in which a node settled ends by pruning the frame list
  once, in that step's batch: a node stays only while it has a drive, is the lead a kept follower
  draws at, or is the ancestor of a kept node (its map composes the child's pose). A node at rest
  therefore costs no solve, no pose write and no flag work in later frames. Pruning runs only on
  steps where something settled, never every frame, because it renews the frame's layer epoch.
  An anchored residual of a held node keeps its drive while the hold is live (H13-08R), so it is
  never pruned from under the hold.
- **A frame allocates no per-node record.** The solved record of a node is rewritten in place each
  frame (its drawn box, full map and pose live in the record's own storage), and the stepper refills
  its solve input and record arrays by index. A steady frame of moving nodes allocates the
  declaration text it writes and the numbers the compiler boxes, nothing per node beyond that.

### 4.6 Ancestry, documents, and fixed descendants

- **Flat-tree ancestry.** One primitive is used for every ancestor walk: the nearest participant,
  the containment tests of §5.8 and §8, and the dev warnings. The flat parent of a node is:
  1. its assigned slot;
  2. else its `parentElement`;
  3. else the `host` of its `ShadowRoot`.

  `assignedSlot` finds the slot only in an open root (it is null for a node slotted into a
  closed one). So the scope keeps the shadow roots that hold a participant: the root node of each
  registered element, open or closed, keyed by host. For a node whose parent element hosts a
  known root, the slot is the one in that root whose `assignedNodes()` holds the node; each pass
  (a capture, a flush) builds that node-to-slot map once per known closed root.

  A closed root the scope does not know holds no participant, so the walk may pass from a slotted
  node straight to the host:
  - the nearest participant is the same;
  - the containment tests treat the host as the container. `scroll` and `scrollend` are not
    composed, so a scroll container inside such a root is invisible to §5.8 (a §12 risk).

  Open and closed shadow roots are supported. A root is tracked at `add`, re-tracked whenever a
  capture or a flush finds a registered element under another root node (`getRootNode()`, no
  layout read), and dropped with the last participant inside it.
- **Document-affine scopes.** A scope binds to the `ownerDocument` of its first participant. `add`,
  `set` or `take` with an element of another document throws `ANI_INVALID_OPTIONS`. An element whose
  `ownerDocument` changes (adoption) has its track ended, styles restored and hold invalidated, is
  unregistered (diagnostic `document-mismatch`), and must be re-added. There is no cross-document
  `layoutId` handoff. In React, a portal into another document creates or joins that document's
  implicit scope rather than inheriting the outer group's.
- **A fixed descendant inside a posed participant** is re-contained by the pose: any non-`none`
  `translate`/`scale` establishes a fixed containing block (CSS Transforms 2). A development-only
  subtree check recorded at `add` and evaluated in the next read phase (§7.5) warns `ANI_DEV_LAYOUT_FIXED_DESCENDANT` once per participant; the fix
  is a portal.

### 4.7 Semantic identity: `layoutKey`

`LayoutOptions.layoutKey?: unknown`, compared with `Object.is`. When it changes, the node's track
ends, owned styles are restored, any hold is invalidated, and the node's current layout becomes a
fresh baseline: the flush that sees the change plans nothing for it. A virtualizer that recycles DOM
nodes sets it to the item id. React lists keyed by item identity remount instead, and need nothing.

## 5. Solver

### 5.1 Motion kinds, merge and validation

```ts
type LayoutMotion =
  | { readonly type?: undefined; readonly duration?: number; readonly delay?: number; readonly timing?: TimingFunction; readonly bounce?: never }
  | { readonly type: 'timing'; readonly duration?: number; readonly delay?: number; readonly timing?: TimingFunction; readonly bounce?: never }
  | { readonly type: 'spring'; readonly duration?: number; readonly delay?: number; readonly bounce?: number; readonly timing?: never }
```

**Merge across layers** (group, nested group, participant; the scope's root default is timing,
ease-out, 0.35 s, delay 0). Each layer, outermost first:

- `type: 'spring'` selects the spring kind; `timing` or `type: 'timing'` selects the timing kind;
  a layer with neither inherits the current kind;
- a kind switch drops the previous kind's own fields (`timing`, `bounce`) and keeps nothing but
  `delay`;
- `duration` never switches the kind: a child's `duration: 0.3` under a group spring makes a 0.3 s
  spring;
- `duration`, `timing` and `bounce` override within the kind; `delay` merges on its own.

After the merge, a spring without `duration` takes 0.55 s, and `bounce` defaults to 0. The merge is
one function in `motion.ts`, used by the vanilla scope and by the React adapter.

**Validation** is synchronous, throws `ANI_INVALID_OPTIONS`, and runs before any state changes, on
each layer and on the effective motion:

- timing: finite `duration ≥ 0` (`0` is a synchronous jump);
- spring: finite `duration > 0`;
- both: finite `delay ≥ 0`;
- `bounce`: finite and strictly inside (−1, 1), never on a timing layer; `timing` never on a spring
  layer;
- a timing must have a finite initial slope `e′(0)` (§5.2).

The types say what an option is called, its kind and which layer takes it, so run time checks numbers
and combinations only.

A refused track (the settle cap of §5.3, or no reduced-motion fit, §9.4) snaps its node, and a run
in which no track ran but a node was refused by reduced motion resolves `'reduced'` (§9.3).

**Comparison** in the keep test is by effective value after the merge (§5.7).

An application says how elements move with `transition` (`ani.spring(...)` or `ani.curve(...)`) and
`delay`; `motion` throws `ANI_INVALID_OPTIONS`. `transition.ts` turns the two into the engine's own `LayoutMotion` where they
are given, once; a frame does no more work for it.

### 5.2 Timing track

Each node animates four channels: the **origin point** (the box point under its
`transform-origin`, kept as a fraction of the box) and the size. With `τ = (elapsed − delay) / D`,
`D` the duration and `e` the timing curve:

```
c(τ) = A + (B − A)·(1 − e(τ)) + k·τ·(1 − τ)²,   k = v·D + (B − A)·e′(0)
```

- `c(0) = B` and `c(1) = A` for every timing.
- `k` carries the incoming velocity `v` of a node that is **moving** at the flush (a retarget, a
  handoff from a moving node, a release): `dc/dτ(0) = v·D`, so `c′(0) = v` exactly. A node **at
  rest** has `k = 0` and its path is exactly the timing curve. `k` is not clamped: the bump
  `k·τ·(1 − τ)²` (at most `4|k|/27`, at τ = 1/3) is the carried momentum. For the same release
  velocity its peak excursion is `(4/27)·2π·e ≈ 2.53` times a critically damped spring's, which is
  fine for retargets between nearby targets; a flick wants the spring (§5.3).
- **Size floor.** A size channel never drops below one pixel, or below its smaller endpoint when
  that is under one pixel; the path is floored where the carried velocity or a timing overshoot
  would take it lower. `c′(0) = v` still holds; this is the only place a channel deviates from its
  equation.
- **Delay** applies to a node at rest at the flush: before it, the channels hold B. A node moving
  at the flush starts its new track at once, so its velocity is never dropped.
- A curve that starts vertically (a bezier with `x1 = 0` and `y1 ≠ 0`, or a custom one whose initial
  secants do not converge) throws `ANI_INVALID_OPTIONS` when the option is given: `k` must be
  finite.

### 5.3 Spring track

Per channel, with displacement `x₀ = B − A`, incoming velocity `v₀`, perceptual duration `D` and
bounce `b`: `ω₀ = 2π/D`; `ζ = 1 − b` for `b ≥ 0`, `ζ = 1/(1 + b)` for `b < 0` (Apple's model: mass
1, stiffness `(2π/D)²`). The channel is `c(t) = A + d(t)` with core's `physics.spring().at(t)`
displacement:

```
ζ = 1:  d(t) = (x₀ + (v₀ + ω₀x₀)t)·e^(−ω₀t)
ζ < 1:  d(t) = e^(−ζω₀t)·(x₀ cos ω_d t + ((v₀ + ζω₀x₀)/ω_d) sin ω_d t),  ω_d = ω₀√(1 − ζ²)
ζ > 1:  d(t) = c₁e^(r₁t) + c₂e^(r₂t),  r₁,₂ = −ω₀(ζ ∓ √(ζ² − 1)),  c₁ = (v₀ − r₂x₀)/(r₁ − r₂),  c₂ = x₀ − c₁
```

- **Exact velocity.** It is stateless, and `d′(0) = v₀` on every channel: origin point, size and
  anchor offset. A retarget from the presented `(B, v)` with the same parameters is the
  superposition model of UIKit and SwiftUI. Delay and the size floor follow §5.2.
- **Settle.** The track's settle time `T_s` is the first time after which every channel stays
  within 0.1 px of its target and its speed within 1 px/s, computed once at plan and exactly from
  the closed form: the closed-form envelopes bound it, and the last exit from each tolerance is
  found between the response's zeros and extremes, where its magnitude is monotone (an envelope
  alone ends an underdamped run up to several frames late). The track's `T_s` is the latest over
  its channels, edge offsets and anchor offsets (`settle.ts`). An edge equal to its channel's
  origin is not asked. Of the states let go at rest only the largest is (with those within 10⁻⁶ of it): they are
  one response at different sizes, and a larger one settles later. The others are ranked by a closed-form decay envelope (at half the
  tolerances) and asked of core highest first; each later one is first bounded tightly (the last
  exit of the closed-form response from its tolerance shrunk by 2⁻²⁰, found per regime between the
  response's zeros and extremes) and asked only while that bound is above the running latest.
  Both bounds read the regime from core's own `dampingGap` and core's tolerances and cap
  (`@freestylejs/ani-core/adapter`). Within 10⁻⁴ of critical damping, from either side, the
  response is bounded in core's basis (`(|a| + |c|·t)·e^(−rt)`, no phase). An overdamped spring
  whose modes decay more than 10⁸ apart (bounce within about 2·10⁻⁴ of −1), and a state whose
  readings could overflow, are not bounded: they are always asked. A bound is never below the exact settle, so a skipped query cannot change the latest, and the
  result is bit-identical to asking every query. A plan of a box that moves and resizes asks
  about one exact settle. At `T_s` the channels are set to A exactly (a final step under 0.1 px). Example: 300 px,
  `D = 0.55`, bounce 0, `v₀ = 0` settles at **0.918 s (1.67 D)**; the documentation example is an
  executable test.
- **Settle cap.** If `T_s > 10 s` at plan (bounce near 1 with a long `D`), the node snaps
  `'unsupported'`, with diagnostic `spring-timeout` and a dev warning naming the parameters.
- **Perceptual timeline.** `p(t) = min(1, s(t)/s(D))`, with `s(t) = 1 − (1 + ω₀t)e^(−ω₀t)` and
  `s(D) ≈ 0.986399`; `t` is the lead's elapsed time after its delay. It is monotone, exactly 1 at
  `D`, and independent of bounce. It drives the crossfade opacities, the radius blend and
  presence's release hold for a spring lead, so all three finish at the perceptual duration. A
  timing lead uses `p = clamp(e(τ), 0, 1)`.
- **Completion.** `flush()`/`update()` resolve at physical settle, when owned styles are restored:
  later than the perceptual end (0.918 s vs 0.55 s in the example). The docs say so, and recommend
  not gating UI on the promise for springs.
- **Placement.** The closed forms, `settleTime`, `perceptual` and the decay projection a gesture
  layer needs (`decay(v, rate)` = `v·r/(1 − r)` per ms, UIKit's 0.998 normal rate) are core's pure
  `physics` module. Layout imports them; the independent test oracle does not (§11.1).

### 5.4 Modes

| `layout` | Origin point | Size |
|---|---|---|
| `true` (default) | animates | animates |
| `'position'` | animates | pinned to A (counter-scaled under a scaling parent) |
| `'size'` | pinned to A | animates |

### 5.5 Projection

For node `n` with drawn (visual) box `V(t)`, box `X = Qₙ(Lₙ)`, origin `O` (both in the local frame)
and parent full map `Mπ` (§3.2), per axis:

```
V′ = Mπ⁻¹(V),   s = V′_w / X_w,   t = V′_x − O_x − s·(X_x − O_x),   Mₙ = Mπ ∘ Pₙ ∘ Qₙ
```

The track's origin fraction is `(O_x − L_x) / L_w`, the transform origin's place in the box (an
affine `Qₙ` keeps it). Depth is unlimited.

`O` in the projection (and in `Qₙ`, and wherever a drawn rect is divided back to `Lₙ`) is the
origin the browser *applies*. Chromium and Gecko apply the computed origin. WebKit applies an
origin's percentage to the border box snapped to device pixels, `round(L_w·dpr)/dpr`, so a
fractional box drawn at scale `s` lands `|s − 1|·δ` off (δ < 0.5/dpr px) if the computed origin is
used. Where the probe of §4 finds snapping, the percentage part of each origin axis is read from
the Typed OM computed value (`computedStyleMap()`, which keeps `%` and `calc()`) and applied to the
snapped box. The track's origin fraction stays the computed one: only the projection follows the
browser.

`Mπ` is the parent's map in the node's own flush space (§3.2). Every full map is the map that
carries `Lₐ` onto the drawn box, so it needs no chain. Let `Ωₐ` be `a`'s full map with every
ancestor's own frozen inner map. A node whose flush saw ancestors `a` with other presence matrices
(a *layer*, `Γₐ = Qₐ⁻¹ ∘ Qₐ′`) uses `Mπ = corr ∘ Ω_parent`, where `corr = Π Ωₐ ∘ Γₐ ∘ Ωₐ⁻¹` over its
layers, root first, and `Ωₐ = corrₐ⁻¹ ∘ Mₐ`. The cost per frame is O(N) map arithmetic, plus a
constant per layer. Every participant under an animating ancestor is solved each frame (a node
whose own box did not move keeps `V = A` and is counter-projected), so nesting never distorts it.

### 5.6 Anchor

`layoutAnchor {x, y}` (0–1) replaces the origin channels with an offset:

- **Placement.** Every frame, the node's anchor point is placed on the parent participant's drawn
  anchor point, plus the offset. The parent is taken as the node's own flush space draws it (§3.2,
  §5.5), and the keep test (§5.7) compares the offset target with the parent's A in that space.
- **Offset path.** The offset moves from the initial discrepancy to the final one on the node's own
  timeline, by the node's motion kind (§5.2 or §5.3), including its delay and its velocity term. A
  moving node carries its velocity relative to the parent's anchor point, so an anchored retarget
  keeps its visual velocity. The offset is zero when the anchor points coincide.
- **When it moves.** An anchored node has moved when its size or its offset changed by at least
  `threshold`, and whenever its parent moves. A running anchored track is kept only while its size
  target and offset target are unchanged.
- **Without a parent participant** the anchor is ignored: the node animates by its `layout` mode.

### 5.7 Interruption and the keep test

A new flush while tracks run never reads animated state as truth. With `'raf'`, a running node's B
is its measured box from the fresh capture and `v` its analytic velocity at `t_k` (§4.2), both seen
through the presence layers of this capture: a presence `transform` that changed since the last
flush changed what the user sees. Each pose is recovered *with its rate* from the presented box and
velocity, and recomposed through the current maps (maps with time derivatives compose exactly by
the product rule), so a parent's motion stays a translation of the child whatever the child's own
scale became.

**Keep test.** A running track is kept only when

1. its new A equals `L_k` (§4.2) within `threshold`, judged under the presence matrices its track
   was planned with (a presence `transform` that changed since is a visual layer, not a move); and
2. its size target equals its previous size target within `threshold`; and
3. its track options are unchanged by effective value: `layout`, `layoutAnchor`, `radius` and the
   merged motion (`{}` equals `{ delay: 0 }`; a curve compared by its class and parameters in any key
   order, so an inline `ani.curve(...)` equals the previous render's).

A presented scroll or layout shift moved `L_k` and A together, so the track is kept. A change in the
commit's own task (the mutation, an unpresented scroll) moved A only, so the node retargets from
`(B, v)` (D3). A presented resize of the box changed its size target, so the node retargets from
`(B, v)`, which keeps the first frame exact.

**Re-expression of a kept track.** With `δ = A_new − A_old` per axis (both rest boxes, each in its
own flush's view space), a kept track takes exactly one of three paths:

Every path is judged by **what the user sees**. No rest-space epsilon and no model of the
ancestor maps decides that a track may be left alone.
- The flush reads each running node's raw rect `D` before any write, under its pose as last
  written. With the commit applied, `D` is where the next frame would draw the node if its track
  were left untouched.
- `J = D − B` is therefore the **measured jump** on every edge, through whatever maps are above
  the node, supported or not.

1. **Unchanged** when `|J| < 0.01 px` on every edge (both origins and both sizes). Leaving the
   track alone draws the next frame where the user saw the node.
   - **What is kept.** The node's pose timeline: its own `translate` and `scale` as functions of
     time, with timing, elapsed time and velocity.
   - **What is refreshed.** Like every node, it takes this flush's `Lₙ` and `Oₙ` (§3.2). Its track is
     re-expressed through this flush's maps so that it writes exactly the poses it would have
     written, and every node planned in this flush composes with this flush's geometry of its
     ancestors.
   - **Under a re-planned parent.** When a nested node's participant parent kept its rest box
     position and only changed its size, the node's `J` is also judged in the parent's drawn frame:
     its offset from the parent's drawn corner, in the parent's drawn units, at capture and at this
     flush, from the rects already read. Under a pose with a scale that parent's origin moved with
     its size, so its last written pose draws the node elsewhere although nothing of the node
     changed: that part of `J` is the parent's re-plan, not the node's jump. A parent whose box
     moved is the commit's own change, and `J` decides (path 3, J-032). Such a node, whose A
     did not move, keeps its own view-space track on every axis at its own view size, whatever its
     positioning or transform-origin, counter-projected through the parent's new map (H18-B).
     "Did not move" is judged against `L_k`, not against the numbers the track was planned with: a
     presented scroll carried both, and the track goes on carried by it. That track has to be what
     the user sees. Where B is off it by `threshold` or more (a scroll under an ancestor with a live
     scale, a pose timeline that outlived its parent's), the node is retargeted from `(B, v)`.
     Without a capture only a track that still ends at A is known to be what is presented.
2. **Translated** by `δ` when the translation is provably exact: at `t_k` every participant
   ancestor's pose has scale 1 on both axes (no ancestor track or hold is changing a scale), and
   every participant ancestor's inner-map scale is the one the track was planned with, and the size
   part of `J` is below `threshold` on both axes. Then the node's drawn box moved by exactly the rest-space `δ` (the composed linear map from its layout
   box to the screen is the same at rest and at `t_k`), so translating its origin channels (and
   its anchor offset target, unchanged) by `δ` moves the drawn box by exactly `J`.
   - Path 2 is reached only when `|J| ≥ 0.01 px`, that is, for the commit's own change, and the
     keep test bounds it below `threshold`. So the drawn box takes that sub-threshold change at
     once, as any sub-threshold change does (§5.1), and the timeline is not restarted.
   - The keep test compares sizes at rest. A box on its way from 600 px to 20 px is drawn up to 30
     times its size at rest, and so is what that size changes by: 0.9 px would show as 24 px. So
     the size is judged once more as it is drawn, and such a node takes path 3.
   - Shape, timing, elapsed time, velocity and size channels are unchanged. It lands exactly on
     `A_new`, and it keeps the ancestor matrices it was planned with (§3.2).
3. **Retargeted from `(B, v)`** otherwise. Under an ancestor whose scale is live, the camera moved
   the drawn box by `k·δ`, not by `δ` (a 20 px presented scroll inside a parent at scale 0.5 moves
   the child's B by 10 px while `A_new − A_old` is 20 px), so no translation of the old track is
   exact. The node is planned now from its measured presented box and analytic velocity toward
   `A_new`, in this flush's space: the first frame is B and velocity is continuous (invariant 4).

With an aged capture or no capture there is no B and no `J`. §4.4 decides those flushes.

A node planned now starts in this flush's space.

`layoutId`, `layoutCrossfade` and `layoutDependency` act at the flush and never restart a track. A
reduced-motion mode that changed since a track was planned (§9.4) re-plans it at the next flush from
its presented box, carrying its velocity. WAAPI supplies no `v`; within its flat position-only shape
the same keep test applies (§10).

### 5.8 Shared `layoutId`, crossfade and handoff

- Per id the scope keeps one **lead** (newest connected, non-exiting registrant) and at most one
  **follower** (a registrant exiting under presence).
- **Handoff.** When the lead changes because the previous lead departs (exits under presence, or
  leaves the scope), the new lead's B and velocity are the departing node's presented box (from
  this flush's capture, in this flush's view space) and its analytic velocity. This holds even when
  the new lead was already registered. A previous lead that is still live and not exiting does not
  hand off (duplicate id).
- **Retained boxes.** A removed lead's last presented box, radius and velocity (the velocity only if
  its own track was moving, not holding a delay) are retained for `retain` seconds (default 1)
  of the group's clock after its removal, in view space as measured. The next flush uses them as they are: the new lead
  flies from where the old one was last seen on screen.
- **Who leads before a flush.** A capture makes the newest drawn registrant of an id its lead where no
  flush has recorded one and nothing is retained for it. So the first change of a group that no
  framework flushes after a mount hands over as every later one does.
- **Nothing to fly from.** A departing box that cannot be drawn at the new lead's size (no width or
  no height, as of one with `display: none`, or beyond 50 times, §9.1) hands nothing over: the lead
  appears at A.
- **Actively scrolling source.** A scroll container (or the document) is **active** from its first
  `scroll` event until its `scrollend`, or until it has sent no `scroll` event for 150 ms: a scroll
  under way sends one a frame, and a `scrollend` does not always come. Safari before 26.2 has none,
  and no browser sends one for a scroll position that changed because the content became shorter or
  the container stopped scrolling. A handoff, or a reparent of a participant, whose departing
  node is inside an active container while the new lead is outside it, does not fly: the lead
  enters as a presence enter (or appears at A when it has no presence), with diagnostic
  `handoff-scroll-active`. The listeners are one passive capture-phase `scroll` and `scrollend` pair
  per event root: the `Document` and every `ShadowRoot` on a participant's flat-ancestor chain
  (each walked node's root and each assigned slot's root, collected by the walks of the capture and
  the flush, with no reads). They are armed while the scope has a shared participant. Disarming is
  checked once at the end of the task (a microtask), so a lead removed and re-added in one task
  keeps them; a real disarm clears the active state. Each event records its target, with no
  reads. For a reparent, the departing node is the participant as captured and the new lead is the
  same participant at the flush. When the departing node is in the document scroller and the new
  lead is viewport-fixed, the lead is outside it. The test runs on this path only, and for a
  reparent only on a participant whose own flat parent changed since its capture. It is the
  lead's `offsetParent` walk; then the computed `position` of the walk's elements, read from its
  end backwards: the lead is viewport-fixed when one is `fixed`. Gecko gives a fixed element the
  body as its offset parent, so the fixed element need not be the walk's end. Every
  `offsetParent` read is counted in `stats.parents`, every computed-style read in `stats.styles`.
- **Crossfade** runs only when the lead changed in this flush, the previous lead is exiting under
  presence, the box moved by at least `threshold` (or the pair is reversing, below), neither node
  sets `layoutCrossfade: false`, and focus is not inside the follower (§8). Both nodes draw at the
  lead's box; the follower takes it as its own flush space draws the lead (§3.2, §5.5): its
  ancestors as its flush saw them, every other presence as the lead was drawn with. Only the layers
  at the follower's ancestors that also draw the lead convert, `corr_f ∘ corr_l⁻¹` over those; a
  lead outside the follower's layered parent is taken as is. A continuing follower keeps the space
  of the flush that started it, like a kept track.
- **Opacity.** With the lead's progress `p` (§5.3: perceptual for a spring lead, eased for a timing
  lead), `in(p) = circOut(min(1, p / 0.5))`, `circOut(x) = √(1 − (1 − x)²)`, and
  `out(p) = clamp((p − 0.5) / 0.45, 0, 1)`. The lead draws `L = from_L + (1 − from_L)·in(p)` and the
  follower draws `F = from_F·(1 − out(p))`. A new handoff starts with `from_L = 0` and `from_F = 1`,
  so an opaque new pair has source-over coverage `1 − (1 − L)(1 − F) = 1` at every frame.
- **Nested pairs.** Opacities multiply down the tree, so a pair whose lead is inside another
  pair's lead and whose followers are inside that pair's followers is drawn at `L_inner·L_outer`
  over `F_inner·F_outer`. A pair that starts while such an enclosing pair fades takes the
  enclosing pair's fade clock (its lead's law, time origin and elapsed time) instead of its own
  lead's: both `in` phases then complete before either `out` phase begins, and the pair's coverage
  stays 1 whatever the first frame's length (a nested lead moving at the flush would otherwise
  advance its fade by that frame's `dt` while the enclosing pair starts from rest, §4.5). Its own
  `from` values are kept; a fade already running is never re-timed.
- **Inert follower.** The exiting follower is set `inert` from the crossfade's first frame and
  restored byte-identically if it re-enters (reversal) or when presence unmounts it (§6, §8).
- **Reversal.** When the new lead is the follower of the running crossfade (a menu reopened while it
  closes), the pair keeps crossfading however little it moves. `from_L` is the opacity the new lead
  currently shows and `from_F` is the opacity the new follower currently shows: neither layer pops,
  no box jumps, and pair coverage cannot decrease from the reversal frame.
- The follower draws at the lead's track until that track ends (the lead's clamped track under
  `{ maxDuration }`, §9.4), then is held at opacity 0 at the lead's final A until presence unmounts
  it. A `'jump'` pair has no track: the follower is held at opacity 0 at the presented box B where
  the fade ended. Presence's release waits for the crossfade to end (`p = 1`). Nothing pops back to
  opacity 1. A cap or the kill switch ends a live crossfade the same way: a cap is a degradation, not
  the author's removal, so the exiting follower is not restored while it is still mounted.
- A lead retargeted during its crossfade (same lead, A moved) keeps the fade: its timeline, the
  follower's and the release stay one; the lead gives its opacity back when the fade ends, not when
  its new track ends.
- If presence animates `opacity` on a crossfade node (its `present` record names `opacity`), the pair
  hands off without a crossfade and a development warning is printed.
- Two live, non-exiting nodes with one id print a development warning; the newest leads and the
  other animates on its own.

### 5.9 Radius

Radius is on for a participant with `radius: true`, and for one with a `layoutId` that omits
`radius`; `radius: false` turns it off. A participant with radius on uses the author's four corner
radii of A at every flush. When layout does not own a corner, its computed value is read with the
node's other computed values. While layout owns it and its inline declaration still holds layout's
own `!important` write, the authored length captured when ownership began is reused instead;
percentages and `calc()` keep their length components and resolve against the current CSS box. A
plain inline author replacement recognised by §6 becomes the source from that flush onward. Each
corner is written as `r·A_w/V_w` / `r·A_h/V_h` (elliptical radii), so corners keep their on-screen
radius under any total scale. The declaration is restored on settle.

A shared `layoutId` handoff blends the on-screen corner shape when both the departing node and the
new lead have radius on. Per corner and axis, `ρ_A` is the new lead's authored radius resolved at A
and `ρ_B` the departing node's on-screen radius at the flush, from: (1) a driven departing node's
currently drawn `ρ`; (2) the consumed fresh capture, for a resting node; (3) its retained radius,
for a removed lead. With no valid source (an aged or missing capture for a resting node) there is
no blend: the lead draws `ρ_A`. On the new lead's timeline `ρ(p) = ρ_B + (ρ_A − ρ_B)·p`, with `p` of
§5.3. During a live crossfade both layers draw the same `ρ(p)` and each converts it with its own
`A_w/V_w` or `A_h/V_h`, so their silhouettes are identical.

A retarget or reversal during a radius blend starts the new blend from the `ρ` currently drawn; at
`p = 1` the lead draws exactly `ρ_A`, so ending the blend, settling and restoring introduce no radius
jump. There is no blend when either side has `radius: false`. Flushes add no radius-only
measurement, and frames add no DOM read.

### 5.10 The drive seam

**Surface** (layout-owned types; `@freestylejs/ani-gesture` imports no layout type and declares no
port: its recognizers report numbers, and the caller passes them to this surface):

```ts
interface LayoutDriveVector { readonly x: number; readonly y: number }   // view-space CSS px (per s for velocities)
type LayoutDriveState = 'held' | 'released' | 'cancelled' | 'invalidated'
type LayoutDriveResult = 'ended' | 'interrupted' | 'invalidated' | 'disposed'
interface LayoutDriveHandle {
  readonly state: LayoutDriveState
  readonly velocity: LayoutDriveVector        // drawn origin velocity at take (0 at rest)
  move(offset: LayoutDriveVector): void       // drawn origin = take point + offset
  release(velocity?: LayoutDriveVector): Promise<LayoutDriveResult> // hand back with this incoming velocity (default 0)
  cancel(): Promise<LayoutDriveResult>        // hand back to the slot with zero velocity
}
interface LayoutDrive { take(element: HTMLElement): LayoutDriveHandle }
```

**Completion.** `release()` and `cancel()` return one promise per handle. It resolves once with a
`LayoutDriveResult` (the vocabulary of `LayoutReport` and core's `RunResult`) and never rejects:

| Result | When |
|---|---|
| `'ended'` | The landing track settled at the element's layout, or landed at once (reduced motion `'jump'`, a reduced no-fit, an explicit zero-duration jump, or nothing to land: a zero velocity with the presented origin and size at A's within the hold tolerances and no descendant residual running, which restores the element in the `release()` task). |
| `'interrupted'` | A later flush retargeted the landing, or a new `take()` caught it. |
| `'invalidated'` | The hold ended without landing (an invalidating event of the table below: unsupported geometry, the kill switch, removal or unmount, `finish`, a handoff that made it a follower, a cap or an abort); the element is at its layout. |
| `'disposed'` | The scope was disposed. |

Repeated calls, and a call on a handle that is already terminal, return that same promise. A
handle that `take` returned already `invalidated` (the kill switch) resolves `'invalidated'`.
`LayoutDriveState` keeps describing the handle; the promise describes how the hold ended. The run
that moved A is reported by the `flush()`/`update()` that moved it.

**Commit before release.** When a gesture's end changes the layout (a detent, a reorder, a
dismissal), the state commit that moves A comes first and the release second, in the same task: call
`group.update(commit)` (or let the framework commit flush) without awaiting it, then
`handle.release(v)`. The release then starts toward the new A with `v`. A `release()` or
`cancel()` called while the scope's capture is open and not yet flushed starts toward the old A,
and the flush then retargets it from its presented state; development builds warn
`ANI_DEV_DRIVE_RELEASE_ORDER` once per handle.

**Translate-only.** A hold poses only the held node's origin (and its descendants' common
displacement `h`). It has no scale or size channel: a size the gesture changes is real CSS size,
which the per-frame held read takes into the hold (below). A scaled hold would re-raster text
mid-drag (§12) and is not provided.

**Responsibilities.** The gesture side, `@freestylejs/ani-gesture` (its authority is
`packages/gesture/ARCHITECTURE.md`; the React hooks are `@freestylejs/ani-react/gesture`), owns
pointer tracking and capture, recognition and its slops, arbitration between gestures, the
element's `touch-action` (written only where the author left it `auto`), the click after a drag,
velocity estimation and the cancel and fail reasons. Keyboard is not a pointer gesture: the
component owns key bindings and announcements in its own key handlers, the conversion to view-space
CSS px, and the mapping of the recognizer's handlers to this surface (`take` at `onPress`, `move`
with the translation, `release(velocity)` at `onEnd`, `cancel()` at `onCancel` or `onFail`). An
application may drive this surface from its own pointer code. Layout owns every style it writes.

**The lift reaches `move` before `release`.** For an active Pan or a held LongPress, an up
sample at a new position reaches `onChange` before `onEnd`. The component can call
`move(translation)` there before `release(velocity)`. An up sample at the last delivered
position needs no extra `move`. If the up sample takes a pending Pan past its slop,
the component gets the lift position in `onBegin` and can call `move` there. In each case
`onEnd` repeats the last delivered geometry (gesture ARCHITECTURE G-3.2, "The lift").

**State machine.**

| From | Event | To / effect |
|---|---|---|
| — | `take(el)`: `el` registered in this scope, connected, same document, engine `'raf'`, not held, no held ancestor or descendant, supported geometry | `held`. Origin channels freeze at their presented value (the take point); size channels keep their track, aimed at the take read's size target: a running track that ends at another size (an uncaptured resize of a moving node, §7.5) or the size of a kept pose timeline (§5.7) continues from the presented size at its current size rate toward that target, a timing motion over the time the replaced motion had left (its own duration when less than a frame is left), a spring by its own parameters, with no extra read; `velocity` = analytic origin velocity at the take (catching a moving card has no jump) |
| — | `take` violating a precondition | throws `ANI_INVALID_OPTIONS`, no state change |
| — | `take` of an exiting crossfade follower (§5.8) | throws `ANI_INVALID_OPTIONS` with diagnostic `drive-rejected` and development warning `ANI_DEV_DRIVE_FOLLOWER_TAKE`; the follower is inert and being removed, and its internal follower hold is not a drive hold |
| — | `take` while the runtime mode is `'snap'` (checked after the preconditions above, before the engine check, so also on a `'waapi'` scope) | returns a handle already `invalidated` (diagnostic `runtime-disabled`); the gesture moves nothing through layout |
| `released`/`cancelled` landing | `take(el)` again | the old landing settles at its current drawn box, the old handle becomes `invalidated` (its promise resolves `'interrupted'`), and a new hold starts from that box; only after every precondition and the current take geometry validate |
| `held` | `move(o)` with finite `o` | origin target = take point + `o`; applied at the next frame |
| `held` | `move`/`release` with a non-finite component | throws `ANI_INVALID_OPTIONS`, no state change |
| `held` | `release(v)` | `released`; normally the next frame starts the origin track from the presented origin of the last painted frame toward the current A with incoming `v`, its time per §4.5 (continuing the last painted frame's time when the hold is painted, or from rest at the release instant when it is not), under the effective motion and reduced-motion policy, and a size continuation not aimed at the current size target is re-planned from the current size and rate as at take; an explicit zero-duration/zero-delay timing jump outside a clock frame applies immediately. Descendants keep their independent residuals and ride `h` (below); they are not finished merely because the origin reached A. |
| `held` | `cancel()` | `cancelled`; as `release({ x: 0, y: 0 })` |
| `held`, `released`/`cancelled` landing | removal, `ownerDocument` change, `layoutKey` change, `dispose`, `finish`, kill switch, a failed support check of the held read, a running CSS animation or transition on `translate`/`scale` in the held subtree or a participant ancestor (`unsupported-geometry`), a flush over `maxNodes` (`'capped'`), a `'failed'` abort | `invalidated`; the node follows that event's rule; reads stop; the completion promise resolves `'disposed'` for `dispose`, else `'invalidated'` |
| terminal | `release`/`cancel` | no state change; returns the handle's completion promise |
| terminal | `move` | no-op, with development warning `ANI_DEV_DRIVE_TERMINAL_MOVE` once per handle |

- **Concurrency.** Distinct participants without an ancestor relation may be held at once
  (multi-touch). One element belongs to at most one live scope; `add` to a second scope throws.
- **Re-render while held.** A flush updates A, the size target and the options, never the held
  point. Release uses the latest effective motion and A.
- **React StrictMode.** The same-task ref detach and re-attach preserves a live hold, as it preserves
  registration.

**While held.**

- Layout stays the only writer of `translate`/`scale`. The hold is an orthogonal field on the node,
  not a new drive kind (the internal `'held'` kind of an invisible crossfade follower is unrelated).
- The held point is fixed on screen: `H = take point + offset`, in current view space. Each frame,
  in the clock's read phase before any write, the scope reads the held element's rect, divides out
  the pose it wrote last frame to get the presented layout box (§4.2), and solves the pose that puts
  the drawn origin at `H` through the parents' current maps, with the size channels' current values.
  This holds under any scroll, any animating parent scale, sticky and toolbar changes, with no events
  and no classification. A `layoutKey` restore (§4.7) moves presented boxes outside a frame and is
  not camera motion: a take of a node that a restore touched (on it or an ancestor) since the last
  frame baselines from its own take read, and the next held read of every live hold in its
  subtree takes no camera shift from it (a re-layout there is still taken in), nor does a release.
  The same holds for a take of a node that the author resized since the last frame without a capture.
  Its size channel goes on from the presented size too, and ends there when that is its home.
- **View spaces.** A flush plans in the view space of its own instant, and every box of its frame
  stays in it: A, the tracks, a hold's last drawn and last painted boxes, its landing. Only `H` is a
  point of the screen as it is now. `shift` is how far the camera has gone since that flush, and it
  is taken out of `H` at each solve. So what a later read gives in today's space (a take, a re-layout
  while held, the read of a release) joins the frame's space first, less the shift, and no box of a
  hold is moved by it. Counted twice, or in the one and not the other, a scroll moves the element by
  its whole length.
- **The camera at a take** is how far the element's origin is from where the last solve drew it. A
  re-layout of its own since then, with no capture, looks the same. So where an ancestor was drawn by
  the frame too, that one decides, at one more rect, read only when the element was not where the
  solve drew it or not of that size.
- **The camera at a flush.** The flush starts a new view space, and `shift` is 0 again. A held node's
  point is fixed on the screen, so no box of it is carried. What a landing has painted is carried by
  how far its rect had moved at capture under the pose the frame wrote, unless its offsets say that
  it was laid out anew with no capture. Its path is kept, carried to the new A, only where the camera
  alone moved A since, and where the user saw what the path drew; otherwise it goes on from the box
  presented at capture. So a scroll by itself never restarts a landing, and an uncaptured change of
  an ancestor never makes it jump.
- **Held read cost.** One rect per held element per frame. When that rect moved by more than
  0.01 px since the last frame, the scope also reads the element's integer `offsetLeft`/`offsetTop`
  (counted in `stats.layoutOffsets`) to tell its own re-layout from camera motion: a changed offset
  is a re-layout, which re-runs the held support check (its computed-style reads counted in
  `stats.styles`) and takes the new layout box and presented size into the hold. A presented size
  differing from the hold's size by more than 0.5 px is taken in as a resize in place, at a frame
  or a flush, through the whole map the last frame drew (the parents' maps included: the measured
  size in proportion to the drawn box's), so a held node under a scaling parent keeps its
  counter-projection.
  `release()` and `cancel()` take the same read once before they plan the landing, so its B is the
  origin of the last painted frame moved by camera motion only: a pose written since without a
  frame (a flush, a resize in place in the same task) was never on screen (§4.5).
- **Descendants ride one common displacement.** The held node owns one **inherited displacement**
  `h(t) = drawn origin(t) − rest origin(t)` (its origin as drawn minus the origin of its current A,
  both in current view space). `h` is a single function: the held point while held, and the held
  node's own origin track after release, until that track settles (`h = 0`). Every descendant
  participant, whatever its mode (`'size'` included) and whether or not it has a track, is drawn at
  `own(t) + h(t)`, where `own(t)` is its **residual**: its own track box, or its A when it has
  none. Its geometry relative to the held node therefore depends on its own residual only, never on
  how fast the shared displacement decays, so a 100 ms child cannot detach from a 500 ms parent.
- **At take**, each descendant's running track is re-planned as a residual from
  `(drawn box − h(t_take), drawn velocity − ḣ(t_take⁻))` toward its A, under its own effective
  motion, where `ḣ(t_take⁻)` is the held node's analytic origin velocity just before the take (the
  part of the descendant's motion it inherited from its ancestor's flight). Its drawn box is
  continuous at the take; from the take its drawn velocity is its residual velocity plus `ḣ`, so a
  caught card stops its content's inherited motion with it while their own relative motion goes on.
  A descendant with no track gets none (its residual is A) where it is drawn at `A + h` already.
  Under a flying parent one that did not move itself is drawn at its A, and `h` would take it away
  from there: it gets a residual from `A − h` with `−ḣ`, in the time of the flight the take caught.
- **At release**, the release velocity enters exactly once, as the held node's origin track's
  incoming velocity; descendants inherit it through `h` and their residuals receive none. The run
  ends when `h` and every residual have settled.
- **A flush while held or landing** plans a descendant's residual from its measured `(B − h(t_k),
  v − ḣ(t_k))`, with `h`, `ḣ` and the descendant's drawn velocity `v` (its residual's plus `ḣ`,
  not a product rule through the parent's presented map: its pose is solved to ride `h`) analytic
  at `t_k`, and keeps or retargets it by §5.7 on the residual. A descendant whose own residual
  ends first is drawn at `A + h` until `h` settles.
- **Bounds.**
  - *Compositor scroll.* During compositor-driven scrolling (wheel or trackpad while dragging) the
    held element can trail by up to one frame of scroll. The error does not accumulate. Touch drags
    stop the scroller's own fling, so they are unaffected.
  - *Held re-layout origin (`HOLD_OFFSET_QUANTUM = 1` CSS px).* The re-layout test compares integer
    layout offsets, so a fractional re-layout of a held node is read as camera motion up to the
    offsets' rounding. After any re-layout while held, the drawn origin is within 1 CSS px of `H`
    on each axis. The error is a one-off per re-layout and does not accumulate across frames or
    re-layouts. Rows L-DRIVE-GESTURE and S4 assert this named bound (`dom.ts`); measured at DPR 1, 2
    and 3 in Chromium and WebKit, the drawn error is at most 0.27 px. A parent-relative rect read
    (the element's rect less its written pose and its `offsetParent`'s rect) is exact in a flat
    parent, but it reads a scroll of any container between the element and its `offsetParent` as
    layout (the S4 row measures the whole scroll misread), so making it camera-correct needs a read
    of every such container per held re-layout; the integer offsets are scroll-independent and stay
    (O7, 2.E).

**Release and reduced motion.** The held phase is direct manipulation: `move` stays 1:1 under every
reduced-motion policy, and a policy change while held never ends the hold. The policy applies at
`release`/`cancel`: `'jump'` lands at A with no motion; `{ maxDuration }` clamps per §9.4;
`'ignore'` plays the full motion. With the spring the landing is physical; with a curve the
momentum term carries `v`. A release with no layout change springs back to the slot, so the gesture
needs no animation code.

## 6. Property ownership on one element

This table is the default `'raf'` ownership contract. WAAPI writes no inline style: its flat
position-only track is an `Element.animate()` effect on `translate` (§10).

| Property | Owner | Rule |
|---|---|---|
| `overflow-anchor` | Layout, only under the S2 fallback (§11.4) | Written `none !important` on every driven participant, scroll containers included, with its first pose write; the authored declaration is restored byte for byte at settle. The WAAPI engine writes no inline style: it carries `overflow-anchor: none` in every keyframe of the node's animation instead. |
| `translate`, `scale` | Layout | Authored values (inline or stylesheet, e.g. Tailwind `translate-*`, `hover:scale-105`) are composed (§3.2), frozen for the run and restored byte for byte. Layout writes them `!important`; an author's inline write during the run (React re-rendering a `style` prop) replaces that declaration, so it is recognised by its priority and taken in at the next flush or settle: the run keeps its frozen composition and the author's value is what the settle restores. A CSS transition configured on them (`translate`, `scale` or `all`) or a running CSS animation of them snaps the node `'unsupported'` with a development warning naming the fix (e.g. Tailwind `transition-colors` instead of `transition`). |
| `transform` | Presence and Core | Part of the inner map (§3.2); never written by layout. |
| `transform-origin` | Author | Read once per flush for active nodes (with its Typed OM value where the browser snaps the reference box, §5.5). |
| `opacity` | Presence; layout only for a crossfade pair | §5.8. |
| `border-radius` | Layout when radius is on (§5.9) | A resting shared participant is read-only snapshotted at capture (§4.1); capture does not take ownership. Saved when layout first owns it (also when `radius` turns on mid-run), then frozen as the authored radius while the inline declaration still holds layout's own `!important` write. An author's plain inline replacement is recognised by priority, used from the next flush and restored on settle. Turning `radius` off gives the corners back at once. |
| `will-change` | Layout, only with `promote` on a node layout moves, when the element has no inline `will-change` | Saved empty with the drive (§4.3) and written `translate, scale !important` with its first pose write, so the compositor layer exists before the first moving frame; restored (removed) with the drive's other declarations at settle, at a hold that ends without landing, on removal, abort and dispose, and at the next frame after `promote` turns off. A hold keeps it: layout moves the node every frame of the hold. An inline `will-change` already there (the author's, or a gesture's press promotion, gesture G-5.9) is never written over; one written over layout's mid-run is taken in as authored (§6) and layout stops writing it, so no writer restores a hint another writer already gave back and no layer outlives the motion. The `'waapi'` engine writes none: the browser promotes its animations. Turning `promote` on mid-run applies from the node's next flush that starts or retargets it, or its next take. |
| `inert` attribute | Layout, only on an exiting crossfade follower | Saved (present or absent, and its value) when the crossfade starts; restored byte-identically on reversal, on unmount, on abort and on dispose. |
| `rotate`, skew, non-translation ancestor transforms | Author | Detected by the support check (§4.2) and the computed-value classifier (§9.1): the subtree snaps `'unsupported'`. |

Presence and layout meet only inside the package: `createPresence` registers its element, its
exiting phase, whether its record names `opacity`, and a release hold (`presence_link.ts`).
Adapters see none of it. The element is exiting from `exit()` until `enter()` or its unmount: an
exit that ended (`'exited'`, `'timeout'`) while the element is still mounted is still leaving, so a
flush that pairs it after a reduced-motion exit already ended makes it the pair's follower (§5.8),
never a second live node with its id.

**popLayout.** In the render where a child stops being present, `usePresence` measures where it is
drawn and what a box in its place would be drawn with: three points, set beside it for that one
read, tell where the browser counts an absolute box from and how it scales, turns, zooms and scrolls
it. Nothing is asked of the ancestors by name, so a browser's own rule for a containing block holds.
The child's own transforms are taken back out, and it keeps them. The commit lifts it to
`position: absolute` at that box, before the flush, so siblings are measured without the gap and move
from t = 0. Where the points fall together (a scale of 0, or no layout at all) the block is taken as
drawn straight. A block that itself moves as it gets shorter takes the child along.

### 6.1 Ownership between layout and an engine

An engine is any code that writes styles of an element every frame (a follower, a channel-driven
renderer). It shares an element with layout only by the split below, which restates the table of
§6 for its author.

- **Reserved from engines on a participant:** `translate`, `scale`, `border-radius` while `radius`
  is on, `overflow-anchor` under the S2 fallback, `will-change` while layout's `promote` owns it, the `inert` attribute on an exiting crossfade
  follower, and `opacity` of a crossfade pair or of an element under presence. Reservation is not
  write authority, which the table of §6 assigns per property: layout writes `opacity` for an
  active crossfade. When presence animates `opacity`, §5.8 skips the crossfade and presence writes it.
  The engine leaves these reserved properties to their assigned writers.
- **Engine-owned:** `transform`, the `opacity` of an element that is neither under presence nor in a
  crossfade pair, `filter`, `clip-path`, custom properties and every property the table of §6 does
  not list. Layout never writes them.
- **Composition is multiplicative.** CSS composes `translate · rotate · scale · transform` (§3.2), so
  an engine's axis-aligned `transform` on a participant (translation and scale) is part of its inner
  map `Qₙ` and sits inside layout's pose: the drawn map is `Mπ ∘ Pₙ ∘ Qₙ`. While it animates during
  a run it is a visual layer that layout does not convert (§3.2). A rotation, skew or 3D component
  snaps the subtree `'unsupported'` (§4.2), and a non-participant ancestor of a participant may only
  translate.
- **One measured diagnostic.** A write of a layout-owned property that is not Ani's, on a
  participant with a live track, in a form layout cannot take in as the author's value, warns
  `ANI_DEV_LAYOUT_OWNED_WRITE`, and so does a foreign change of the `inert` attribute of a follower
  that layout holds (§7.6). A plain inline replacement of a declaration layout writes is the
  author's replacement of §6 (taken in at the next flush or settle), not such a write.
- **No bridge.** Layout has no call that hands an element to an engine or an engine to layout. Input
  crosses the seam through `take`, `move`, `release` and `cancel` (§5.10); otherwise layout and an
  engine meet on one element only through this split.

## 7. Public API

The vocabulary is Motion's (`layout`, `layoutId`, `layoutAnchor`, `layoutCrossfade`,
`layoutDependency`); how a thing moves is said with `ani`'s own definitions, in seconds.

### 7.1 Vanilla — `@freestylejs/ani-layout`

```ts
interface LayoutOptions {
  readonly layout?: true | 'position' | 'size'   // default true
  readonly layoutId?: string
  readonly layoutAnchor?: { readonly x: number; readonly y: number }  // 0..1
  readonly layoutCrossfade?: boolean             // default true
  readonly layoutDependency?: unknown            // optional narrowing
  readonly layoutKey?: unknown                   // semantic identity (§4.7)
  readonly radius?: boolean                      // default: true with a layoutId, else false
  readonly promote?: boolean                     // will-change while moved (§6); default false
  readonly transition?: Transition               // ani.spring(...) or ani.curve(...) (§5.1)
  readonly delay?: number                        // seconds; default 0
}

interface LayoutGroupOptions {
  readonly clock?: Clock                         // default defaultClock
  readonly transition?: Transition               // for every participant that says none
  readonly delay?: number
  readonly reducedMotion?: ReducedMotionPolicy   // default 'jump'
  readonly threshold?: number                    // px, default 1
  readonly maxNodes?: number                     // visible movers, default 300
  readonly maxParticipants?: number              // connected participants, default 2000
  readonly retain?: number                       // seconds, default 1
  readonly onSnap?: (element: HTMLElement, reason: SnapReason) => void
  readonly engine?: 'raf' | 'waapi'              // default 'raf' (§10)
}

type SnapReason = 'culled' | 'capped' | 'unsupported' | 'stale' | 'reduced' | 'disabled' | 'failed'

type LayoutStatus =
  | 'failed' | 'disposed' | 'disabled' | 'capped' | 'interrupted' | 'ended' | 'reduced' | 'stale' | 'no-change'

interface LayoutReport {
  readonly status: LayoutStatus
  readonly snapped: readonly { readonly element: HTMLElement; readonly reason: SnapReason }[]
}

interface LayoutStats {
  readonly captures: number
  readonly reads: number      // rects + offsets + layoutOffsets + styles
  readonly rects: number      // getBoundingClientRect calls
  readonly offsets: number    // offsetWidth/offsetHeight pairs
  readonly layoutOffsets: number // offsetLeft/offsetTop reads of live holds (§5.10)
  readonly styles: number     // computed-style reads
  readonly probes: number     // anchoring probes (§11.4 S2): one write, one reflow, one scrollTop read each
  readonly parents: number    // offsetParent reads of the viewport-fixed test (§5.8)
  readonly tracks: number     // running tracks
  readonly holds: number      // live holds
  readonly lastMovers: number // visible movers the last flush planned (§9.1 `maxNodes` headroom)
}

interface LayoutGroup extends LayoutDrive {
  add(element: HTMLElement, options?: LayoutOptions): () => void
  set(element: HTMLElement, options: LayoutOptions): void
  capture(): void
  captureAdded(element: HTMLElement): void          // post-mount baseline in an open capture
  flush(): Promise<LayoutReport>
  update(mutate: () => void): Promise<LayoutReport>   // capture → mutate → flush
  take(element: HTMLElement): LayoutDriveHandle        // §5.10
  finish(): void
  dispose(): void
  readonly disposed: boolean                            // true once dispose() ran
  readonly stats: LayoutStats
}

function createLayoutGroup(options?: LayoutGroupOptions): LayoutGroup

// `@freestylejs/ani-layout/adapter` (below), for adapters that merge their own layers
function createEngineGroup(options?: EngineGroupOptions): EngineGroup   // the group as the engine takes it: `motion`
function layoutMotioned(options: { transition?, delay? }): { motion?: LayoutMotion }
function mergeLayoutMotion(layers: readonly (LayoutMotion | undefined)[]): LayoutMotion  // kind explicit, defaults absent
function sameLayoutMotion(a: LayoutMotion | undefined, b: LayoutMotion | undefined): boolean  // by effective value
```

- `captureAdded(element)` is the public typed post-mount lifecycle port. In the same task's
  live, unaged, uncapped capture it measures a newly registered connected participant once,
  without re-reading existing participants. It is a no-op for an existing/already-captured or
  presence-managed participant, a disconnected/unregistered element, no live capture, or a
  scope over its participant cap. It never creates, refreshes or un-ages a capture and is not
  a substitute for `capture()` / `update()`. There is no symbol or compatibility fallback.
- `flush()` and `update()` follow core's run contract: the promise never rejects and resolves once
  per run. A run whose track is replaced by a later flush resolves `'interrupted'` at that moment;
  its untouched tracks keep running under the engine. Status precedence is §9.3.
- Invalid options throw synchronously with `ANI_INVALID_OPTIONS`, never inside a frame. A throwing
  `mutate` in `update()` discards the capture and rethrows.
- `layoutDependency`: when given and equal (`Object.is`) to its value at the participant's previous
  flush, the participant is left out of planning (it jumps, unreported).
- A scope is a namespace by itself, so the vanilla API has no `id`; the React `LayoutGroup`
  namespaces the ids of nested groups that share one scope.
- `stats` counts production reads only. The development checks of §7.5 read outside these
  counters, so a development build and a production build report the same `stats` for the same
  scene.
- **Entries.** The package has two entries. `@freestylejs/ani-layout` is the product API:
  `createLayoutGroup`, `createPresence`, `layoutRuntime`, `viewTransition`, `shareElement`,
  `retimeViewTransition`, the probes `supportsViewTransition` and `supportsLinearEasing`, and an
  explicit list of types; nothing is re-exported by pattern (no `export type *`).
  `@freestylejs/ani-layout/adapter` carries what a framework adapter needs and an application does
  not: `createEngineGroup`, `layoutMotioned`, `enteringStyle`, `ExitWatchdog`, `resolveMaxExit`,
  `mergeLayoutMotion`, `sameLayoutMotion`, `validateMotion`, `validateMotionLayers`,
  `reconcilePresence`, `settlePresence` and `hasDOM`. A helper that no entry needs
  (`activeViewTransition`, `reducedLayoutMotion`, `cssEasing`) is not exported.
- **The surface is pinned.** The declaration snapshot of each entry is built from the packed
  declarations by `scripts/surface.ts` and committed (`surface/layout.txt`,
  `surface/layout-adapter.txt`). The release rule (the basis, the bump floor with its additive-union
  case, removed entries and codes, the base and the changeset) is core `ARCHITECTURE.md` C-10.1 and
  applies to these entries unchanged; this package states no rule of its own. The package
  manifest has explicit `exports` and no `"./*"` pattern, and `ani-core` is a peer dependency.
- **One version group.** `ani-core`, `ani-layout`, `ani-react`, `ani-vue`, `ani-svelte` and
  `ani-solid` are released together under one version number, so the `/adapter` entries of
  `ani-core` and `ani-layout` are stable only within one release of the group. `ani-gesture`
  imports none of them and is versioned alone.
- **Frameworks.** Layout has two adapters, `@freestylejs/ani-react/layout` and
  `@freestylejs/ani-solid/layout` (§7.7). Vue and Svelte have no layout adapter and no layout entry:
  they use `createLayoutGroup` with `add`, `set`, `update` and `take` from their lifecycle hooks,
  shown by one recipe. An adapter for them is additive.

### 7.2 Runtime and diagnostics

```ts
type LayoutDiagnosticCode =
  | 'capture-less-flush' | 'capture-aged' | 'measurement-unsupported' | 'unsupported-geometry' | 'handoff-scroll-active'
  | 'spring-timeout' | 'participant-cap' | 'mover-cap' | 'document-mismatch'
  | 'runtime-disabled' | 'focus-in-follower' | 'drive-rejected' | 'reduced-no-fit'
  | 'callback-error' | 'internal-error'
  | (string & Record<never, never>)   // codes may be added; existing meanings are stable

interface LayoutDiagnostic {
  readonly version: 1
  readonly code: LayoutDiagnosticCode
  readonly scope: number              // stable per scope for the page's lifetime
  readonly run: number | null
  readonly engine: 'raf' | 'waapi'
  readonly action: 'none' | 'snap' | 'enter' | 'finish' | 'abort'
  readonly element?: HTMLElement
  readonly reason?: SnapReason
  readonly metrics: {
    readonly participants: number
    readonly rectReads: number
    readonly styleReads: number
    readonly springSettleMs: number | null
    readonly movers: number           // visible movers planned by this flush (0 outside a flush)
    readonly maxNodes: number         // the scope's mover budget; headroom = maxNodes − movers
  }
  readonly error?: unknown
}

interface LayoutRuntime {
  readonly mode: 'animate' | 'snap'
  setMode(mode: 'animate' | 'snap'): void       // every explicit and implicit scope
  onDiagnostic(listener: (event: LayoutDiagnostic) => void): () => void
}
const layoutRuntime: LayoutRuntime
```

| Code | Emitted when | Action |
|---|---|---|
| `capture-less-flush` | A flush ran with no capture (§4.4); one event per reported node, or one element-less event when none is reported | `snap` |
| `capture-aged` | A flush consumed an aged capture, or a capture began inside a clock frame (§4.1, §4.4); one event per reported node, or one element-less event when none is reported | `snap` |
| `measurement-unsupported` | Reserved for the S1 fallback (§11.4): an engine whose measurement of a driven participant is invalid degrades that subtree as §4.4. The engine emits it on no supported engine | `snap` |
| `unsupported-geometry` | The support check failed (§4.2); one event per participant it snaps | `snap` |
| `handoff-scroll-active` | A handoff out of an active scroller (§5.8) | `enter` |
| `spring-timeout` | A spring's settle exceeds 10 s (§5.3) | `snap` |
| `participant-cap` / `mover-cap` | `maxParticipants` / `maxNodes` exceeded (§9.1) | `snap` |
| `document-mismatch` | An adopted participant was unregistered (§4.6) | `finish` |
| `runtime-disabled` | A flush's movers or a `take` met mode `'snap'`: one event per mover (and per live mover at `setMode('snap')`), or the taken element | `snap` |
| `focus-in-follower` | A crossfade was skipped for focus (§8) | `none` |
| `drive-rejected` | `take` refused an exiting crossfade follower (§5.10); the call throws `ANI_INVALID_OPTIONS` | `none` |
| `reduced-no-fit` | Under `{ maxDuration }` no residual or release path fits (§9.4): the node lands at A, a release keeps its handle `released` | `snap` |
| `callback-error` | `onSnap` or a diagnostic listener threw (§9.2) | `none` |
| `internal-error` | A flush or frame aborted (§9.2) | `abort` |

- **Kill switch.** `setMode('snap')` takes effect synchronously in every scope: live tracks finish
  at identity with styles restored, holds become `invalidated`, pending reports resolve
  `'disabled'`, and later movers snap `'disabled'`. `setMode('animate')` restores normal planning
  from the next flush. An app wires it to remote config. It is distinct from reduced motion.
- **Cost.** None when nothing listens: payloads are built only for listeners. The stream works in
  production. Development builds additionally print the coded warnings of §7.5; production builds
  print nothing to the console.
- **Isolation.** Listeners run after the engine's state is consistent, each inside its own `try`. A
  throwing listener is reported as `callback-error` to the *other* listeners only, never back to
  itself and never recursively, and is rethrown asynchronously in dev.
- `onSnap` keeps its API surface; its calls become isolated the same way (each inside its own
  `try`, after the engine's state is consistent, §9.2).
- The runtime is a module singleton of the installed package copy.

### 7.3 React — `@freestylejs/ani-react/layout`

```ts
useLayout<E extends HTMLElement>(options?: LayoutOptions & { ref?: Ref<E> }): RefCallback<E>
<LayoutGroup id? clock? transition? delay? reducedMotion? threshold? maxNodes? maxParticipants? retain? onSnap? engine?>  // no DOM
useLayoutGroup(): { update(fn: () => void): Promise<LayoutReport>; finish(): void }
useLayoutTrigger(): void             // capture in render + flush in a layout effect, no participant
useLayoutDrive(): LayoutDrive        // a dispatcher (below)
<AnimatePresence initial? mode?: 'sync' | 'popLayout' | 'wait' custom? onExitComplete?>
usePresence(motion, options?): { ref, style, isPresent, custom }
usePresenceControl(options?: { maxExit?: number }): { isPresent, safeToRemove }   // §9.6, clock by its one-clock rule
```

- A participant with no `LayoutGroup` joins an implicit root scope: one per `(clock, document)`
  pair (the participant's `ownerDocument`), created lazily and disposed when its last participant
  leaves. A portal into another document joins that document's implicit scope (§4.6).
- The outermost `LayoutGroup` owns a scope. Nested groups join it: they namespace `layoutId`s
  (`id`) and supply `transition` and `delay`; scope options (`clock`, `reducedMotion`, `threshold`,
  `maxNodes`, `maxParticipants`, `retain`, `onSnap`, `engine`) are read from the outermost group
  only, and a nested group that sets one warns `ANI_DEV_LAYOUT_NESTED_GROUP_OPTION` (once per
  nested group). A change of a scope option
  recreates the scope (compared by value; `onSnap` is always the latest prop): the old scope's
  runs end at their layout, and the new scope's first flush has B = A, so that commit's own layout
  change does not animate and nothing warns.
- **Capture/flush ordering.** Each scope runs one phase machine (`flush_schedule.ts`): `idle`;
  `mount-pending` (a core group was created holding registrations, at a mount or by a re-creation
  that re-adds its participants; its capture is owed); `flush-queued` (a commit's layout effects
  queued the scope's one flush for a microtask); `flushing`. A render captures the before-boxes,
  except after a commit's layout effects and before its flush, where the open capture holds that
  commit's before-boxes and the render's capture is taken right after that flush (K14). The rule,
  at the one place a flush runs: **a flush never runs without the capture it owes**. A created
  group's capture is taken immediately before its first flush, whatever queued that flush (an
  `AnimatePresence` or a `useLayoutTrigger()` that commits before the first participant registers
  included), after every ref of the commit is attached, so that flush has B = A for every
  participant. `useLayoutGroup().update(fn)` runs a queued flush first, then captures, commits and
  flushes by itself; nothing queued or owed survives it. A render that React abandons after a
  commit's layout effects still leaves the capture it was owed open until the next flush.
- The nearest `transition` holds, with the `delay` around it where it says none: a participant's
  layer is merged over its groups' by the rule of §5.1 (the same function as the vanilla scope).
- **`useLayoutDrive()`** always returns a dispatcher. `take(el)` routes to the live scope that
  currently owns the registered element: the explicit group when it owns `el`, otherwise the
  implicit scope of `el.ownerDocument`. If no scope owns `el`, `take` throws
  `ANI_INVALID_OPTIONS`. No gesture hook takes the dispatcher: `@freestylejs/ani-gesture` declares
  no drive port (its G-1.1, decision D-G15), and the component maps the recognizer's handlers onto
  `take`, `move`, `release` and `cancel` (§5.10, Responsibilities).
- **Trigger contract.** A commit animates when it renders the group, an `AnimatePresence`, any
  participant of the scope, or a component that calls `useLayoutTrigger()` under the scope. If state
  lives in a component that renders none of them (memoized children below), call
  `useLayoutTrigger()` in that component, place the `LayoutGroup` inside it, or wrap an imperative
  change in `useLayoutGroup().update(fn)`. A layout change that no capture covered is reported by
  the engine's development check `ANI_DEV_LAYOUT_UNCAPTURED` (§7.5), whose React remedy names
  `useLayoutTrigger()` first. A commit whose capture aged gets diagnostic `capture-aged`.
- **`useLayoutTrigger()`** touches its scope in render (the capture of §4.1) and queues the
  scope's flush from a layout effect, exactly as a participant render does, without registering a
  participant.
- **Adapter mechanics.** A render of a participant, group or `AnimatePresence` calls `capture()` on
  its scope (only on a scope that exists), except while that scope's flush is queued: React 18 can
  start the next render in the commit's task, after the DOM changed, and that render's before-boxes
  come from the hand-off capture instead. Their layout effects queue one microtask per scope that
  calls `flush()`, followed by `capture()` when a render touched the scope after the commit's last
  layout effect (§4.1 hand-off). Participant options are compared by value (§5.7); only a change
  calls `set`. `useLayoutGroup().update(fn)` flushes a pending commit's flush first, then runs
  `capture()` → `flushSync(fn)` → `flush()`. The adapter never captures inside a rendering callback.
- **StrictMode.** React 19 replays the ref callbacks and effects of fibers it mounts *and* moves (a
  reorder). A participant's removal therefore waits until the end of the task: a re-attach of the
  same element in that task keeps its registration, its captured B and its live hold. The
  outermost group disposes its scope one microtask after its layout effect's cleanup, unless the
  effect re-ran.
- **Presence styles.** `usePresence().style` carries what the element comes in from, from the first render until
  the enter has finished, so React never clears the values the enter is writing. Under
  `popLayout`, the exiting render measures the box relative to its containing block (§6) and the
  style lifts it there.
- **Presence keys.** A child of `AnimatePresence` is who its key says in its own list, as in React: two lists may
  each have a `1`. One without a key goes by its place, where what is not rendered (`{open && <Sheet />}`) counts
  too, so the ones after it stay who they are. What a render that React abandons or holds back said of the children
  is not taken: an exit that ends meanwhile lets go of its own child only.
- **Presence context.** `AnimatePresence` keeps one presence context value per child key while the
  key's exit token, its presence, its enter flag, `mode` and `custom` hold. A render that changes
  none of them for a child hands it the same value, so React re-renders no consumer of that child
  and a memoized child is skipped (`presence_values.ts`).
- The entry carries the `'use client'` directive in both its ESM and CJS builds (a release
  assertion).

### 7.4 Module boundaries

| Layer | Module | Owns |
|---|---|---|
| Core (pure) | `physics` | Spring closed forms, `settleTime`, `perceptual`. |
| Pure | `geometry.ts` | Boxes, axis maps, composition and inversion, pose from box, pose inversion of measured boxes. |
| Pure | `motion.ts` | The motion union, the kind-level merge, validation, defaults, timing evaluation, the settle cap, the reduced-motion clamp and grid search. |
| Pure | `plan.ts` | Per flush: who animates, the keep test, handoff, crossfade pairs, every snap reason, status precedence. |
| Pure | `solve.ts` | Per frame: tracks (timing and spring) → drawn boxes → poses, opacities, radii, the perceptual timeline, held origins. |
| Pure | `settle.ts` | A spring plan's settle (§5.3): the latest exact settle over its states, asked of core in the order of their bounds (an envelope bound to rank, a tight bound per regime to skip), and the record of exact settles per shared spring. |
| Shell | `dom.ts` | Raw participant geometry/computed-style reads (rects, layout sizes, offsets, held support), owned-style and attribute writes and byte-exact restore, flat-tree ancestry primitives. Scope interprets these values and retains read accounting. |
| Shell | `scope.ts` | Public `createLayoutGroup` re-export (facade). |
| Shell | `scope/layout_group.ts` | Scope composition, public `LayoutGroup`, runtime/dev adapters and benchmark/test anchors. |
| Pure | `scope/constants.ts` | Layout defaults and immutable constants. |
| Pure | `scope/options.ts` | Group and WAAPI option validation. |
| Types | `scope/model.ts` | Shared participant, drive, frame, capture, run and geometry model contracts. |
| Pure | `scope/track_math.ts` | Track/fade/hold predicates and math over model values. |
| Pure | `scope/report.ts` | Resolved report helper. |
| Shell | `scope/platform.ts` | Platform microtask/no-op helpers. |
| Shell | `scope/ledger/` | Participants (registry/claims/document), ScopeConfig (resolved configuration), ReadStats (read counters), Diagnostics (stream and buffering), RunLedger (runs and deferred outcomes), OwnedWrites (ownership/restoration queues), LeadHistory (shared leads/retained history). |
| Shell | `scope/read/` | RootWatch (roots/listeners), TreeReader (tree/observer), ReadScratch (capture slots/support/scratch), CaptureController (capture/aging), geometry/support read functions. |
| Shell | `scope/execution/` | NativeAnimations (native drives), FrameList (frame/holds/epochs), FrameStepper (frame steps), HeldReads (live holds), Settling (settle/invalidate), Fades (fade endings), Transaction (flush/frame/abort boundary). |
| Shell | `scope/drive/` | DriveStarter (drive initialization), DriveTake (take), DriveHandles (handle assembly), DriveRelease (release), ResidualPlanner (residuals), `held_size_aim.ts` (size continuation). |
| Types | `scope/flush/pass.ts` | Synchronous flush stage contracts; borrowed data, not a retained owner. |
| Shell | `scope/flush/` | FlushBody (orchestration), FlushReads (read/plan), FlushOutcome (outcome), FlushApply (apply), capped flush, record and stale-report helpers. |
| Shell | `scope/flush/read/` | FlushMeasurement, PlanInput; topology/view/keep/scroll/convergence stages. |
| Pure | `scope/flush/read/planned.ts` | Planned boxes and kept-track re-expression. |
| Shell | `scope/flush/apply/` | ActionApplier; handoff/focus/frame/holds/riders/native/timelines application and sampling helpers. |
| Shell | `scope/lifecycle/registration.ts` | Registration: add/set and WAAPI nesting validation. |
| Shell | `scope/lifecycle/departures.ts` | Departures: removal/adoption, key identity changes, individual drive termination and lifecycle write boundary. |
| Shell | `scope/lifecycle/retention.ts` | ScratchRetention: cross-owner departure/cache lifetime transitions. |
| Shell | `scope/lifecycle/ending.ts` | ScopeEnding: finish/runtime snap and shared terminal transition. |
| Shell | `scope/lifecycle/disposal.ts` | ScopeDisposal: scope teardown. |
| Shell | `runtime.ts` | `layoutRuntime`, the diagnostics stream and its isolation. |
| Shell | `realize/raf.ts` | The one `Animatable`. |
| Shell | `realize/waapi.ts` | The WAAPI engine's animations, sampled easing and its validation (§10). |
| Pure | `measure.ts` | The support check, presented-layout-box recovery, the kept-track re-expression path and stale-flush reporting (§4.2, §4.4, §5.7). |
| Shell | `presence_link.ts` | Package-internal presence registry (§6). |
| Pure | `held_size.ts` | `HeldSize`: a held node's size channels (the presented size it adopts, its settle, snap and continuation along the release, §5.10) and `adoptPresented`, the one adoption of a presented box. |
| Pure | `drawn_velocity.ts` | `originVelocity` (a drawn box velocity at an origin fraction) and `carriesDrawnVelocity` (which nodes carry their drawn velocity into their next track: the rule of §4.2 Velocity, §5.8 and §5.10). |
| Pure | `drive_outcome.ts` | `DriveOutcome`: the resolve-once completion of one drive hold (§5.10). Every terminal site of the hold settles it, the first settle wins, and the promise is created by the first `release()`/`cancel()` (or terminal call). |
| Pure | `fade_nesting.ts` | `enclosingFades`: the enclosing fade clock of each nested crossfade pair (§5.8 Nested pairs). |
| Pure | `env.ts` | `DEV`, this package's build-time development flag: `true` from source and in the `development` export (`dist/dev`), `false` in the production build, so every development message and check folds away in this package's own bundle (§7.5). The React layout binding has its own (`packages/react/src/layout/env.ts`). |
| Shell | `fault.ts` | The internal fault-injection seam of the transactional boundary (§9.2); inert in production, not exported. |
| Shell (dev) | `dev/index.ts`, `dev/uncaptured.ts`, `dev/geometry.ts`, `dev/io.ts` | The development checks of §7.5: `UncapturedChangeCheck` (`uncaptured.ts`: observer, coverage, ledger subtraction, measured boxes), `GeometryChecks` (`geometry.ts`: ancestor transform, fixed descendant), their injected DOM access (`io.ts`) and `createLayoutDevChecks` (`index.ts`). The scope constructs them only when `DEV` and calls them from its capture and flush read phases. |
| Shell | `transition.ts` | `transition` and `delay` as the engine's `LayoutMotion` (§5.1). |
| Shell | `presence.ts`, `presence_life.ts`, `presence_state.ts`, `exit_watchdog.ts`, `view_transition.ts`, `feature.ts`, `easing.ts` | Presence (its exit watchdog, §9.6), View Transitions. |
| Shell | `adapter.ts` | The `@freestylejs/ani-layout/adapter` entry (§7.1); no logic of its own. |

The pure modules and `physics` import nothing from the DOM or the clock. Participant layout/computed-style
reads and owned-style/attribute mutations go through `dom.ts`; `scope/execution/transaction.ts` owns
transaction order and `scope/layout_group.ts` composes the units, including read accounting,
registry/connectivity and listener lifecycle. The isolated browser capability probes remain in
`feature.ts` (§4). Only `realize/*` realizes tracks. The React adapter calls the
public typed group API (including the post-mount `captureAdded` operation of §7.1),
`layoutRuntime`, and `mergeLayoutMotion`, `sameLayoutMotion`, the motion validators and the
presence helpers of `@freestylejs/ani-layout/adapter`. It has no hidden symbol protocol or
fallback implementation.

```tsx
// List reorder: mark the items, nothing else
function Item({ item }) {
  const ref = useLayout({ layout: 'position', transition: ani.spring({ bounce: 0.15 }) })
  return <li ref={ref}>{item.label}</li>
}

// Toast stack: CSS lays the list out; presence and layout share the element
function Toast({ toast }) {
  const presence = usePresence(toastMotion)
  const ref = useLayout({ layout: 'position', ref: presence.ref })
  return <li ref={ref} style={presence.style}>{toast.text}</li>
}
```

### 7.5 Development checks and warnings

**One channel.** Every development warning of `ani-layout` and of the bindings' layout entries is
printed by core's `devWarn(code, message, key)`: `[CODE] message <docs url>`. What is written where
is core's C-9.1: the words are in `src/dev/warnings.ts`, cause, consequence and remedy in the code's
section of `errors.mdx`; the table below says when each is printed. Package sources contain no other
console call. A production build prints nothing: the calls are behind `DEV` and the checks below
do not run. `devWarn` and `devKey` come from `@freestylejs/ani-core/adapter`.

**One warning per (code, subject).** The key is `devKey(subject, code)`, where the subject is the
element the warning concerns; for a condition about no single element it is the drive handle, the
scope (with the `layoutId` for a duplicate id), the page, or the View Transition update callback,
as the table states. A second
subject with the same problem warns again; the first warning never masks a later one.

| Code | Printed when | Subject |
|---|---|---|
| `ANI_DEV_LAYOUT_UNCAPTURED` | The uncaptured-change check (below) measured a participant whose layout box moved ≥ 1 px with no capture | participant |
| `ANI_DEV_LAYOUT_OWNED_WRITE` | The owned-write check (§7.6) measured a foreign write of a reserved property (§6.1) on a participant with a live track that layout cannot take in as the author's (§6), or of the `inert` attribute of a follower layout holds | participant |
| `ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM` | A non-participant ancestor has a non-translating transform (§4.2), recorded at `add` (evaluated in the next read phase) or at the first flush | participant |
| `ANI_DEV_LAYOUT_FIXED_DESCENDANT` | A viewport-fixed descendant sits inside a participant (§4.6), recorded at `add` (evaluated in the next read phase) | participant |
| `ANI_DEV_LAYOUT_IN_FRAME_CAPTURE` | `capture()` or `update()` ran inside a clock frame (§4.1) | scope |
| `ANI_DEV_LAYOUT_STALE` | A flush reported `'stale'` nodes (§4.4) | scope |
| `ANI_DEV_LAYOUT_UNSUPPORTED` | A participant snapped `'unsupported'` (§4.2, §9.1); the message names the cause | participant |
| `ANI_DEV_LAYOUT_SPRING_TIMEOUT` | A spring's settle exceeds 10 s (§5.3) | participant |
| `ANI_DEV_LAYOUT_MOVER_CAP` / `ANI_DEV_LAYOUT_PARTICIPANT_CAP` | A flush exceeded `maxNodes` / `maxParticipants` (§9.1) | scope |
| `ANI_DEV_LAYOUT_MOVER_HEADROOM` | A flush planned ≥ 80 % of `maxNodes` visible movers (§9.1) | scope |
| `ANI_DEV_LAYOUT_DUPLICATE_ID` | Two live participants share one `layoutId` (§5.8) | scope and `layoutId` |
| `ANI_DEV_LAYOUT_PRESENCE_OPACITY` | A presence animates `opacity` on a `layoutId` participant, so the handoff has no crossfade (§5.8) | participant |
| `ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER` | A crossfade was skipped for focus (§8) | follower |
| `ANI_DEV_LAYOUT_REDUCED_NO_FIT` | Under `{ maxDuration }` no release or residual path fits (§9.4) | participant |
| `ANI_DEV_LAYOUT_NESTED_GROUP_OPTION` | A nested React `LayoutGroup` sets a scope option (§7.3) | the nested group |
| `ANI_DEV_DRIVE_FOLLOWER_TAKE` | `take` refused an exiting crossfade follower (§5.10) | element |
| `ANI_DEV_DRIVE_TERMINAL_MOVE` | `move` on a terminal or invalidated handle (§5.10) | handle |
| `ANI_DEV_DRIVE_HOLD_UNSUPPORTED` | A held element can no longer be drawn exactly, so its hold ends (§5.10) | element |
| `ANI_DEV_DRIVE_RELEASE_ORDER` | `release()`/`cancel()` ran while the scope's capture was open and unflushed (§5.10) | handle |
| `ANI_DEV_PRESENCE_NO_REGISTRANT` | A React `AnimatePresence` child left with no `usePresence` registrant, so it is released at once | the departing key's presence scope |
| `ANI_DEV_VIEW_TRANSITION_NAME_LIMIT` | `viewTransition` met more shared ids than its name limit (32) | the page |
| `ANI_DEV_VIEW_TRANSITION_SLOW_UPDATE` | A View Transition's update callback took longer than 100 ms | update callback |

`'culled'`, `'reduced'`, `'disabled'` and `'failed'` snaps print nothing, except that a reduced
no-fit warns once (`ANI_DEV_LAYOUT_REDUCED_NO_FIT`). Diagnostics (§7.2) are unaffected by this
channel: they work in production and are emitted whether or not a warning prints.

**Uncaptured-change check.** In development the scope observes the parent of each participant
(its `parentNode`, an element or a shadow root) with its subtree: child lists, text
(`characterData`) and the `class`, `style` and `inert` attributes (an `inert` record is read by the
owned-write check of §7.6 only; the uncaptured-change check below ignores it). Coverage is exact:
- a change made before a capture (taken from the observer at the capture's read phase) is
  uncovered;
- a change made between a capture and its flush is covered (taken and dropped at the flush), and
  so is a batch delivered while a capture is open;
- a change after a flush with no capture open is uncovered.

An uncovered batch first sets aside **Ani's own writes**. Every Ani style writer (core's style
writer, behind every timeline, group, follower, presence and binding; layout's owned-style writes;
layout's writes of the `inert` attribute, noted under the name `inert`; `view-transition-name`) notes
`(element, property)` in core's development write ledger right after it writes; a `style` record is reduced to the longhands that changed, and the ledger's are
subtracted. The ledger is keyed by element, not by writer (an unbind or restore write counts), and
an entry is cleared once the observers have been delivered its record. If Ani-owned longhands that
can change layout remain alone (a follower writing a sibling's `width`, a custom property), the
participants under that parent are re-measured silently as their new baseline; paint-only ones
(transforms, `opacity`, filters, shadows, colours, radii) need nothing.

If anything authored remains, the check reads the transform-free layout box of each participant
under a changed parent and compares it with its box at the last flush (or at the check's last
measurement): its position is `offsetLeft`/`offsetTop` summed along the `offsetParent` chain (a
sticky element contributes nothing, since its offset follows scrolling, not layout; the chain ends
at a fixed element), its size `offsetWidth`/`offsetHeight`. It warns only for a participant that
moved or resized by at least 1 CSS px, once per participant, and then takes that box as the
baseline. A paint-only change, a custom property that feeds only paint, or a text that keeps its
box is measured and never warns. Held elements and their subtrees are excluded: the hold owns
their re-layout (§5.10); a participant measured after its hold ends takes its box as the baseline
without warning. The check is the same for vanilla scopes and every adapter; the React remedy names
`useLayoutTrigger()` first.

Stated limits: a batch in which an author's change and an Ani write that can change layout (a
follower's `width`) meet under one parent is attributed to the author; a `slot` attribute change
is not observed; a change outside the participants' parents (above the group's container) is not
observed, so a participant it moves is not reported.

**Ancestor and fixed-descendant checks.** They are recorded at `add` and evaluated in the scope's
next capture or flush read phase, where computed transforms resolve without forcing a layout; the
ancestors are walked again at the participant's first flush. The walk covers a participant's
non-participant ancestors up to the nearest participant (flat tree, memoised per pass) for a
computed `transform`, `scale` or `rotate` other than a translation, and its subtree for a
`position: fixed` descendant, and warns as the table states, once per participant.

**Reads.** The development checks' reads are excluded from the §7 read counts and from `stats`:
they run through the platform accessors taken when the module loads, never through the engine's
counted reads, and only in read phases where layout is already clean, or in the observer's
delivery of an uncovered batch. Production builds never construct the checks (`DEV` is false), so
they observe and read nothing and production read counts stay exact.

### 7.6 The owned-write check

`ANI_DEV_LAYOUT_OWNED_WRITE` joins the catalogue of §7.5. It is printed once per participant when
layout measures a foreign write: a change of a reserved property (§6.1) of a participant with a
live track (running or held), by something that is not the property's active writer and not Ani,
in a form layout cannot take in as the author's value. The subject is the participant. The claim is
limited to what is measured: a foreign write that leaves no trace when layout looks is not reported,
because nothing remains to measure.

- **The author's replacement is not a foreign write.** Layout writes every declaration it owns
  `!important`. A declaration layout writes that is now held with a plain priority, or removed, is
  the author's inline replacement of §6 (a re-render of a `style` prop): layout takes it in at the
  next flush or settle, the run keeps its frozen composition, and the drawn pose stays layout's, so
  neither measurement reports it. What is reported is a change that keeps layout's priority (layout
  would take it as its own and lose it at the settle), a foreign change of an opacity presence
  animates, and a foreign change of a held follower's `inert`: none of them has an author path.
  Stated limit: an engine that writes a reserved declaration plainly every frame is measured as the
  same author replacement, frame after frame, and is not reported.
- **The message states the measurement.** It names the changed declaration or attribute and what
  its writer does next, nothing it did not measure: a declaration at layout's `!important` priority
  (layout's next write replaces it, the settle restores the authored value), an opacity presence
  animates (overwritten every frame of the enter or exit), a held follower's `inert` (the follower
  cannot be focused or clicked while the attribute is present, and layout restores the authored attribute
  when it releases ownership). The measurement is limited to the changed attribute.

- **Two measurements, no guess.** (1) *Records.* The observer of §7.5 delivers `style` and
  `inert` attribute records with old values. For each element and attribute, compare the first
  record's `oldValue` with the current value. For `style`, compare the inline longhands, values and
  priorities. For `inert`, compare presence and value (`null` means absent). A measured change to
  a reserved property absent from the write ledger of §7.5 is a foreign write. Layout notes its own
  `inert` writes in the ledger. (2) *Verification.* At capture and flush, verify each live
  participant. On observer delivery, verify the live participants named by `style` or `inert`
  records. Compare each reserved property **layout is the active writer of** (below) with its last
  write, using the same inline or attribute comparison (an author's replacement, above, excepted). A difference is a foreign write even if
  the ledger contains an Ani write to that property in the same batch.
- **Covered records are evaluated first.** At each capture and flush read phase the check takes the
  observer's pending records (`takeRecords()`), and it receives the records the observer delivers
  between phases. Both measurements consume that batch before the uncaptured-change check of §7.5
  drops it as covered by a capture, so a foreign write made between a capture and its flush is
  reported at that flush, and an `inert` record needs no new capture to be seen.
- **Cases.** A foreign `inert` removal on a held follower, with no capture after it, is reported
  when the observer delivers its record, and by (2) at the next read phase if it was not delivered.
  A covered `style` change followed by the flush of the same task is reported at that flush. A
  batch where layout restores its last written value after a foreign write leaves no discrepancy and
  does not warn. If the foreign write follows layout's write, measurement (2) warns when the differing
  value remains. Ani's own writes, including an Ani write of presence-only `opacity`, are silent.
  A re-render that leaves the declaration or attribute unchanged is silent even if it produces a record.
- **Held elements are included.** A hold owns the drawn origin (§5.10), and a foreign write of a
  reserved property is the same fault.
- **Cost.** The check reads inline declarations and attributes only, never layout, and counts
  nothing in `stats`. Production builds never construct it (`DEV` is false).
- **Active writer and conditional reservations.** The active writer of `translate`, `scale`,
  `border-radius`, `overflow-anchor`, `inert` and of the `opacity` of an active crossfade pair is
  layout. Presence is the active writer when it animates `opacity` (§5.8, §6.1). A property is
  reserved from its writer's first write of it to its restore (settle, reversal, unmount, dispose,
  abort): `border-radius` only while `radius` is on, `overflow-anchor` only while the S2 fallback
  writes it (§6), `inert` only on a follower layout holds. Measurement (2) applies to the
  properties layout writes. Presence-only `opacity` is checked by measurement (1). If presence and
  foreign code both write that opacity in a batch, the ledger cannot distinguish them, so that batch
  does not support a warning for the property.

### 7.7 View transitions, presence and Solid

- **View transitions** take `ani.curve(...)` only: the browser plays them.
- **Presence** is `{ enter, exit, initial? }`, each any definition, on the engine of core C-6.3 or
  `ani.browser`. It comes in from where `exit` ends,
  or from `initial`. So `enter` names every key that `exit` or `initial` moves; one it leaves out throws
  `ANI_INVALID_CONFIG`. `enter` ends as the page has the element anyway: React gives the styles back to the page
  then, the vanilla handle leaves them written. An exit turned back goes on from where the element is, with its speed,
  on the clock of the phase that starts.
- An element that is there and rests has no animation and no subscription to a clock.
- `maxExit` (§9.6) counts from the exit's own length, `Infinity` turns it off, and an exit that never ends has 10 seconds.
- A phase that starts binds the element again, so what a render wrote over it meanwhile is written once more.
- `presence.ts` and `transition.ts` are the shell of it.
- **Solid 2.** `@freestylejs/ani-solid/layout` has the names of `@freestylejs/ani-react/layout`. What both do is
  one code, the private package `packages/binding` (scopes, participants, the list of presence, exits), built into
  each adapter. Solid works out everything before it writes the page and in one task: the before-boxes of §4.1 are
  taken there, where React renders, and the flush is queued once the page is written, where React commits. Nothing
  renders in Solid, so a group is told what moves its elements (`on`), and a participant that goes is seen as its
  owner ends, while it is still in the page. `AnimatePresence` makes its children (`when`, `each`), because a child of
  Solid ends with its owner. `packages/solid/src/__tests__/homology` plays random programs in both adapters and
  compares the pages after every step.

## 8. Accessibility contract

- Layout never changes DOM order, never moves focus, and never owns `tabindex`, roles or ARIA. A
  keyed reorder or a held re-render keeps the same element and `document.activeElement` throughout
  the motion.
- **Crossfade followers.** An exiting crossfade follower is `inert` for its exit (§5.8, §6), so no
  duplicate interactive or accessible target exists during a shared crossfade. If focus is inside
  the follower (flat-tree containment of `document.activeElement`, through shadow roots) when the
  exit starts, the crossfade is skipped for that pair (the lead appears at A, the follower exits
  under presence alone), diagnostic `focus-in-follower` is emitted, and development builds warn
  `ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER` once per follower. Because the crossfade is
  skipped, layout does not take `inert` ownership of that follower; focus stays until the author
  moves it. The author moves focus.
- **Gestures.** A dragged control must stay keyboard-operable through the same port (take, stepwise
  move, cancel, release); key bindings and announcements are component patterns.
  Keyboard is not a pointer gesture: the control's own `keydown` handler drives the port, and can
  `cancel()` a recognizer whose drag is in progress (`@freestylejs/ani-gesture`, G-3.3). The held
  phase is direct manipulation (§5.10).
- **Reduced motion:** §9.4.

## 9. Safety

### 9.1 Degradation table (normative)

| Condition | Detection | Outcome | Report |
|---|---|---|---|
| No valid before-box (no capture, an aged capture, or a node without a valid B in a fresh capture) | flush; frame marker (§4.1) | §4.4 | `'stale'`; `capture-less-flush` / `capture-aged` |
| Both boxes outside the viewport ± 10 % (the union of B and A) | plan | that node jumps, uncounted toward `maxNodes`; under a moving ancestor it is still counter-projected | `'culled'` (silent) |
| Visible movers exceed `maxNodes` | plan | the whole flush snaps (all-or-nothing: no partial animation) | status `'capped'`; `mover-cap` |
| Visible movers reach 80 % of `maxNodes` | plan | animates normally | `stats.lastMovers` and diagnostics `metrics.movers`/`maxNodes` show the headroom; development warning `ANI_DEV_LAYOUT_MOVER_HEADROOM` |
| Connected participants exceed `maxParticipants` | count, before any read | capture and flush read nothing; the whole flush snaps | status `'capped'`; `participant-cap` |
| A map the engine does not own on a participant (box-changing rotation or skew, 3D, `zoom`) | support check (§4.2) | that subtree snaps to A; under an ancestor that moves, it is carried along, and is listed though it did not move itself | `'unsupported'`; `unsupported-geometry` |
| Rotate, skew or a non-translation transform in computed values, an unparseable transform or authored value, a CSS transition or animation on `translate`/`scale` of the element itself and not of its `::before` (§6), CSS `zoom` (WebKit shows it in no measurement), zero size, `display: contents`/`inline`, a size change beyond 50× | computed-value classifier on active nodes | that subtree snaps | `'unsupported'` |
| Spring settle > 10 s | plan | the node snaps | `'unsupported'`; `spring-timeout` |
| Non-finite or out-of-range options | validation | throws before any state change | `ANI_INVALID_OPTIONS` |
| Shared handoff out of an active scroller | §5.8 | presence enter at A | `handoff-scroll-active` |
| Focus inside a crossfade follower | §8 | no crossfade for the pair | `focus-in-follower` |
| Detach, `ownerDocument` change, `layoutKey` change | lifecycle checks at the flush | track ends, styles restored, hold invalidated | the run resolves `'disposed'` when only such nodes were in it; `document-mismatch` for adoption |
| `dispose()` or unmount | — | tracks cancelled, styles restored, presence holds released, holds invalidated, listeners and markers released | status `'disposed'` |
| Reduced motion | at plan and at release | per policy (§9.4); an active hold stays direct | `'reduced'` |
| Kill switch on | `layoutRuntime.mode` | §7.2 | status and reason `'disabled'`; `runtime-disabled` |
| Internal exception during a flush or frame | transactional boundary (§9.2) | abort: restore, release, resolve | status `'failed'`; `internal-error` |
| A user callback throws (`onSnap`, a diagnostic listener) | isolation (§9.2) | ignored after the engine's state is consistent | `callback-error`; rethrown asynchronously in dev |
| No DOM (SSR), first client commit | — | no-op; hydration never animates | — |

Snapped nodes are listed in `report.snapped` and passed to `onSnap`. `'unsupported'`, `'capped'`
and `'stale'` are actionable and print their coded development warning once per subject (§7.5);
`'culled'` and `'reduced'` are normal operation and stay silent, except that a reduced-motion
release or residual that no path can fit warns once (`ANI_DEV_LAYOUT_REDUCED_NO_FIT`). Reduced
motion is read from the scope's clock at every flush. The `maxNodes` default of 300 is a budget,
not a measured product limit; the scale envelope is measured by the bench (§11.5).

### 9.2 Transactions

`flush()` and every frame callback run inside one idempotent boundary. On an exception it:

1. restores every owned declaration and the `inert` attribute byte-identically and cancels WAAPI
   animations;
2. clears pending writes, invalidates holds, releases presence holds, disarms the frame marker;
3. disarms listeners and stops the realizer when nothing runs;
4. resolves every affected report with `'failed'` (each affected node in `snapped` with
   `'failed'`);
5. reports the error through the diagnostics stream (`internal-error`).

`flush()` keeps its contract: it never rejects. User callbacks run after the engine's state is
consistent, each inside its own `try`; a throwing callback cannot change engine state.

### 9.3 Status precedence

`status` describes the run's lifecycle and `snapped` describes per-node degradation. One run
resolves to the first status that applies, in this order: `'failed'`, `'disposed'`, `'disabled'`,
`'capped'`, `'interrupted'`, `'ended'`, `'reduced'`, `'stale'`, `'no-change'`. `'reduced'`,
`'stale'` and `'no-change'` apply only when no track ran. A mixed run (some nodes animate, some
snap) resolves by its tracks, and lists the snapped nodes with their reasons.

### 9.4 Reduced motion

| Policy | Automatic motion | Release of a hold |
|---|---|---|
| `'jump'` (default) | No tracks; active tracks finish at once; no clock subscription | Lands at A with no motion |
| `{ maxDuration }` | Timing: delay and duration scaled down to fit. Spring: bounce clamped to ≤ 0; the largest factor `f` of the grid `{1, 0.85, 0.7, 0.55, 0.4, 0.3, 0.2, 0.1}` with `delay·f + T_s(D·f, x₀, v₀) ≤ maxDuration`, each candidate evaluated exactly; if none fits, the same search with `v₀ = 0`; if still none, the node jumps (`'reduced'`). The chosen candidate stays under the settle cap of §5.3: if its settle exceeds 10 s the track is refused (`'unsupported'`, `spring-timeout`), never planned. At most 16 evaluations per track, deterministic, no monotonicity assumed | The same clamp |
| `'ignore'` | Plays in full | Full motion |

A held phase is never affected. A mode toggled during a run applies at the next flush to running
tracks: `'jump'` finishes them; `maxDuration` re-plans them clamped from their presented box,
carrying velocity under `'raf'` and starting at rest under WAAPI. A crossfade finished by `'jump'`
ends as a completed fade: the lead gets its opacity back, and the exiting follower is held at
opacity 0 (and `inert`) at its presented box until presence unmounts it: no later flush plans it a
track, though that box is not its A. Under `{ maxDuration }`
the pair's clamped timeline is the lead's: the follower and the participants counter-projected
through it draw at that track for the whole fade, so a per-participant clamp never moves a layer of
the pair to a different timeline.

### 9.5 Retention

A scope keeps no participant, and so no element, past these points, including after an idle
`layoutKey` restore (§4.7), whose mark for the next frame's take baseline (§5.10) ends with the
participant (its registered descendants inherit it):

| When | What the scope still holds of a participant that left |
|---|---|
| it leaves (`remove`, document mismatch) | the open capture and the participant tree only, for the flush that consumes the departure, which needs its scroll containers (§5.8). A support pass that holds it can never verify again (§4.1: the registry no longer yields it), so it is dropped at once, which changes no outcome. |
| that flush ends | nothing. Its capture is consumed, the participant tree is rebuilt without it, and it is deleted from both capture-scratch slots and from the layer memo of a finished frame. |
| the last participant leaves, or `dispose()` | nothing at all. Every scratch and cache is released, so a disposed group that the application still references keeps no element alive, even when it is disposed mid-run. |

A `layoutId` lead that leaves keeps its last presented box, velocity, radius and scroll containers
(not the element itself) for `retain` seconds (§5.8). Gate: browser `layout_soak` (Chromium).
`ENGINE` runs 3 000 mount/unmount/reorder cycles on one group, then a departure at rest, the last
departure, and a mid-run `dispose()`. `KEY_RESTORE` repeats a departure with the scope live, the
last departure and `dispose()` of a group the application holds, each after an idle `layoutKey`
change and, as the control, with the key unchanged; the unit tier `tests/release/retention_key.test.ts`
runs the same public operations with forced collection against the production build. `REACT` runs 900 StrictMode commits through the adapter, then
the last item leaving and the root unmounting. Both assert zero detached participant elements at
each point (heap snapshot), unchanged DOM node and listener counts across the churn, and a heap
plateau. At the end points (the last departure, and `dispose()` or the root unmounting) DOM nodes
and the page's listeners return exactly, and the heap within 512 KiB, to warmed baselines: the
scope empty and alive (development builds keep one per-scope scratch element until `dispose()`),
and no scope at all. A mutant of each release step fails it, and so does a retention of heap, a
node or a listener at either end point.

### 9.6 Presence exit watchdog

An exit that never ends (an endless loop in the exit record, a machine that stopped, a crossfade
hold that is never released) must not keep its element mounted for ever, so a presence handle arms
a watchdog at `exit()`.

```ts
interface PresenceOptions {
  readonly clock?: Clock                     // the exit's and the watchdog's clock; default by the one-clock rule
  readonly reducedMotion?: ReducedMotionPolicy
  readonly engine?: Engine                   // ani.browser: Web Animations
  readonly render?: (value) => Style         // default: each key is the style of its name
  readonly maxExit?: number                  // seconds; default: exit duration + 1, or 10 when endless; Infinity disables
}
```

- **An accumulator on the clock.** The watchdog is one `Animatable` subscribed to the presence's
  clock (the clock the one-clock rule below selects) only while it is armed. It adds each frame's `dt` in
  seconds and fires when the sum reaches `maxExit`. It follows the clock's `timeScale`, stands still
  with a paused clock and is driven by a manual clock's frames. Layout and its React binding use no
  wall-clock timer (`setTimeout`) for it.
- **Seconds.** `maxExit` is a finite number of seconds ≥ 0 or `Infinity`. Any other value throws
  `ANI_INVALID_OPTIONS` when the handle (or `usePresence`, `usePresenceControl`) is created. The
  default is the exit's duration plus 1 s, or 10 s when the exit has no finite duration; `Infinity`
  arms nothing.
- **Expiry.** When the sum reaches `maxExit` while the phase is still `'exiting'`, the handle
  disposes its machine and the exit resolves `'timeout'` (phase `'exited'`), whether the exit was
  still running or waiting for crossfade holds. A finished exit, `enter()`, `dispose()` and unmount
  disarm it; a later `exit()` starts a fresh sum.
- **No frames, no expiry.** A clock that delivers no frames advances neither the exit nor the
  watchdog, and a hidden document suspends both together under the clock's lag rule.
- **React.** `usePresenceControl({ maxExit })` (a registrant that has no presence handle, default
  10 s) follows the same rule on the clock that the one-clock rule below selects.
- **One clock.** A presence's exit and its watchdog run on one clock, selected by one rule: an
  explicit `PresenceOptions.clock` wins; otherwise the clock of the enclosing `LayoutGroup`'s scope
  where an enclosing scope is known; otherwise `defaultClock`. Vanilla `createPresence(element,
  motion, options)` has no group association (a handle is not added to a group): its clock is
  `options.clock`, else `defaultClock`, and a caller that wants a group's clock passes it. React
  `usePresence(motion, options)` knows its enclosing `LayoutGroup`: `options.clock`, else that
  group's clock, else `defaultClock` (also for `AnimatePresence` without a `LayoutGroup`).
  `usePresenceControl({ maxExit })` (no element, no machine) uses the enclosing `LayoutGroup`'s
  clock, else `defaultClock`, and at expiry reports its exit exactly as its `safeToRemove()` does.
  In React, a new phase uses the outermost group's clock for that commit, including a clock change
  committed with the start of an exit. A running exit keeps its selected clock for both motion and
  watchdog until that exit ends. An explicitly clocked handle keeps its explicit clock.

  | Case | Clock | No frames | Paused | `timeScale` 0.25, exit 0.2 s, `maxExit` 0.3 |
  |---|---|---|---|---|
  | explicit option inside a group | the explicit clock | no expiry | no expiry | ends `'exited'` (0.2 s of clock time < 0.3) |
  | React, group only | the group's clock | no expiry | no expiry | ends `'exited'` |
  | vanilla, no option | `defaultClock` | no expiry | no expiry | ends `'exited'` |
  | element-less control, `maxExit` 0.04 | the group's clock, else `defaultClock` | no expiry | no expiry | reports at 0.04 s of clock time |

## 10. WAAPI engine (`engine: 'waapi'`)

An explicit group option, for flat moves that must stay smooth while the main thread is blocked.
Same plan, realized with `Element.animate()` (`realize/waapi.ts`):

- **Shape.** Top-level `layout: 'position'` participants only, with a timing or spring motion,
  without `layoutAnchor`, `layoutId` or `radius: true`; other shapes, a nested participant, or
  `take` throw `ANI_INVALID_OPTIONS`, never degrade; the one exception is `take` under the runtime
  kill switch, which returns a handle that is already `invalidated` before the engine is checked
  (§5.10). A nesting that appears later in the DOM snaps `'unsupported'`. A spring is accepted
  as the group's own motion or on `add`/`set`. The visible limit is unchanged: a retarget starts
  from the presented box at rest, dropping incoming velocity.
- **Realization.** Each track is one `translate` animation from its start pose to the authored
  translate, with the track's curve sampled at evenly spaced stops into keyframes (offset `i/n`,
  translate `from + (to − from)·p(i/n)`) on a `linear` easing, its delay and `fill: 'backwards'`.
  This draws the same ideal piecewise-linear path as a CSS `linear()` easing over those stops,
  up to serialization rounding. In the measured Tauri WKWebView, the `linear()` diagnostic
  reached about 60 Hz while the keyframed layout effect reached the calibrated 120 Hz cadence
  class (`tests/native`, Track B); this does not identify the rendering thread. The existing
  support contract remains: without CSS `linear()` support the element still snaps
  `'unsupported'`. The animation is created in the flush and held at τ = 0. In the
  next animation frame (timestamp `ts`) it is started at `currentTime = min(max(0, ts − t₀),
  1000/60)` ms and played, where `t₀` is `performance.now()` read when the flush plays its tracks
  (`playTracks`, late in the flush). If the capped advance reaches the effect's end (delay plus
  physical settle or timing duration), the track finishes in that callback instead of calling
  `play()`, which would rewind it. This is the §4.5 first-update rule on the document timeline,
  which has no measured ordinary frame, so the bound is one 60 Hz frame. Its first painted frame
  shows the time since `t₀`; a frame stamped at or before `t₀` (its vsync fell while the flush was
  still running) starts at exactly 0. A block after the flush but before the first-frame callback
  costs at most one frame of progress (a pending `play()` would count the block as elapsed time in
  Gecko and WebKit). A block after that callback can count as elapsed time in WebKit. It writes no
  inline style; settle, `finish`, `dispose`, removal, the kill switch, an abort and reduced motion
  cancel the animation.
- **Physical spring.** A native spring's duration is `law.settle`, the physical settle time, never
  `law.duration` (perceptual duration). Its curve is the unit-step progress
  `p(τ) = 1 − S(τ·settle; 1, 0)` with `S = law.spring.at` (core C-3.2), and the last stop is
  exactly 1. For a from-rest track each RAF position channel is `B + (A − B)·p` until settle;
  both engines follow the same physical path. The perceptual timeline (`lawProgress`) is never
  used for position. Crossfade, radius blending and their presence release holds stay excluded
  by the shape rules; the run report completes at physical settle (§5.3).
- **Sampling accuracy.** The 0.05 px error is a target estimated on the 1,024-interval probe grid
  and capped at 1,000 subdivisions (1,001 keyframes including both ends); long travel can bind
  the cap, so it is not a strict bound.
- **Measurement.** B is measured by the capture exactly as with `'raf'` (the rect includes the
  animation's current value). A track's elapsed time is its animation's `currentTime`. WebKit leaves
  the rect of what its compositor moves at the value the main thread last styled, hundreds of pixels
  behind; before the first rect each running animation is set to the time it has, which styles it
  again (`realize/waapi.ts` `restyled`).
- **Time.** The animations run on the document timeline, not on the Ani clock: they do not follow
  its time scale; reduced motion is still read from the clock at each flush. Under main-thread jank
  the compositor may have drawn ahead of the main thread's value, so a retarget can step back by
  the frames the main thread missed.
- **Gates.** (1) RAF-vs-WAAPI differential ≤ 0.5 px per frame (`waapi:W1`); (2) the first painted
  frame after a 120 ms block ≤ 6 % (`waapi:W3`); (3) the first frame starts at the time since the
  flush, at most one frame (`waapi:W_ORIGIN`); all three cover timing and physical springs from
  rest. (4) Physical spring solver trajectory against an independent closed form and paused-seek
  native readback ≤ 0.5 px, including a from-rest retarget (`waapi:W_SPRING`). (5) A Chromium trace
  shows compositor frames drawing during a 120 ms block, where the RAF engine draws none
  (`pnpm test:waapi-trace`).

## 11. Acceptance

A row passes only when every frame of a real browser run matches an oracle that shares no code with
the solver or `physics`. Final rects and no-crash tests count for nothing. Every row of §11.2
fails on the engine that preceded its defect's fix (or is new surface), and that failure is shown
once, failing-first, when the row lands.

### 11.1 Oracle and layers

- **Oracle:** at elapsed time t, every node's visual rect (`getBoundingClientRect`, view space)
  equals its own track (closed-form timing or spring, its anchor rule applied) in the view space of
  the frame, that is, translated by the camera motion presented since its flush. When a presence
  `transform` on the node or an ancestor animates during the run, the expected rect is that track
  with the change of those inner maps applied, which the test sets and knows.
- **Pure layers:** property tests on `solve`, `plan`, `motion` and core `physics` (random trees to
  depth 5; every kind and bounce; within 1e-9 against the independent oracle).
- **Browser layers:** deterministic tests on a manual clock (0.5 px per frame), plus real-clock
  tests (jank, read counts, frame cost). Chromium and WebKit gate every change. Firefox runs
  nightly: it gates the §11.4 S2 rows (the Firefox anchoring fallback, L-MEAS-14) and is advisory
  for every other row. A local run without an installed Firefox records BLOCK, never a pass.
- **Evidence tiers.** Deterministic tiers (pure and jsdom unit tests, which never certify geometry
  or CSS; the browser harness on a manual clock; packed-artifact tests) block. Wall-clock tiers
  (the bench cost gates of §11.5, production-mode proxies, device runs) advise and carry their
  label; a proxy that bundles `src` with production defines says so.
- **Coverage:** the pure modules count in the jsdom coverage of `pnpm test:ci`; the DOM engine
  (`scope/layout_group.ts`, `dom.ts`, `runtime.ts`, `realize/*`) is covered by the V8 coverage of every Chromium
  case page, mapped to the sources and gated by `pnpm test:browser --coverage`; the unit-counted modules of
  `scope/` are covered by the unit suites. Browser engine coverage counts every loaded file under `scope/`.

### 11.2 Rows (manual clock; Chromium and WebKit gate, Firefox per §11.1)

| Row | Frame-level assertion |
|---|---|
| E1 Layout Anchor | Child centre on parent centre ≤ 0.5 px every frame; child stays 70 px until 0.8 s; child starts at 0.8 s ± one frame |
| E2 Create Button | Shared-pair source-over coverage ≥ 0.99 every frame; label glyph height constant ± 1 px; close and reopen at 100 ms and 500 ms |
| E3 iOS Folder | Four shared tiles first and final rects; tile scale 0.2 ± 0.02; stagger ± one frame; reopen at 500 ms; the shared surface starts on the departing surface's box; stacking of shared pairs; staggered items keep their aspect; on-screen radii within their authored ends |
| E4 App Store | Card, image and title nested ids; no gap > 0.5 px in image coverage; title size pinned; close and reopen |
| E5 Notifications | First frame equals the enter transform; siblings final at t = 0 under popLayout; exit ≈ 0.2 s; bottom edge ± 1 px under scaleX; five adds 80 ms apart |
| Reduced 2D Gallery | 16 tiles grid ↔ list, plus a detail view with a shared id; on-screen radii within their authored ends every frame |
| X-COMPOSE engine `transform` plus a layout move and resize on one element (`layout_ops:X_COMPOSE`) | The drawn box is layout's pose times the engine's map every frame (≤ 0.05 px); layout's writes are identical with and without the engine layer; layout never writes an engine-owned property (`layout_ops:ONE_WRITER`) |
| L-MEAS-1 chat delete under anchoring (page and panel) | No visible message moves > 0.5 px at any frame |
| L-MEAS-2 kanban: card moved, column auto-scrolls in the layout effect | All participants start at their presented boxes; land on A |
| L-MEAS-3 accordion + instant `scrollIntoView` | Participants start where seen; non-participants follow the scroll; exact settle |
| L-MEAS-4 user scroll mid-run (inner and page, at rest and under a parent at a live scale of 0.5 and 2), then (i) a commit that does not move the node, (ii) a commit that also moves it by less than `threshold`, (iii) a commit that moves it 0.005 px under a live ancestor scale of 300 | Drawn boxes follow content every frame. (i) The scroll was presented, so `J = 0` and §5.7 path 1 applies at rest and under the live scale: no restart, run 1 ends on schedule on the content-following oracle. (ii) At rest path 2 (no restart, lands on the new A); under the live scale path 3 (first frame = measured B ≤ 0.5 px, velocity continuous, run 1 `'interrupted'`). (iii) The measured jump is about 1.5 px, so path 3, never path 1 |
| L-MEAS-5 React 18.3 and 19: time-sliced render scrolled between chunks (a) with a participant in the committing slice, (b) without; a transition interrupted by an urgent update; Suspense fallback then reveal while scrolled; two commits coalesced | (a) first frame = last presented within 0.5 px; (b) §4.4 outcome with `capture-aged`; never a wrong first frame |
| L-MEAS-6 sticky engages mid-run: (a) no later commit, (b) a later commit | (a) final frame exact, no snap; (b) continuity |
| L-MEAS-7 browser layout change mid-run (an image above loads), then a commit; flat and nested (a child under a scaling parent); and the same change made in the commit's own task | Continuity ≤ 0.5 px every frame. A presented change gives `J = 0`, so §5.7 path 1 (no restart, on the content-following oracle). The same change unpresented, in the commit's task, moves A only, so the node retargets from `(B, v)` (D3) |
| L-MEAS-8 fixed sheet with nested participants while the page scrolls | No motion from the page scroll; inner layout animates |
| L-MEAS-9 nested driven parent and child: (a) fresh capture mid-run, (b) a frame advanced past the capture | (a) no shear, exact `(B, v)`; (b) aged, §4.4 outcome, no rewind |
| L-MEAS-10 participant in an open and a closed shadow root inside an outer scroller, each with a slotted light-DOM participant under a participant inside the root; (b) a registered participant moved into a closed root between flushes | As L-MEAS-4; the slotted participant is planned under its flat-tree parent (§4.6); (b) the moved root is tracked from the next pass and the old one dropped |
| L-MEAS-11 capture-less flush; vanilla capture with an async gap (aged); undriven moved, undriven unmoved, newly registered, driven with `|δ|` above and below `threshold`; a driven node with a sub-0.01 px δ under a live ancestor scale of 300 (pose × presence layer; a pose alone is capped at 50, §9.1) | §4.4 outcomes, with `β` as defined there; `status`, `report.snapped`, the `onSnap` calls and the diagnostic count agree exactly with the §4.4 rule (the amplified case is reported) |
| L-MEAS-12 author rotation: (a) box-changing rotation added mid-run, (b) present at capture and removed by the commit, (c) a 180° rotation removed by the commit | (a), (b) subtree snaps `'unsupported'`; (c) the box moves exactly |
| L-MEAS-13 an earlier rAF callback moves an ancestor; a later callback calls `update()` (via Ani's clock) | Aged at once, §4.4, never the intermediate box as B |
| L-MEAS-14 scroll anchoring during a run, in a scrolled column: (a) cards driven from a commit that also scrolls (the L-MEAS-2 shape) for 24 frames, also with `overflow: hidden` cards, with the WAAPI engine, and in Firefox with classic scrollbars; (b) a banner above grows mid-run, with non-driven content visible between the cards, and with only driven cards visible; (c) a deletion above mid-run | (a) `scrollTop` never moves by layout's writes in any engine, and every frame is on the oracle. (b) With non-driven content visible, the browser's compensation holds; with only driven cards, the shift is presented uncompensated (§12) and the cards follow content. (c) As (b). The S2 fallback is applied only where the probe says so: none in Chromium and WebKit |
| L-HAND-1 list item → fixed detail and back (in a scroller) | Shared handoff; coverage 1 at every frame |
| L-HAND-2 handoff while the source scroller is active (the document; a scroller inside an open root holding no participant, around a slot; a scroller in an outer root around the root holding the participant), with and without a presence on the new lead; a reparent into a viewport-fixed sheet while the document scrolls; after `scrollend`; after 150 ms with no event | Presence enter (or A without a presence) and diagnostic (from P3); then a normal flight |
| L-SPRING-1 channels, b ∈ {−0.8, −0.3, 0, 0.2, 0.4, 0.9}, 60/120 Hz | `c(0) = B`, `c′(0) = v`, settle within ε, against the oracle |
| L-SPRING-2 crossfade, radius and presence release on a spring lead | Coverage 1; fade, blend and release end at `t = D` |
| L-SPRING-3 merge, validation, WAAPI spring acceptance, settle cap | Union semantics; invalid motion throws before any state change; flat WAAPI position springs accepted at group and participant level |
| L-SPRING-4 reduced motion `{ maxDuration }` | Grid search property over the domain; never exceeds `maxDuration` |
| L-DRIVE-1 take, move, reorder, release; snap-back; cancel | Pointer offset constant under reorder (≤ 0.5 px); `c′(0) = v` exactly; the first release update advances by the time since its origin (the painted frame's `dt`); the release of a hold that is not painted (taken at rest, released before any frame drew it) advances by `startDelta` from the release instant; a hold taken from a node presented moving is painted at its take (§4.5) |
| L-DRIVE-RELEASE-STEP a velocity-matched release (`v = (A − B)/D`, linear timing) at 60 and 120 Hz | The first frame after the release advances `v·dt` (± 0.1 px; `k = 0` makes the path linear, so `v·dt` is exact); a first update of 0 fails it |
| L-DRIVE-2 catch a moving card | Analytic velocity; no jump; size keeps its track |
| L-DRIVE-6 descendants: parent spring 0.5 s with a child timing 0.1 s, a `layout: 'size'` child, a child already moving at take; take, move, release | Every descendant drawn at residual + `h` (≤ 0.5 px every frame); child-to-parent geometry follows the residual only; release velocity counted once (descendant velocity = residual + `ḣ`) |
| L-DRIVE-3 scroll while held, under a parent scaling 1 → 2 | Held element under `H` ≤ 0.5 px every frame |
| L-DRIVE-4 state machine: stale calls, non-finite input, two scopes, ancestor holds, unmount, StrictMode replay, dispose mid-hold, re-take during a landing, take of an exiting follower | Per §5.10; the completion promise resolves `'ended'`, `'interrupted'`, `'invalidated'` or `'disposed'` exactly as §5.10 states, the same promise on a repeated call, never rejects |
| L-DRIVE-GESTURE a held element re-laid out every frame (size and fractional position) by the gesture | Held size follows the re-layout every frame; drawn origin within `HOLD_OFFSET_QUANTUM` (1 px) of `H` (§5.10); the hold stays `held`; lands on the restored layout box |
| S4 a held element re-laid out by 0.37 px steps in a fractional parent, and an inner scroller (not its `offsetParent`) scrolled under a hold, at DPR 1, 2 and 3 | Drawn origin within `HOLD_OFFSET_QUANTUM` of `H` under the re-layouts; the inner scroll is a camera move (drawn origin at `H` within 0.01 px); reports the integer read's error and the parent-relative candidate's exactness and scroll misread |
| L-DRIVE-ORDER release with an open, unflushed capture; `update(commit)` then `release(v)` | `ANI_DEV_DRIVE_RELEASE_ORDER` once per handle in the first; no warning and a landing at the new A in the second |
| L-DRIVE-5 reduced motion on at take, toggled while held, three policies at release | Per §5.10 and §9.4 |
| X-ENGINE one gesture through a layout drive and a core `follow` on the same `{ duration, bounce }` spring: moves before each frame, release mid-interval and just before a frame, 60/120 Hz (`layout_drive:X_ENGINE`) | Layout offset and follower value agree ≤ 0.5 px on every held and released frame (the follower continues from its value's time origin, core D9); no warnings |
| L-OPS-1 kill switch mid-run and mid-P3-hold (crossfade/presence hold), explicit and implicit scopes | Per §7.2; the drive-hold kill switch is L-DRIVE-4 in P4 |
| L-OPS-2 injected engine exceptions (measure, write, `animate`) | `'failed'`; styles byte-identical; no listener or subscription left |
| L-OPS-2b (in case `L_OPS_2`, after the engine faults) injected user-callback exceptions (`onSnap`, diagnostic listener) | `callback-error`; engine state unchanged; styles byte-identical; asynchronous development rethrow |
| L-KEY-1 recycled node with a `layoutKey` change under scroll | Fresh baseline, no interpolation |
| L-DOC-1 cross-document `add`; adoption; React portal into an iframe | Throw; invalidation; per-document scope |
| L-A11Y-1 reorder and hold with focus inside; crossfade follower | `activeElement` stable; follower `inert`; focus-in-follower rule |

Regression tests: late start after a 120 ms block (≤ 6 %), unrelated re-render (identical
trajectory), crossfade only on a real handoff with no opacity pop and coverage preserved (including
reversal and nested shared ids), shared-handoff radius blending with identical silhouettes (live and
retained, `%` and elliptical corners, no blend when one side opts out, continuous retarget and
reversal), RAF velocity ≤ 5 % across a retarget under jank, reduced motion (zero writes, zero
subscribers, mid-run toggle), showcase honesty, fractional boxes under scale within 0.05 px in every
engine (`layout:REFBOX`). The Motion-parity examples (`showcase` module) are checked every frame on
the oracle from rest, and through mid-flight changes on a chain of oracle tracks that carries each
track's velocity.

### 11.3 Fuzz and mutation

**Seeded fuzz (`layout_ops:FUZZ`, browser).** A pure model of the scope's lifecycle generates
seeded event sequences: capture, frame markers, flush, presented and unpresented scroll, browser
layout change, detach and re-add, document change, `layoutKey` change, reduced-motion toggles, the
kill switch, visibility changes and injected exceptions. Properties: no NaN; B equals the box of a
capture read in the flush's rendering interval, or the node is reported snapped; no read after the
first write in a batch; one writer per property; every listener, marker and subscription is
released when idle; every presence handle reaches a terminal state; every report resolves; styles
and `inert` restore byte-identically. The fuzz has no drive operations: holds are the sequence
tier's (below).

**The split (ruling R-C).** The seeded fuzz keeps the scope's lifecycle events (scroll, detach and
re-add, document change, injected exceptions); the sequence tier owns the participant operations,
the drive operations (`take`, `move`, `release`, `cancel`) among them, and the operations the fuzz
never had (`strict`, `hidden`, `key` against holds and handoffs). A rule about a flush with a hold
(§4.3's read-before-write, the one-writer rule of §9.2) is therefore pinned by the sequence rows
(I4, I5, I7), not by FUZZ alone.

**Model-based sequence testing (P2 2.A).** A reference model of the participant state product
(registration, motion, hold, presence, identity, ancestry) decides which ops are enabled and repairs
every generated sequence into a contract-obeying one (a capture before every layout commit, a flush
before every frame; a held node's own resize stays bare, §5.10). The executors run on the manual
clock against the real scope: jsdom with the rect model (logic, and a geometry pre-signal), and
Chromium and WebKit on real layout (`layout_seq`, which certifies geometry).

- *Op alphabet.* Commits `c.style` (paint-only, uncaptured), `c.class` (height), `c.resize`
  (width in place), `c.move` (reorder), `c.centred` (move and resize); `c.bare` (ruling R-D: an
  author's uncaptured width change of an unheld leaf, at rest or moving (a window resize during a
  run), a contract miss for which the model
  predicts exactly one `ANI_DEV_LAYOUT_UNCAPTURED`, §7.5, the first time per participant);
  `capture` (an empty commit); frames `f60`, `f120` and `jank` (one 120 ms frame); `take`, `move`, `release(v)` with
  `v` ∈ {0, (200, −100), (2000, 1000)} px/s, `cancel`; `enter`, `exit` (presence); `mount`,
  `unmount` (a `layoutId` node, a retained handoff); `handoff` (presence exit of the lead and a new
  lead, with a nested shared rider, in one commit); `strict` (the next React mount under
  StrictMode); `scale` (a non-participant ancestor's `scale`, an unsupported map with its documented
  degradation); `reduced`, `kill`, `hidden` (clock visibility) and `key` (`layoutKey`). Presented
  and unpresented scroll, document change, detach and re-add, and injected exceptions stay in the
  seeded fuzz above.
- *Contexts and pair matrix.* Every ordered pair (a, b) of a context's alphabet runs at two offsets,
  b in the same task as a and b mid-track (seven 60 Hz frames later), each after the model's
  minimal prefix for a, then to idle (`c.bare`'s prefix is a gesture: under a live hold the held
  node first resizes in place; with none, a hold with that resize runs and lands first). K1 flat siblings, timing motion (19 symbols: all commits
  with `c.bare`, `capture`, three frames, four drive ops, `scale`, `reduced`, `kill`, `hidden`,
  `key`); K2 a parent with riders (17: K1 without `scale` and `hidden`); K3 a shared `layoutId` pair with a nested
  shared rider, spring motion (15: `c.style`, `c.resize`, `c.centred`, `capture`, `f60`, `jank`, four
  drive ops, `exit`, `handoff`, `reduced`, `kill`, `key`); K4 presence and a retained handoff (14:
  `c.style`, `c.class`, `c.move`, `capture`, `f60`, `f120`, `take`, `release`, `enter`, `exit`,
  `mount`, `unmount`, `reduced`, `kill`); K5 React 19 with an `AnimatePresence` before the first
  participant (16: `c.style`, `c.class`, `c.resize`, `c.move`, `f60`, `jank`, `take`, `move`,
  `release`, `enter`, `exit`, `mount`, `unmount`, `strict`, `reduced`, `kill`); K6 a React 18.3
  tree hydrated from its server markup (7: `c.class`, `c.resize`, `f60`, `take`, `move`,
  `release`, `kill`), in the browser only (`layout_seq_r18`: vitest cannot load React 18 beside
  React 19). The browser tier runs the geometric pairs (commits that change layout, frames, drive
  ops, `exit`, `handoff`; not `c.bare`, which adds no geometry) of K1–K3 at the mid-track offset.
- *Seeded sequences.* Seed `s` runs vanilla context `s mod 4` (0 K1, 1 K2, 2 K3, 3 K4; the
  browser tier runs the same seeds in the same contexts), and K5 runs the seeds with `s mod 4 = 0`;
  8–30 ops drawn from the model's enabled set, each seed twice (I9). `ANI_SEQUENCE_SEEDS` is 200 on
  PR and main and 10,000 in the nightly job (decision P-RUNS); `ANI_SEQUENCE_SEED=n` replays one
  seed. Every run has zero retries: a flaky row is a harness defect. A failure is shrunk by delta debugging (same invariant, same participant) and printed as a
  paste-ready `row(ctx, ops)`.
- *Invariants.* I1 shared-pair coverage `1 − (1 − α_lead)(1 − α_follower)` ≥ 0.99 with the
  follower drawn at its lead's box (0.5 px); I2 the three frames after a re-plan (a commit from rest
  or from a running track, a release, a handoff) follow an independent piecewise oracle seeded only
  by the painted box, the release velocity or its own still-matching segment (a release no frame
  drew starts from the take box without the unpainted offset; a reduced `'jump'` landing and a
  held in-place resize adopted by its cancel or release read, like `c.bare`, are presented at once
  at their CSS box; a reduced flush leaves held nodes and their riders at the held point), with the time origins
  of §4.5 (a first update from rest capped at one ordinary frame, the clock's latest frame gap of
  at most 50 ms), and an enter's first frame is its t = 0 through presence's `render`; I3 at most one
  visible non-follower per `layoutId`; I4 no `capture-less-flush` or `capture-aged`, and (jsdom)
  no flush reads layout (rect, offset or computed style) after its first write (§4.3); I5 at idle and
  after dispose the CSSOM serialization of each element equals that of the author's declarations
  alone (presence-animated declarations set aside); I6 handle states and `stats.holds` follow the
  model (a hold handed off in its own task ends `invalidated` at that flush, a landing ends by its
  oracle settle time); I7 the warnings and diagnostics are exactly those the model predicts, per op:
  each diagnostic by code, subject and count (a definite prediction exactly once, a case the planner
  decides at most once, anything else none), each warning by code and count (its subject is not in
  its text): one `ANI_DEV_LAYOUT_UNCAPTURED` for a participant's first `c.bare`, one
  `runtime-disabled` for a `take` under `kill` and for each live mover at `kill` and each mover
  of a flush under it, one `unsupported-geometry` for each mover of a flush whose capture or read
  saw the `scale`d root with one `ANI_DEV_LAYOUT_UNSUPPORTED` at an element's first; nothing stays
  predicted once its op drained, and in jsdom I7b the uncaptured-change
  check measures nothing for an Ani paint-only frame; I8 a held node is drawn at take point +
  offset (1 px), at its presented size when no size track runs, a take of a node the oracle follows
  returns its drawn origin velocity (the box rate plus the size rate at the origin fraction, §4.2,
  §5.10; 2 px/s + 3 %), and every frame each rider of a held or landing parent is drawn at
  `own(t) + h(t)` (0.5 px): `h` the parent's painted origin minus its current rest origin, `own`
  the residual the oracle plans at the take from `(drawn − h, v − ḣ)` and at a flush while held or
  landing from `(B − h, v − ḣ)` for every riding descendant except a running residual whose own A
  did not move (§5.7 on the residual keeps it), so a moved `h`, the held parent's A or its running
  size, re-plans a rider at rest too when its `(B − h)` is at least `threshold` from its A (below
  it, it rides `h` at A), drawn about the current A,
  or A for a rider with no track; a landing a flush retargets (its origin moved) re-plans from the
  presented box with its drawn velocity, continuing the last painted frame's time (an undrawn one
  keeps its track's origin); nested participants re-plan like any other, and a running nested node whose A did not move keeps
  its own view-space track under an ancestor that re-plans (§5.7 path 1, H18-B), which the oracle
  predicts as its own segment; a drawn velocity is the
  analytic derivative of the oracle segment every painted frame since its plan has matched (a
  rider's: its residual's plus ḣ), and a motion the oracle did not plan (a contract miss, a policy,
  `layoutKey` or kill-switch change) is not predicted (the painted-frame finite difference was
  measured and misses the tolerances: cp2_fix_J001_fd.log); I9 a seed replays to the same observation log.
- *Findings.* A disagreement the model holds against the engine is recorded with its minimized row
  (`sequence/findings.ts`, one `it.fails` row each) and recognized precisely, so the tiers stay a
  gate for everything else; a finding that aborts or desynchronizes the run explains what follows
  it in that run. The list is the open set; a fixed finding's row becomes an ordinary regression row
  in `seq_rows.test.ts` and its entry leaves the list. A hang cannot be observed in-process: a watchdog
  thread (`watchdog.ts`) turns it into a printed `HANG` row that ends the run. The model keeps no
  engine-defect guards: every contract-obeying sequence is enabled.

**Mutation tests**, each of which must fail a named row: consume an aged capture; skip the frame
marker; use the predicted box instead of the measured one; drop the layout-size check; ignore
`scrollend`; skip cleanup on abort; a track's first update advances by 0 regardless of its origin
(a release of a drawn hold, a from-rest track; L-DRIVE-1 and the frame-continuity rows);
merge motion field by field. In addition, a semantic mutant of each of the fixes L1–L8 of the
production-grade evaluation (for L4, L5 and L7, of the development check that replaced them) must
fail at least one generated property of the sequence tier; a substitute for L4, L5 or L7 counts only
if it first fails the false-positive corpus row of its original defect (ruling R-B). L4's warning
now rests on the measured comparison alone, whose mutant is L7b: it fails the L4 corpus row and the
tier, so L4 is killed through it. A classification-only L4 substitute (L4a) leaves that row green,
so under R-B it is no substitute and no evidence either way. Script, patches
and table: `.trace/ani_production_grade/p2a_mutation_gate.py`, `mutants/`, `p2a_mutation_gate.json`.

### 11.4 Spikes and their shipped fallbacks

| Spike | Must show (three engines) | Fallback that ships if it fails |
|---|---|---|
| S1 measurement | (a) A capture of a driven node equals its presented box (0.01 px), WAAPI-driven boxes included. (b) The support check (§4.2) has no false positive at DPR 1, 2 and 3, fractional parent and child sizes (50.49 px parent, 1000 px child), total scales 0.1, 1 and 10, and pinch zoom; a degenerate-axis leaf (a 1 px rule, a 0.5 px hairline) under an unowned `zoom: 2` wrapper is detected through its exact computed size; a chain of participants each with a sub-resolution skew (201 px squares, `skewX` of 0.0048 per level, 3 and 1,999 levels) is detected at the first participant whose box the composed skew changes by its measurement interval, never inherited. (c) The aging frequency in the showcase rows, React 18.3 and 19 | (a) On that engine a driven participant's measurement is invalid: its subtree degrades as §4.4 (`'stale'`, `measurement-unsupported`) and a shared handoff involving it becomes a presence enter; an analytic box never substitutes for B. (b) Widen `|W − O|` to the measured rounding bound. (c) Change the adapter docs and the row |
| S2 anchoring | The correction is applied before the flush's first rect read. Layout's writes never move a scroll offset, and a driven node is never the anchor. Measured: Chromium never re-anchors on a transform (it treats a pose change of the anchor as a suppression trigger); WebKit has no CSS anchoring; **Firefox counts the anchor node's transform**, so a pose write re-anchors (120 px at t = 0, drifting on every frame) | **Normative fallback, Firefox:** on an engine where the probe below shows that a transform moves the anchor, each driven participant, scroll containers included, gets `overflow-anchor: none` as an owned declaration, in the same mutation as its first pose write, restored byte for byte at settle (§6); the WAAPI engine carries it in every keyframe of the node's animation. **Probe:** once per document, at the start of the first flush that will write a pose (either engine) and before its first rect read, on a fixed, hidden 10 × 10 scroll container with no scrollbar (`scrollbar-width: none`, so classic scrollbars cannot empty its scrollport), `scrollTop` 10 and one child: one `translate` write, a 1 px reflow of the container, one `scrollTop` read. It is removed in the same task and counted in `stats.probes` |
| S3 React | Every L-MEAS-5 sequence in 18.3 and 19 gives a fresh capture or a reported aged one | None needed: aging is the conservative path |
| S4 held read | A per-frame rect read before writes is exact and costs ≤ 0.1 ms per held element | None needed for the rect. The re-layout test's integer offsets add the named `HOLD_OFFSET_QUANTUM` bound of §5.10 |
| S5 `scrollend` | Fires after momentum and smooth scroll; not where the content became shorter | §5.8's 150 ms |

Each spike's outcome is recorded with the checkpoint judgment that accepted it, and is reproduced
by its rows.

### 11.5 Bench harness and cost gates (D5)

The device gate is a **bench harness** of iOS-native-grade interaction scenes that runs under
Playwright in Chromium and WebKit. Chromium decides the cost rows (G8–G12); WebKit remains a
required frame/scoring/shape/status engine, and its cost rows are BLOCK/advisory on the 1 ms timer
(D12). A WebKit scene/variant whose only deciding failures/BLOCKs are G8–G12 is advisory; any
G1–G7/G13/shape/status failure still blocks. Each scene is scored frame by frame on the manual clock (oracle
error, first-frame continuity, velocity continuity, spring fidelity, settle exactness, inline-style
restoration) and on the real clock (script cost per frame and per commit, long frames). A scene
passes only with every metric inside its gate in both engines. The harness runs in iterations until
every scene passes; the iteration log is evidence.

Cost gates, measured by the harness:

- Commit (capture + flush) ≤ 2× the measured floor of the work this authority requires, at 1,000
  participants, unscrolled and scrolled by 1.5 viewports. The floor is measured on the same
  certification instrument and the same DOM, in the same run, by a minimal loop that performs
  exactly the reads of §4.1 item 1 and §4.3 step 2 (including the computed values §4.3 requires for
  active nodes) and the writes of §4.3 step 4, with no planner, solver, track, report or
  diagnostics work. The harness audits the floor's read and write counts against the authority
  before it may use the floor; an over-counting floor is a harness failure, not a slower engine.
  The legacy absolute `layout:COST` 4 ms read row is retired (owner decision D8, 2026-10-28); no P1,
  P2 or P6 gate depends on it.
- Steady frame p95 ≤ 2 ms at 300 nested movers.
- Sustained commits: 60 Hz commits with 300 moving participants are ≤ 2× the audited
  required-work floor for the same shape (per-run p95 ratio; median of 5 runs). The absolute
  steady-frame p95 ≤ 2 ms applies to non-commit frames.
- Held frame: the **incremental** held cost is ≤ 0.1 ms per held element at 1 and 10 held:
  `(p95(held frame) − p95(no-hold frame)) / held count`. The absolute total-frame G8 gate is unchanged.
- Read counts are exact: a commit reads ≤ 2N rects and 2N layout-size pairs, plus the computed
  values of §4.1 and §4.3; steady frames read zero; `stats` counts every production read (the
  development checks of §7.5 are outside the counts). Gate (Tier 0, production build, Chromium and
  WebKit, every change): browser `tier0:N30`, `N300` and `N2000` assert the exact floor, counted
  at the DOM API and by `stats` alike, and that a steady frame reads nothing and rewrites no
  unchanged declaration; `tier0:REACT_COMMIT` holds a React layout commit to two layouts and two
  style recalculations (Chromium).

**Certification instrument (D9, 2026-10-28).** The cost gates are decided on one pinned
environment, and every bench report records its fingerprint. The original P0/P1 instrument
(Ubuntu 24.04.5, Xeon @ 2.80 GHz, 4 vCPU) is no longer reachable from the execution environment;
its cost reports are historical and advisory. The P5 instrument is the table below. Its host has
since been updated past the pinned OS (macOS 27.2), so no reachable environment matches the
fingerprint: every cost report made now is advisory until the instrument is re-pinned, and the
relative merge-base-versus-head cost gate decides regressions instead. The pinned values were:

| Item | Pinned value |
|---|---|
| Host | MacBook Pro `Mac14,9`, Apple M2 Pro (10 cores: 6 performance, 4 efficiency), 32 GB |
| OS | macOS 27.0.1 (Darwin 27.0.0), arm64 |
| Runtime | Node 24.19.0, pnpm 10.20.0, Playwright 1.55.0 |
| Browsers | `chromium_headless_shell-1187` (Chromium), `webkit-2203` (WebKit), `firefox-1490` (advisory), headless |
| Load | 1-minute load average recorded exactly. Under D13 (2026-10-30) a load above 1.0 is controlled-load evidence, not by itself advisory; no other benchmark/build may run. P5 requires two independent five-run Chromium cost invocations (full + cost-only repeat) with G11 ≤ 2× and G9/G10/G12 green. |

The fingerprint is `sw_vers -productVersion`, `uname -r`, `sysctl -n machdep.cpu.brand_string`,
`hw.ncpu`, `hw.memsize`, `node --version`, `pnpm --version`, the Playwright version and the browser
build directories. A report whose **hardware/software** fingerprint differs anywhere is
**advisory** for the cost gates (its frame-scoring gates still decide); only a matching report
decides a cost gate. Under D13 (2026-10-30) the recorded 1-minute load is separate evidence: a
load above 1.0 is controlled-load evidence, not a fingerprint mismatch, and does not by itself make
the cost rows advisory. P5 requires two independent five-run Chromium cost invocations (full plus
cost-only repeat) with G11 ≤ 2× and G9/G10/G12 green.

**Required-work floor.** For each measured run, the harness builds the same participant DOM twice:
the engine fixture and the floor fixture. The floor fixture performs exactly the reads and writes
the authority requires, in the same order and count, with plain DOM calls and no engine state. It is
measured immediately before or after the engine fixture in the same process, with the same warm-up,
discard and sample count. The run's statistic is
`median(engine commit) / median(floor commit)`. The gate's value is the median of the 5 per-run
ratios; it passes only when that value is ≤ 2 in Chromium. WebKit cost rows (G8–G12) are
BLOCK/advisory under D12; WebKit frame/scoring rows still decide. The harness fails if the
floor's audited read/write counts differ from §4.1/§4.3, or if the engine and floor fixtures differ
in participant count or written properties.

**Measurement.** The bench page is served cross-origin isolated (COOP `same-origin`, COEP
`require-corp`) and measures script cost with `performance.now()` around the engine's own work: a
commit is `capture()` start to `flush()` return; a frame is the clock's `update` and `commit`
phases. Each run first measures the timer granularity `g` (the smallest non-zero difference over
1,000 consecutive reads). When `g ≤ 0.05 ms`, a frame sample is one frame; otherwise a sample is the
mean of 20 consecutive frames timed as one interval. Percentiles are nearest-rank.

| Gate | Per-run statistic |
|---|---|
| Commit ≤ 2× floor (1,000 participants; unscrolled, and scrolled by 1.5 viewports) | median of 30 commits after 5 discarded, for the engine and the floor separately; the run's ratio; median of the 5 per-run ratios |
| Steady frame p95 ≤ 2 ms (300 nested movers) | p95 of 600 frame samples |
| Sustained commits (60 Hz commits, 300 moving participants, 5 s) | per-run p95(engine commit) / p95(floor commit) ≤ 2; median of the 5 ratios |
| Held frame incremental ≤ 0.1 ms per held element (1 and 10 held) | p95 of 600 held-frame samples minus p95 of the same-shape no-hold samples, divided by the held count |

**Aggregation.** Per engine, one warm-up run is discarded, then 5 runs are measured, each in a fresh
browser process. A gate's value is the median of the 5 per-run statistics (for the commit gate, the
per-run ratio of the engine and floor medians). Cost gates pass on Chromium; frame-scoring gates
must pass in both required engines. WebKit cost rows (G8–G12) remain BLOCK/advisory under D12; a
WebKit scene/variant whose only deciding failures/BLOCKs are those rows is advisory, not a
certification reason. The report
lists every per-run statistic, the medians, `g` and the fingerprint, so an independent runner on the
pinned environment reaches the same pass/fail with no parameter left to choose.

### 11.6 The iOS-grade scene set (the v4 plan's P5)

Each scene reproduces a native iOS interaction with the public API only (vanilla scope, and the
React adapter where marked R). A scene is a scripted sequence on the manual clock, with optional
interruptions at fixed frames. Its real-clock twin replays the same script on the real clock for
cost.

The phase labels here (the heading, the "Needs" column) and in §11.2's L-OPS-1 and L-DRIVE-4 rows
(P3, P4) are the v4 plan's (2026-10), not later programs' phases.

| Scene | iOS reference | Sequence | Needs (v4 plan phase) |
|---|---|---|---|
| S-CARD | App Store Today card | A card expands to a full-screen sheet (shared `layoutId`, radius 20 → 0, nested title and image), collapses; reversed at 40% of the flight | P2 |
| S-PHOTO | Photos grid to detail | A thumbnail opens to the aspect-fit detail (aspect change, nested image counter-scale), back while scrolled 1.5 viewports, in a grid of 300 | P2 |
| S-SEG | Segmented control | The selection pill moves between 4 segments (shared `layoutId`); four taps 80 ms apart, each retargeting the running spring | P2 |
| S-ACC | Settings disclosure (R) | A row expands, its siblings and the scroller content move; a second row expands mid-flight; the first collapses | P2 |
| S-STACK | Notification stack | A stack of 6 cards fans out to a list (nested participants, presence on the counts), collapses | P2 |
| S-ISLAND | Live activity morph | A pill morphs to an expanded card (size, radius, crossfade of contents), interrupted back at 30% | P2 |
| S-INSERT | Mail, new message on top (R) | Three items enter at the top of a list scrolled by 1.5 viewports, under presence, with the siblings moving | P2 |
| S-DELETE | Reminders, delete (R) | An item exits under presence, siblings close the gap; a second delete 100 ms later | P2 |
| S-REORDER | Reminders, drag reorder | A drag through the drive seam with the list reordering under it; release with velocity | P4 |
| S-SHEET | Sheet detents | A sheet dragged between detents through the drive seam; released with velocity; flick to dismiss | P4 |
| S-BULK | Large list shuffle | 1,000 participants, 300 moving, shuffled; the §11.5 cost shapes | P2 |

**Frame scoring (manual clock, every frame, every participant).** Chromium and WebKit; Firefox
advisory.

| Metric | Gate |
|---|---|
| Oracle error: drawn rect against the §11.1 oracle | ≤ 0.05 px on every edge |
| First-frame continuity: the track at its origin (`c(t₀)`) against the last presented frame, and the first frame after each change against the oracle at the time since its origin (§4.5) | ≤ 0.05 px (≤ 0.5 px for an aged capture in a React time slice) |
| Velocity continuity: at each retarget, the presented edge velocity after against before | ≤ 1% of the larger speed + 1 px/s |
| Spring fidelity: the drawn edge against the independent spring oracle of §11.1 | ≤ 0.05 px |
| Settle exactness: after settle, the rect against the layout box, and the pose | ≤ 0.01 px; no pose declaration left |
| Restoration: every owned inline declaration after settle | byte for byte the authored one |
| Reports | `status` and `snapped` exactly as the scene script expects |

**Real clock.** Per frame, script cost p95 within the §11.5 steady-frame gate, and no long frame
(script over 8 ms) after the commit frame. Per commit, the §11.5 commit gate.

**Iterations.** The harness writes one report per run: the fingerprint, every metric per scene
and engine, and pass/fail. An iteration is a run, then a fix for every failing metric (engine,
never the gate), then a re-run. `bench/layout/ITERATIONS.md` logs each iteration: the failing
metrics, the root cause and the fix commit. Reports are run artifacts, not repository files: a
claim of qualification rests on a report reproduced from a commit, never on a stored file. The v4
plan closed P5 when one report on the pinned environment passed every scene in both engines. That
condition cannot be met now: no reachable environment matches the pinned fingerprint (§11.5,
"Certification instrument", D9), so every cost report is advisory until the instrument is
re-pinned, and no pinned-environment pass is claimed.

## 12. Accepted risks and documented platform bounds

- **Scroll anchoring during a run.** A driven node is never the anchor (§11.4 S2). A layout shift
  presented mid-run is compensated by the browser only through non-driven content. With only
  driven nodes visible in a scroller, the shift is presented uncompensated, as on a page without
  anchoring. Chromium already suppresses compensation when the anchor's pose changes.
  Under the Firefox fallback a driven scroll container does not anchor its own content for the run
  either (its `overflow-anchor: none` applies to itself as a scroller).
- **Scrollers inside unknown closed shadow roots.** A closed root that holds no participant hides
  its scroll events and its slots (§4.6), so a handoff out of a scroller inside it while it scrolls
  is not degraded by §5.8. Registering any element inside that root as a participant makes it known.
- **A participant moved by an ancestor.** The viewport-fixed test of §5.8 runs for a reparent only
  when the participant's own flat parent changed. A non-participant ancestor moved into a
  viewport-fixed sheet while the document scrolls carries its participants without it; register
  the moved container as a participant to cover it.

- **Compositor lag.** During asynchronous scrolling the main thread can trail the screen by up to
  one frame. It is uniform inside the scrolled layer (no visible effect); across layers it is
  handled by §5.8 for handoffs and bounded per frame for held elements (§5.10).
- **Held fractional re-layout.** A held node re-laid out by a fraction of a pixel is drawn within
  `HOLD_OFFSET_QUANTUM` (1 CSS px) of its held point, once per re-layout, without accumulation
  (§5.10).
- **Fixed descendants of posed participants** are re-contained (§4.6).
- **Captures from third-party rendering callbacks** are outside the contract (§4.1).
- **Aged captures** do not animate undriven participants; this is reported, and the fix is
  documented (§4.1, §4.4).
- **Bounding-box-preserving author rotations** removed by a commit are not detected; the box motion
  stays exact (§4.2).
- **Spring runs** last until settle (1.67 D in the example); perceived completion uses `p(t)` and
  ends at D; the promise resolves at settle (§5.3).
- Nested layout motion is not compositor-smooth while the main thread is blocked.
- The WAAPI engine reads a retarget's B on the main thread; under jank the compositor may have drawn
  ahead of it. It does not follow the Ani clock's time scale.
- Render-phase reads bend React's purity norm (reads only) and can force a layout during render when
  the DOM is dirty.
- A state change that renders no participant, group, `AnimatePresence` or `useLayoutTrigger()`
  does not animate (documented; development warning `ANI_DEV_LAYOUT_UNCAPTURED` when a box moved).
- The timing kind's velocity term is a continuity device, not spring physics; the spring kind is.
- Text under scale re-rasterizes and can look soft mid-flight.
- An authored `translate`/`scale` change during a run applies after settle (one jump at the settle,
  from the frozen composition to the author's value).
- A presence `transform` that animates during a layout run is a visual layer on top of the tracks of
  its element and its participant descendants (§3.2).
- A size channel whose carried velocity would take it below one pixel loses that part of the
  velocity (§5.2).

## 13. Sources

- HTML, update the rendering: https://html.spec.whatwg.org/multipage/webappapis.html#update-the-rendering
- CSS Scroll Anchoring 1: https://www.w3.org/TR/css-scroll-anchoring-1/
- CSSOM View (`getBoundingClientRect`, scroll events, `scrollend`): https://drafts.csswg.org/cssom-view/
- CSS Viewport (visual viewport scale): https://drafts.csswg.org/css-viewport/
- CSS Positioned Layout (sticky): https://drafts.csswg.org/css-position/
- CSS Transforms 2 (individual transforms, containing blocks): https://drafts.csswg.org/css-transforms-2/
- HTML `inert`: https://html.spec.whatwg.org/multipage/interaction.html#the-inert-attribute
- Pointer Events 4: https://www.w3.org/TR/pointerevents4/
- WCAG 2.2, animation from interactions; focus order: https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions , https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html
- Apple, WWDC23 *Animate with springs*: https://developer.apple.com/videos/play/wwdc2023/10158/
- React: `startTransition`, `useLayoutEffect`, `'use client'`: https://react.dev/reference/react/startTransition , https://react.dev/reference/react/useLayoutEffect , https://react.dev/reference/rsc/use-client
- Motion layout animations: https://motion.dev/docs/react-layout-animations
- Playwright browsers (WebKit is not branded Safari): https://playwright.dev/docs/browsers
