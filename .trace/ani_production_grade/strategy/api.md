# Strategy: API non-intuitiveness (A1-A10, S2, S3)

Facts that shape every proposal (verified):
- Only React has a layout adapter. `grep ani-layout` in vue/solid/svelte returns nothing. Their layout story is the vanilla `createLayoutGroup`, so every layout change lands in `@freestylejs/ani-layout` (framework-free) and the React wrappers; Vue/Solid/Svelte inherit it for free.
- S2 is React-only. Vue (`onScopeDispose`, vue/src/ani/use_follow.ts), Svelte (`useTimeline` -> destroy) and Solid dispose once with no effect replay. `useOwned` (react/src/ani/owned.ts) is the single root; `useFollow`, `useTimeline` and `useAniStates` all go through it.
- The trigger-contract check (A1/S3 warnings) is DEV-only and React-only (`MutationObserver` in react/src/layout/context.ts, `OWNED_STYLE` allow-list, `TRIGGER_WARNING` at line 68). No production cost or behavior.

## 1. Root-cause clusters

**C1. Lifecycle replacement instead of lifecycle stability (S2, A9).** `useOwned` disposes in the StrictMode simulated cleanup (owned.ts:62-66 cleanup sets `slot.disposed=true; dispose()`), and the reconnect pass replaces the slot (owned.ts:51-56). Any other effect in the same component captured instance A in its closure and runs on the reconnect pass before the re-render delivers B. The result is `ANI_DEV_DISPOSED_USE` (core/src/ani/raf/group.ts:1173 etc.), a silently lost mount-time `jump` (Maps, ios_maps_sheet.tsx:542-545), and the private `_disposed` cast (ios_app_folder.tsx:131,135). The API.md line 5 guarantee ("StrictMode effect reconnection re-creates a disposed object") documents the hazard instead of removing it. Dev and prod behave differently (an extra render and a different instance in dev only).

**C2. Capture-in-render is an implicit contract with no first-class escape (A1, S3).** A flush is armed only by rendering a participant, `LayoutGroup` or `AnimatePresence` (`touch()` context.ts:340, `LayoutGroup` render layout_group.tsx:120). A state owner that renders none needs `useLayoutGroup().update(fn)`, which is flushSync-based. The only guard is a heuristic, DEV-only allow-list. Heuristic false positives (L4/L5/L7/L8/S3) train users to ignore it (D2). Custom properties are deliberately "suspect" (context.ts, diff comment), but the app knows which `--vars` are paint-only; there is no way to say so.

**C3. Two vocabularies for one physical spring (A6).** Layout: `{duration, bounce}` -> `physics.spring` (omega=2pi/D, zeta from bounce; core/src/physics/spring.ts:172-173). Follower: `{m,k,c}`. The conversion is three lines (`device.tsx:215`, `springConstants`) but every iOS test bed had to import it (maps:133, notifications:166, photos:22). It is a pure-number identity, so it belongs in `physics`, where `omega` and `zeta` already live.

**C4. The drive port is "position + velocity only" and completion/ordering are implicit (A2, A7, A10).** `LayoutDriveHandle.release(): void` (layout/src/types.ts, `release(velocity?): void`). Completion arrives only through the `update()` report if a flush was started first; the "update THEN release" rule lives in a code comment (ios_maps_sheet.tsx:328 "the flush inside onDetent already moved A; the release lands there"). Drive cannot scale because a held pose is translate-only (README Direct manipulation: "drawn origin = take point + offset"). Mounting something and animating it in needs the mount-hidden then microtask-update dance (maps:586-595).

**C5. Counter-scale cost is inherent to transform-FLIP, but undiscoverable (A4, A3).** `layout: true` animates size by scale; descendants distort unless each is its own `layout: 'position'` participant (README Limits: "Use `layout: 'position'` on text"). The Island needs 12 `<Piece>` participants. A3: `layoutCrossfade` owns `opacity` on a layoutId pair, so presence opacity on the same node disables it, silently.

**C6. Documentation debt (A8, A5).** `AnimatePresence custom` exists (presence.tsx:41-44, :260, :669) but is absent from API.md and the README; A5's focus rule now warns but the §8 rule should sit in the guide.

## 2. Workstreams

### W1. StrictMode-stable ownership + public `disposed` (S2, A9). P0, effort S-M.
- **Root cause:** C1.
- **Options**
  - (a) Deferred dispose. The effect cleanup marks the slot `pending` and queues a microtask that disposes only if still pending; the same-task StrictMode reconnect clears `pending`, so the instance is never disposed. A deps-change replacement still disposes the previous slot synchronously in the new slot's setup (cleanups all run before setups, so the setup can see the previous committed slot). The replacement path stays as a fallback for an already-disposed slot.
  - (b) Stable facade forwarding to the committed instance. Rejected: every `Follower`/`RafTimeline`/`StateController` member (including `bind` and `onUpdate` registrations that disposal drops) must be forwarded and re-registered. That is a hidden wrapper over the engine, breaks type guards (`isTimeline`), and is a second implementation to audit.
  - (c) Revivable instances (`revive()`). Rejected: changes the locked core contract "`dispose()` stops for good, later `set` resolves `'disposed'`" in core/src/API.md:278,370 for four adapters, to fix one React dev behavior.
  - (d) Docs only. Rejected: the ledger shows 10 warnings per restore and a lost jump. This is the single most common React-dev hit, because every Next/Vite template turns StrictMode on.
- **Recommendation: (a)** plus a read-only `disposed: boolean` on core disposables (follow, rafTimeline, waapiTimeline, group, machine) and on `LayoutGroup`. (a) works because React's StrictMode disconnect/reconnect runs synchronously in one commit, before any microtask. Real unmount: the microtask disposes (<= 1 microtask later). Real replacement: sync, as now. Residual honest case: a React 19 `<Activity>` hidden for more than a microtask and re-shown still falls back to a fresh instance; document that and tell authors to key effects on the object (already the Maps pattern). `disposed` is the guard for async continuations (`await group.update().then(() => follower.set(...))`) that cannot key on identity; it removes the `_disposed` casts.
- **Moat impact:** preserves (pure-construction rule untouched, factories unchanged, `dispose()` semantics unchanged); strengthens dev/prod parity (no extra render, no dev-only second instance).
- **Contract/migration:** react/src/API.md line 5 and the `useTimeline` paragraph rewritten: "StrictMode effect reconnection keeps the committed object; disposal is deferred one microtask and cancelled by a same-task reconnect." React adapter tests that assert synchronous disposal on unmount must `await Promise.resolve()`. core: add the `disposed` getter (S, additive). Vue/Solid/Svelte: no change (no replay). Delete the Maps comment/key-on-follower workaround and the Folder `_disposed` casts afterwards.
- **Validation:** StrictMode test with an effect in the same component calling `follower.set` / `jump` on first commit: `follower` identity is the same before and after mount, zero `ANI_DEV_DISPOSED_USE`, the jump survives, render count equals the non-strict count plus StrictMode's own double render. Unmount disposes after one microtask; a deps change disposes the old instance before the commit's effects finish; an Activity hide/show yields a new instance with an inert, bound ref. Same suite for `useTimeline`/`useAniStates`. Rerun the Notifications scene: 0 warnings (was 10/restore).
- **Dependencies:** none; D2 (warning quality) benefits.

### W2. First-class layout trigger: `useLayoutTrigger()` (A1). P1, effort S (React only).
- **Root cause:** C2: capture happens in render of a participant; a state owner with no participant has nothing to touch.
- **Options**
  - (a) Docs plus decision table only (the warning text already names `LayoutGroup` placement and `update(fn)`).
  - (b) New hook `useLayoutTrigger(): void` in the state owner: it calls `scope.touch()` in render and `scope.commit()` in a layout effect, exactly what a participant render does, without registering one. It is not an engine change; it exposes the existing adapter contract. Works for state setters, store subscriptions and route changes, with no `flushSync`.
  - (c) Make `useLayoutGroup().update(fn)` the only path. Rejected as the sole path: `flushSync` is wrong inside effects and event batches.
- **Recommendation: (a) now, (b) with it.** A decision table in the React docs: "Does the commit that changes geometry render a participant/LayoutGroup/AnimatePresence under this scope? yes -> nothing; no -> `useLayoutTrigger()` in the state owner, or `useLayoutGroup().update(fn)` for an imperative change." Change the `TRIGGER_WARNING` text to name `useLayoutTrigger()` first.
- **Moat impact:** preserves (explicit, no auto-detection; the DEV warning remains as the guard).
- **Contract/migration:** adapter-only; additive. Vue/Solid/Svelte have no render-capture model: the vanilla `group.update(mutate)` is already the explicit trigger, so nothing to port.
- **Validation:** adapter test: a state owner rendering no participant, with a `useLayoutTrigger()` call, animates a child's reorder with zero warnings and `status:'ended'`; without the hook the existing warning fires once. Browser case on the Maps place-card path.

### W3. Explicit paint-only opt-out for the DEV heuristic (S3). P1, effort S.
- **Root cause:** C2. The heuristic cannot know that `--right-reveal` or an Island progress var feeds only `scaleX(var(...))`; a hand `style.setProperty` (ios_swipe_actions.tsx:196-199) is not an Ani-owned write.
- **Options**
  - (a) Attribute `data-ani-paint="--right-reveal --progress"` on the element or any ancestor (observer checks `target.closest('[data-ani-paint]')`, exact names, space-separated). Framework-neutral, DEV-only, zero production bytes, no TS surface.
  - (b) `LayoutGroup` prop. Weaker: the implicit root scope has no props, and it is React-specific.
  - (c) Heuristic change: treat all `--*` as paint-only. Rejected: a var can feed `width`/`top` and the miss is then silent; `--right-reveal` is the same shape as a layout-moving reveal width.
  - (d) Owned-write registry (core records keys a `bind` resolver writes per element). Covers only Ani-bound writes, not `setProperty`; adds core-to-adapter coupling and exempts layout-feeding vars wrongly. Rejected.
- **Recommendation: (a).** The author states the contract in markup; the engine still guesses nothing.
- **Moat impact:** preserves and strengthens (truthful, auditable, tells the owner who asserted it).
- **Contract/migration:** a documented attribute in the React layout guide; no API change. Vue/Solid/Svelte: not applicable (no observer).
- **Validation:** jsdom test: a `--var` write under `data-ani-paint` raises no warning, the same write without it raises exactly one; Island and Swipe scenes run with an empty warning log.

### W4. One spring vocabulary: `physics.springConstants` (A6). P1, effort S.
- **Root cause:** C3.
- **Options**
  - (a) `physics.springConstants(spec: {duration, bounce?} | Spring, mass = 1): {m, k, c}` returning `{m, k: m*omega^2, c: 2*m*zeta*omega}`. Pure numbers; the result spreads straight into `follow({spring: {...physics.springConstants(...), tolerance}})`.
  - (b) Accept `{duration, bounce}` inside `follow`'s `spring`. Rejected: a union input blurs validation and error messages, and adds a second spelling of the same input.
  - (c) Keep it in apps (status quo). Rejected: three test beds copied it; drift from the layout formula is invisible.
- **Recommendation: (a).** Add `physics.springConstants`, delete `springConstants` from device.tsx.
- **Moat impact:** preserves (numbers only, explicit, no alias); strengthens "one spring model".
- **Contract/migration:** core additive (+API.md `physics` section). Adapters: none. Docs must say that tolerances differ in unit (follow tolerance is in value units; layout settle is in px), and that the follower integrates by RK4 while layout uses the closed form, so they agree to numerical tolerance, not bit-exactly (relates to S1's 1.3-3 px WebKit gap).
- **Validation:** oracle test: for a grid of `duration` in [0.1, 2] and `bounce` in (-0.9, 0.9), simulate `follow` on a manual clock to settle and compare with `physics.spring().at(t, x0, v0)`; assert max error under 1e-3 of x0 and exact equality of omega and zeta from `k` and `c`. Label RK4 error honestly in the test header.

### W5. Drive completion and ordering (A7, A2). P2, effort M (layout spec §5.10; shared with the engine area).
- **Root cause:** C4.
- **Options for A7**
  - (a) `release()`/`cancel()` return `Promise<LayoutDriveState>` that resolves to the final state (`'released' | 'cancelled' | 'invalidated'`) when the hold finishes; never rejects; repeated calls return the same promise; a handle already terminal returns a resolved promise. This is structurally compatible with the gesture layer's port: a function returning a promise is assignable to `void`.
  - (b) `handle.settled` property, no return change. Equivalent, less ergonomic.
  - (c) Atomic `group.update(mutate, {release: handle, velocity})`. Removes the order footgun but creates a second completion notion (report vs hold). Defer.
- **Recommendation A7: (a)** plus a README recipe "settle = `update(mutate)` then `release(v)`; the release lands at the A the flush moved". Add a dev warning if `release` is called while a `capture()` is open but unflushed. (b) only if the owner dislikes changing the return type.
- **A2 (drive cannot scale): docs only.** Keep drive translate-only; document the Photos recipe (set a size custom property, drive the origin, return the size through `group.update`). A held scale pose would reintroduce soft/distorted text during a drag, the A4 problem, and expand the §5.10 descendant-ride model (counter-scale of every rider, a new velocity channel). Real size with per-frame hold read is the truthful path (1 rect per held element per frame, README).
- **Moat impact:** preserves (explicit; no hybrid), strengthens interruptibility documentation.
- **Contract/migration:** ARCHITECTURE §5.10 and README Direct manipulation updated; `LayoutDriveHandle` type updated. React: `useLayoutDrive().take` just passes the handle through. Vue/Solid/Svelte: via vanilla, same handle.
- **Validation:** L-DRIVE-4 additions: the promise resolves `'released'` after landing, `'invalidated'` on removal/dispose/kill switch, same promise on repeat call, never rejects; a Maps jsdom test replaces the `.then(report => ...)` chain with `await handle.release(...)`.
- **Dependencies:** layout-engine researcher (S1 release frame, hold semantics).

### W6. Resize and enter ergonomics (A4, A10, A3). P2 docs / P2 primitive, effort S docs, M primitive.
- **A4 counter-scale boilerplate.** Root cause C5, inherent to scale-based FLIP.
  - Options: (a) docs recipe plus a rule-of-thumb diagnostic; (b) engine auto-registers descendants (text leaves): rejected, it is guessing (needs DOM scans, changes `maxParticipants`/read counts, violates "exact read counts"); (c) group default `layout` (`LayoutGroup layout="position"`, merged like `motion`): saves one option per participant but not the participant.
  - Recommendation: (a) now: a "Resizing cards" guide section with the Island `Piece` pattern (participant + inner presence layer) and the read-cost note (2 rect + 2 offset + 1 style per participant, P2 ledger: linear). (c) is optional sugar; do it only if the owner wants it. Vanilla already has the loop (`for (const el of root.querySelectorAll(...)) group.add(el, {layout:'position'})`), so nothing for Vue/Solid/Svelte.
  - Moat impact: preserves (explicit participants, auditable reads).
- **A10 mount-then-raise.** Root cause C4.
  - Options: (a) docs recipe (the two-flush pattern, plus "use `usePresence` `enter` when the entrance needs no layout run"); (b) `LayoutOptions.layoutEnter?: {x?: number; y?: number} | ((box) => {x?; y?})`: for a first-registered, non-handoff participant, the engine synthesizes the before-box as the after-box offset by the px vector, then the flush animates it as a normal mover (same caps, culling, reduced-motion, interruptibility); the function is evaluated at flush from the already-read after-box, isolated like `onSnap`. Default unchanged ("appears in place", §4.4).
  - Recommendation: (a) first, then (b) behind a spec decision. Hit rate is low (one test bed, sheet/card mounts) and §4.4 and the diagnostics code paths grow. It stays numbers-only and engine-explicit.
  - Validation for (b): an oracle test comparing a `layoutEnter` mount with the equivalent two-flush dance (same track, same first frame B), plus a read-count assertion (no extra reads).
- **A3 opacity presence on a layoutId node.** Add a DEV typed warning when a presence pose containing `opacity` is applied to an element whose `layoutId` crossfade is live, and document "put presence on an inner layer". No new primitive. Validation: unit test of the warning, once per scope.

### W7. Documentation sweep (A8, A5, plus all of the above). P1, effort S.
- A8: document `AnimatePresence custom` in API.md and the layout guide with the exact semantics ("data, not an exit-variant resolver"; read by `usePresence().custom`; the use case is the exit direction depending on a prop that changed in the same render that removed the child, since the departing child's props are frozen). Add one tested example.
- A5: put the §8 focus rule in the guide and link the `focus-in-follower` diagnostic.
- Add the lifecycle table (W1), trigger table (W2), paint attribute (W3), spring bridge (W4), settle recipe (W5), resize recipe (W6).
- Validation: `analyzing-documentation-drift` pass; every documented example runs as a test.

## 3. Hit-rate ranking (real developers)
1. S2 (every React dev in dev mode using `useFollow` or `useTimeline` plus an effect): W1.
2. A1 (any state owner that is not a participant): W2.
3. A4 (any resizing card with text): W6 docs.
4. A6 (any iOS-style UI mixing follower and layout): W4.
5. S3 (anyone with CSS vars inside a participant): W3.
6. A7 (gesture authors): W5.
7. A10, A2, A3, A9 (specialized); A8, A5 (docs only).

## 4. Do not do
- No auto-registration of descendants/text as participants (A4); it is engine magic and breaks the read-count contract.
- No facade or proxy around follower/timeline (S2b), no `revive()` (S2c): changes the locked `dispose()` contract for a React-dev-only symptom.
- No heuristic that treats all custom properties as paint-only (S3c) or an owned-write registry in core (S3d).
- No scale pose on the drive (A2) and no scale/typed values in core; do not teach the drive a size model.
- No `{duration,bounce}` input on `follow` (second spelling); the conversion is a pure function in `physics`.
- No compat shims for `release()` returning `void`; V2 is a hard migration, and the type change is additive for the gesture port.
- No automatic engine selection to dodge A4 (e.g. "use WAAPI for text"); the engine stays an explicit developer choice.

## 5. Open questions for the owner
1. W1: is a deferred (microtask) dispose on unmount acceptable, given tests that assert synchronous disposal? Is the documented Activity-hide fallback acceptable, or do you want `<Activity>` treated as non-disposing?
2. W1/A9: should `disposed` be public on all disposables, or only follower/layout group?
3. W3: attribute name and scope (`data-ani-paint`, exact names, `closest()`), or a runtime-level setting?
4. W5: return a Promise from `release`/`cancel`, or a `settled` property? Do you want the atomic `update(..., {release})` form?
5. W6: do you want `layoutEnter` in the 0.2.x spec, or keep the recipe only? A `{edge: 'bottom'}` sugar form?
6. W4: should the helper be `physics.springConstants` or live only in docs as a snippet? (Recommendation: ship it; it is three lines but carries the shared-formula guarantee.)
7. Should Vue/Solid/Svelte get layout adapters at all? Today they are vanilla-only, so these proposals need no work from them; confirm that is the intended scope.
