# P1 · 1.C Engine dev checks: design note (H-high, phase A, read-only)

Authority: 01_decisions D1, D2, D6, O2, Q-C, D7; p1_plan §1.C; ARCHITECTURE §7.5, §4.2, §4.6, §2.4.
Judges: `tests/browser/cases/fp_corpus.ts` and `tests/browser/cases/ios_beds.ts` (0.E).

## 1. Module and classes: `packages/layout/src/dev/`

| File | Owns |
|---|---|
| `dev/index.ts` | `createLayoutDevChecks(view, subject, io?)`. It composes the two classes below and is the only import scope.ts makes. |
| `dev/uncaptured.ts` | `class UncapturedChangeCheck`: the observer, coverage, ledger subtraction, the baselines, and the measured comparison. |
| `dev/geometry.ts` | `class GeometryChecks`: the §4.2 non-translating ancestor and the §4.6 fixed descendant (Q-C). |
| `dev/box.ts` | `readLayoutBox(el, memo)`: the transform-free box (see "box" below), plus `describe(el)` for messages. |
| `core/src/dev.ts` (+ `index.ts`, `@internal`) | The write ledger: `noteOwnedWrite(target, property)` and `ownedWrites(target)`. |

```ts
interface DevScopeView {                 // closures over scope state; the view itself never writes
  participants(): readonly HTMLElement[] // registered and connected
  isParticipant(el: Element): boolean
  heldElements(): readonly HTMLElement[] // isLiveHold(p.hold): the hold-exclusion seam
  captureOpen(): boolean                 // capture !== null
}
interface DevIO {                        // injected; jsdom tests replace it, no geometry claims
  Observer: typeof MutationObserver
  box(el: HTMLElement, memo: Map<Element, [number, number]>): Box
  computed(el: Element): Pick<CSSStyleDeclaration, 'transform' | 'position'>
}
interface LayoutDevChecks {
  added(el: HTMLElement): void           // queues the Q-C checks for the next read phase
  removed(el: HTMLElement): void         // drops its baseline and its observed parent
  captureRead(list: readonly HTMLElement[]): void
  flushRead(list: readonly HTMLElement[], sizes: readonly (readonly [number, number])[], hadCapture: boolean): void
  dispose(): void
}
```

- **Injection seam.** scope.ts holds a single `const dev = DEV ? createLayoutDevChecks(view, devSubject) : null`.
- **Call sites.** There are six one-line `dev?.…()` calls (§2). scope.ts gains no new function body.
- **Production.** `DEV` is false, so nothing is constructed, observed or read.

## 2. Hook points in `scope.ts` (by function)

| Where | Call | Why it adds no forced reflow and no production read |
|---|---|---|
| `group.add` (new participant) | `dev?.added(el)` | It only queues the element. No read happens at `add`. |
| `group.add`'s remove closure, `documentMismatch` | `dev?.removed(el)` | Map bookkeeping only. |
| `takeCapture`, right after `fillOffsets` + `stats` | `dev?.captureRead(list)` | The capture has just read rects and offsets, and nothing has been written since, so layout is clean. Here the check calls `takeRecords()`: those records predate the capture, so they are **uncovered** (evaluated now, see §3). The queued Q-C checks run here too. |
| `flushBody`, right after `fillOffsets(list, offsets)` + `stats` | `dev?.flushRead(list, offsets, cap !== null)` | It runs in the same clean read phase. It reuses the flush's own `offsets` for w/h and reads only `offsetLeft`/`offsetTop` (dev, uncounted). Records taken here are covered (a capture was open) or belong to a capture-less flush, which §4.4 already reports as `ANI_DEV_LAYOUT_STALE`. Either way they are discarded and every connected participant is re-baselined to this A. A participant's first flush re-runs the ancestor walk. |
| `group.dispose` | `dev?.dispose()` | Disconnects the observer. |
| hold exclusion | none (view predicate) | `heldElements()` reads registry state, so there is no hook in `takeDrive`, `releaseHold`, `finishHold` or `invalidateHold`. |

- **O2.** The dev module never touches `stats`, `readsAt` or `readLayoutOffset`, which counts `layoutOffsets`. It reads the DOM properties directly through `DevIO`, so the §7 counts and `stats` are unchanged by construction.
- **Observer callback.** If `captureOpen()` is true, the batch is covered and dropped. Otherwise it is evaluated. That evaluation is the only dev read outside a read phase: one layout read per uncovered batch that still has non-owned changes after subtraction. It is development-only and never happens in a correct app at rest.
- **Coverage is exact, not a flag.** Records are partitioned by `takeRecords()` at the capture (they predate it) and at the flush (between the two, so covered). This fixes the old heuristic's loss of records from the same task.

**Box.** The baseline box is
`{x: Σ offsetLeft, y: Σ offsetTop along the offsetParent chain (memoised per pass), w: offsetWidth, h: offsetHeight}`.
- It is transform-free and unaffected by scroll.
- A `position: sticky` element in the chain contributes 0, because its offset follows scroll, not layout.
- A sticky participant compares size only.

## 3. `UncapturedChangeCheck` algorithm (one batch)

1. **Exclude holds.** Drop records whose target (the parent element, for a Text target) is flat-contained (`containsFlat`) in a held element.
2. **Subtract Ani-owned writes.**
   - A `style` record is reduced to its changed longhands: first `oldValue` versus the current attribute, parsed on a scratch declaration.
   - The target's ledger entries are subtracted from that set.
   - `class`, `childList` and `characterData` records are never owned.
3. **Owned only.** If nothing remains and an owned longhand is not in `PAINT` (`transform`, `translate`, `scale`, `rotate`, `opacity`, filters, shadows, colours, `border-*-radius`, `clip-path`, `will-change`, `overflow-anchor`, `view-transition-name`), the check silently re-baselines the participants under that observed parent. This covers an Ani follower writing a sibling's `width`. Then stop.
4. **Something remains.**
   - Measure the participants that sit under an observed parent containing a remaining target. Held elements and their subtrees are skipped. So is a participant with no baseline (it has not had its first flush).
   - A participant that was held at the previous check and is not held now gets a fresh baseline, not a warning.
5. **Warn.** For each participant whose |Δx|, |Δy|, |Δw| or |Δh| ≥ 1, warn `ANI_DEV_LAYOUT_UNCAPTURED` once, keyed `devKey(element, code)`. Then re-baseline every measured participant.

**What is observed.** Each participant's `parentNode` (an element or a `ShadowRoot`) with `{childList, characterData, attributes, attributeFilter: ['class', 'style'], attributeOldValue, subtree}`.
- Re-observation happens in the read-phase hooks when a new parent appears.
- `disconnect()` plus re-observe runs when the set of parents shrinks.

## 4. The Ani-owned write ledger (core)

`WeakMap<object, Map<property, seq>>` plus a module counter, with every call body inside `if (!__ANI_DEV__) return`.

**Who notes.** Every call notes *after* its write.
- `style/writer.ts`: `write` and `writeValues`, next to the existing `noteWriter`. Core's only style writer: timelines, groups, followers, React/Vue/Solid/Svelte bindings and presence all go through it.
- layout `dom.ts` `put()`: the single write primitive for poses, restores, radius, crossfade opacity and `overflow-anchor`.
- `view_transition.ts`: the `view-transition-name` writes.
- Writes are keyed by target, not by writer, so an unbind or restore write is still noted. The entry outlives the writer (the brief's "survives unbind").

**Cleared at delivery.**
- The first note while no clear is pending queues a `queueMicrotask(clear)` with cutoff = the current seq.
- The mutation queued the observer's notify microtask before the note queued `clear`, so every observer, in every scope, sees the entry first.
- `clear` drops entries with seq ≤ cutoff. If newer entries remain (written in a later microtask whose notify comes after this clear), it queues itself again.
- Synchronous `takeRecords()` in the read phases reads the ledger before any clear.

**DEV-only stripping.**
- Core: the calls sit behind `__ANI_DEV__`, which core's prod build defines false, so they fold away.
- Layout: it has a single build and reads `DEV` at runtime, so the dev module stays in `dist` but is never constructed. That is the claim the production test asserts (§6). Splitting layout into dev/prod builds is out of scope and reported as a size note.

## 5. Messages, codes, dedup

- **Codes and docs.** `ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM` and `ANI_DEV_LAYOUT_FIXED_DESCENDANT` are added to `AniDevWarningCode` and to `errors.mdx`. The 0.D catalog test enforces both directions.
- **Dedup.** One warning per (code, participant): `devKey(element, code)`, matching §7.5. A second moved participant warns again.
- **UNCAPTURED message.**
  `A layout participant (<li#id.class>) moved {Δx, Δy} / resized {Δw×Δh} px with no capture: the DOM around it changed outside a capture, so it jumped instead of animating. React: call useLayoutTrigger() in the component that owns the state (or render a LayoutGroup inside it, or wrap the change in useLayoutGroup().update(fn)). Vanilla: call group.capture() before the change, or use group.update(fn).`
  This is D6: `useLayoutTrigger()` is named first.
- **ANCESTOR_TRANSFORM message.**
  `A non-participant ancestor (<div.x>) of <li…> has a non-translating transform (<value>); layout assumes ancestors only translate (§4.2), so this participant animates at the wrong scale. Make that element a participant, or remove the transform.`
  It applies to computed `transform`, `scale` or `rotate` other than a pure translation.
- **FIXED_DESCENDANT message.**
  `<li…> contains a position: fixed descendant (<div…>); while the participant is posed it re-contains it (§4.6). Render it through a portal outside the participant.`
- **Walks.** Both are memoised per element per pass, and run in the read phase where computed transforms are already resolvable.

**Two doc tweaks I propose (ARCHITECTURE §7.5 wording, for the director):**
- (a) The Q-C checks run "at `add`, evaluated in the next capture or flush read phase". Reading a percentage `transform` at `add` would force a layout.
- (b) The box is "offsetLeft/offsetTop summed along the offsetParent chain", not the bare offsets, so a move of a non-participant positioned container is caught.

## 6. Deletions in the React adapter (hard migration) and the test plan

**Deletions** (`packages/react/src/layout/context.ts`). The engine check (§3) replaces everything except where noted:
- `OWNED_STYLE`, `authoredStyle`, `canonicalStyle`, `scratchStyle` and `movesLayout`: replaced by ledger subtraction plus measurement.
- `TRIGGER_WARNING`: replaced by the engine message in §5.
- `observer`, `observed`, `watch()` and its call in `add`, plus `warned`: replaced by the engine observer and per-participant dedup.
- `capturedSinceCheck` (in `run`, `touch` and `capture`): replaced by takeRecords partitioning.
- The dev `holds` map, `heldTarget`, and `holds.set` in `take`: replaced by `view.heldElements()`.
- Imports of `devWarn` and `devKey` are dropped if they become unused.

| Acceptance | Evidence (failing-first where it is a behaviour) |
|---|---|
| 1. FP rows green in real browsers | fp_corpus (Chromium + WebKit). **S3 flips** from knownFailure to "no logs". L4, L5, L7 and L8 keep their verdicts. **New rows:** (i) an Ani follower writing a participant-sibling `width`; (ii) an Ani presence animating `filter`/`opacity` in a participant; (iii) a ticking text node in a fixed-size box. **L7 control fix:** padding on a span inside a fixed 40 px `li` moves no box, so under measured truth it is a true negative. The control becomes `padding-top` on the participant itself. |
| 2. True positives warn exactly once | **New rows:** an uncaptured `class` change resizing a participant, and an uncaptured text change growing one, each in vanilla and React. Exactly one line, keyed to that participant. **RL6** (react_layout) moves from "one" to "one per moved participant": its 3-item reorder → 2 or 3 lines, asserted exactly. |
| logic (jsdom, no geometry) | `layout/src/__tests__/dev_checks.test.ts` uses a fake `DevIO` and covers: coverage partition, ledger subtraction, PAINT versus re-baseline, hold exclusion and re-baseline after release, dedup, characterData targets, the ShadowRoot parent, and observer rebuild. The React jsdom trigger tests (layout.test.tsx "trigger-contract" block, `warnings()` counts) are deleted, since jsdom cannot certify geometry. Their rows live in fp_corpus. |
| 3. Production has no observer | `dev_prod.test.ts`: `vi.resetModules()` with `globalThis.__ANI_DEV__ = false` before importing core and layout from `src`, and a `MutationObserver` spy. A scope runs add, capture, mutation, flush and a held gesture. Asserted: zero observers with `characterData`, zero warnings, factory never called. Failing first, it fails while scope.ts constructs the check without the `DEV` gate. |
| 4. `stats` unchanged | The existing §7 count tests (`capture.test.ts`, `flush_view.test.ts`, `measure.test.ts`, browser count rows) stay green, plus one row asserting `stats` equal with and without an uncovered batch. |
| 5. P0 known failures removed | ios_beds: Mail's S3 entry is deleted and the Mail bed passes (its S2 entry stays with 1.B). fp_corpus S3 passes. |

## 7. Risks

| Risk | Handling |
|---|---|
| **Delivery timing versus flush and capture** | Partition by synchronous `takeRecords()` in both read phases. A callback during an open capture drops its batch, since the capture covers it. The ledger clear is ordered after the notify microtask. Residual: a batch mixing a user change with an owned *layout-affecting* write is attributed to the user. That is rare and documented. |
| **Text nodes and characterData** | `characterData: true`. A Text target resolves through `parentNode`. A ticking clock in a fixed box costs one dev measurement per tick and never warns. |
| **Shadow roots** | A participant whose parent is a `ShadowRoot` observes the root itself. Observers do not cross shadow boundaries, so each participant's own parent is observed. Hold containment uses `containsFlat`. A slot reassignment (`slot` attribute) is not observed: a documented false negative. |
| **Cross-document participants** | Scopes are document-affine (§4.6, `assertDocument`). Adoption runs `documentMismatch`, then `dev?.removed`. Baselines live in a `WeakMap` per element. |
| **Unobserved region** | A change outside the participants' parents (e.g. above the group's container) is not seen: a false negative, as §7.5 scopes it. |
| **Sticky, fixed, zoom** | Sticky offsets are excluded from the sum. A fixed offsetParent (null) ends the chain. `zoom` is already `'unsupported'` per §4.2. |
| **jsdom test drift** | Layout jsdom tests that stub `offsetWidth`/`offsetLeft` could now see a measured move and warn. Phase B runs the layout and react suites in the worktree and fixes the expectations with an explicit capture, never by muting. |
| **Scope conflict** | p1_plan §1.C says "`useLayoutTrigger()` lands", while the brief puts the hook in 4.B. I follow the brief (message names it, docs already do) unless the director rules otherwise. |

## 8. Director rulings (2026-11-14), binding for phase B

1. **(a) approved.** In ARCH §7.5, Q-C checks are recorded at `add` and evaluated in the next capture or flush read phase, with no forced layout.
2. **(b) approved.** The box position is `offsetLeft`/`offsetTop` summed along the offsetParent chain, and sticky elements contribute nothing. §7.5 states this.
3. **`useLayoutTrigger()` lands in 1.C.**
   - The hook lives in `@freestylejs/ani-react/layout`. It touches the scope in render and commits in a layout effect, and it registers no participant.
   - It gets a test.
   - The existing react API.md and README entries are checked against the implementation.
   - The gap-register row moves from 4.B to 1.C.
4. **Layout dist dev/prod split → 3.C (O4).** The 1.C production test asserts the dev module is never constructed when `__ANI_DEV__` is false.
5. **Expectation changes approved.**
   - The L7 control moves to `padding-top` on the participant.
   - RL6 becomes per-participant.
   - The jsdom trigger-contract tests are deleted, and their cases move to fp_corpus.
6. **Stated limits, to be written into §7.5:**
   - a mixed batch (a user change plus an Ani write that affects layout) is blamed on the user;
   - `slot` attribute changes are not observed;
   - changes outside the participants' parents are not observed.
