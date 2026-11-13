# Ani → production grade: director's strategy (2026-11-14)

Inputs: test-bed findings ledger (findings.md) and four independent proposals (strategy-devcycle.md,
strategy-api.md, strategy-perf.md, strategy-logic.md). Claims that drive decisions were re-verified in
the repo by the director (marked ✔). Where the proposals conflicted, the ruling below is final.

## 0. Verdict
Ani's engine is fast and its contract discipline is real. It is not yet production grade for three
structural reasons, none of which is "missing features":
1. **Its evidence has holes exactly where features meet.** §11.3 promises take/move/release/cancel in
   the model-based fuzz; the implemented fuzz (tests/browser/cases/layout_ops.ts:1883–2864) has zero
   drive operations ✔. L1–L3 lived there. jsdom-green test beds (Mail: 59/59) rendered blank in every
   browser.
2. **Its developer signals are not facts.** The React trigger check is a property allowlist, warns once
   per scope, and fired falsely six ways (L4, L5, L7, L8, S2, S3). Seven raw `console.warn` sites bypass
   core's coded `devWarn` channel ✔.
3. **Its time model has three first-frame rules** (layout from-rest dt=0, layout moving-node continue,
   core joiner "time since subscribe"), and the spec pins the wrong one for releases: §11.3 lists the
   mutation "release with dt ≠ 0" as one that must fail ✔, and the L-DRIVE-1 row asserts it.

## 1. Moat guardrails (never traded)
- Numbers-only core; explicit RAF/WAAPI; no hybrid/auto engine; no typed values; no compat aliases.
- The spec is the product: every change lands as **spec sentence + oracle row + failing-first test +
  mutation that must fail**.
- Truthful degradation: snap and report rather than guess. No caches of geometry, no silent partial
  animation, no guessed timestamps.
- Thin, wrapper-free, SSR-safe adapters; one engine.
- Deterministic gates block; wall-clock evidence advises and is labelled a proxy.

## 2. Rulings (where the four proposals disagreed)
**R1 — One time-origin rule (S1, P3, P4).** *A track's clock starts at the timestamp at which its B was
true.*
- Release / retarget of a painted-moving node: B is the presented box of the last painted frame
  (H18-E, scope.ts:3393), so the first update advances the full frame dt (logic proposal).
- From-rest commit: B is true until the flush, so origin = `clock.now()` at flush and the first update
  advances `min(frameNow − origin, smoothed dt)` (performance proposal; the clamp keeps §4.5's "a
  120 ms block costs one late frame").
- Core follower: a velocity-seeded `set()` from idle uses the same origin rule (internal flag in
  loop/clock.ts, no public API).
- Rejected: a timing option (two rules forever), keeping dt=0 with documentation.
- Spec edits: §4.5 bullets 1 and 3, §5.10 release clause, L-DRIVE-1 row; invert the §11.3 mutation to
  "release with dt = 0 must fail".
- Gates: a dt-invariance oracle (30/60/120/144 Hz and a 24 ms hiccup, ≤ 0.05 px at common timestamps;
  fails today); X-ENGINE (layout hold→release vs core follower on one spring, same trace, ≤ 0.5 px every
  frame, Chromium and WebKit).
- Expected gain: removes v·dt at release (mean 16.7 px / max 33 px at 2000 px/s at 60 Hz) and one frame
  of commit→motion latency on every from-rest animation.

**R2 — Developer warnings are facts (L4, L5, L7, S3, D2).**
- The React trigger check warns only when it has *measured* that a participant's transform-free layout
  box moved (≥ 1 px) since the engine's last flush, in a mutation batch with no pending capture. Held
  elements stay excluded.
- Delete the `OWNED_STYLE` allowlist and `canonicalStyle`. Custom properties become correct by
  construction: a `var()` that moved a box warns; one feeding `scaleX` does not.
- Rejected: the `data-ani-paint` opt-out attribute (new API surface to paper over a detector that guesses)
  and a write-provenance ledger as the primary mechanism (measurement makes it unnecessary).
- Spec line: development-only probe reads are excluded from the §7 read counts; production counts are
  unchanged.
- All layout/react warnings go through `devWarn(code, message, key)` with an errors.mdx anchor, deduped
  per (code, element), not once per scope. Ambiguous situations go to `onDiagnostic`, not the console.

**R3 — Stable ownership (S2, A9).**
- `useOwned` defers `dispose()` by one microtask; a synchronous StrictMode reconnect cancels it, so
  `follower`, `timeline` and `states` keep one identity.
- A dependency change still disposes synchronously.
- The replace path remains the fallback for long hides (React 19 Activity / Suspense re-hide).
- Add a read-only `disposed` getter on core disposables and `LayoutGroup`, which retires the Folder's
  `_disposed` cast.
- Rejected: a facade (identity lies), revivable instances (breaks "dispose() stops for good").
- Rewrite API.md line 5.

**R4 — Drive stays truthful (A2, A7).**
- `release()` and `cancel()` return `Promise<LayoutDriveState>`.
- "update() then release()" becomes a documented recipe, plus a dev warning when release runs with an
  open unflushed capture.
- Drive remains translate-only: no scale pose, because a scaled hold re-creates text distortion (A4).
  Real CSS size is the path.

**R5 — Scale cliff stays honest (P2).**
- Keep the all-or-nothing snap above `maxNodes`, but make it visible: `stats.lastMovers`, headroom in
  diagnostics metrics, a dev warning at 80 %.
- Re-run the scale bench with visible = N (the director's 960×1200 bench culled most of 200/500, so the
  cliff was never measured).
- Only then revisit the defaults. Opt-in priority capping only if the owner has a real scene above 300.

**R6 — Production bundles are production.**
- ani-layout and ani-react ship a `dist/dev` pair like core, with a sentinel test that fails if dev
  prose is in production.
- Ratchet-only size budgets apply to real consumer entries (core-raf, ani-layout, ani-react/layout, one
  adapter).
- Measured today ✔ (probe): layout ≈ 141.7 KB min / 50.8 KB gz, react layout ≈ 150.5 / 54.2 KB. Dev
  prose is present (≈ 1 KB difference between prod and dev).

**R7 — Gesture becomes a product, after R1.**
- Step 1 now: an internal module with a one-way import rule, pure math separated from iOS demo math.
- Step 2 after R1/R4 settle: a published `@freestylejs/ani-gesture` with a framework-agnostic pointer
  session, a numbers-only velocity estimator and thin hooks.
- Not inside layout (contract-audited) or core.

**R8 — Evidence tiers.**
- jsdom never certifies geometry or CSS.
- Every lab example gets a real-browser smoke (app CSS loaded): non-empty render, zero
  warnings/errors, one interaction probe.
- Deterministic suites contain no wall-clock judgments. D8 cases move to the proxy tier.
- Property runs are seeded and counted (`ANI_PROPERTY_RUNS`). Hang timeouts only; no retries.

## 3. Roadmap (phases with exit gates)
### Phase 0 — Land and protect (P0)
| ID | Work | Source | Effort |
|---|---|---|---|
| 0.1 | Review and land the 8 fixes plus the focus warning (already failing-first tested) | ledger L1–L8 | S |
| 0.2 | Source-linked dev loop: dev-only `transpilePackages` + alias to `packages/*/src`; `next build` stays on dist; dist-freshness guard; HMR of scope.ts < 3 s | dev W1 | S |
| 0.3 | Warning channel: 7 raw `console.warn` → coded `devWarn` + errors.mdx + "no raw console" test | R2, dev W3 | S |
| 0.4 | Bed smoke gate for every `IOS_EXAMPLES` id, plus a false-positive corpus (rows L4, L5, L7, L8, S3) | R8, dev W4 | M |
| 0.5 | Timing policy: global hang timeout, `ANI_PROPERTY_RUNS`, D8 cases out of the deterministic suite | R8, dev W5 | S |

Exit: the lab runs warning-free in Chromium and WebKit; the suites are deterministic on a loaded
machine.

### Phase 1 — Contract corrections (owner signs the spec edits)
| ID | Work | Source | Effort |
|---|---|---|---|
| 1.1 | One time-origin rule, plus the dt-invariance oracle and the X-ENGINE gate | R1 | M |
| 1.2 | Stable ownership + `disposed` getter | R3 | S–M |
| 1.3 | Measured trigger check (allowlist deleted) | R2 | M |
| 1.4 | Drive promises + release-order dev warning | R4 | S |
| 1.5 | `physics.springConstants({duration, bounce})` → `{m,k,c}` from `Spring.omega/zeta`; device.tsx copy deleted; follower-vs-closed-form oracle | api A6 | S |

Exit: Photos, Maps, Mail, Island and Notifications pass with zero warnings and no StrictMode
replacement; the first release frame advances.

### Phase 2 — Correctness program
| ID | Work | Source | Effort |
|---|---|---|---|
| 2.1 | Model-based sequence testing **with hold ops** (fulfils §11.3): all-pairs over the op alphabet in about 6 contexts plus a nightly seeded run with shrinking; invariants I1–I9; gate: reverting any of L1–L8 must fail a generated property | logic W1 | L |
| 2.2 | Adapter as an explicit phase machine ("a flush is never queued without the capture it owes"); ordering permutations (Portal, Suspense, nested presence, multiple groups, StrictMode × `recreate`, popLayout/wait) on React 18.3/19 | logic W3 | M |
| 2.3 | Spec consistency audit: every normative sentence → row → oracle → mutation; flag contradictions, missing implementations and loose tolerances | logic W6 | S |
| 2.4 | Single source for `drawnVelocity` / `adoptPresented` (L1 added a third copy) | logic W7 | S |
| 2.5 | S4: name the ≤ 1 px held re-layout bound in §5.10/§12; the exact parent-relative rect read only if the owner rejects the bound | logic W5 | S |

Exit: every bug class found by the test beds is reproducible by generation, not by hand-written rows.

### Phase 3 — Production hardening
| ID | Work | Source | Effort |
|---|---|---|---|
| 3.1 | Tier-0 deterministic gates every PR: read/write counters, bytes allocated per frame, dt-invariance, bundle sizes | perf W2/W4 | M |
| 3.2 | Tier-1 relative timing: paired merge-base vs head A/B, 5 fresh processes, CDP thread time; fail when the median ratio > 1.15 and the bootstrap lower bound > 1.05 | perf W2 | M |
| 3.3 | `dist/dev` for layout/react + sentinel strings + ratchet budgets | R6 | S |
| 3.4 | Packed-artifact gate: `pnpm pack` → temp consumer, ESM/CJS/SSR import of every export; publint, attw | dev W2 | M |
| 3.5 | Scale envelope bench (visible = N, 300/301, 1000/2000) + cap observability | R5, perf W3 | M |
| 3.6 | Allocation: measure (CDP GC), then fix in yield order (`queuePose` compare-before-format, scratch hoists, solve pooling, `descendantsOf` index); verify the `lastTree`/`lastSupport` retention hypothesis | perf W5 | M |

Exit: a performance or size regression cannot merge silently; the published artifact is tested as
published.

### Phase 4 — Ecosystem and qualification
| ID | Work | Source | Effort |
|---|---|---|---|
| 4.1 | `@freestylejs/ani-gesture` (R7 step 2) | dev W6 | L |
| 4.2 | Ergonomics: `useLayoutTrigger()` (A1); recipes for A4 counter-scale, A5 focus rule, A8 `custom`, A10 mount-then-raise; A3 dev warning; optional `layoutEnter` | api | M |
| 4.3 | Device qualification: React production proxies at ≥ 30 samples on the 5 beds; simulated 120 Hz labelled as such; real iPhone ProMotion/60 Hz + 240 fps camera; latency metrics in diagnostics | perf W6/W7 | L |
| 4.4 | Remaining test beds as scene sources for 2.1/3.5: Messages context menu, Folder and App Store polish | ledger | M |

## 4. Owner decisions (blocking, deduplicated)
1. Approve R1: rewrite §4.5/§5.10, invert the §11.3 mutation (for releases and from-rest commits).
2. Approve R2's spec line: dev-only probe reads excluded from §7 counts.
3. Support matrix: are React 19 `<Activity>` / Suspense re-hide in scope? (decides whether R3 needs
   revive-on-reconnect beyond the fallback)
4. Bundle policy: ratchet-only budgets and `dist/dev` for layout/react? Was dropping the size gate in
   492305c a statement that size no longer matters ("Tiny" is still the package tagline)?
5. Publish `@freestylejs/ani-gesture` (0.x) after R1?
6. Is `maxNodes` 300 a product claim or a placeholder?
7. Is the ≤ 1 px held re-layout residual (S4) acceptable at DPR 2/3?
8. Hardware and CI: a pinned runner for Tier 2; ProMotion and 60 Hz iPhones and a 240 fps camera for 4.3.

## 5. Rejected (consolidated "do not do")
- Growing `OWNED_STYLE`; ignoring all custom properties; opt-out attributes for heuristics.
- Release-timing options, hybrid engines, workers/WASM/geometry caches to chase milliseconds.
- A follower facade; revivable disposed instances.
- Drive scale poses; auto-registering descendants as counter-scaled participants.
- Raising `maxNodes`/`maxParticipants` without throttled-device data; silent partial animation.
- Loosening oracles or gates to pass; wall-clock gates on loaded machines; calling Playwright WebKit "iOS".
- Fixing engine defects inside demo components; treating jsdom green as geometry evidence.
- Putting gesture code in core or layout; `src` in published manifests.

## 6. Corrections to the director's own evaluation
- The engine bench's 200/500 rows were mostly `culled` (960×1200 viewport), so the cap cliff was not
  measured. Reads are O(connected participants), not O(moving) (capture reads culled nodes,
  scope.ts:4504).
- "33 px lost per release at 2000 px/s" is the worst case; the mean is half. From-rest commits lose one
  frame too (new).
- New finding from the performance review: production layout/react bundles carry dev prose (no
  `dist/dev`).
- New finding from the logic review ✔: the §11.3 fuzz has no hold operations, and the spec's own
  mutation list protects the S1 behaviour.
