# Strategy: LOGIC problems (L1-L8, S1, S2/S3 logic, S4)

## 1. Root-cause clusters (why 8 bugs survived 2065 tests + a tribunal)

**C1. The tests are a hand-written scenario list; the bugs are in the product of features.** Every bug is a pair: L1 = hold x resize-in-place (scope.ts readHolds ~2346); L2 = release x layoutId handoff in the same task (~7205); L3 = hold x track-start on a rider (~5942); L6 = presence enter x resolver (presence.tsx ~638); L8 = AnimatePresence commit x first participant registration; L4/L5/L7 = dev observer x Ani's own writes. §11.3 promises a "model-based fuzz ... take, move, release, cancel ...", but the implemented fuzz (tests/browser/cases/layout_ops.ts:1883+, shared pair + presence + capture/flush) has **zero take/move/release ops** (grep: none). Hold is covered only by scenarios (layout_drive.ts, L-DRIVE-1..6), each a hand-picked shape. The "P0-P6 TRIBUNAL PASS" verified row-to-evidence traceability in a closed world: rows = the test list, so an untested pair is invisible to it.

**C2. Oracles check solver math, not end-to-end continuity, and sometimes enshrine the defect.** The oracle (§11.1) is a closed-form track from t=0 of the first painted frame: it proves `c(0)=B, c'(0)=v`, not that the painted trajectory across an *event boundary* is continuous. S1 is therefore asserted as correct: spec §4.5 l.481, §5.10 l.883, row L-DRIVE-1 ("first release update dt = 0"), mutation M7 ("release first update dt = 0 -> L-DRIVE-1": the suite fails if you fix the bug), drive.test.ts:462, layout_ops.ts:3428/3437, layout_drive.ts:210/2781. G1 also encodes a loosened tolerance (`expectClose(worstOrigin, 0, 1, ...)`, S4) rather than TOL.

**C3. The React adapter is an implicit state machine of 8 flags** (context.ts:232-262: `queued, touched, initialCapture, initialPending, capturedSinceCheck, warned, generation, member.leaving`) driven by microtasks queued from several entry points (`commit`, `touch`, `add`, `update`). L8 is a microtask-order race between two entry points; tests only covered the order "participant ref, then AnimatePresence effect". Nothing enumerates orders.

**C4. Dev warnings are a syntactic heuristic with no provenance.** The MutationObserver cannot tell Ani's writes from the author's, so every fix is an allowlist (`OWNED_STYLE` grew by 11 properties) or a special case (`holds` map, `canonicalStyle` re-parse for SSR `top:0` vs `top: 0px`). L4, L5, L7, S3 are one bug class, and unknown properties will recur. jsdom cannot tell what real CSSOM serialization and mutation timing do (D3).

**C5. Derived quantities have several hand-maintained definitions.** "Velocity of a node" is a boolean table at plan time (scope.ts:5942 `moving && !holding && !waapi`, now `|| underHold && p.hold===null`) instead of "analytic velocity of the drawn box" (§5.10 already defines it: residual + h-dot). Hold size/origin fields are updated in separate branches (L1). No test compares planned velocity with finite-difference velocity of painted frames.

**C6. Three first-frame timing rules coexist** (S1): layout rest (dt=0), layout moving (continue), core clock joiner (first delta = time since subscribe, loop/clock.ts:862-870), core retarget (full dt). Nothing tests agreement.

## 2. Workstreams

### W1. Participant state-machine model + sequence-generated tests (P0, L)
- **Addresses:** L1, L2, L3, L6, L8 and all future interactions; C1.
- **Root cause:** no explicit model, no pair/sequence coverage.
- **Options:** (a) add more scenario rows per bug (what happened); (b) extend the existing seeded fuzz with the missing op classes + a reference simulator; (c) fast-check style shrinking. Recommend **(b) with delta-debugging shrink**, because the repo already has a seeded `rng`, the manual clock (`@freestylejs/ani-core/testing`), `rect_model.ts` (jsdom) and the browser harness; no new dependency.
- **Model state per participant** (product): reg {unregistered, registered-uncaptured, captured}; motion {rest, track(unstarted|started; timing|spring), kept-timeline, crossfade lead, crossfade follower, frozen}; hold {none, held, released-landing, invalidated}; presence {none, entering, present, exiting, removed}; identity {no id, lead, follower, pending handoff}; ancestry {root, rider-of-moving, rider-of-held, held-with-riders}.
- **Op alphabet** (timestamped on the manual clock; jitter classes 60/120 Hz, one 120 ms frame): commit(style|class|resize-in-place|relayout-move|centred-resize), capture, flush, frame(dt), take, move, release(v), cancel, presence.enter/exit, mount/unmount a layoutId node, StrictMode replay, scroll(presented/unpresented), ancestor scale, reduced-motion toggle, kill switch, dispose.
- **Generation:** (1) exhaustive **all-pairs** over the alphabet in ~6 contexts (~20 ops = 190 pairs x 6 = ~1100 short cases, seconds in jsdom): L1 = (take, resize), L2 = (release, handoff), L3 = (take, track-start on rider), L6 = (enter, resolver), L8 = (presence commit, first add): every one is a pair. (2) seeded random sequences length 8-30, nightly 10k seeds, failing seed becomes a named regression row. (3) run the same generator in Chromium/WebKit for geometry, jsdom for logic.
- **Invariants (checked every frame / at idle):**
  I1 no uncovered pixels: shared-pair union coverage >= 0.99 (existing E2 metric);
  I2 velocity continuity: at every op boundary, finite-difference velocity of the painted box before vs after differs by <= eps, and planned `node.velocity` equals the finite difference of the following frames (catches L3 and S1 in one property);
  I3 no duplicate live layoutId: count of visible non-follower elements per id <= 1 (L2);
  I4 B precedes flush: any flush after a commit that registered/changed a participant has a capture; zero `capture-less-flush` diagnostics when the sequence obeys the trigger contract (L8);
  I5 restore byte-identical: `style` attribute string equals the pre-run snapshot at idle, including SSR-serialized forms (L4);
  I6 every hold terminates: handle in a terminal state and `stats.holds===0` within N frames of release, or on removal/handoff/dispose (L2);
  I7 **zero warnings and zero diagnostics for contract-obeying sequences** (single cheapest global property; L4, L5, L7, L8 all violate it);
  I8 held origin == take + offset every frame and drawn size == presented size (L1); riders at own+h (L3);
  I9 deterministic replay of a seed.
- **Oracle independence:** a separate piecewise integrator (extend `__tests__/oracle.ts`) that re-plans at each op using only (drawn box, finite-difference velocity) read from painted frames, never solver internals.
- **Mutation gate:** revert each of the 8 fix hunks as a mutant; the suite must fail on at least one generated property (measures "would it have caught it"). Add to §11.3 list.
- **Moat impact:** strengthens evidence discipline. **Spec:** make §11.3 true (implement the listed ops) and list the pair matrix. **Migration:** none; tests only.
- **Validation:** all 8 mutants killed; I7 holds over 10k nightly seeds. **Deps:** W2, W3.

### W2. S1: unify first-frame timing; add cross-engine continuity gate (P0, S code + M spec/tests)
- **Addresses:** S1, P4, WebKit 1.3-3 px layout/follower drift.
- **Analysis of the rules** (A = layout dt=0, B = continue from last painted frame, C = continue from release instant):
  - Painted frame k shows the held node at H_k (the hold reads and writes every frame, so the hold is already "moving"). `release` happens between frames (t_k < t_rel < t_{k+1}); B_origin = *presented* origin = x_k (H18-E, scope.ts:3393: deliberately not the unpresented finger target).
  - Rule A: frame k+1 repaints x_k. Loss versus continuous motion = v*dt: at 2000 px/s, 60 Hz = 33 px; 120 Hz = 17 px (matches the measured Chromium zero-progress frame). Every flick release hitches.
  - Rule C: loss = v*(t_rel - t_k), uniform in [0, dt]. Wrong in principle: x_k is the pose *at t_k*, so its elapsed time is t_{k+1}-t_k, not t_{k+1}-t_rel. Also needs wall-clock stamps, which reintroduces nondeterminism for manual-clock tests.
  - Rule B: frame k+1 = c(dt) with c(0)=x_k, c'(0)=v. Zero loss, deterministic, identical to the moving-node rule already in §4.5 (l.476-479) and to what the retarget path already does in flight (scope.ts:6971 `continues = hold.releaseStarted`). Jank is bounded by the clock's lag smoothing (§4.5), so the "120 ms block costs a late frame" rationale for dt=0 does not apply to a node that was already painted moving.
  - The WebKit drift is the same quantity: the core follower already PLAYING gets a full-dt first update (rule B), layout gets 0; v*dt = 1.3-3 px at the 80-180 px/s typical of the spring's tail.
- **Recommendation: rule B for release; keep dt=0 only for a track whose B no frame painted moving.** One uniform statement: "a track continues the last painted frame's time iff its B is a box a painted frame presented while moving; otherwise it starts at rest (first update dt=0)". Release qualifies iff >=1 held frame was painted since take (a tap take->release in one frame stays at rest: the existing `drive.started ?? false` at scope.ts:3118 already encodes this). Code: scope.ts:3533/3542 (`releaseStarted`, `d.started`) and the size continuation `sizeStarted`; delete §4.5 bullet 3 and the "first update dt = 0" clause in §5.10 l.883; L-DRIVE-1 row becomes "frame k+1 progress >= 0.9*v*dt"; M7 inverts ("release with dt=0 after a painted held frame must fail L-DRIVE-1"). Tests to rewrite: drive.test.ts:462, layout_ops.ts:3428-3437, layout_drive.ts:210, 2781.
- **Core follower rule** (follow.ts / loop/clock.ts:862): follower `set()` while PLAYING already follows B. From idle with a velocity seed (gesture release into a follower, Swipe/Notifications pattern) the clock's `joinedAt` gives first delta = t_frame - t_set (rule C). Make a seeded-velocity subscribe skip the joiner override (a tiny optional Animatable flag), so core is B too; from rest with zero seed keep joiner semantics (x grows as t^2, invisible). No public API change.
- **Moat impact:** strengthens ("time is truth", velocity-continuous). **Migration:** observable motion change on every release (one frame further along); update NATIVE_QUALITY records; no adapter change.
- **Validation:** new browser row **X-ENGINE**: same recorded gesture trace on the manual clock, same spring via `springConstants()`, layout hold->release vs core follower: |delta| <= 0.5 px every frame at 60/120 Hz in Chromium+WebKit (this test would have found S1 on day one); plus I2 over release at velocities {0, 200, 2000}.
- **Priority P0 (visible on every flick); S code.** Owner decision needed (spec reversal).

### W3. Adapter lifecycle as an explicit machine + ordering matrix (P1, M)
- **Addresses:** L8, S2 (logic), C3.
- **Root cause:** 8 flags, microtasks queued from 4 entry points; `initialCapture/initialPending` bolt-on fixed one ordering.
- **Options:** (a) keep flags, add tests per ordering; (b) replace with one scope phase enum {idle, mount-pending(capture owed), flush-queued, flushing} and a single owed-capture rule "a flush is never queued without the capture it owes", enforced in `run`; (c) move capture ownership into the engine (engine refuses a capture-less first flush when one is possible). Recommend **(b)**: `run()` already has the fix (context.ts:~259); formalising makes it testable by W1's model; (c) crosses the engine/adapter seam and risks the spec'd capture-less semantics.
- **Orderings that can still break, and how to test:** one harness mounts a fixed component set {AnimatePresence P, participant X, participant Y, Portal(X'), Suspense(Z), nested AnimatePresence P2} in **all permutations of sibling order** (6! = 720, cheap in jsdom) x {StrictMode on/off} x {React 18.3, 19} x {initial mount, later reveal}, asserting I4, I5, I7 and "capture count == flush count (no orphan capture)". Specific risks:
  1. Portal participant after the presence in tree order (layout effects run in tree order): same shape as L8.
  2. Suspense reveal: re-attached refs/effects not in the same task as the detach (`member.leaving` window already gone) -> new registration without a capture; row L-MEAS-5 has no presence variant.
  3. Several LayoutGroups: presence under G2 inside G1; same layoutId in sibling groups must not pair; `owners` WeakMap across scopes; `add` to a second scope throws.
  4. StrictMode ref replay x `initialPending` x `recreate()` (`recreate` bumps `generation` but does not reset `initialCapture/initialPending`).
  5. Nested AnimatePresence: inner commits before outer participants register; outer unmount drains `members` -> `emptied` -> `onEmpty` while a run is queued.
  6. Group created by a later participant after a presence-only mount (`touch()` returns early when `members.size===0 && group===null`).
  7. Abandoned concurrent render leaves `touched = true`, causing a spurious capture.
  8. `mode="wait"`/popLayout: entering child mounts in a later commit with no capture-owning participant (A1).
- **S2 (logic side):** StrictMode simulated unmount/remount runs cleanup then effect in one task, but a React 19 `Activity hidden` / Suspense re-hide disconnects effects **without** unmount and reconnects later: a microtask-deferred dispose (the lead's proposal) fixes only the first. The adapter already uses this pattern for layout (`member.leaving`, context.ts:~390). Recommend deferred dispose for StrictMode plus revive-on-reconnect semantics (re-subscribe the same instance rather than replace it) so Activity works; test via W1's StrictMode/Activity ops. No wrapper facade (moat 4).
- **Spec/API:** none for (b); document the ordering contract in §7.3. Vue/Solid/Svelte have no MutationObserver or microtask flush coupling (only scope.ts and React context.ts reference MutationObserver), so React-only.
- **Validation:** permutation matrix green; each ordering listed as a named case. **P1, M.**

### W4. Provenance-based trigger-contract check; S3 decision (P1, M)
- **Addresses:** L4, L5, L7, S3, D2.
- **Root cause:** observer filters by property *name* (allowlist) not by *writer*.
- **Options:** (a) keep growing the allowlist (status quo); (b) **owned-write ledger by construction**: Ani already funnels its inline writes through two sinks, core `createStyleWriter` (`noteWriter(target, writer, key)` in core/src/style/writer.ts:88/135/150, dev.ts `propertyOwners`) and layout `dom.ts` `put`/`save` (+ saved/written maps). Extend into a dev-only (`__ANI_DEV__`, tree-shaken) *epoch ledger* `ownedSince(element): Set<property>` (properties written since the last observer delivery, kept after `releaseWriter` so the observer's late delivery of the final write is not misjudged: a plain current-owner lookup races the unbind); the observer subtracts them. Presence, followers, timelines, layout poses and drive are excluded with no property list and custom properties written through the writer included; (c) **verify by measurement**: on a suspect batch, compare participant boxes (rect when scope idle; offsetWidth/Height + offset when animating) with the last-flush snapshot and warn only when something really moved >= threshold.
- **Recommendation: (b) then (c).** (b) kills the whole L4/L5/L7 class structurally; (c) is the only way to decide user-written custom properties (`--p`, `--right-reveal`) honestly, since a `var()` may feed a box (the lead's comment) or paint, and no syntax can say which. (c) makes the warning a measured fact ("participant X moved 34 px without a capture") and removes `holds`/`canonicalStyle` special cases. Cost: dev-only forced layout (sample <= 16 participants); outside the prod read budget and `stats`. Do **not** add an opt-out attribute unless (c) proves insufficient.
- **S3 decision:** custom properties are neither allowlisted nor ignored: excluded when Ani wrote them (ledger), judged by measurement otherwise.
- **Moat:** strengthens "diagnosable, honest" (D2); core gains a dev-only ledger export (still numbers-only). **Migration:** none (dev warnings only).
- **Validation:** I7 over generated contract-obeying sequences that include paint-only vars, SSR style, gestures; a real-browser case (hydration serialization) since jsdom CSSOM differs. **P1, M; dep: W1.**

### W5. S4: integer offsetLeft/offsetTop in the held re-layout path (P2, S-M)
- **Where:** dom.ts:26 `readLayoutOffsets`, scope.ts:2279/2330. The held read distinguishes "layout moved" from "camera moved" by comparing integer offsets; a sub-pixel re-layout is read as camera motion, giving a one-off origin error <= 1 px (non-accumulating; G1 asserts 1 px).
- **Options:** (1) accept and name the bound in §5.10/§12 (constant `HOLD_OFFSET_QUANT = 1 px`), tighten test to that named constant; (2) replace the two offset reads with **one parent-relative rect read**: layout position = (rect - offsetParent rect)/known parent pose (non-participant ancestors only translate, §6), fractional and exact; one read instead of two; fall back to integers when `offsetParent` is null/fixed; (3) getComputedStyle left/top: unreliable (auto, %).
- **Recommendation:** (1) now (P2), (2) only if a showcase shows visible 1 px steps at DPR 2. (2) changes `stats.layoutOffsets` semantics (public field, §7.2/§1008) and edits hold-critical code, so it needs W1's I8 property first.
- **Moat:** (1) preserves (honest bound); (2) strengthens precision, risks spec'd read counts. **Validation:** sub-pixel re-layout held case at DPR 1/2/3: error <= 0.05 px for (2).

### W6. Spec consistency audit (P1, S)
- **Addresses:** C2, S1 and its siblings.
- **Do:** a one-off table, each normative "must/starts/first/exactly" sentence in §4.4, §4.5, §5.8, §5.10 -> its row -> the oracle that asserts it -> whether a *mutation* of it fails. Flag three kinds: (i) test pins a behaviour that contradicts another section (S1, §4.5 l.476 vs l.481), (ii) spec claims coverage the implementation lacks (§11.3 hold ops), (iii) tolerance looser than the spec (G1). Make `ARCHITECTURE.md` rules machine-listed in `rows.json` so a tribunal checks coverage, not just presence.
- **Validation:** audit table checked in; `pnpm` check fails when a section's rule id has no row. **Dep:** W1, W2.

### W7. Derived-quantity single source (P2, M)
- **Addresses:** L1, L3 root (C5). One function `drawnVelocity(p)` (residual + h-dot, or own track) used by plan, handoff and take, with I2 as its property; fold hold size/origin updates into one `adoptPresented(hold, rect)` used by readHolds, take and re-layout branches (L1 patch added a third copy of the size-adopt logic). Validation: I2, I8. Moat: strengthens.

## 3. Do not do
- Add more names to `OWNED_STYLE` or suppress custom properties wholesale (re-creates L7 later).
- Add an engine/"release timing" option to choose dt=0 vs continuation; no auto engine selection; no hybrid engine.
- Match core and layout by tuning springs per demo; fix the first-frame rule instead.
- Loosen oracles (G1's 1 px) instead of naming a bound in the spec.
- Move dev trigger heuristics into production reads, or a facade object around `follow()` (wrapper-free adapters).
- Fix each of L1-L8 only with a one-off rule in the demo components.
- Treat a green jsdom suite as geometry evidence (D3); logic invariants run in jsdom, geometry in browsers.

## 4. Open questions for the owner
1. Approve reversing §4.5/§5.10 (release dt=0 -> continue from last painted frame) and the M7 mutation; and extending the core follower with seeded-velocity subscribe.
2. Accept measurement-verified warnings (dev-only forced layout, sampled) for custom properties, or require a declarative opt-out?
3. Is React 19 Activity / Suspense re-hide in the support matrix (decides revive-on-reconnect vs deferred dispose, S2)?
4. Is a 1 px held-relayout residual (S4) acceptable at DPR 2, or is exact parent-relative measurement required?
5. CI budget: nightly 10k-seed sequence fuzz in addition to the pair matrix?
