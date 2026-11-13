# Ani iOS-grade test-bed evaluation — findings ledger

## Test beds (status)
1 Photos (zoom + drag dismiss) — done, Chromium+WebKit verified
2 Maps (3 detents + place card) — done, verified, unit tests (3)
3 Notifications lock-screen stack — Agent A, browser-verified
4 Swipe actions (Mail defaults) — Agent A
5 Mail inbox (trash/reflow/undo/search) — Agent A; was blank in every browser (CSS cascade bug), fixed
6 Dynamic Island — Agent B, verified
7 Messages context menu — NOT built
8 Folder polish — NOT done (defects recorded)
9 App Store polish — NOT done (defects recorded)
10 Perf bench — done (vanilla engine, prod+dev core, Chromium+WebKit)

## 4. Logic (bugs) — FIXED with failing-first regression tests
L1 engine readHolds: held move+resize dropped size  (scope.ts)
L2 engine: handoff of a released/landing hold → duplicate id, double image (scope.ts)
L3 engine: nested rider under hold started from rest (velocity null) (scope.ts)
L4 adapter: SSR style re-serialization false trigger warning (context.ts)
L5 adapter: gesture style on held element false trigger warning (context.ts)
L6 adapter: usePresence initial style ignores options.resolver (presence.tsx) — first frame/SSR literal invalid key
L7 adapter: paint-only animation frames (filter/box-shadow/color/backdrop-filter…) inside participants → false trigger warning (context.ts)
L8 adapter: AnimatePresence committing before the first participant registers → first flush capture-less (false dev warning + false prod diagnostics `capture-less-flush`, orphan capture) (context.ts)
DX: focus-in-follower silent → now dev warning (scope.ts)

## 4. Logic — NOT fixed (design-level, needs owner decision)
S1 §4.5 release starts "from rest timing-wise" (first update dt=0) → every flick release paints one duplicated frame; contradicts the moving-node rule in the same section. Measured: Chromium frame after pointerup = 0 progress; at 2000 px/s ≈ 33 px lost per release at 60 Hz. WebKit: layout vs follower same spring 1.3–3 px apart.
S2 StrictMode replacement in useOwned (useFollow/useTimeline/useAniStates): an effect in the same component sees the disposed instance on the reconnect pass → ANI_DEV_DISPOSED_USE (10 per restore in Notifications, onUpdate in Swipe/Mail), mount-only jump silently lost in dev only (Maps), Folder reached into private `_disposed`. Proposed: deferred (microtask) dispose that a synchronous StrictMode re-mount cancels → follower truly stable.
S3 trigger-contract heuristic flags custom-property writes (`--var`) inside participants even when consumed by paint-only declarations (Island progress scaleX(var), Swipe --right-reveal) → one false warning per scope; no opt-out API.
S4 integer offsetLeft/Top → held fractional re-layout origin error ≤1 px (residual)

## 2. API non-intuitiveness
A1 trigger contract: a commit rendering no participant isn't captured → state owner must render LayoutGroup / use group.update
A2 drive moves only the origin; cannot scale → photo shrink needs real CSS size
A3 opacity presence on a layoutId node disables crossfade → separate elements
A4 every text in a resizing participant needs its own layout:'position' participant (boilerplate; Island: every icon/label a Piece)
A5 §8 focus rule (departing element with focus → no animation) — was silent
A6 two spring vocabularies: follower {m,k,c} vs layout {duration,bounce} → needed springConstants() bridge to sync engines
A7 handle.release() returns void; completion only via the preceding group.update() report; ordering (update THEN release) is implicit
A8 AnimatePresence `custom` exists but is undocumented (API.md/README) → agent built ref workaround
A9 no public disposed state (Folder `_disposed`)
A10 mount-then-raise needs a two-flush dance (mount at hidden, microtask update) — no "enter from layout" primitive

## 1. Dev cycle
D1 web consumes dist: every library change = rebuild (~25 s) + dev-server restart with `.next/dev` wipe (~30 s) ≈ 55 s/iteration; stale dist silently tests old code
D2 false-positive dev warnings (L4,L5,L7,L8,S2,S3) train users to ignore warnings; warn-once-per-scope hides follow-up issues and made a test pass for the wrong reason
D3 jsdom tests can't see geometry: Agent A's Mail inbox passed 59 unit tests while rendering blank in every browser
D4 unit tests on 5 s default timeout flake under load
D5 `npx biome` crashes under load (OOM); node_modules/.bin/biome works
D6 no ani-gesture package; gesture layer lives in web app
D7 Next dev requires out-of-sandbox (EMFILE) — env

D8 real-time-dependent cases inside the deterministic browser suite: ios_quality:ExposureControlledRelease
   (trusted-flick guard: 20 ms setTimeout gaps must yield commit > 45) fails in WebKit under load, also in
   isolation; its import graph contains no modified file. react_layout:J27 / react_layout_r18:E5 (exit
   released at 0.24/0.288 s vs ≈0.2 s) failed in the full WebKit run, pass in isolation ×2.
   core property P4 engine_agreement has a hard-coded 20 s timeout (overrides --testTimeout): timed out
   in the full run, passes alone (5/5).

## Verification of the working tree (2026-11-14)
- vitest full: 2064/2065 (the 1 = P4 hard-coded 20 s timeout under load; passes alone)
- browser full suite: Chromium 248/249, WebKit 244/247 (+2 skipped); every failure is D8 above
- iOS component tests 76/76; adapter layout+presence 52/52; web typecheck clean; biome clean on changed files

## 3. Performance (production core, vanilla engine bench; load avg 180–490)
P1 sync update(): 1–15 ms up to 500 participants; engine rAF callback median 0.1–1.3 ms, max ≤2.5 ms; no long tasks; Chromium≈WebKit; dev core ≈ prod
P2 reads linear: 2 rect + 2 offset + 1 style per participant, only in flush; off-screen culling (`culled`) worked; 300 visible-mover cap not hit
P3 first painted frame = B (0.000), then spring — earlier dev "40 ms catch-up" not reproduced in prod engine (React prod path not measured)
P4 S1 release-frame stall is the only measured motion-quality perf issue
Not measured: real 120 Hz devices, React production build, memory/GC
