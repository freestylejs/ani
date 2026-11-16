# 01 — Authority decisions (final; director, under the owner's delegation of 2026-11-14)

The owner delegated full ownership of the code ("코드는 전면 당신의 소유") and asked for execution to
the final phase without stopping. Every decision the strategy left to the owner is decided here, with
its rationale. A later decision may only supersede an earlier one by a dated entry below.

## Program-level
| ID | Decision | Rationale |
|---|---|---|
| G1 | **Hard migration.** No compat aliases, bridges, deprecated paths, dual behaviours or "legacy" flags. Each concept has one final authority (spec sentence + code + test). | Owner instruction; V2 policy (no compat aliases). |
| G2 | **Authority order:** `packages/layout/ARCHITECTURE.md` (engine contract) > `NATIVE_QUALITY.md` (qualification) > package READMEs / `API.md` / docs site > code comments. The docs are revised first (Phase 0 task 0.A) to the target state; implementation phases make code and tests satisfy them. | Spec-as-contract is part of the moat. |
| G3 | **Checkpoint commits.** Each checkpoint is frozen as one or more atomic local commits on branch `feat/ani-production-grade` so the tribunal can judge an immutable target while the next phase proceeds. Nothing is pushed or published. | Pipelined judging needs an immutable target. The owner's protocol judges commits. Pushing is outward-facing and was never requested. |
| G4 | **Evidence tiers.** Deterministic tiers (unit, jsdom without geometry claims, browser harness on a manual clock, packed-artifact) block. Wall-clock tiers (bench, production proxies, device) advise, and are labelled as proxies per NATIVE_QUALITY.md. | R8. |

## Owner questions from strategy/final.md §4
| ID | Question | Decision |
|---|---|---|
| O1 | R1 time-origin rule | **Approved for releases, retargets and from-rest commits.** §4.5/§5.10 are rewritten; the §11.3 mutation is inverted to "a release (or a from-rest track) whose first update ignores the time since its origin must fail"; L-DRIVE-1 is rewritten. The core follower follows the same rule. |
| O2 | Dev-only probe reads | **Approved.** Development-only diagnostic reads (the uncaptured-move check, R2) are excluded from the §7 read/write counts and from `stats`. Production read counts are unchanged and remain exact. |
| O3 | React 19 `<Activity>` / Suspense re-hide | **In the support matrix as "correct but not identity-preserving".** A hide longer than one microtask disposes the owned instance; reveal re-creates it from its initial value (documented). Only the StrictMode synchronous reconnect preserves identity (R3). No revivable instances: `dispose()` stays final. |
| O4 | Size policy | **Budgets are reinstated and ratchet-only** on real consumer entries (core raf-minimal, core full, ani-layout, ani-react/layout, one framework adapter). A budget may only rise through an explicit changeset line naming the reason. ani-layout and ani-react ship a `dist/dev` pair like core, and production bundles contain no dev prose (sentinel test). The "Tiny" tagline is kept only for packages whose measured gz size is gated, with the gated number in the README; elsewhere it is removed. |
| O5 | `@freestylejs/ani-gesture` | **Created as a workspace package (version 0.1.0) after R1/R4 land**, with a framework-agnostic pointer session and a numbers-only velocity estimator. The React hook lives in `@freestylejs/ani-react/gesture`. The web app's private gesture code is deleted (hard migration). Not published to npm by this program. |
| O6 | `maxNodes` 300 | **Default kept as a budget, not a product claim**, until the scale bench (P3) measures the envelope. Overflow stays all-or-nothing (truthful), made observable via `stats.lastMovers`, diagnostics metrics and a dev warning at ≥ 80 % of `maxNodes`. |
| O7 | S4 held fractional offsets | **Exactness is preferred.** P2 runs a spike: if a parent-relative read can be proven exact (≤ 0.01 px at DPR 1/2/3, with fractional parents and transformed ancestors the engine owns), it replaces `offsetLeft/Top` for held re-layout. Otherwise the ≤ 1 px bound is named normatively in §5.10/§12 and the test cites it. The outcome is recorded here. **Closed 2026-11-14 (2.E, 5d0e06c on p2d):** the integer read stays and `HOLD_OFFSET_QUANTUM = 1` is a code constant (`dom.ts`) asserted by L-DRIVE-GESTURE G1 and rows `layout_s4:S4_DPR{1,2,3}`. Evidence (Chromium and WebKit, DPR 1/2/3): drawn origin ≤ 0.27 px from H under 0.37 px re-layouts; integer read ≤ 0.47 px; the parent-relative candidate is exact in a flat parent (≤ 0.0001 px) but misreads an inner scroll (not the offsetParent) entirely as layout (3 px / 2 px), so it would need a read of every scroll container in between per held re-layout. `stats.layoutOffsets` semantics unchanged. |
| O8 | Pinned runner, iPhones, 240 fps camera | **Unavailable to this program.** The Tier-2 nightly workflow and the device-qualification procedure are written and runnable. The device qualification record is **BLOCK** with the missing measurement named (NATIVE_QUALITY honesty rule). No device PASS is claimed. |

## Design decisions made while planning
| ID | Decision | Rationale |
|---|---|---|
| D1 | **The uncaptured-change check moves into the engine** (dev only), as a cohesive collaborator module. It observes the parent subtrees of participants, and after a mutation batch not covered by a capture, it measures participants' transform-free layout boxes against their last flushed A. It warns (code `ANI_DEV_LAYOUT_UNCAPTURED`, docs anchor with per-framework remedies) only when a box moved ≥ 1 px. Held elements are excluded because the hold owns their re-layout. The React adapter's MutationObserver, `OWNED_STYLE`, `canonicalStyle` and dev `holds` map are deleted. | R2 and the measured-truth principle. One implementation serves vanilla, Vue, Solid, Svelte and React. Ani's own writes (translate/scale/opacity/radius/filters/followers) cannot move a layout box, so they are excluded by construction. |
| D2 | **Coded dev warnings everywhere.** layout and react report through core's `devWarn(code, message, key)` (extended as needed). Every code has an `errors.mdx` heading. Dedup is per (code, key). A test fails on any raw `console.warn/error` in package `src` outside `core/src/dev.ts`. | R2 and devcycle W3. |
| D3 | **Drive `release()`/`cancel()` resolve `Promise<LayoutDriveState>`** with the hold's terminal state after landing (`'ended'`, `'interrupted'`, `'cancelled'`, `'invalidated'`, `'disposed'`). A release called while a capture is open and unflushed raises a dev warning (`ANI_DEV_DRIVE_RELEASE_ORDER`). | R4 and A7. |
| D4 | **`physics.springConstants(spring | {duration, bounce?}, mass = 1) → {m, k, c}`** in core, built from `Spring.omega/zeta`. It is the only conversion in the codebase; web demo copies are deleted. | A6 and single authority. |
| D5 | **No `layoutEnter` option** in this program. A10 is solved by a documented recipe; a new option is not justified until a second real use exists. | Avoid speculative API (phase-based plans: no speculative abstractions). |
| D6 | **`useLayoutTrigger()`** (React) touches the scope in render and commits in a layout effect without registering a participant. It is named first in the React remedy of `ANI_DEV_LAYOUT_UNCAPTURED`. | A1. |

## Drift questions from 02_doc_drift.md §5 (2026-11-14)
| ID | Question | Decision |
|---|---|---|
| Q-A | Is R1's core-follower first frame documented? | **Yes.** It changes observable first-frame motion. Core API.md `follow` (and clock docs) state that a `set()` with a velocity (from idle) starts its time at the `set()` instant, and that its first frame advances by the time since then (clamped like every first frame). |
| Q-B | Reduced-motion no-fit warning | **Keep it as a coded warning** (`ANI_DEV_LAYOUT_REDUCED_NO_FIT`) plus the existing `reduced-no-fit` diagnostic. The docs say: "`'reduced'` is silent, except that a release with `maxDuration` that no path can meet warns once". |
| Q-C | Promised dev checks: a non-translating ancestor at add/first flush (§4.2) and a fixed descendant at add (§4.6, §2.4) | **Doc is authority: implement both** as development-only checks in the engine's dev-check collaborator (task 1.C, with D1). Reads are excluded from counts per O2. Coded warnings plus errors.mdx anchors. |
| Q-D | Intent of 492305c; is GATE_AMENDMENT.md still an authority? | 492305c retired obsolete core-only size scenarios; size still gates (O4). **GATE_AMENDMENT.md is retired (deleted):** its live criteria (the `raf-group` p95 gate) move into the bench documentation that owns the gate (`bench/browser/README.md` or equivalent). The size budgets are defined by task 3.C. The 2026-10-20 approval remains in git history. One authority per gate. |
| Q-E | Deleted P5 evidence vs public "earned"/certified claims | **Withdraw the claims.** Public docs state only what current gates prove. Qualification status is produced by P3/P4 gates and the device record (BLOCK, O8). No re-homing of historical reports. |
| Q-F | Firefox status | **Advisory, with one exception.** The normative Firefox anchoring fallback (§11.4 S2, L-MEAS-14) runs in a nightly Firefox job that gates those rows. §11.1/§11.2 are revised: "Chromium and WebKit gate every PR; Firefox runs nightly for the §11.4 S2 rows and is advisory elsewhere". Local Firefox evidence is BLOCK if the browser is not installed. |
| Q-G | CHANGELOG bullets appended to released sections | **Released sections are restored** to their text at the release commit ("release: 0.2.0 layout and 2.0.0 React/core"). Every later change is described by changesets under the next version. |
| Q-H | Production console output without a DEV guard (D10: presence.tsx:241, view_transition.ts:39) | **Defect.** Task 0.D routes them through `devWarn` (DEV-only). Task 3.C's sentinel test covers production bundles. |

## Supersessions
| ID | Supersedes | Decision (2026-11-14) |
|---|---|---|
| D3′ | D3 | `release(velocity?)` and `cancel()` return **`Promise<LayoutDriveResult>`**, `type LayoutDriveResult = 'ended' \| 'interrupted' \| 'invalidated' \| 'disposed'` (vocabulary aligned with `LayoutReport`/`RunResult`). `'ended'`: the landing track settled at the element's layout (or landed at once: reduced/jump). `'interrupted'`: a later flush retargeted the landing, or a new `take()` caught it. `'invalidated'`: the hold ended without landing (unsupported geometry, runtime snap, unmount, a handoff made it a follower) and the element is at its layout. `'disposed'`: the group was disposed. A repeated terminal call returns the same promise. A handle returned for an element the drive cannot take resolves `'invalidated'`. `LayoutDriveState` is unchanged (`'held' \| 'released' \| 'cancelled' \| 'invalidated'`). |
| D7 | R1 clamp wording | **First-update rule.** A pending origin's first update advances by `clock.startDelta(origin)` = the time since the origin, at most one ordinary frame (capped by `maxDeltaTime`, scaled like `dt`); a running time (origin `null`, the last painted frame) advances by `dt`. R1's "min(frameNow − origin, smoothed dt)" could not keep §4.5's "a 120 ms block costs one late frame" (the clock's `dt` is real time up to `lagThreshold` = 0.5 s). Core subscriber joins keep their real-time first delta (core never dilates time); the one-frame clamp is the layout commit's latency-hiding rule. A hold presented moving at its take (its velocity ≠ 0), or drawn by a clock frame, releases as painted. |
| D8 | — (new, §10) | **WAAPI start rule.** A WAAPI realization starts each animation in its first rAF at `currentTime = min(max(0, ts − origin), 1000/60)` ms, where `origin` is `performance.now()` at the flush that played the tracks (`playTracks`). It is the WAAPI form of D7 (time since the flush, at most one ordinary frame). Gate: browser case `waapi:W_ORIGIN` (Chromium + WebKit). |
| D9 | Q-A (follower first frame) | **Follower release time origin (F-X1).** A follower records the instant its value became true: `clock.now()` at construction, at each `jump()` and landing, and at each frame that advanced it. A `set()` from idle whose start velocity is non-zero continues the motion that velocity describes: the run's first update advances by `clock.startDelta(t_value)`, the time since the value became true, at most one ordinary frame. A `set()` from idle with zero velocity starts at the `set()` instant (the clock's real-time join, unchanged); a `set()` on a running follower keeps its running time. With a clock that cannot measure time (an `AnimationClockInterface` without `now`/`startDelta`), the first update is whatever that clock hands a joiner. Rationale: a jump-driven drag released by `set(target, { velocity })` stalled a frame (frame-aligned input) or lagged by `v·(t_set − t_jump)` (mid-interval), disagreeing with the layout release of the same gesture by up to `v·dt`. The velocity is the value's motion when it became true, so the time origin is that instant; the one-frame clamp makes a value at rest for longer behave like a painted hold's release (§4.5), so layout and follower agree. Limit: a kick of a follower at rest for over a frame starts one ordinary frame on (the same as a painted hold released from rest). |
| P-RUNS | p0_plan 0.F (50/25/500) | **Property-run policy:** `ANI_PROPERTY_RUNS` defaults to 100 locally, 100 on PR and main CI, 500 nightly. Rationale: 100 is no weaker than the planned 50/25 and fits the CI budget measured in 0.F; `expectShare` assertions need ≥ 100 samples. The nightly tier (500) is a blocking deterministic gate (G4), not an advisory one; a seed it finds is a defect to fix before the checkpoint (CP0 J-005 → task 1.H). |
| D10 | — (new, 2.B; W3 risk 4) | **A re-created React scope owes its participants' capture.** A changed `LayoutGroup` scope option re-creates the core group with every registration re-added; the adapter's phase machine (`FlushSchedule`) owes that group one capture, taken immediately before its first flush, exactly like a mount (B = A). The commit that changed the option does not animate its own layout change (as before: the old scope's runs end at their layout), and it no longer prints the capture-less development warning or reports `capture-less-flush`: that warning's remedy (`capture()`) is not available to a React app, so it violated I7 for a contract-obeying sequence. Browser row J26 asserted the warning and now asserts none (same geometry). Ruled by the director (code owner); §7.3 states it; changeset `react-layout-scope-phases.md`. |

## Open design items (owned; decided before their task closes)
| ID | Item | Owner / status |
|---|---|---|
| F-X1 → D9 | **Follower release time origin** (found while writing X-ENGINE). A follower fed by `jump()` per frame and released by `set(target, { velocity })` starts at the `set()` instant (Q-A). With frame-aligned input the first update is ≈ 0 (the S1 stall); mid-interval it lags the layout release by `v·(t_set − F_last)`. Layout and follower on one spring then disagree by up to `v·dt` on the first frame. Candidate rule: a `set()` from idle carrying a velocity continues from the instant the current value became true when that change lies within the last frame interval; otherwise from rest at `set()`. Q-A is amended by whatever D9 decides. | Task **1.G** (director). Decided as **D9** (2026-11-14). |
| 2.F → 1.H | **"One instant"**: core start-time tie order (nightly seeds 10764540, 10764547, 10771612). The plan sorts by raw float start; loop and sequence arithmetic add time noise. Fix: tie tolerance `END_TOLERANCE = 1e-9` plus one shared iteration-start formula in the plan builder, the plan runtime fold and the keyframe compiler. A one-sided snap is unsafe (it broke seed 10764368). | Folded into P1 as **1.H** by CP0 J-005 (the nightly tier blocks). Regression tests parked in `p2_inbox/engine_agreement_tie_order.test.ts` move into core with the fix. |

| REL-1 | **Release versions the changesets compute** (CP1-D1, 2026-11-14). With the default changesets config, a bumped peer makes every peer dependent bump **major**: `changeset status` on the P1 line gives core 2.1.0 but layout **1.0.0** (it peers core) and React **3.0.0** (it peers layout `^0.2.0`). Options: (a) set `___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH.onlyUpdatePeerDependentsWhenOutOfRange: true`: layout becomes 0.3.0 (core 2.1.0 is inside `^2.0.0`); React still needs its layout peer range moved off `^0.2.0` (a 0.x minor is breaking under semver), so React 3.0.0 or a widened range `^0.2.0 \|\| ^0.3.0`, only if 0.3.0 keeps 0.2.0's adapter contract. (b) Accept the computed majors (layout 1.0.0 is a public stability claim). **Owner decision; not taken by the director.** No release or publish happens in this program (G3), so it blocks nothing before 5.C. | 5.C (release readiness); open, owner decision |

## 2026-11-14 — 2.A integration rulings (director)
- **R-B application.** A substitute mutant for L4/L5/L7 counts only when it fails its own `fp_corpus` row in
  Chromium first. L4a, L5b and L5c did not (they do not reproduce the defect class) and are re-expressed; L5a and
  L7a/L7b do.
- **R-D (alphabet amendment).** The sequence alphabet gains `c.bare` in K1/K2: an author's uncaptured layout change
  (class or width) of a non-held participant, a contract violation the §7.5 check must report; the model predicts
  exactly one `ANI_DEV_LAYOUT_UNCAPTURED` for it (I7). It lets the tier reach L5a.
- **Engine findings of 2.A are fixed in P2** (feat/ani-pg-p2f), not carried: a hang and a stack overflow are S0, and
  the hold defects are S1 against §4.5/§5.10. A fixed finding's `it.fails` row becomes an ordinary row and its
  entry leaves `findings.ts`; the model keeps no engine-defect guards (deleted in 2cc1395).
- **F2 ruling (§6, presence link).** An element whose presence exit ended (`'exited'`, `'timeout'`) and is still
  mounted is still leaving: the link reports it exiting from `exit()` until `enter()` or its unmount. A reduced-motion
  exit ends before the flush that pairs it, so the old lead of a handoff must be that `'jump'` pair's follower
  (§5.8), never a second live node with its id. ARCHITECTURE §6 states it (rule §6-09); errors.mdx says it on the
  duplicate-id entry. All twelve 2.A engine findings are fixed (FINDINGS is empty).
- **Ruled out:** applying settleOrRest to `invalidateHold`'s riders. Every invalidation event (kill switch, abort,
  cap, support failure, removal, key change) snaps the subtree by its own rule, so a rider settles with it; no
  sequence scene reaches a held owner with riders under an animating ancestor, and no row fails.
- **Test-environment fact:** jsdom's computed `transform` is the authored text (`translateY(8px)`), which the
  measure step reads as an unparseable transform (unsupported). jsdom rows keep presence off `transform` with a
  paint-only key (as the sequence harness does); a presence transform on a crossfade node is browser evidence only.

## P2 close-out rulings (2026-11-14, director; p2f after the p2a merge 31ac807)
- **F14 (engine, fixed 03c64ae).** The release's last read follows §5.10 "Held read cost" exactly: when the rect
  moved it reads the offsets, and a changed offset adopts the presented layout box before the landing is planned,
  whatever the size did. Before, only a size change adopted, so a same-size re-layout left the landing aimed at the
  old A and the node jumped. jsdom row in drive_held.test.ts (failing-first: 160 vs < 110), mapped §5.10-22/-26.
- **F16 (engine + spec, fixed 23c8389).** New rule §5.8 *Nested pairs* (§5.8-07; 07–12 renumbered 08–13): a pair
  that starts while an enclosing pair fades (lead in its lead, followers in its followers) takes the enclosing
  pair's fade clock (law, origin, elapsed); own `from` kept; a running fade is never re-timed. Reason: opacities
  multiply, so coverage is 1 only while both `in` phases end before either `out` starts; each pair timed by its own
  lead drifted on a long first frame (0.87). Pure module `fade_nesting.ts` (§7.4 row), unit rows, seq row; the
  mutant without the alignment fails the seq row.
- **F18 (harness defect, a822bca).** After a centred resize in place the cancel has nothing to land (zero velocity,
  origin and size at A, no residual): the engine ends `'ended'` at once and restores in the release task, so the
  handoff correctly takes the restored box as an at-rest B (§4.4). The oracle now reads the completion promise
  (resolves `'ended'` in the release task) and then treats the subtree as at rest, presented restored, and fails I2
  if that happened with a velocity or away from the painted origin (mutant "every zero-velocity release ends at
  once" killed, 10 rows). §5.10's `'ended'` row names the case.
- **K3 seed 178 (harness defect, 730269b).** A `layoutKey` change restores owned styles in `set()` (§4.7); the oracle
  records the restored box at the key op.
- The sequence tier has no open finding at 23c8389 (1000 seeds per context green).
- **3.C rulings (H-mid's questions):** all four dev-only string groups approved incl. `dev_errors.json` (production
  errors keep `[CODE] <docs url>`, core createAniError); code-only `warn('ANI_DEV_X', s, '')` sites stay (priced by the
  size ratchet); §7.4 gains `env.ts`; core `minifySyntax` approved; the internal-tooling changeset bullet dropped.
- **3.A-FF:** local Firefox evidence is BLOCK (Playwright Firefox cannot launch under this host's sandbox); the
  nightly job is the evidence venue; mutants FF1/FF2 recorded for it. `memory_probe.ts` parameter properties broke
  every Node 24 browser run: fixed on the P3 line (2d8e6e8).
- **F14 refinement (f099b5b).** Under an open capture a release does not adopt a same-size re-layout: that
  re-layout belongs to the commit, and §5.10 "Commit before release" has the flush retarget the landing
  (`'interrupted'`). Found by browser row L_DRIVE_ORDER (C and W) after 03c64ae; jsdom row added (§5.10-07).
- **3.D rulings (H-mid's questions):** all seven published packages declare `engines.node >=18` (the oldest
  verified floor; one authority, which the artifact gate reads); svelte's CJS entry needs Node ≥ 22.12 (svelte 5
  `svelte/store` is ESM-only), documented in its README and modelled in the gate; codemod ESM-only attw exception
  confirmed (scoped); the dev pair exists only for core/layout/react; F-09 asserts `'use client'` on the React layout
  entry only (§7.3); changeset `packages-node-engines.md` (patch, all seven).
- **4.B A3 ruling (director, early P4).** The A3 warning already exists: the planner's `presence-opacity` degradation
  (the layout core) warns `ANI_DEV_LAYOUT_PRESENCE_OPACITY` through the coded channel (P0 6930115), at the flush that
  plans the handoff, for a presence opacity on either the new lead or the departing node (plan.ts §5.8 crossfade
  rule), including a reversal. strategy/api.md's "silently" was stale. Subject: the participant, not the scope: D2
  keys every warning by the subject a fix names, and a per-scope key would hide a second offending element; p4_plan
  §4.B's "once per scope" is superseded by D2. Evidence: the 3.C catalogue row (code, participant subject, once per
  key); mutant "warning removed" fails it (p4b, scope.ts restored by shasum); production silence by the 3.C sentinel;
  errors.mdx and guides/layout.mdx already say "animate opacity on a child". A3 closes with no code change.
- **4.A rulings (director, 2026-11-14).**
  - *Shape.* `@freestylejs/ani-gesture` is an event-driven controller (`createPointerGesture(handlers)`: `down`,
    `move`, `up`, `pointerCancel`, `lostCapture`, `cancel(reason?)`, `update`, `connect(window)`, `active`) plus
    `createPointerSession(element, handlers)` binding an element's native events (+ `onKey(event, frame|null)` as the
    keyboard hook: pass-through, no implicit key behaviour), and the pure velocity contract
    (`createVelocityEstimator`, `recordSample`, `sampleVelocity`, window 80 ms, minimum span 8 ms, 32 samples, event
    `timeStamp` domain, final-up and coalesced sampling) and math (`finiteClamp`, `rubberBand`). No dependency on
    core or layout (R7). The web hook's behaviour moved unchanged into the controller (the React hook is a thin
    adapter; its bindings are now stable across renders).
  - *Version.* The package ships at **0.1.0** in its manifest (O5) with an initial CHANGELOG; no changeset bumps it
    (`changeset publish` publishes an unpublished manifest version; a minor changeset from 0.0.0 would leave the
    tree at 0.0.0, which fails ani-react's optional peer `^0.1.0` in the packed consumer: the 3.D gate caught it).
    The ani-react changeset is minor (new `/gesture` entry).
  - *Entries.* No development build for gesture (O4 keeps the pair to core/layout/react). `'use client'` heads every
    React hook entry (`/layout`, `/gesture`): F-09's check and name widened; the mutant still strips layout only.
  - *Tests that moved.* The pure-math and velocity tests moved to `packages/gesture`; the hook-level test (original
    callback error survives a throwing cancellation) moved to `packages/react/src/gesture`. The bed-level tests in
    `gesture_quality.test.tsx` stay in web: they test the beds (now built on the package), and a package cannot
    import web's beds.
  - *Browser evidence.* `gesture:G1–G7` replay the reference traces through Playwright's mouse (Chromium, WebKit):
    the gate is the release velocity = the contract on the events the browser delivered (1e-6 px/s), capture held
    and released; the paced replay's distance from the trace law is reported, never gated (load). `gesture:GT1–GT7`
    (Chromium, DevTools `Input.dispatchMouseEvent` with each step's `timestamp`) replay the traces with their own
    event times: release velocity = the closed form within 1 % + 1 px/s (observed: exact to 0.1 px/s). `G8`:
    `cancel()` mid-drag releases capture while the button is down (release at pointerup is implicit in browsers).
  - *Measured limit.* Scripted input delivers one event per step (no coalesced samples), so the coalesced path is
    proven by the unit tier only (mutant M-A2 killed in unit, survives in the browser tier: `p4a_mutants.log`).
- **CP2-J-001 velocity ruling (director, 2026-11-14).** The oracle's drawn velocity is the analytic derivative of
  an oracle segment that every painted frame since its plan has matched (a rider: its residual's derivative plus
  ḣ; a held element 0; unknown → the case stays busy), not the painted-frame finite difference the p2a design named.
  Measured (`cp2_fix_J001_fd.log`, `ANI_SEQUENCE_FD=1`): the backward difference over one frame lags a spring at
  high acceleration and fails 60 generated cases at the approved tolerances (a take (−229.4, −87.2) px/s vs FD
  (−129.5, −38.4); a landing retarget 1.485 px off). The analytic value is anchored to evidence because it is used
  only while the paint has matched the segment at every frame; a mismatch fails I2/I8 first. Tolerances unchanged.
  ARCHITECTURE §11.3 I8 states the rule (5936e16).
- **5.B drift rulings (director, 2026-11-14; p5b_drift_matrix.md).**
  - P5B-01 (S1, 4.D defect), P5B-02, P5B-03: folded into CP4 (4770989, 02df68a, a465849; cp4_judgment DV-16/17).
  - P5B-04: O4 already decides it and covers every product-wide tagline, the site's included. Remove "Tiny" from root
    `package.json` and the three web sites (keep "Powerful Declarative Animation Library"); no README carries a gated
    number, so no package keeps it.
  - P5B-13: the iOS README table and the route metadata list all 13 examples of `IOS_EXAMPLES` (count derived, not
    hard-coded where avoidable); dangling `.trace` pointers removed.
  - P5B-14: version-neutral wording, not deciding REL-1: the READMEs state the published pair as published and say
    unreleased changes ship in the next release (no "next minor", no predicted version). REL-1 stays the owner's.
  - P5B-15: §11.6 keeps its scene list; the phase labels are marked as the v4 plan's (2026-10), and its closing
    condition says the pinned environment is unavailable (§11.5, O8 BLOCK) instead of "P5 closes".
  - P5B-16: `packages/core/TODO.md` is deleted in 5.C (nothing references it; issues belong in the tracker).
  - P5B-05..P5B-12: code is authority; doc edits as the matrix recommends (P5B-07 workflow comment included; P5B-09
    per Q-E: label the iteration sections historical and drop rows for removed files).
- **4.C rulings (director, 2026-11-14; recorded here for CP4).** (1) "Release to first moving frame" is the layout
  drive's metric, so it is measured on a layout take/move/release drag: DragReorder is a bed and the authoritative
  source of that metric; swipe-actions stays, labelled as a core `follow` row (the report now counts eight beds over
  nine cases, P5B-01). (2) First moving frame is an upper bound, reported beside `release_to_first_dom_write`.
  (3) The WebKit input timestamp source is named in the report header. (4) Input is scripted, labelled as such.
  (5) A `workflow_dispatch` + nightly job runs `pnpm qualification:proxies` and uploads `latest.md`; it fails only
  on an invalid record or a failed case, never on a wall-clock value (G4). (6) No changeset.
- **4.D rulings (director).** The Messages context menu opens on a 450 ms long-press with an 8 px slop (iOS
  behaviour; a move beyond the slop cancels), through `@freestylejs/ani-gesture`. Folder and App Store do not drag,
  so no drag is added to them.
- **Gesture responsibility (director; ARCHITECTURE §5.10/§8, 02df68a).** The package owns pointer capture, the
  pointer id, axis intent and slop, velocity, cancel reasons and the keyboard hook `onKey`; the component owns
  `touch-action`, view-space px conversion, key bindings, announcements and the mapping to
  `take/move/release/cancel()`. Escape is not implicit in `onKey`.
- **CP3-J-001 fold design (size ratchet).** Budgets are compared with `bench/size/budget.json` at a base ref
  (`ANI_SIZE_BASE`: CI sets the PR merge base or a push's `github.event.before`; in CI a missing base is an error;
  locally the default is the merge base with origin/main, else HEAD). Raising a gzip or brotli budget needs a
  changeset line `size budget: <entry>` (O4); unchanged, lowered and new entries pass. "Skip with a notice" when the
  base is missing is ruled out.
- **CP3-J-004 fold design (soak end points).** Each row has two baselines: after the last departure, the same scope
  emptied after its own warm-up (a live scope keeps bounded per-scope state, e.g. the development check's scratch
  element, `dev/uncaptured.ts`); after dispose / unmount, no scope, after a throwaway scope's full life warms modules,
  JIT and the probe. DOM nodes and page listeners must match exactly; heap within `TERMINAL_HEAP = 512 KiB`.
  A reading is the lowest of 3 collected readings, re-read up to 4 rounds (Blink frees nodes on its own schedule).
  Listeners are counted by a page-world ledger: the CDP `jsEventListeners` counter includes the runner's isolated
  world (moved by +1 with zero net page listeners), so it is ruled out as the gate. Single-read exact counts and
  ArrayBuffer heap mutants (off-heap) are ruled out.
- **3.B-4 counting (DV-12, DV-18).** Only CI-shaped A/B runs count (base = `git worktree add --detach` of the merge
  base); copied-base runs do not. DV-18: `bench/perf/inject.ts` copied no package.json (lost `sideEffects`), fixed
  29462d5.
- **E1 errors contract in core (director, 5.C; H-high findings F1/F2, `p5c_findings/`).** Doc is authority: API.md
  "Errors" and errors.mdx publish "a wrong type is a `TypeError`, a value out of range a `RangeError`, so
  `instanceof` checks keep working"; no ruling backs the code. Core's numeric guards threw `RangeError` for any
  rejected value (`seek('1')`, `spring.settleTime(1, 0, 5)`, string offsets/delays/counts), and coercing guards
  accepted wrong types outright (`!(m > 0)` passes `'1'`; bezier `x >= 0` passes `'0.5'`). Rulings:
  (1) one rule, one place: `core/src/error/numeric.ts` `numericError(code, message, ...subjects)` (internal) gives
  `TypeError` when a rejected subject is not a number and `RangeError` when every subject is a number (NaN, an
  infinity, out of range); every core numeric guard uses it and checks `typeof` explicitly (no coercion).
  (2) A container check classifies its offending member (segment `to`: not an object, or a member that is not a
  number → `TypeError`; a non-finite member → `RangeError`). Non-numeric range/state faults stay `RangeError`
  (unknown state, endless/unreachable trees, zero targets, `finish()`/`seek(Infinity)` on an endless run).
  (3) F2: `play()` overrides are validated at the config boundary before any node is built, so a bad
  `keyframes`/`durations` entry throws `ANI_INVALID_CONFIG` (API.md table), never `ANI_INVALID_NODE`.
  (4) The override length mismatches throw `RangeError` (plain `Error` is outside the contract).
  (5) API.md:276 (follower `set`: "a non-finite number ... throws `TypeError`") contradicted the general rule; the
  general rule wins and the line is corrected. (6) `ani-gesture` keeps its own documented `RangeError` for
  non-finite input (no core dependency; its README states it). (7) A core patch changeset records it.
  (8) Extension (after H-high's audit, `p5c_e1.log`): errors.mdx states the rule for every ani error, so layout
  (`motion.ts` assertSeconds/bounce/layoutAnchor/validateReducedMotion, `scope.ts` threshold/maxNodes/
  maxParticipants/retain/validateVector) and vue (`use_ani_group.ts` refAt index) follow it too. Each package keeps
  its own rule helper at its boundary (layout beside `invalidOptions`); core's `numericError` stays internal (no
  public API growth). Element-state faults (zero-size rect, non-positive scale) stay as they are. Patch changesets
  for layout and vue.
- **E1R rulings (director; H-mid's E1 re-check `p5b_e1_recheck.md`).** E1R-01/02/03/06/07: doc edits. E1R-04: a
  number where an object belongs (`physics.spring(5)`, `springConstants(5)`, `settleTime(5, …)`) is a wrong type →
  `TypeError`. E1R-05: a count that differs (keyframes/durations length vs slots, a group `from` length vs the target
  count) is `RangeError`; a structure that differs (array vs record, a different key set, lanes differing between
  segments) is `TypeError`; API.md "Errors" states it.
- **CP4 tribunal (cp4_trial_result.md): TRIBUNAL FAIL** — CP4-J-001 S1 (gesture README quick start: invalid factory
  call, unregistered take), CP3-J-003 S2 BLOCK carried. CP4-J-001 fixed on p5 638f609 (README + a test that executes
  the README block; proof `cp4_fix_J001.log`); judged with the final checkpoint (00_plan §4 step 7).
- **5.A nightly sequence (p5a_gate_sequence_nightly.log).** `ANI_SEQUENCE_SEEDS=10000` (the nightly budget, never run
  before; earlier maximum 1000) fails 41 cases K1–K5 (I8 riders under a held parent, I2 release/cancel/landing frames,
  I6 stats.holds accounting), identical on the pre-E1 CP4 head: pre-existing. Diagnosis (engine vs oracle) by H-high
  in worktree p5n → p5a_nightly_diagnosis.md; director rules before any fix.
- **GT timed-replay ruling (director; supersedes the "closed form 1 % + 1 px/s" bound of 4.A rulings).** The
  velocity window is a cut; a trace sample on its boundary (GT3, GT5) flips with the browser's 0.1 ms timestamp
  coarsening, so a closed-form velocity bound is not load- or stamp-independent (G4). The timed replay asserts
  faithful delivery (count, position ≤ 0.01 px, time ≤ 0.2 ms) plus velocity = the contract on the delivered events;
  the closed form on exact traces is the unit tests'. f826dce, `p5a_gt_flake.log`.
- **5.A nightly rulings (director; H-high's p5a_nightly_diagnosis.md, spec lines verified).** Authority inside
  ARCHITECTURE: the normative sections (§4/§5) govern; §11.3 describes the oracle and is amended to agree.
  - R1 engine: "size channels keep their track" (§5.10 l.937) means a track aimed at the hold's size target; a take
    or release whose continuation ends elsewhere re-plans it from the current size and rate (no reads). §11.3's
    `c.bare` text matches the generator (a moving leaf allowed; R-D "non-held participant").
  - R2, R4, R5 oracle: the release starts from the last painted origin, an undrawn one from the take box (§5.10
    release row, l.975); a reduced 'jump' landing records the restored box as presented (F18 family); a reduced
    flush leaves held nodes and their riders at the held point (l.952, l.1014).
  - R3 oracle + §11.3 I8 wording: at a flush while held or landing every riding descendant re-plans from
    (B − h, v − ḣ) (§5.10 l.994), not only one whose A moved.
  - R6 engine: H is fixed on screen (l.961); a take baselines from its own read when the node has no current
    analytic box or a key restore touched it or an ancestor; a key restore resets live holds' last drawn box in its
    subtree.
  - R7 engine: a kept pose timeline at take continues its size from the presented size and the timeline's size rate
    toward A (no code-only freeze; I8 "presented size when no size track runs").
  - R8 engine: a flush retargeting an undrawn landing re-plans from the landing's own start box and incoming
    velocity (§4.5 l.491, l.975, §11.3 I8).
  - R9 engine is the contract: §5.7 path 1 — a kept track writes its local poses; its drawn box follows the
    re-planned ancestor's map. The oracle composes kept local poses through a re-planned ancestor; §11.3 states it.
  - R10 engine is the contract (measured truth, §4.5): once a cancel/release read adopts a held in-place resize's
    CSS size, the oracle records that size as presented (as for `c.bare`).
  - R11, R12: engine trace first; fix if the engine departs from §5.10 l.961-965 / §4.5 l.491; report before any
    change if the trace says the oracle is wrong.
  - Every minimal row becomes a permanent named regression row of the PR tier; rows.json maps the §11.3 edits.
- **5.A nightly fix rulings (director, after review of p5n).** (1) R9: the generated oracle does not predict a running
  nested node with an unchanged A under a re-planning ancestor until its next plan (`keptUnderReplan`), on the
  condition that a deterministic unit test pins the engine there (drawn origin = the parent's drawn map applied to
  the child's kept local pose, own view size kept; left-aligned and centred children; mutant-proven). (2) R1/R7: a
  re-aimed size continuation runs the replaced motion's remaining time when more than one frame is left, else the
  motion's own duration (never a snap). (3) K5 3168 is a React-harness defect (a node a sibling's commit re-plans was
  not marked busy), not R7; harness fixed, row N-K5.

### 5.A nightly fix rulings — R9 re-ruled (2026-11-14, supersedes item (1) of "5.A nightly fix rulings")
- The "composed through the parent's drawn map" rule is withdrawn: it contradicts the pinned contract H18-B
  (ARCHITECTURE §3.2 "Projection draws the track's box V(t) exactly", §5.5 "nesting never distorts it",
  invariant 5; `kept_track.test.ts` 'H18-B'; rows.json). H-high's measurement (p5a_nightly_fix.log
  "Follow-up: R9 condition") showed the engine does not compose.
- Contract: a running nested node whose A did not move, under a participant ancestor re-planned in the flush,
  keeps its own view-space track V(t) on every axis at its own view size, whatever its CSS positioning.
- Plain-div children comply (≤ 1e-4 px). Absolutely positioned children follow the parent's re-planned x path
  (left child 1.92 px off its own track): an engine defect (axis-dependent), to be root-caused and fixed.
- Oracle: with the engine fixed, `keptUnderReplan` predicts the node's own track instead of a non-prediction
  window, unless a residual case is shown to be outside H18-B's reach (then ruled separately).
- Proof: a deterministic unit test (K2 geometry, left and centred, plain and `position:absolute`), child vs its
  own-track control ≤ 0.02 px every frame, size = own view size; a mutant (H18-B branch disabled) must fail it;
  then the nightly 10000 budget at 0 failing.
- Outcome (H-high, p5a_nightly_fix.log "R9 re-ruled"): the trigger is the parent's transform-origin, not CSS
  positioning. A parent whose layout grows under a scaled pose moves a centred origin, so its last written pose
  draws the child elsewhere at the flush (J ≥ 0.01 px) and the keep test re-planned the child before the H18-B
  branch. Fix: `measure.ts` `frameJump` judges J in the parent's drawn frame from rects already read (no read
  added; Tier-0 counts identical). `keptUnderReplan` removed: the oracle predicts the own track; nightly 0.
  Committed 52c3cb8 (engine, spec, rows, changeset `layout-nightly-sequence-fixes`), 4e2acc5 (oracle), merged
  into feat/ani-pg-p5 at 6a5fa09.
- Rect model origin default: `rect_model.ts` documents `transform-origin` default `0 0` (CSS: `50% 50%`); 19 test
  files depend on it. Kept as documented; origin-sensitive rows set the origin explicitly (`kept_compose.test.ts`
  runs `0 0` and `50% 50%`). Recorded as a residual test-fidelity risk in final_judgment.md.

### 5.A run 2 regressions (2026-11-15)
- Run 2 at 6a5fa09 (`p5a_r2/`): `layout:J32B` (C+W) and WebKit `layout_seq:SEQ_SEEDS_091` failed; both passed in run 1.
  Lesson: an engine change in layout runs the full `layout:*`, `layout_seq:*`, `layout_drive:*` browser suites
  C+W before it is committed, not only the touched module.
- J32B (engine, J-032 §5.7 path 3): 52c3cb8's `frameJump` credited a parent translation to its drawn frame. Ruling:
  the parent-frame jump applies only when the parent's rest box kept its position within 0.01 px and changed size
  (the R9 trigger); any other parent change leaves the measured J to paths 1–3. A centred parent whose width change
  moves its box takes path 3 (continuous in position and velocity, invariant 5's exception), accepted. Row J32B-R
  (§5.7-17) with the rect model's opt-in matrix transform. 7bfe3e9.
- K2 seed 97 WebKit (oracle): the R3 oracle change planned a rider by a 1e-6 px rule; the engine's §5.7 rule is
  `threshold`. Oracle predicts a sub-threshold rider with no running residual at A; §11.3 I8. No vitest row (jsdom
  geometry gives 0 distance); the browser seed batch is the row. 97b04e0. Merged into feat/ani-pg-p5 at 4ca9052.
- ani-web `pnpm build` in a worktree fails (Turbopack: `node_modules` symlink out of the filesystem root):
  environment of linked worktrees, not a gate (5.A builds the eight library packages; web is typechecked).

### FINAL tribunal (2026-11-15, final_trial_result.md: TRIBUNAL FAIL)
- CP4-J-001 PASS on re-judgment. CP3-J-003 S2 BLOCK carried (environment).
- FINAL-J-001 (S1) upheld: R6's `keyRestored` strong Set retains departed/disposed participants until a clock step
  that an idle or disposed scope never takes (§9.5). Ruling: purge at the ownership boundaries (departure,
  releaseScratch for the empty scope and dispose), never by forcing a frame; R6 behaviour preserved; regression in
  the §9.5 soak facility (+ unit-tier probe if feasible); full layout browser suites C+W before commit. H-high.
- FINAL-J-002 (S3) upheld: `.changeset/layout-sequence-findings.md` held-size clause reconciled with R7 (2a7ab23).
- Lesson: a new engine data structure holding participants gets an ownership check against §9.5 at review time
  (the soak covers only the paths it drives).
- FINAL-J-001 outcome (a91c325):
  - Fix: a departure drops its key-restore mark. The departed participant's registered descendants inherit the
    mark, because the restore changed what they present until the next frame, so their take still baselines
    from their own read. `releaseScratch` clears the set.
  - Live holds rely on `keyRebase`, which is set at the restore itself.
  - Regression tiers: browser soak `KEY_RESTORE` (Chromium) and unit `tests/release/retention_key.test.ts`
    (forced GC, production dist, in `test:release`).
  - No changeset: the defect existed only in unreleased P5 code (52c3cb8), whose changeset already describes R6.
  - Doc drift D12-01: the browser README case table did not list the new case. Fixed in 384fe20.
  - FINAL r2 = merge 5b24559.

### REL-FF: owner decision on Firefox (2026-11-16)
- Owner, verbatim: "Firefox는 제 권한으로 무시합니다. (Chromium, safari)가 타겟입니다." ("By my authority,
  Firefox is ignored. The targets are Chromium and Safari.")
- **CP3-J-003 is closed by owner waiver, not by evidence.** The Firefox baseline and FF1/FF2 were never run, and
  no record may claim they passed.
- Program acceptance targets Chromium and WebKit. WebKit is the Safari engine under Playwright.
- O8 (real iOS/Safari device qualification) is not covered by this waiver and stays BLOCK.
- The code and the CI stay unchanged:
  - The Firefox scroll-anchoring fallback (§11.4 S2) and the `firefox-nightly` job remain.
  - The authority docs (ARCH §11.1, tests/browser README, layout README, the layout guide) describe that job
    truthfully, so they stay.
- Changed: the web showcase pill claimed frame checks "in Chromium, Firefox and WebKit". That contradicted
  ARCH §11 ("Firefox advisory") and now names Chromium and WebKit only (5cbd4c8).
- If the owner later wants Firefox removed from CI or from the docs, that is a separate change.

### FINAL r2 tribunal (2026-11-16, final_trial_result_r2.md: TRIBUNAL FAIL)
- **Accepted:**
  - FINAL-J-001 and FINAL-J-002: PASS on re-judgment, with retention independently reproduced before and after.
  - CP4-J-001: PASS maintained.
  - CP3-J-003: closed by the waiver REL-FF; no Firefox result is credited.
  - O8: still a recorded BLOCK.
- **FINAL-R2-J-001 (S1) upheld.** It is a 0.C omission inherited from the gesture migration (600a513), not
  caused by the r2 folds:
  - `scripts/source_link.mjs` did not source-link `@freestylejs/ani-gesture` or `@freestylejs/ani-react/gesture`;
  - `scripts/source_link.test.mjs` failed 2/5, and that suite is part of `test:ci`.
- **Ruling:**
  - Extend the existing registry: two `SOURCE_ENTRIES`, plus gesture in `SOURCE_PACKAGES`.
  - Do not narrow the test, and keep production on `dist`.
  - Update the CONTRIBUTING development loop, including the `'use client'` note for `/gesture`.
- **Outcome:** 72466e9, merged as 76122e3. The suite is 5/5 (base 3/2, `final_r2_j001/`), and the dev loop was
  verified on the main tree (`final_r2_j001/devloop.log`).
- **DV-P5-4, rule now in force:** a gate list must cover every step of `pnpm test:ci`. `cp_gates.sh` gained
  `ci_node` (test:spec, source-link, bench-layout, browser-harness, release, size). The earlier hand-picked
  subset is how the omission went unseen from 4.A to FINAL.

### FINAL r3 tribunal (2026-11-16, final_trial_result_r3.md: TRIBUNAL PASS)
- **FINAL is accepted** at FINAL r3 76122e3 (tree = 72466e9), records 3a048f5.
- FINAL-R2-J-001 is closed. FINAL-J-001, FINAL-J-002 and CP4-J-001 remain accepted.
- CP3-J-003 is closed by the waiver REL-FF.
- O8 is still a recorded BLOCK, and REL-1 is still the owner's decision.
- FINAL-R3-N-001 (S3, accepted, nonblocking): the summary comment at `tests/browser/cases/gesture.ts:277` still
  says "closed form" for timed replay. The detailed comment at `:89` and the assertions follow the GT ruling.
  It is left as judged, so that the accepted freeze stays the judged revision. Optional wording follow-up.
