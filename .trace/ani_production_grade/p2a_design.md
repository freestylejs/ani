# 2.A design note: model-based sequence testing with hold ops (Phase A, H-high)

Against the p1a line (82605d8, carries 1.C); line numbers are p1a's. Rulings requested at the end: R-A, R-B, R-C.

## 1. Model

**Location.** Test-only, vitest-free (the browser bundle imports it): `packages/layout/src/__tests__/sequence/` —
`model.ts` (pure state machine), `ops.ts` (alphabet: precondition, model effect, contract-obeying flag),
`exec_vanilla.ts`, `observe.ts` (per-frame log: painted boxes, opacities, style text, warnings, diagnostics, handles,
stats), `oracle_seq.ts` (piecewise integrator importing only `../oracle.ts`; an import-guard test forbids
`solve/motion/plan/geometry/scope`), `invariants.ts`, `generate.ts`, entry files `seq_<ctx>.test.ts`. React:
`packages/react/src/layout/__tests__/seq_react.test.tsx` (relative import, as tests already do for `core/src/testing`).
Browser: `tests/browser/cases/layout_seq.ts`.

```ts
type Reg = 'unregistered' | 'uncaptured' | 'captured'
type Motion = { k: 'rest' } | { k: 'track'; started: boolean; family: 'timing' | 'spring' }
  | { k: 'kept' } | { k: 'lead' } | { k: 'follower' } | { k: 'frozen' }      // frozen: kill switch / reduced
type Hold = 'none' | 'held' | 'landing' | 'invalidated'
type Presence = 'none' | 'entering' | 'present' | 'exiting' | 'removed'
type Identity = 'none' | 'lead' | 'follower' | 'pending'                      // pending: retained, awaiting handoff
type Ancestry = 'root' | 'rider-of-moving' | 'rider-of-held' | 'held-with-riders'
interface PModel { name: string; reg: Reg; motion: Motion; hold: Hold; presence: Presence; identity: Identity
  ancestry: Ancestry; layout: Box /* the model's authored layout box */; layoutId?: string
  take?: { origin: Vec; offset: Vec; at: number } }               // origin = painted origin observed at take
interface World { t: number; ps: Map<string, PModel>; capture: 'none' | 'open' | 'aged'; mode: 'animate' | 'snap'
  reduced: boolean; hidden: boolean; strict: boolean; disposed: boolean; scroll: { presented: number; pending: number }
  expect: Expectation[] }  // predicted warnings/diagnostics/terminal states with the op index that causes them
```
**Advance.** Pure `step(world, op, obs) → world'`: `take` → `held`, descendants `rider-of-held`, `take.origin =
obs.painted(p)`; `release(v)` → `landing`, `track(unstarted)`; `handoff` → old lead `follower`, live hold
`invalidated`; `dispose` → every hold `invalidated`, presences terminal. Each step pushes the expectations
ARCHITECTURE predicts (exact multiset: empty when clean, or a documented degradation such as
`handoff-scroll-active`). `frame(dt)` ends `landing`/`track` when the oracle's segment ends (timing `t ≥ D`; spring:
oracle settle), never when the engine says so. No painted geometry in the model; ARCHITECTURE wins disagreements.

## 2. Op alphabet → harness calls

All contexts run on `createManualClock()`; `window.requestAnimationFrame` is stubbed as in `drive_held.test.ts`.
jsdom geometry = `rect_model.ts` (layout boxes placed by the executor); browser geometry = real CSS.

| op | vanilla (jsdom & browser) | React (jsdom; browser for K5) | tier |
|---|---|---|---|
| `c.style` paint-only | `el.style.filter/opacity/color = …` (no capture needed) | `setState` → inline style | logic |
| `c.class` | class toggle (+ `model.place` in jsdom) | `setState` → `className` | both |
| `c.resize` in place | `style.width/height` (+ place) | `setState` → size | both |
| `c.move` re-layout | sibling insert/reorder (+ place every moved box) | reorder children | both |
| `c.centred` move+resize | size change inside a flex-centred box (x −= dw/2) | same | both |
| `capture` / `flush` | `group.capture()` / `group.flush()` (report kept) | implicit via `useLayoutTrigger()`; not generated | logic |
| `f60` `f120` `jank` | `mc.frame(1000/60 \| 1000/120 \| 120)` | same inside `act` | both |
| `take` `move(o)` | `group.take(el)`, `h.move(o)` | `useLayoutDrive().take(el)` | both |
| `release(v)` `cancel` | `h.release(v)`, v ∈ {0, 200, 2000} px/s × direction; `h.cancel()` | same | both |
| `enter(r?)` `exit` | `createPresence(el, m, {clock}).enter()/exit()`; `r` = with resolver | `<AnimatePresence>` child toggle; `usePresence(m, {resolver})` | both |
| `mount-id` `unmount-id` | `group.add(el, {layoutId})` / its remove | conditional `useLayout({layoutId})` | both |
| `handoff` | remove lead + add new same-id node in one commit | swap the keyed child in one render | both |
| `strict` | n/a | the next mount renders under `<StrictMode>` (effects replay) | logic |
| `scroll.p` / `scroll.u` | `scrollTop = n` with / without the scroll and `scrollend` delivered before the next frame | same | browser |
| `scale` | ancestor `style.scale` (rect_model models placed ancestors) | same | both |
| `reduced` `kill` `hidden` | `mc.setReducedMotion(b)`, `layoutRuntime.setMode('snap'\|'animate')`, `mc.setHidden(b)` | same | logic |
| `key` | `group.set(el, {layoutKey})` | prop change | logic |
| `dispose` | `group.dispose()` (last op only) | `root.unmount()` | logic |

"both" ops also run in the browser tier, which alone certifies geometry (jsdom + rect_model is a pre-signal).
§11.3's document change, injected exceptions and detach/re-add stay in the existing FUZZ (R-C).

**Contexts** (6): K1 vanilla flat siblings (timing); K2 vanilla nested parent + rider (ancestry); K3 vanilla shared
`layoutId` lead/follower (spring); K4 vanilla presence + `layoutId`; K5 React 19 tree (`LayoutGroup`,
`AnimatePresence`, `useLayout`, `useLayoutDrive`, StrictMode); K6 React 18.3 SSR-hydrated tree (server markup from
`renderToString`, then `hydrateRoot`; the L4/L6 serialized forms; also run in the browser since jsdom's CSSOM
serializes differently).

## 3. Generation

**All-pairs.** Ordered (a, b) ((take, resize) ≠ (resize, take)), b one frame after a and mid-track (40 %). Case =
scaffold (add, capture, flush) → model's minimal prefix enabling a (`release` ← `take, move`) → a → offset → b →
frames to idle → `dispose`; inapplicable ops skipped per context. Counts: vanilla ≈ 20 symbols → 400 × 2 × 4 contexts = 3 200 cases; React ≈ 22 → 484 × 2 × 2
= 1 936; jsdom estimate 3 ms (vanilla) / 15 ms (React) per case ≈ 10 s + 30 s CPU, ≈ 15 s wall over the per-context
files. Browser tier: the "both" symbols (≈ 13) → 169 × 4 contexts (K1–K3, K5) × 1 offset ≈ 680 cases × 20–40 ms
(FUZZ measures 15–35 ms per seed) ≈ 15 s Chromium, 30 s WebKit. Measured first in Phase B; over 60 s jsdom → PR keeps
the mid-track offset only.

**Seeded sequences.** Seed s → context `s mod 6`, `rng = oracle.rng(s)` (mulberry32), length uniform 8–30, each op
drawn from the model's enabled set with weights (frames 40 %, drive 20 %, commits 20 %, rest 20 %). Clean mode emits
only contract-obeying sequences (paint-only and held-node commits may be uncaptured, §5.10/§7.5). Seeds `1..ANI_SEQUENCE_SEEDS`:
200 (local, PR, main), 10 000 in `property-nightly` (blocking, as P-RUNS); the browser tier reads it through
`run.ts` (nightly ≈ 7 / 15 min Chromium / WebKit). `ANI_SEQUENCE_SEED=n` replays one seed.

**Shrinker.** Zeller ddmin over the op list (chunks n = 2 → len), then a parameter pass (dt → 1000/60, v → 0,
offsets → integers). Candidates are model-repaired (ops whose precondition fails are dropped) and fail only on the
**same invariant at the same participant**. Cap 500 replays.

**Printer.** A paste-ready row plus the replay command, e.g.
`it('SEQ-K3-4711: I6 hold terminates', () => runSequence('K3', [['take','card'],['move',{x:12,y:0}],['release',{x:2000,y:0}],['handoff','card'],['f60',3]]))`
— it becomes a row in `seq_rows.test.ts` or `layout_seq.ts` `ROWS`.

## 4. Invariants (observation = painted rect per frame: `getBoundingClientRect` in the browser, `model.rect` in jsdom)

| | predicate | checked | tolerance | oracle |
|---|---|---|---|---|
| I1 | during a crossfade, over the lead's box: coverage `1 − (1−α_lead)(1−α_follower)` where both are drawn, `α_lead` where only it is, ≥ 0.99; α = product of computed opacity up the ancestors | every frame of a pair | 0.01 (the E2 metric) | `expectedCrossfade` for the α curves; follower box = lead box ± 0.5 px |
| I2 | at each op boundary k (and at an enter's first frame), the next 3 painted origins equal the oracle re-planned from (painted box at k, backward FD velocity `(x_k − x_{k−1})/dt`, authored target, authored motion) | boundary + 3 frames | 0.5 px (browser), 1e-6 (jsdom); a window holding the 120 ms frame is skipped | `oracle_seq` piecewise segments over `oracle.ts` tracks |
| I3 | per `layoutId`, connected elements with α > 0.001, `visibility` visible and model role ≠ follower ≤ 1 | every frame | — | model identity |
| I4 | every flush after a registering/changing commit has a capture; clean ⇒ zero `capture-less-flush`; React: captures == flushes | each flush, after microtasks | exact | model `capture` |
| I5 | at idle (no tracks, holds, presences, Ani styles in force) and after `dispose`: `style` and `inert` byte-identical to the add-time snapshot (K6: the server markup) | idle, end | exact | snapshot |
| I6 | `release`/`cancel` → state terminal at once and `stats.holds` decrements within the oracle's landing frames + 2; removal / handoff / `kill` / `dispose` → `invalidated` at that op's flush; every report and promise resolves by `dispose` | every frame | exact | model hold |
| I7 | observed warnings (dev channel + console) and diagnostics == the model's predicted multiset (empty for clean sequences) | end; first event's op index kept for shrinking | exact | model `expect` |
| I7b | a batch whose changed longhands are all Ani-ledgered, on a held subtree, or re-serialisation only makes zero dev measurement calls (R-A) | per batch | exact | counting `DevIO` injected via `vi.doMock('../dev')` as in `dev_prod.test.ts` |
| I8 | while held: painted origin == `take.origin + offset`, painted size == presented layout size; a rider paints at own(t) + h(t), h = held parent's painted − layout origin | every frame | 0.5 px / 1e-6 | model `take`, oracle for own(t) |
| I9 | the same seed twice in one process yields the same observation-log hash (boxes rounded to 1e-6, styles, events) | per seed | exact | — |

I2 reads no solver field: velocity enters only as the FD of painted frames, judged in position (a 200 px/s error is
≈ 10 px after 3 frames). Release v is an input; `handle.velocity` at take is an output compared to the backward FD.

## 5. Mutation gate

| L | 0.B hunk | location on the current line | mutant | expected killer (context, op pair) | invariant |
|---|---|---|---|---|---|
| L1 | 92eb0a4 scope.ts h0 (`@@ -2346`, re-layout move adopts presented size into the hold) | scope.ts re-layout branch | revert h0 | K1 (take, c.centred), (take, c.move+resize) | I8 size |
| L3 | 92eb0a4 h1 (`@@ -5916`, rider velocity = residual + ḣ) | scope.ts plan `node.velocity` | revert h1 | K2 (move parent, c.move on rider), (release parent, c.resize rider) | I2 |
| L2 | 92eb0a4 h2 (`@@ -7169`, follower leaves its hold) | scope.ts handoff actions | revert h2 | K3 (release(2000), handoff), (take, handoff) | I6, I3 |
| L4 | df53338 context.ts `canonicalStyle` hunks — **deleted by 1.C** | dev/uncaptured.ts `changedLonghands` (parsed longhands) | raw text comparison | K6 (enter/frame owned write on server markup, uncaptured) | I7b (I7 masked by measurement) |
| L5 | df53338 `holds`/`heldTarget` hunks — **deleted by 1.C** | uncaptured.ts held skip in `classify` and `evaluate`, `wasHeld` | (a) drop `evaluate` skip; (b) drop `wasHeld` re-baseline; (c) drop `classify` skip | (a) K1 (take, c.resize uncaptured); (b) (release, c.style); (c) as (a) | I7; I7; I7b |
| L7 | df53338 `OWNED_STYLE` paint entries — **deleted by 1.C** | `PAINT`, `ownedLonghands` ledger, measured comparison | (a) ledger empty; (b) skip the < 1 px comparison | (a) K3 follower width frames; (b) any (c.style) uncaptured | I7 / I7b; I7 |
| L8 | 8d28303 context.ts h0 (`run` takes the pending initial capture) + h1 (microtask guard) | context.ts:152, :198 | revert both | K5 (enter, mount-id) at mount: presence commits first | I4, I7 |
| L6 | 98ba56d presence.tsx h0 (initial style through the resolver) | presence.tsx `initialStyle` | revert h0 | K5/K6 (enter(r), f60) | I2 (first frame), I7 (K6 hydration mismatch) |
| extra | 24d5e30 scope.ts h0 (focus-in-follower warning) | scope.ts degraded loop | drop `warn` | K3 (focus in lead, handoff) | I7 (model predicts exactly one warning) |

L4/L5/L7 have no literal revert on this line (and the harness cannot run on a7427c9), so they map to the engine-check
equivalents and every sub-mutant runs (R-B). After 2.D (`drawnVelocity`, `adoptPresented`) L1/L3 become hand-written
patches in `.trace/ani_production_grade/mutants/`.

**Runner** `p2a_mutation_gate.py` (cp0_revert_runs.py's approach): selected hunks of `git show <commit>` applied
`git apply -R --recount` (hand-written patches: forward) in an evidence worktree the director checks out at the 2.A
head; runs the context's jsdom file (pairs + `ANI_SEQUENCE_SEEDS=200`), for L1–L3 also
`run.ts --browser chromium|webkit --case 'layout_seq:*'`; restores by the inverse patch + `git diff --quiet` (no
`git checkout`); the restored control must pass. Columns: mutant, hunks, killed, first invariant, pair or seed,
minimized ops, exit reverted / restored. CP2: every row killed.

## 6. Risks

- **CI runtime.** §3 estimates are unmeasured; measured before wiring CI. Nightly adds ≈ 25 min browser time.
- **Flakiness (none allowed).** Manual clock, rAF stubbed, fake timers for `maxExitMs`; no wall clock, network,
  fonts or images; `scrollend` awaited by event, bounded in frames. Nondeterminism is a harness defect (I9); no retries.
- **jsdom limits.** rect_model *is* the layout (circular for re-layout: pre-signal only); no scroll; different CSSOM
  serialisation and `act` batching (K5/K6 also run in the browser).
- **Model drift / masking.** The model follows ARCHITECTURE text, director reviews `ops.ts`. Two-layer defences
  (classification + measurement) hide single-layer mutants from I7; I7b exposes the cheaper layer.

**Rulings requested.** R-A: add I7b (the dev check's no-measurement contract, §7.5 "an Ani-only batch needs no
measurement") to the invariant set. R-B: the L4/L5/L7 gate rows use the engine-check sub-mutants above. R-C: §11.3
splits into the existing FUZZ list and the 2.A alphabet + pair matrix; `strict`, `hidden` and `key` join the alphabet
beyond logic W1's list.
