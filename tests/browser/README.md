# Real-browser tests

Runs the core (`core`, `motion`), the bindings (`motion_bindings`, `react`, `vue`, `solid`) and the layout engine
(`layout*`, `react_layout*`, `acceptance*`, `showcase`, `regressions`,
`ios_quality`, `ios_beds`, `ios_touch_beds`, `ios_native`, `fp_corpus`, `waapi`, `layout_audit`, `motion_fuzz`, `gesture`, `scroll_binding`, `qualification`) in a real headless browser and checks
what the DOM actually shows. The binding cases use the real default clock; the
layout geometry rows of `packages/layout/ARCHITECTURE.md` §11.2 run on a manual
clock against an independent oracle. jsdom and happy-dom fake rAF, style
serialization and layout; these tests do not.

## Evidence tiers

- **Deterministic (blocking).** Every case in the default `development` build,
  in Chromium and WebKit on every change. Firefox runs nightly: it gates the
  layout scroll-anchoring fallback rows (ARCHITECTURE §11.4 S2, `layout_meas`
  L-MEAS-14) and is advisory for every other case. Without an installed Firefox
  a local run records BLOCK, never a pass.
- **Tier 0 (deterministic, blocking).** `--build production --case 'tier0:*'`,
  Chromium and WebKit on every change: counts and bytes in the production build,
  never time. A commit at N = 30, 300 and 2,000 reads exactly the required-work
  floor of ARCHITECTURE §4.1/§4.3 (`auditFloor` of `bench/layout/gates.ts`), as
  counted at the DOM API and by `group.stats` alike; every steady frame reads
  nothing and writes only declarations whose value changes; a React layout
  commit runs at most two layouts and two style recalculations; a 300-mover
  commit and frame stay within their allocation ratchet budgets (the last two
  Chromium only). The cases are `productionOnly`: a development run skips them,
  since its §7.5 checks read outside the counts. The jsdom dt-invariance rows
  (`packages/layout/src/__tests__/time_origin.test.ts`) belong to this tier too
  and run in the default vitest suite. Each gate is proven by a mutant
  (`.trace/ani_production_grade/p3a_mutants.log`).
- **Proxy (advisory).** `--build production --case 'qualification:*'` samples
  real `requestAnimationFrame` cadence and event-to-DOM timing. It bundles
  `packages/*/src` with `NODE_ENV=production` and `__ANI_DEV__=false`; it does
  not import the published `dist`, so by itself it is a production-define source
  proxy, not evidence about the shipped bytes. With `ANI_PACKED_CONSUMER` set
  (`bundle.ts`) the same cases run against packed tarballs installed in a temporary
  consumer, and the provenance line says so: `pnpm qualification:proxies` does this
  for Chromium and WebKit at the browser's own rAF and at a simulated 120 Hz
  (`--frame-rate 120`), and `pnpm test:artifacts-browser` runs it for the CI
  artifact job. It is wall-clock evidence and never certifies device presentation
  (NATIVE_QUALITY.md).

## Requirements

- Node 24 (the runner is TypeScript executed with native type stripping, so
  only erasable syntax: no enums, namespaces or parameter properties).
- Playwright browsers: `pnpm exec playwright install chromium webkit` (add
  `firefox` for the nightly rows).

No build is needed: the packages are bundled from their sources. No HTTP server
and no ports: Playwright request interception serves everything from memory
under `http://ani.test/`.

## Run

```sh
pnpm test:browser                      # every case
pnpm test:browser --case 'react:*'     # one module
pnpm test:browser --case core:C1 --case vue:Hydrate
pnpm test:browser --list               # print the case ids
pnpm test:browser --headed             # show the browser window
pnpm test:browser --browser webkit     # chromium (default) | webkit | firefox
pnpm test:browser --build production   # production defines (proxy tier)
pnpm test:browser --build production --frame-rate 120   # simulated refresh (24 to 480 Hz), labelled in the output
pnpm qualification:proxies             # the packed-artifact proxy report: Chromium and WebKit, native and simulated 120 Hz
pnpm test:browser --coverage           # layout engine coverage; a full run gates it (Chromium)
# the nightly Firefox gate (§11.4 S2); every other Firefox case is advisory
pnpm test:browser --browser firefox --case 'layout_meas:L_MEAS_14' --case 'layout_meas:L_MEAS_14_CLASSIC'
```

`--case <glob>` is repeatable; `*` and `?` are the wildcards, and a glob
without a colon matches the case name in every module (`--case C1`).
A filter that matches no cases prints `no case matches <the filters>` to stderr and exits `1` (also with `--list`).

One line per case, then a summary. The exit code is `1` when any case fails.

```
PASS motion:M1 (412 ms)
FAIL core:C5 (631 ms)
    a style was written: expected 0, received 7
KNOWN solid:SB2 (390 ms)
    known failure: <reason>
    <the message the case failed with>
```

`KNOWN` is a case listed in its module's `knownFailures`: it still runs, is
reported, and does not fail the exit code. A known failure that starts passing
prints `PASS` with a note to remove the entry.

## How a case runs

**Node side** (`run.ts`, `bundle.ts`, `ssr.ts`):

1. Bundles `cases/<module>.ts` once with esbuild (`bundle: true`, ESM,
   `conditions: ['browser']`). The default `development` build defines a
   development `process.env.NODE_ENV`; `--build production` defines
   `NODE_ENV=production` and `__ANI_DEV__=false`. Either way the
   `@freestylejs/ani-*` packages are aliased to `packages/*/src`. The
   `react_layout_r18`, `acceptance_r18`, `acceptance_rc` and `acceptance_r18c`
   variants rebuild the same cases against React 18.3 and/or the React
   Compiler.
2. Opens the module in a probe page to learn the exported cases, `pageOptions`
   and `knownFailures`.
3. For every case opens a **fresh context and page**, serves the page and the
   bundle with `page.route`, calls the case and waits at most 10 s (a module may raise it per case by exporting
   `caseTimeouts`, as `qualification` does).
4. Collects every `console.error`, `console.warn` and `pageerror` of the page.
   **Any of them fails the case**, whatever the case itself returned (this is
   what catches hydration warnings and ANI development warnings).
5. Takes the measurements only Node can take through CDP and hands them to the
   page (`window.aniHeapUsed()`, `window.aniLayoutCount()`).
6. Closes the context. In WebKit on macOS it first waits until 1.5 s after the
   page's last real wheel (`aniWheel`): a real wheel shows the overflow area's
   native overlay scrollbar, and if the page closes before AppKit's hide timer
   fires (measured between 600 and 700 ms), the timer dereferences the destroyed
   scrolling-tree node and kills the whole browser (SIGSEGV in
   `ScrollingTreeScrollingNode::scrollbarVisibilityDidChange`, a WebKit defect),
   failing every later case with "browser has been closed". Only real wheels arm
   the timer; other cases close at once (`overlay_scrollers.ts`).

**Page side** (`cases/*.ts`): each exported function is one case. It runs in the
page, uses the real clock, and throws to fail. A string it returns is printed
under the `PASS` line (C1 and C2 report their numbers this way).

`cases/assert.ts` is the in-page helper: `expectEqual`, `expectClose`,
`waitFor(predicate, timeoutMs)`, `nextFrame()`, `frames(n)`, `styleLog(elements)`
(a `MutationObserver` on `style` that records, per mutation, the element and a
frame counter bumped by a rAF loop) and `host.heapUsed()` / `host.layoutCount()`.
Chromium also exposes the memory probe (`memory_probe.ts`): `host.domCounters()`,
`host.retained(match)` (detached elements still alive whose snapshot name contains
`match`, with their shortest retaining paths), `host.allocationStart()` /
`host.allocationStop()` (sampled bytes, objects collected by GC included) and
`host.gcTraceStart()` / `host.gcTraceStop()` (scavenges and major GCs). Every read
collects twice first. Detached elements come from a heap snapshot, never from
`DOM.getDetachedDomNodes`, which keeps every node it reports alive.

What every framework does alike is written once, in `cases/motion_bindings.ts`: a small component of each framework
(no JSX and no framework compilers: `createElement`, `h`, and Svelte's runtime with the actions applied by hand),
driven by the same steps. A framework's own module holds what only it does.

## Add a case

1. Export an async function from the module's `cases/<module>.ts`; its export
   name is the case id (`core:C7`). Throw to fail. Use the real clock, wait on
   frames or `waitFor`, never on a fixed sleep.
2. For a behavior every framework must have, add a case to
   `cases/motion_bindings.ts` for each of its four frameworks, all through one function: a case has 10 s of its own.
3. Needs a page setup before load? Add `pageOptions = { C7: { ... } }`:
   `reducedMotion: 'reduce' | 'no-preference'` (`page.emulateMedia` before the
   page loads) or `ssr: true` (react and vue: the component of `*_box.ts` is
   rendered to a string in Node and put in `#root`).
4. A new module goes into `MODULES` in `run.ts`.
5. If the case fails because a binding or the core is wrong, do not weaken it:
   add `knownFailures = { C7: '<precise reason>' }` to the module.

## What each case guards

The binding and core cases (the layout rows are listed in ARCHITECTURE §11.2):

| Case | Guards |
| :--- | :--- |
| M1 `motion` | A sequence that is interrupted, in both engines: what the element shows is the value at every look, and its speed goes on. |
| M2 `motion` | Two timelines on one element: one is held, sought and played again while the other goes on. |
| M3 `motion` | Loops, one that waits its turn, and a staggered list, held at any time: the picture is the value. |
| M4 `motion` | The page is busy for 300 ms: the browser's animation goes on, and the value knows where it is. |
| M5 `motion` | A value scrubbed by a number of the page, then let go. |
| M6 `motion` | Rows one after another: each draws what the first that waits was worked out to, after its own wait. |
| M7 `motion` | A value that names no engine: the browser has it, and the clock from where it is once it is told every frame, set, slowed or moves a width too; a page's own transition and a pointer are left to the clock, and a crowd is given to the browser 30 elements a frame |
| MB1_REACT, MB1_VUE, MB1_SOLID, MB1_SVELTE `motion_bindings` | The framework opens a card with each engine, is stopped on the way, and closes it; it stops drawing as it unmounts. |
| MB2 `motion_bindings` | Rows that come later take the way of the others, in either engine. |
| MB3 `motion_bindings` | A box glides to where layout puts it, and a note enters and leaves. |
| `Hydrate` (react, vue) | A card rendered to a string in Node and hydrated in the page logs nothing, keeps the server's element and its style, and moves from there. |
| `react:OwnerAbortedRender` | An owner made in a render that React discards reaches no committed tree. |
| SB1 to SB9 `solid` | The Solid package on a page of its own: a card, a list, layout on both engines, what a group is told and is not, late data, presence and gestures (`solid_pages.tsx`). |
| C1 `core` | Memory gate: one value on an endless loop, 10,000 fresh `div`s bound, unbound and removed in batches of 100 (one batch per frame). Three `usedSize` measurements (CDP, two forced GCs each): **h0** on the fresh page before anything else, **h1** after 2,000 warm-up cycles, **h2** after the 10,000 measured cycles. Asserts `h2` within 5% of `h1` (the gate: no growth per bind / unbind cycle) and `h2 - h0` at most 512 KiB (an absolute bound on the one-time cost so it cannot grow unnoticed; a percentage of a ~1 MB page is not meaningful). h0, h1, h2, the percentage h2 vs h1 and the bytes h2 - h0 are reported. The warm-up exists because a fresh page's heap grows once during its first ~2,000 cycles (JIT feedback, first-use caches) and is flat afterwards; measured from before the warm-up, that one-time growth would hide or mimic a leak, while a real leak keeps growing past h1 (leaking the unbind closures fails the 5% assertion at about +150%). C1 is not a known failure: both assertions must hold. |
| `tier0:ALLOC_300` | Allocation at the mover cap, production: 300 movers on a manual clock (so bytes do not depend on load), JIT-warm. The sampled bytes of the commit and per moving frame stay within ratchet budgets (3.F's measurement plus 10 %, the gate's resolution); the top allocating sites are reported. |
| `layout_alloc:ALLOC_RAF` | The same scene on the real frame clock for 2 s: frames, scavenges per second and per frame, ms per scavenge. Advisory timing (G4). |
| `layout_soak:ENGINE` | Retention (ARCHITECTURE §9.5): one group churned 3,000 times (10 mounts, 10 unmounts, 1 move per cycle), then a departure at rest, the last departure and a mid-run `dispose()` whose elements the app then removes. Zero detached participant elements at every point (by id, heap snapshot, with the holders named on failure), DOM node and listener counts unchanged across the churn, heap at most 5% past its earlier peak (a leak grows every segment; collection timing moves single readings both ways). At the end points (the last departure, and the `dispose()`) DOM nodes and the page's listeners return exactly, and the heap within 512 KiB, to warmed baselines (§9.5). |
| `layout_soak:KEY_RESTORE` | Retention after an idle `layoutKey` change (ARCHITECTURE §9.5): a departure with the scope live, the last departure, and `dispose()` of a group the app still references, each after the key change and, as the control, with the key unchanged. Zero detached participant elements at each point (by id, heap snapshot, holders named on failure). The unit tier `tests/release/retention_key.test.ts` runs the same operations with forced collection against the production build. |
| `layout_soak:REACT` | The same through the React adapter under StrictMode: 900 commits (5 unmounts, 5 mounts, one item moved to the end), then the last item leaving and the root unmounting, with the same end-point rule (DOM nodes and listeners exact, heap within 512 KiB of warmed baselines). |
| C2 `core` | Commit-phase layout: a list of 1,000 elements animates `width`, with an `onUpdate` listener that reads `offsetWidth` through `clock.read`. CDP `LayoutCount` grows by at most 60 + 5 over 60 frames: reads in the read phase never force a layout after the writes. |
| C3 `core` | Rounded writes (core ARCHITECTURE C-7.1): over the long tail of a spring and of an ease, the `style` mutations equal the frames whose value moved by a 0.001 px grid step, some frames write nothing, and it rests at `translateX(300px)`. |
| C4 `core` | One task is one movement: three goals said between two frames tell the listeners once each and once on the frame after, end `0:interrupted`, `1:interrupted`, `2:ended` in order, and the last is where it goes. |
| C5 `core` | `ani.browser` draws a passage alone: not one style is written while it runs, and at its end the goal is written and nothing runs on the element. |
| C6 `core` | With `prefers-reduced-motion: reduce` emulated before load, a value is where it goes at once, in either engine. |

## Bed smoke gate

`cases/ios_beds.ts` renders every `IOS_EXAMPLES` id of the iOS lab
(`packages/web/src/components/ios/lab.tsx`) the way the lab's isolated stage
does: under `StrictMode` (as `next dev` renders), inside `.ios-lab-isolated >
.ios-lab-scene`, with `packages/web/src/app/ios/style.css` injected as text
(`bundle.ts` loads `.css` with esbuild's `text` loader) next to each bed's own
embedded CSS. No bed uses Tailwind; remote images are replaced by SVG data URIs
through the beds' image props, and any remote request fails the row. Per
example it asserts a non-empty render (the bed's root and at least 3
descendants drawn after clipping, opacity above 0), one scripted input (click,
key or real mouse) whose state and geometry run on a manual clock (a frame
strictly between start and end, then settled), and exactly the expected
console output: none, or the bed's named `knownFailure` entries (finding,
owning task, exact warning, count). A known failure is asserted, never
skipped, so the row fails when the fix lands. `Table` fails when an id has no
probe. `cases/fp_corpus.ts` judges the engine's uncaptured-change check
(`packages/layout/ARCHITECTURE.md` §7.5): one row per former false positive
(L4, L5, L7, L8, S3) and per benign Ani write (a follower's sibling width, a
presence's filter and opacity, a ticking text, the Messages menu's highlight
sweep), each with a positive control that must warn, and true-positive rows (a class change and a text change, in
vanilla and React) that warn exactly once per moved participant.

The Messages context menu (R3, `IosMessagesMenu`) has four more rows in `cases/ios_beds.ts`, beyond its smoke probe (`Messages`, a real mouse: hold 600 ms, drag onto Copy, release):

| Case | Input | What it proves |
| :--- | :--- | :--- |
| `MessagesTouch` (Chromium) | REAL CDP touch: hold a bubble | the press shrinks the bubble (drawn scale in (0.94, 0.99) at about 250 ms, `data-pressing` set, menu still closed); the menu opens at the library's 500 ms; the lifted copy is the REST width plus 12 px (no press scale leaks into the measure); slide Love to Copy by `elementFromPoint`, lift chooses Copy; a second run lifts OUTSIDE every item (menu stays, nothing highlighted); a CDP touch on the backdrop keeps the menu on touch-down and dismisses on the lift; the touch press is never prevented. Skipped on WebKit as `CDP: Chromium only`. |
| `MessagesTap` (every engine) | REAL touch tap (`touchscreen.tap`, `hasTouch`) | a tap on a bubble shows the press and the release (`data-pressing` toggles press, release; scale back to 1) and opens nothing; a keyboard-opened menu is dismissed by a real tap on the backdrop. The WebKit real-input evidence. |
| `MessagesSynthetic` (every engine) | SYNTHETIC `PointerEvent`s (`pointerType: 'touch'`, pointer 41, capture stubbed on the list as in GN1) | the hold, the press scale, slide (the engine's own `elementFromPoint`), lift-to-choose, `selectstart` cancelled only during the press, and the list's `user-select` lease written at attach and restored at unmount, inside WebKit as well. NOT real input. |
| `qualification` bed 8 (`BED_MESSAGES_MENU`) | real mouse hold 600 ms (the library's default is 500 ms; 600 keeps the press off the threshold under load) | metrics only. |

WebKit cannot hold or multi-touch (Playwright's `touchscreen.tap` is its only touch input), hence the `CDP: Chromium only` skip of `MessagesTouch` and `MessagesMultiTouch`.

Two overlapping fingers (CP4-D06; the bed's policy: the first finger owns the press, LongPress follows its first pointer and ignores a second): **`MessagesMultiTouch`** (Chromium, CDP multi-touch) lands a second finger on another bubble 200 ms into the hold (the first finger's menu still opens at 500 ms, the second bubble is never pressed), slides Love to Copy and lifts the first finger with the second still down (Copy chosen); a second run lands the second finger on the backdrop while the first slides on the open menu (no dismissal, highlight kept, no second sheet, the lift still chooses). Both runs end clean: no `data-pressing`, every press scale 1, the list's `user-select` lease intact. **`MessagesMultiSynthetic`** (every engine, labelled SYNTHETIC: pointers 41 primary and 43 not primary, capture stubbed on the list and backdrop) is the WebKit supplement of the same sequence.

`MessagesSynthetic` also covers, on both engines, a `pointercancel` after the hold (the menu stays, the highlight clears, Escape dismisses; the library's `ANI_DEV_GESTURE_BROWSER_CANCEL` diagnostic is the one expected log) and a lift outside every item followed by a synthetic backdrop tap (touch-down keeps the menu, the lift dismisses). Last run (`--case "ios_beds:Messages*"`): Chromium 6 passed; WebKit 4 passed, 2 skipped (`CDP: Chromium only`: `MessagesTouch`, `MessagesMultiTouch`). `qualification:BED_MESSAGES_MENU` (Chromium) and `fp_corpus:MessagesHighlightIsPaintOnly` (both engines) pass.

## Files

| File | Purpose |
| :--- | :--- |
| `run.ts` | CLI, pages, CDP, reporting |
| `overlay_scrollers.ts` | WebKit teardown rule: no page closes inside a real wheel's overlay-scrollbar hide window |
| `bundle.ts` | esbuild configuration (browser and Node) |
| `ssr.ts`, `ssr/*.ts` | Server-side rendering of the card in Node (`Hydrate`) |
| `cases/assert.ts` | In-page helpers |
| `cases/core.ts` | C1 to C6 |
| `cases/motion.ts` | M1 to M7: the engines against real pictures |
| `cases/motion_bindings.ts` | MB1 to MB3: every binding, every engine |
| `cases/{react,vue,solid}.ts` | What only that framework does |
| `cases/{react,vue}_box.ts`, `cases/hydration.ts` | The component that is also rendered on the server, and its case |
| `cases/spring_curve.ts` | A spring's shape as an `ease`, for scenes that need a curve that overshoots |
| `memory_probe.ts` | Chromium memory over CDP for `host`: DOM counters, snapshot retention, sampled allocation, GC trace |
| `cases/tier0.ts` | Tier-0 production work gates (N30, N300, N2000, REACT_COMMIT, ALLOC_300) |
| `cases/layout_alloc.ts` | GC at the mover cap on the real clock (ALLOC_RAF) |
| `cases/layout_soak.ts` | Retention soaks (ENGINE, KEY_RESTORE, REACT) |
| `cases/layout*.ts`, `cases/react_layout*.ts` | Layout engine and React layout rows of ARCHITECTURE §11.2 (`layout_kit.ts` and `layout_frames.ts` are their shared harness and oracle helpers; `layout_contracts.ts` holds contract cases re-exported by `layout_ops`) |
| `cases/acceptance*.ts`, `cases/showcase.ts`, `cases/regressions.ts` | Acceptance scenes (E1–E5, Gallery), the showcase examples and regression rows |
| `cases/ios_quality.ts`, `cases/qualification.ts` | iOS-grade interaction rows and the production proxies (eight beds over nine cases; `caseTimeouts`) |
| `cases/gesture.ts` | `@freestylejs/ani-gesture` browser rows of ARCHITECTURE.md §9: trace replays through a `Pan` (G0 to G8, GT1 to GT7), capture and the click after a drag (GC1 to GC3), `touch-action` and native-UI read-back (GL1, GL2), the opt-in press promotion's `will-change` from `onPress` to the terminal, restored byte-identically, also for a list value the engine re-serializes (GP1, G-5.9; added after the last run, not run yet), mouse default prevention (GM1), a real touch tap (GW1, `hasTouch`, every engine), a real touch tap on a Pinch, a Rotation and a Tap (GW2, every engine: one finger fails both two-pointer recognizers with `'pointers'`; the lease's `touch-action: none` read back and restored), SYNTHETIC two pointers driving a simultaneous Pinch and Rotation to scale ×3 and rotation 3π/4 exactly (GN2, every engine: the WebKit evidence for G2, since Playwright's WebKit cannot multi-touch), CDP touch: re-anchoring, native-pan cancel, touch drag, LongPress guard, Pinch with a simultaneous Pan, Rotation across ±π (GX1 to GX6, Chromium). The LongPress native-UI contract of G-5.8 on text, a link and an image (G-5.8: `contextmenu` and `selectstart` cancelled during the hold and not after, `native: 'keep'` and an author's `user-select` left alone, restoration at detach, also in the middle of a hold): **GX7** with a real CDP touch hold (Chromium; skipped on WebKit as `CDP: Chromium only`, because Playwright's WebKit can tap but not hold: `touchscreen.tap` only) and **GN1** with SYNTHETIC `PointerEvent`s on every engine (pointer capture stubbed, since the engine has no such pointer). GN1 is the WebKit evidence and proves the library's side in the engine, not the engine's own touch-hold behaviour. In both, the engine fired no `contextmenu` or `selectstart` of its own for the CDP hold; the probes are synthetic events dispatched at the element. Last run: Chromium 33 passed; WebKit 19 passed, 14 skipped (`CDP: Chromium only`: GT1 to GT7, GX1 to GX7) |
| `cases/scroll_binding.ts` | The native scroller binding of `packages/gesture/ARCHITECTURE.md` §7.5 (D-G33, D-G35) on its one Maps-like fixture (`packages/web/src/components/ios/scroll_binding`: a sheet with a Pan without an axis over a real `overflow: auto` list whose `touch-action: none` is the binding's own CSS). **A** (a): with `touch-action: auto` (the control) exactly one `pointercancel` arrives while the finger is still moving, before it lifts (its latency after the press is reported, advisory, not a bound); with the binding 0 cancels and a change for every move after the begin (CDP touch; skipped on WebKit with its capability label: Playwright's WebKit has `touchscreen.tap` only, so no native pan). **B** (b): 60 script-written momentum frames, `scrollTop` within `SCROLL_ECHO_PX` of the clamped model. **B_PRIME_DPR1/2/3** (b′, Chromium device-metrics emulation via the `deviceScaleFactor` page option) and **B_PRIME_HOST** (`hostScreen`: no viewport emulation, the host's DPR; headless WebKit on a Retina Mac reports 2): 120 frames of scripted momentum at the fractions .13/.37/.5/.77 cause no `set` or `stop`, one external 2 px change exactly one reaction; **B_PRIME_ECHO0_*** run the same with `SCROLL_ECHO_PX` = 0 and pass only if it self-cancels (the mutation). **C** (c): a real wheel and a real PageDown (`aniWheel`, `aniKey`) scroll natively with 0 binding writes, and the next touch continues from the native position. **D** (d): sheet + list + overscroll = finger travel within 0.5 px at every event (the handoff record and the DOM), up across the handoff and back. **E** (e): a slow down-drag from the list (scrolled 41 px) into the sheet, every output step ≤ the finger's step + 1 px. **F** (f): a real wheel during deceleration stops it. **G** (g): 0 DOM mutations and 0 writes over idle frames (after attach, a real touch tap, momentum); detach restores the lease, the transforms and the listeners. Drags are CDP touch in Chromium and SYNTHETIC `PointerEvent`s in WebKit (labelled per result). Skips use the module's `engineSkips` labels. Last run: Chromium 15 passed; WebKit 8 passed, 7 skipped (A: no touch drag; the six DPR rows: emulation is Chromium's) |
| `qualification_report.ts`, `qualification_report_lib.ts`, `qualification_report.test.ts` | `pnpm qualification:proxies`: pack, install, run, parse and validate the proxy report (`pnpm test:browser-harness` runs its test) |
| `cases/ios_touch_beds.ts` | The G4 beds under touch (P6 R2, R4), mounted as the lab renders them (StrictMode, lab CSS, manual clock); every row fails on a console warning. Photos: **PhotosPinch** (two fingers spread while their focal moves: the photo point under the focal stays within 1 px), **PhotosSettle** (over ×4 settles to `MAX_ZOOM`, under ×1 to fit), **PhotosDoubleTap** (real taps on every engine: ×2.5 at the model's pose within 1 px and back; the chrome toggles on a single tap only), **PhotosDismiss** (the slop never steps the photo, 1:1 after it, a finger joining and lifting moves nothing, the flick dismisses), **PhotosDismissPinch** (a pinch during the dismiss scales the photo about its focal; pinched larger, the flick returns it), **PhotosZoomPan** (UIScrollView's band past the bound and the bounce, a coast, a finger landing stops it), **PhotosCloseZoomed**. The dismiss rows allow 2 × `HOLD_OFFSET_QUANTUM`, the layout drive's held re-layout bound. Maps: **MapsListAtLarge** (R4: the list scrolls, 0 `pointercancel`, the page and the sheet still), **MapsHandoffDown** (list to 0, then the sheet; each step ≤ the finger's + 1 px; lands on a detent), **MapsFlickUp** (medium to large, then the list takes the rest and coasts), **MapsSearchField** (a drag on the search field never moves the sheet), **MapsDragAgain** (the lab's sheet, with no landing observer, dragged by its grabber four times: each drag follows the finger within 1 px and lands; a touch on a landing in flight catches it where it is drawn). Maps with overlapping fingers (D-G8): **MapsJoinSheet** (a second finger joins the sheet drag 90 px right and 60 px up, both move, it lifts, the first goes on: each step within 1 px of the finger's, nothing lands while a finger is down, one landing at the last lift) and **MapsJoinList** (the same over the list at large: the list follows within 1 px, the sheet never moves nor lands). App Store 04 (P7 N3, the article's sheet-list binding): **StorePull**, **StoreFlickDismiss**, **StoreCatchReturn**, **StoreCatchOpening**, **StoreCatchClosing**, **StoreCatchClosingBack**, **StoreSlowPhoto** (a photo that cannot paint yet holds the opening back, and the article opens once it can) and **StoreScrollThenPull** (CDP only: a trusted scroll-then-pull with 0 `pointercancel`; WebKit skips it as `NO_NATIVE_PAN`). Mail (P7 N4): **MailSwipeFollow**, **MailSwipeFromActions**, **MailSwipeFullTrash**, **MailOneOpen**. Notifications (P7 N2): **NotificationsSwipe**, **NotificationsFlick**, **NotificationsScroll**, and **NotificationsLiftDecides** (FJ-P7-001: SYNTHETIC `PointerEvent`s in every engine, since a CDP `touchEnd` carries no position; the lift alone crosses the clear threshold, or comes back inside it, 200 ms after the last move: the card is drawn at the lift and the lift decides). N5 controls: **BrightnessTouchDrag**, **ExposureTouchDrag**, **FolderTouchTap**, **PointerTouchHides**. Chromium drives CDP touch with one or two fingers; WebKit drives SYNTHETIC `PointerEvent`s (labelled per result), with real taps where a row needs only taps. Last run: Chromium 33 passed; WebKit 32 passed, 1 skipped (`StoreScrollThenPull`) |
| `cases/ios_native.ts` | The iOS kit on `ani.browser` and a real clock: **FolderNative** (from the next frame on the open is Web Animations on the document timeline, composited declarations apart from `borderRadius`, the labels fade natively, the clock has no subscriber mid-run, the run keeps time through a 150 ms main-thread block, it lands at scale 1 with no animation left), **FolderNativeReversal** (a close 8 frames into the open starts where the open is drawn), **StoreNative** (the article's transform apart from its clip; it lands with no clip), **StackNative** (the expand's animations never mix composited and main-thread declarations), **ManualClockInline** (a manual clock makes no animation) |
| `cases/touch_drivers.ts` | The touch drivers shared by `scroll_binding` and `ios_touch_beds`: `cdpTouch` (Chromium, `aniTouch`) and `syntheticTouch` (every engine), one-finger `drag` and multi-finger `gesture` steps |
| `cases/ios_beds.ts`, `cases/fp_corpus.ts` | The bed smoke gate and the uncaptured-change corpus |
| `cases/layout_audit.ts` | What an audit by hand found wrong, each against what the browser draws: **LA1** (a retimed view transition), **LA2**, **LA9** and **LA10** (an exit lifted out of the flow: in 23 kinds of parent, with 11 styles of its own, while it still comes in), **LA3** (animations of a `::before`), **LA4** (children of a growing parent), **LA5** to **LA7** (handoffs: after a scroll no browser ends, from no size, as the first change of a group), **LA8** (the click after a drag that ends outside), **LA11** (every landing ends, over 250 generated layouts), **LA12** (a closing box whose goal changes by less than a pixel), **LA13** (the transitions of an exit that is lifted out go on), **LA14** and **LA16** (so do the CSS animations and transitions of those that stay), **LA15** (an exit under `transition: all`, lifted out and turned back), **LA17** (one turned back has its own margins and insets), **LA18** (an exit touches nothing but what leaves), **LA19** (what leaves a parent that its children place stays where it was, and what is scrolled to its end stays there) |
| `cases/motion_fuzz.ts` | Random motions drawn by the browser and by the frame engine at the same times, and what the library says a browser takes of a number (**MF1** to **MF3**) |
| `cases/waapi.ts` | The WAAPI engine rows (W1–W3) |
| `coverage.ts` | V8 coverage of the layout DOM engine and its floors (`--coverage`) |
| `bundle.test.ts` | Unit tests of the bundler configuration (`pnpm test:browser-harness`) |
| `waapi_trace.ts`, `waapi_trace_page.ts` | The Chromium compositor trace (`pnpm test:waapi-trace`) |
| `engine_gain.ts`, `engine_gain_page.ts` | What it gains that the browser draws what it can where no engine is named (`pnpm bench:engine`; core ARCHITECTURE §6) |
| `docs_showcase.mjs` | Docs-site showcase screenshot check (`pnpm test:docs-showcase`) |
| `ios_frames.ts` | Frame capture of the iOS lab examples (manual tool) |
| `tsconfig.json`, `svelte_internal.d.ts` | Editor and `tsc -p tests/browser` typechecking only |
