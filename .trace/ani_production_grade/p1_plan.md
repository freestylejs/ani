# P1 — Contract corrections (tasks · validation · checkpoint)

Serves: strategy/final.md Phase 1 (R1, R2, R3, R4, D4) and the decisions O1, O2, O3, D1, D3′, D4, D6, Q-A, Q-C.
Phase objective: the engine's time, ownership, signal and drive contracts are each single, exact and
proven. Every lab example is warning-free in StrictMode on both engines.
Folded from CP0: (filled when the CP0 trial arrives).

---
## 1.A One time-origin rule (owner: director) — R1, O1, Q-A
**Requirement.**
- **Core clock (as ruled by D7, superseding the draft `deltaSince`).** `Clock` gains `now(): number` (its time
  source, in its timestamp domain) and `startDelta(origin): number`: the time from `origin` to the frame being run
  (to `now()` outside a frame), at most one ordinary frame, capped by `maxDeltaTime` and scaled like `dt`; `0`
  when `origin` is at or after that instant; a non-finite `origin` throws a coded `TypeError`.
- **Layout RAF engine.** Every track records an origin (`TimeOrigin = number | null`). Its first update advances
  by `clock.startDelta(origin)`; a running time (`null`, the last painted frame) advances by `dt`.
  - From-rest track: origin = `clock.now()` at the flush.
  - Continuing track (planned for a node moving at the flush) and the release of a painted hold (drawn by a
    clock frame, or taken from a node presented moving): the last painted frame, so the first update advances
    by exactly that frame's `dt`.
  - Release of a hold that is not painted: origin = `clock.now()` at `release()`.
  - Fades, size continuations and release origins take their pair's origin.
- **Layout WAAPI engine (D8).** The first rAF starts each animation at `currentTime = min(max(0, ts − origin),
  1000/60)`, origin = `performance.now()` at the flush (§10; gate `waapi:W_ORIGIN`).
- **Core follower.** Superseded by D9 (task 1.G): a `set()` from idle with a velocity continues from its
  value's time origin; without velocity it starts at the `set()` instant.

**Acceptance.**
1. A dt-invariance oracle (new deterministic suite) samples the same scenario at 30/60/120/144 Hz and
   with a 24 ms hiccup. Positions at common timestamps agree within 0.05 px for: a from-rest commit, a
   retarget mid-flight, a release with velocity after painted drag frames, and a release of an
   unpainted hold. It is written first and fails before the change.
2. X-ENGINE gate: moved to 1.G (finding F-X1, 2026-11-14).
3. The first painted frame after a velocity release advances by `v·dt`, ±0.1 px at 60 and 120 Hz.
4. The inverted §11.3 mutation exists: a first update forced to `dt = 0` regardless of origin fails a
   named row.
5. The frame-index helpers (D07: layout_kit.ts:84, layout_frames.ts:95, layout_meas.ts:86, layout.ts:213,
   react_layout.ts:150), L-DRIVE-1 asserts and bench oracles are rewritten to R1. No assertion is
   weakened; each rewritten expectation is derived from the rule.
6. Full vitest + browser suites green.

## 1.B Stable ownership (owner: director) — R3, O3
**Requirement.**
- `useOwned` defers `dispose()` by one microtask. A synchronous effect reconnect of the same slot (the
  StrictMode replay) cancels it.
- A dependency change disposes the previous committed object synchronously in the new slot's setup.
- A hide longer than a microtask disposes; reveal re-creates (the existing replace path).
- Every core disposable and `LayoutGroup` expose `readonly disposed: boolean`: RAF timeline, group,
  states, follower, WAAPI timeline, clock and presence handle.
- Folder's private `_disposed` casts are deleted.

**Acceptance.**
1. A StrictMode test calls `set`/`jump` on the follower from a mount effect and asserts:
   - the same instance throughout;
   - zero `ANI_DEV_DISPOSED_USE`;
   - the mount-time jump survives.
   It fails before the change.
2. Dependency-change and unmount disposal tests (unmount awaits one microtask).
3. `disposed` getters are tested on every disposable.
4. No `_disposed` access remains outside the owning class: grep is empty.

## 1.C Engine dev checks (owner: director) — R2, D1, O2, Q-C
**Requirement.**
- A development-only `layout/src/dev/` module (cohesive classes, injected into the scope only when
  `DEV`):
  - **UncapturedChangeCheck.** A MutationObserver (childList, characterData, attributes class/style,
    subtree) on participants' parents.
    - A batch is covered if a capture is open or was consumed since the previous check.
    - For an uncovered batch it subtracts **Ani-owned writes**, using a core dev write ledger: every
      core style writer and every layout `dom.ts` write notes (target, property) until the next
      delivery, surviving unbind.
    - If anything remains, it measures participants' transform-free offset boxes against a baseline
      read in each flush's read phase (no extra reflow). It excludes held elements and their
      subtrees.
    - It warns `ANI_DEV_LAYOUT_UNCAPTURED` once per element on a move ≥ 1 px, then re-baselines.
    - Its reads are excluded from `stats`.
  - **GeometryChecks.** A non-translating ancestor transform at add/first flush (§4.2) and a fixed
    descendant at add (§4.6) (Q-C), with coded warnings.
- The React adapter's dev observer, `OWNED_STYLE`, `authoredStyle`, `canonicalStyle`, `TRIGGER_WARNING`
  and dev `holds` map are deleted.
- `useLayoutTrigger()` (D6) lands with its doc entry.

**Acceptance.**
1. False-positive corpus rows are green in real browsers: L4, L5, L7, S3, Ani follower writing a
   participant-sibling width, Ani presence filter/opacity, a ticking text in a fixed box.
2. True-positive rows warn exactly once: an uncaptured class change resizing a participant; an
   uncaptured text change growing a participant (vanilla and React).
3. Production builds contain no observer: the DEV gate is asserted by a test with `__ANI_DEV__=false`.
4. `stats` read counts are unchanged by the check (existing §7 count tests green).
5. The P0 known failures of 1.C (S3 row, Mail/Swipe beds) are removed and those beds pass the smoke
   gate.

## 1.D Drive promises (owner: director) — R4, D3′
**Requirement.**
- `release()`/`cancel()` return `Promise<LayoutDriveResult>`, implemented by a resolve-once
  `DriveOutcome` owned by the hold. The terminal sites are:
  - landing settled → `'ended'`;
  - re-take or landing retarget by a later flush → `'interrupted'`;
  - invalidation, kill switch or unmount → `'invalidated'`;
  - group dispose → `'disposed'`.
- Repeated terminal calls return the same promise. A terminal handle resolves `'invalidated'`.
- `ANI_DEV_DRIVE_RELEASE_ORDER` fires when `release()` runs with an open, unflushed capture.
- The React drive hook types follow; the gesture port type stays structural.

**Acceptance.** One deterministic test per outcome (the four values plus idempotence), the dev-warning
test, the Maps bed using the promise (no follower proxy), and a types test.

## 1.E `physics.springConstants` (owner: H-mid) — D4, A6
**Requirement.** `physics.springConstants(spring | {duration, bounce?}, mass = 1) → {m, k, c}` from
`Spring.omega/zeta`, exported, with types and docs. device.tsx's copy is deleted and every caller
migrated.

**Acceptance.** An oracle test compares `follow` driven by the returned constants against the
closed-form `Spring.at` over a duration × bounce grid (≤ 0.05 px at the sampled times). The docs state
RK4 vs closed form and the tolerance units.

## 1.G Follower release time origin and the X-ENGINE gate (owner: director) — R1, Q-A (added 2026-11-14)
**Finding (F-X1, director, while writing X-ENGINE).** A drag fed to a core follower by `jump()` each frame and
released by `set(target, { velocity })` starts its time at the `set()` instant (subscriber join rule). With
frame-aligned input (pointer events dispatched before the frame's callbacks), the first frame advances
`F − t_set ≈ 0`: the S1 stall reappears in the follower. A mid-interval release lags the layout release (which
continues the painted frame, §4.5) by `v·(t_set − F_last)`. Layout and follower on one spring therefore
disagree by up to `v·dt` on the first frame (33 px at 2000 px/s, 60 Hz).
**Requirement (D9).** A follower records the instant its value became true (construction, `jump()`, landing,
each frame that advanced it). A `set()` from idle with a non-zero start velocity runs its first update by
`clock.startDelta(t_value)`; a zero-velocity `set()` from idle keeps the real-time join; a running follower keeps
its time. A clock without `now`/`startDelta` keeps its own join. Core API.md `follow` states it (Q-A text replaced).
**Acceptance.** (1.A-2 moves here)
1. The X-ENGINE gate (browser harness, manual clock, Chromium + WebKit): a layout hold → release and a core
   follower on the same spring (`physics.springConstants`), fed the same gesture trace, agree within 0.5 px on
   every frame. The release falls mid-interval and frame-aligned (input before the frame).
2. Failing first: today's follower fails the frame-aligned and mid-interval rows.
3. Core unit rows on the manual clock: frame-aligned and mid-interval releases advance one step on the first
   frame; a value put in the same interval starts at its jump instant; a value at rest for longer advances one
   ordinary frame; a zero-velocity `set()` keeps the real-time join; a running `set()` keeps `dt`; a bare
   `AnimationClockInterface` keeps its join.

## 1.F Lab warning-free gate (owner: director)
**Requirement.** Every P0 known failure is removed. The bed smoke gate and the FP corpus pass on
Chromium + WebKit, with zero warnings in StrictMode.

## 1.H "One instant": core start-time tie order (owner: director) — folded from P2 2.F by CP0 J-005
**Requirement.** The 500-run nightly property tier is green with no skipped seed, retry or tolerance change.
The plan builder, the plan runtime fold and the keyframe compiler share one iteration-start formula and one
tie tolerance (`END_TOLERANCE`), so a zero-length segment at the boundary of an iteration applies at the same
instant in RAF and WAAPI (API.md states the rule).
**Acceptance.** The parked regressions (`p2_inbox/engine_agreement_tie_order.test.ts`: seeds 10764540,
10764547, 10771612) move into `packages/core/src/__tests__/property/` and pass; they fail before the change;
`ANI_PROPERTY_RUNS=500` green for every property file; 5/100 and the default suite green.

## CP0 folds (tribunal FAIL, 2026-11-14; re-judged with CP1, fix proof in cp1_judgment.md)
| Row | Sev | Defect | Owner | Correction |
|---|---|---|---|---|
| J-001 | S1 | ARCH contradictions: moving-at-take (§4.5, L-DRIVE-1 row), WAAPI start (§10 vs D8), UNCAPTURED subject (errors.mdx per group vs D1), §10 WAAPI take vs the runtime-snap exception (D45) | director | §4.5 + §10 fixed in 80327f8; L-DRIVE-1 row + §10 snap exception; errors.mdx per participant (1.C, 9399c65) |
| J-002 | S1 | Firefox nightly gate has no task ID; p0_plan register placeholder | director | task ID 3.A-FF; p0_plan points at 02_doc_drift §9 |
| J-003 | S1 | raw-console guard excludes web | H-mid | guard covers packages/web/src; negative control |
| J-004 | S1 | changed-file biome exits 1 | H-mid | formatter-only fixes; exit 0 |
| J-005 | S1 | nightly 500-run tier red (3 seeds) | director | task 1.H |
| J-006 | S1 | property-run policy text (50/25/500) vs config (100/100/500) | director | p0_plan amended; decision P-RUNS |
| J-007 | S2 | Mail mutation and 5× D8 runs not inspectable | H-high (Mail), H-mid (D8) | logs cp0_fix_J007_{mail,d8}.log |
| J-008 | S2 | full `pnpm ts:typecheck` unverified | director | run the real script at CP1 in the provisioned main tree; web uses its own TS 5.9.3 after `next typegen` (TS5101 came from running root TS 6 on web) |

**Amendment to 1.B (director, 2026-11-14).** The clock has no `disposed`: `Clock.dispose()` stops the loop and
drops subscribers but the clock stays usable (`resetDefaultClock` reuses the shared one), so the flag would
mislead. Every other listed disposable reports it.

---
## Checkpoint CP1 — gate
**Inventory:** 1.A–1.H plus the CP0 folds J-001–J-008.

**Gates:**
- every acceptance item with evidence;
- vitest and both browser suites green, with no known failures left from P0;
- typecheck and lint clean;
- docs (ARCHITECTURE §4.5/§5.10/§7/§11.3, API.md, READMEs) match the implementation, with a drift
  re-check of the P1 rows;
- cp1_judgment.md;
- atomic commits.
