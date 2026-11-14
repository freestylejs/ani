# 5.B re-check: the error-class surface after E1 (read-only)

Target: `../ani-wt/p5` at 0fe83ae (E1 landed as 9b44188 core, c195e77 layout, 098d7b6 vue/solid). Authority: 01_decisions
"E1 errors contract in core" and its "(8) Extension"; API.md "Errors" (class table) and errors.mdx:8. Method: the
documentation-drift sequence, read-only (`rg`/`sed`/`git show`, `node scripts/spec_check.ts`: 279 rules, 279 mapped,
0 finding-only). No test, build or browser run.

The rule under test: a wrong type is a `TypeError`, a value out of range (NaN, a disallowed Infinity, a number outside the
range) a `RangeError`; a numeric string is a wrong type. Codes per API.md:1296-1305.

## 1. Result

| Part | Items checked | Match | Drift | Notes |
|---|---:|---:|---:|---|
| 1. Doc claims to code (class and code of each throw statement; approximate count) | ~118 | ~111 | 7 rows (E1R-01..-03, -05, -06, -07 and the stale `to` claim of -01) | section 3 |
| 2. Code throw sites to E1 and to docs (approximate: core ~98, layout ~71, react 3, vue 1, svelte 2, gesture 2, codemod 1, fault seam 1) | ~179 | ~172 | 7 (E1R-02, -04, -05, -06 and the observations of section 5) | section 4 |
| 3. The three E1 changesets (claims vs diff and source) | 14 claims | 14 | 0 | section 6 |
| 4. Gesture RangeError and its README | 1 | partial | E1R-07 | |

Drift rows: 7 (S0 0, S1 0, S2 1, S3 6) plus 3 observations that are not drift. No claim of the three changesets is wrong.

## 2. Drift list

| ID | Sev | Document:line | Claim | Evidence (code path:line) | Type | Suggested action |
|---|---|---|---|---|---|---|
| E1R-01 | S2 | `packages/web/content/docs/core-api/ani.mdx:41-42` | "`duration` ... Anything else throws a `RangeError` when the node is created." "`to` values must be finite numbers. Non-finite values throw a **`TypeError`** when you call **`play()`**." | `core/src/nodes/segment.ts:52` (`numericError`: a non-number duration is a `TypeError`, a number out of range a `RangeError`); `:71` (`to` that is not an object: `TypeError`), `:81` (a member that is not a number `TypeError`, a non-finite member `RangeError`), all at node creation, code `ANI_INVALID_NODE`. API.md:489 states exactly this | Doc stale: the website mirror was missed by 9b44188 (it edited clock/follow/loop/stagger/timing/reduced-motion mdx but not ani.mdx). Both sentences now contradict API.md and the code (wrong class and wrong moment for the second) | Doc edit, code is authority: copy API.md:489's two sentences |
| E1R-02 | S3 | `packages/core/src/API.md:1302` (`ANI_INVALID_OPTIONS`: "`bind` / `bindAt` target, **index or resolver**") | A bad resolver throws `ANI_INVALID_OPTIONS` | No site validates a resolver: `ani/raf/timeline.ts:408-416`, `ani/raf/group.ts:872-891` and `style/create_sheet.ts:226` only use `resolver?.[key]`; `bind(el, { resolver: 5 })` throws nothing. errors.mdx:96 lists "a `bind` or `bindAt` target or index" (no resolver). The word is not from E1 (it predates it) but E1 re-published the table | Doc stale (or a missing guard) | Doc edit: drop "resolver" from the row (errors.mdx already omits it); adding a guard would be a new feature |
| E1R-03 | S3 | `core/src/API.md:276` and `web/.../core-api/follow.mdx:79` ("`spring` is validated like `dynamicSpring` (`RangeError`)") | A bad follower `spring` is a `RangeError` | `ani/raf/follow.ts:237` `presets.dynamicSpring({ ...spring })` -> `timing/dynamic_spring.ts:55-69` `numericError('ANI_INVALID_NODE', ..., m, k, c)`: a non-number member (also `'1'`) is a `TypeError`, an out-of-range number a `RangeError`, and the code is `ANI_INVALID_NODE`, not stated | Partial (E1 changed the class rule; this line keeps only half) | Doc edit: "a number out of range is a `RangeError`, a value that is not a number a `TypeError` (code `ANI_INVALID_NODE`)" |
| E1R-04 | S3 | API.md:1291, errors.mdx:8 (a wrong type is a `TypeError`) | `physics.spring(5)`, `physics.springConstants(5)` and `settleTime(5, ...)` are wrong types | `core/src/physics/spring.ts:353-357` and `:429-433`: `invalid(msg, options)` / `invalid(msg, s)` call `numericError` with the offending **container** as the only subject; `numericError` (`error/numeric.ts:19`) returns `RangeError` when every subject is a number, so a number passed where an options object or a Spring is required throws `RangeError` (a wrong type). `null`, `undefined`, strings and objects are correctly `TypeError` | Code stale vs E1 (1): the "every subject is a number" heuristic is wrong when the subject is the container | Code change (the doc is authority): throw `createAniError(TypeError, ...)` at those two sites (or pass `typeof` as the subject). Not a doc edit |
| E1R-05 | S3 | API.md:93 ("array/record mismatch"), `web/.../dynamic_timeline.mdx:99` ("or lengths differ"), group.mdx:62 | (silent on the class of a shape or length mismatch) | `ani/core/plan_runtime.ts:319,328,345` (`to` array vs record `from`, `to` length vs `from` lanes): `TypeError`, `ANI_INVALID_CONFIG`; `ani/raf/group.ts:267,292` (`from` of a target shorter than the first): `TypeError`; but `ani/core/interface/timeline_interface.ts:228,237` (`keyframes`/`durations` count mismatch): `RangeError` (E1 (4), API.md:853). Two length mismatches, two classes, no stated rule | Ambiguous authority (E1 ruling covers only the override lists) | Director ruling: one rule for a length mismatch (recommended default: `RangeError` for every count/length mismatch, `TypeError` for a shape (array vs record) mismatch), then one sentence in API.md:93 and the Errors section. Code changes only if the ruling is not the current behaviour |
| E1R-06 | S3 | `web/.../errors.mdx:95-97` (`ANI_INVALID_OPTIONS`); `layout/README.md:111`; ARCH §7.2 | Where `ANI_INVALID_OPTIONS` is thrown | Beyond the core factories it is thrown by: layout `viewTransition`/`retimeViewTransition` motion (`layout/src/view_transition.ts:412`, `motion.ts:185-260`), `layoutRuntime.setMode` / `onDiagnostic` (`runtime.ts:188,219`), `createLayoutGroup` option types (`scope.ts:880-973`), `useLayoutDrive().take` (`react/src/layout/use_drive.ts:24,34`, `context.ts:235`), `useAniGroup` `ref(index)` (`vue/src/ani/use_ani_group.ts:56`), `useTimeline` factory (`svelte/src/ani/use_timeline.ts:15,29`). The code is documented only for `createLayoutGroup`/`add`/`set`/`take` (README:111), `take` routing (react README:151, ARCH §7.3) and the framework index docs. errors.mdx names none of layout, and no document names the code for the View Transition, runtime and react-take throws | Partial (E1 (8) made layout/vue follow the rule; the catalogue was not extended) | Doc edit: one sentence in errors.mdx `ANI_INVALID_OPTIONS` ("also thrown by `@freestylejs/ani-layout` options, drive and View Transition calls, `layoutRuntime`, and the React/Vue/Svelte binding primitives") and "viewTransition ... (`ANI_INVALID_OPTIONS`)" in layout README |
| E1R-07 | S3 | `packages/gesture/README.md:109-112` | E1 (6): "its README states it" (that the package keeps its own `RangeError`) | `gesture/src/math.ts:12-18,34-38`: `finiteClamp`, `rubberBand` throw `RangeError` for any non-finite input, a string included (`Number.isFinite('5')` is false), so a wrong-typed argument is a `RangeError`, unlike core. The README says "throws `RangeError` on a non-finite value ... non-finite distance" but not that a wrong type is also a `RangeError`, nor that this deliberately differs from core's rule (no core dependency) | Partial | Doc edit: add "any argument that is not a finite number (a string included) throws `RangeError`; this package keeps its own rule and does not use core's TypeError/RangeError split" |

Severity guide as in the skill (S2 = misleading detail; S3 = wording or incompleteness). No row is S0/S1: every class a user can observe for the main paths matches the doc.

## 3. Claim matrix: documents to code (match unless a row above)

Class and code of each statement; "n(...)" = `numericError`.

### core API.md (`packages/core/src/API.md`)
| Doc:line | Claim | Throwing code | Result |
|---|---|---|---|
| 63 | play `delay`: number out of range `RangeError`, non-number `TypeError` | `ani/raf/timeline.ts:741` n(`ANI_INVALID_CONFIG`) | match |
| 93 | `play()` throws synchronously for malformed configs (no class) | `timeline.ts:644-730` | match |
| 96 | extra `play` argument: `TypeError` | `timeline.ts:795` `ANI_REMOVED_API` | match |
| 119 | invalid config / non-function `progress` throws | `timeline.ts:929` TypeError, `:146` n | match |
| 276 | follower `set`/`jump`: unknown key or non-record `TypeError`, non-finite `RangeError`, code `ANI_INVALID_CONFIG`; `initial` `ANI_INVALID_OPTIONS`; `spring` "(`RangeError`)" | `follow.ts:524,536` TypeError, `:546` n CONFIG; `:202,225` OPTIONS; `:237` -> `dynamic_spring.ts:64` | match, except the `spring` half: E1R-03 |
| 283, 1230 | `{ maxDuration }` on `follow`: `TypeError`, `ANI_INVALID_OPTIONS` | `follow.ts:131-139` | match |
| 432 | group/WAAPI invalid input throws synchronously | `waapi/timeline.ts:150-200,509,519` | match |
| 489 | `ani`: duration n; `to` not object / non-number member `TypeError`; non-finite member `RangeError` | `nodes/segment.ts:52,71,81` | match |
| 506, 571, 640, 713, 781, 868 | second argument / string / timing function / bare number / extra argument: `TypeError` | `segment.ts:128`, `delay.ts:32,42`, `base.ts:42,69`, `stagger.ts:38` (`ANI_REMOVED_API`) | match |
| 832 | `loop` count: other number `RangeError`, non-number (`'2'`) `TypeError` | `nodes/loop.ts:49` n | match |
| 844-845 | unreachable `sequence` child, shared property with an endless loop: `RangeError` | `nodes/sequence.ts:41`, `nodes/footprint.ts:130`, `plan_builder.ts:146,169` (`ANI_UNREACHABLE_NODE`) | match |
| 848 | WAAPI non-root endless loop: `RangeError` | `waapi/timeline.ts:498` | match |
| 853 | `keyframes`/`durations`: non-array, wrong entry type `TypeError`; length mismatch `RangeError`; code `ANI_INVALID_CONFIG` | `timeline_interface.ts:210-274` | match |
| 943 | spring `m,k,c`: `RangeError`, non-number `TypeError` | `timing/dynamic_spring.ts:55`, `timing/spring.ts:30` n | match |
| 1028-1030 | unknown state `RangeError`; third argument `TypeError` | `states.ts:328`, `:309` | match |
| 1158-1159 | `clock.configure` / `timeScale`: `RangeError` number, `TypeError` non-number | `loop/clock.ts:254,267` n | match |
| 1156 | `clock.startDelta(origin)`: non-finite `RangeError`, non-number `TypeError`, `ANI_INVALID_OPTIONS` | `clock.ts:739` n | match |
| 1191 | physics invalid parameters throw `ANI_INVALID_CONFIG` | `physics/spring.ts:57-486` | match, except the container case E1R-04 |
| 1223 | `reducedMotion.maxDuration`: `RangeError`, non-number `TypeError` | `timeline_interface.ts:62` n | match |
| 1266 | codec failures: `AniError` `ANI_CODEC_MISMATCH` | `values/codec.ts:47-49` (`new AniError`) | match |
| 1291-1294 | the general rule, `createAniError(Kind, ...)` | `error/numeric.ts:15-23`; `numericError` is not exported (grep of the index files) | match |
| 1298-1305 | the eight-code class table | see section 4: every site's class is inside its row's classes | match, except "resolver" (E1R-02) |

### web docs (`packages/web/content/docs/**`)
| Doc:line | Claim | Result |
|---|---|---|
| errors.mdx:8 | the rule | match |
| errors.mdx:46,60,73,92,104 | examples `RangeError` ANI_INVALID_NODE / UNREACHABLE / CONFIG / UNKNOWN_STATE / OPTIONS; :114 REMOVED_API `TypeError`; CODEC `AniError` | match (`segment.ts:52`, `sequence.ts:41`, `timeline.ts:741`, `states.ts:328`, `clock.ts:254`, `base.ts:69`) |
| errors.mdx:95-97 | `ANI_INVALID_OPTIONS` cause list | partial: E1R-06 |
| core-api/ani.mdx:41,42 | duration / `to` classes | **drift E1R-01** |
| ani.mdx:75, delay.mdx:46, sequence.mdx:53, parallel.mdx:58, loop.mdx:47, stagger.mdx:61, dynamic_timeline.mdx:104,199 | `TypeError` for an extra argument, a bare timing function, a bare number, a bare clock | match (`ANI_REMOVED_API`) |
| loop.mdx:60,73,74,77,92 | count classes; unreachable, shared property, WAAPI endless, durations overrun: `RangeError` | match (`loop.ts:49`, `sequence.ts:41`, `footprint.ts:130`, `waapi/timeline.ts:498`, `plan_builder.ts:282`) |
| stagger.mdx:43 | offset: number `RangeError`, non-number `TypeError` | match (`stagger.ts:59`) |
| timing.mdx:43 | `m,k,c`: number `RangeError`, non-number `TypeError` | match |
| clock.mdx:89,136,137,149,169 | `timeScale` / options classes; non-objects and unknown keys `ANI_INVALID_OPTIONS` | match (`clock.ts:254,267,293,446-470,990-1006`) |
| follow.mdx:72,90 | follower `set` classes; `{ maxDuration }` `TypeError` `ANI_INVALID_OPTIONS` | match |
| follow.mdx:79 | `spring` "(`RangeError`)" | partial: E1R-03 |
| states.mdx:45,104; react/solid/svelte/vue use-ani-states: "unknown state `RangeError`" | match (`states.ts:328`); `initialValue` required `TypeError` match (`states.ts:181`) |
| dynamic_timeline.mdx:86,88; group.mdx:98 | invalid target `TypeError`; positional values: `TypeError` reported asynchronously | match (`style/writer.ts:60`, `timeline.ts:421-430`, `group.ts:912-925`) |
| dynamic_timeline.mdx:93-102, group.mdx:62, timeline.mdx:191 | malformed input throws synchronously (no class) | match (E1R-05 notes the missing class for mismatches) |
| guides/reduced-motion.mdx:46,69 | `{ maxDuration }` `TypeError` for follow; `maxDuration` number `RangeError`, non-number `TypeError` | match |
| guides/migration-v2.mdx:55,571-597,620 | 1.x shapes throw `TypeError` naming the 2.0 form; ani/delay/stagger `RangeError` for negative/non-finite numbers | match (`ANI_REMOVED_API`; E1 keeps the numeric statement true) |
| guides/testing.mdx:27 | `setHidden` `TypeError` with `visibility: false` | not re-read (a test-clock helper in `core/src/testing`, untouched by E1) |
| vue/use-ani-group.md:41, vue API.md:237, vue/use-follow.md:36 | `ref(index)`: number not a valid index `RangeError`, non-number `TypeError`; follow `initial`: non-finite `RangeError`, wrong type `TypeError` | match (`vue/src/ani/use_ani_group.ts:51-60`, `follow.ts:202,225`) |
| solid API.md:60, solid/create-ani-group.mdx:41 | index: `RangeError` for a number that is not a non-negative integer, `TypeError` for a non-number | match (solid delegates to `group.ts:1467` n) |
| svelte API.md:28,142, svelte/use-timeline.mdx:31 | misuse `TypeError`; unknown state `RangeError` | match (`svelte/src/ani/use_timeline.ts:15,29`, `states.ts:328`) |

### layout and react
| Doc:line | Claim | Result |
|---|---|---|
| layout README:111, layout.mdx:892 | invalid options throw `TypeError` or `RangeError`, code `ANI_INVALID_OPTIONS` | match (`motion.ts:113-135`, `scope.ts:921-973`) |
| layout README:120-122, react README:118, layout.mdx:383-385 | WAAPI requirement violations throw `ANI_INVALID_OPTIONS` | match (`scope.ts:991,8575`; class `TypeError` is unstated) |
| ARCH §5.1 (:575), §9.1 (:1460), :614, :1135 | validation throws `ANI_INVALID_OPTIONS`, before any state change | match (`validateLayoutOptions`, `validateMotion`) |
| ARCH :533, :938-943, :1195, :1255, :1547; layout README:191-196, :257; react README:151; layout.mdx:733-763 | `take` preconditions, follower `take`, non-finite `move`/`release`, no owning scope, another document: `ANI_INVALID_OPTIONS` | match (`scope.ts:1767,2960-3148,3529-3540`; `react/src/layout/use_drive.ts:24,34`, `context.ts:235`) |
| ARCH:47 "nothing ever throws inside a frame" | match (frame errors go to `reportCallbackError`/`abort`) |
| gesture README:109-111 | `RangeError` for non-finite input | match for numbers; wrong-type statement missing: E1R-07 |

## 4. Reverse direction: every throw site to E1 and to docs

Counts are approximate (a scripted grep of `createAniError(`, `numericError(`, `invalidNumber(`, `invalidOptions(`, `new RangeError/TypeError/Error`, plus the codec `mismatch(` helper, each read in context): core about 98 sites, layout about 71, react 3, vue 1, svelte 2, gesture 2, codemod 1.

| Area | Class rule | Result |
|---|---|---|
| core numeric guards (`nodes/segment.ts`, `loop.ts`, `stagger.ts`, `timing/bezier|spring|dynamic_spring.ts`, `loop/clock.ts`, `ani/raf/timeline.ts`, `group.ts`, `follow.ts`, `waapi/timeline.ts`, `core/interface/timeline_interface.ts`, `plan_runtime.ts`) | `numericError` with every rejected subject, explicit `typeof` checks (no coercion left: `!(m > 0)`, `x >= 0` now preceded by `typeof`) | consistent with E1 (1)/(2) |
| core container checks (`segment.ts:71,81`; `timeline_interface.ts:248,258`; `group.ts:256-305`; `follow.ts:524-546`) | container not an object `TypeError`; member classified | consistent with E1 (2) |
| core non-numeric faults (`states.ts:188,328` unknown state; `plan_builder.ts:146,169,282`, `sequence.ts:41`, `footprint.ts:130`, `waapi/timeline.ts:498,509,803`, `timeline.ts:939,1169`, `group.ts:473,1364`: endless/unreachable/no target/seek on endless) | `RangeError` | consistent with E1 (2) |
| core removed API and shape (`ANI_REMOVED_API`, `ANI_INVALID_NODE` unknown option, clock options object) | `TypeError` | consistent |
| `core/src/physics/spring.ts` `invalid()` sites (15) | `numericError` over the value | consistent except the two container sites (E1R-04: lines 353, 429) |
| `core/src/values/*.ts` codecs (18) | `AniError` `ANI_CODEC_MISMATCH` (class `AniError`, not native) | consistent with the table; documented (API.md:1266, values.mdx:65, errors.mdx) |
| `to`/`from` shape and lane mismatch (`plan_runtime.ts:319-345`, `group.ts:267,292`) | `TypeError` | documented nowhere; inconsistent with the `RangeError` of `keyframes` length: E1R-05 |
| layout `invalidOptions('type'|'range')` + `invalidNumber` (`motion.ts`, `scope.ts`, `runtime.ts`, `view_transition.ts`) | `invalidNumber` = `TypeError` when any subject is not a number else `RangeError` (same rule as core, its own helper, as E1 (8) says); `invalidOptions('range')` only for spring `duration > 0` (`motion.ts:202,280`) and timing slope (`:260`); `'type'` for element-state faults, which E1 (8) leaves as they were | consistent |
| layout drive element-state faults (`scope.ts:2960-3148`: not registered, not connected, zero size, zero scale, unsupported geometry, held ancestor) | `TypeError`, `ANI_INVALID_OPTIONS` | consistent with E1 (8); class unstated in docs (code is) |
| react `take` (3 sites) | `TypeError`, `ANI_INVALID_OPTIONS`; "no DOM to drive" (`use_drive.ts:24`) is documented nowhere | consistent; E1R-06 |
| vue `refAt` (1) | hand-rolled `typeof index === 'number' ? RangeError : TypeError`, includes above-largest-index | consistent with core `bindAt` (`group.ts:1467`) |
| svelte `useTimeline` (2) | `TypeError` | consistent; documented (svelte API.md:28) |
| gesture `finiteClamp`, `rubberBand` | own `RangeError` for any non-finite input | consistent with E1 (6); README partial: E1R-07 |

## 5. Observations that are not drift
- `codemod/src/transform.ts:76` builds a plain `Error` (`file:line:col reason`): a CLI error outside the ani error contract; no doc claims otherwise.
- `layout/src/fault.ts:23` plain `Error`: a test seam, inert in production.
- `core/src/error/numeric.ts` is correctly internal (not exported from the core index or the layout index); each package keeps its own helper (layout `invalidNumber`, vue inline).

## 6. The three E1 changesets against the diff
| Changeset | Claim | Evidence | Result |
|---|---|---|---|
| `core-error-classes.md` | numeric classes follow the rule everywhere in core | `error/numeric.ts` + 33 call sites; 49 files in 9b44188 | match |
| | strings no longer accepted: `timing.bezier '0.5'`, `spring`/`dynamicSpring` `m: '1'`, `loop(child,'2')`, `stagger offset '0.1'`, clock `timeScale '1'` -> `TypeError` | `bezier.ts:40-48`, `spring.ts:30-39`, `dynamic_spring.ts:55-69`, `loop.ts:49`, `stagger.ts:59`, `clock.ts:267` (typeof checks added by the diff) | match |
| | non-finite `from`, `velocity`, follow values, `bindAt` index (`-1`, `1.5`), `clock.startDelta` were `TypeError`, now `RangeError` | diff of `timeline.ts`, `group.ts`, `follow.ts`, `clock.ts` (`-createAniError(TypeError` / `+numericError`); sites `timeline.ts:677,730`, `group.ts:1467`, `clock.ts:739` | match |
| | bad `play()` `keyframes`/`durations`: before anything changes, `ANI_INVALID_CONFIG` (was `ANI_INVALID_NODE`); length mismatch `RangeError` (was plain `Error`) | `timeline_interface.ts:210-274`; diff `-Error` / `+RangeError` at `:228,237` | match |
| `layout-error-classes.md` | non-number (numeric string included) for `motion.duration/delay/bounce`, `layoutAnchor.x/y`, `reducedMotion.maxDuration`, `threshold`, `maxNodes`, `maxParticipants`, `retain`, drive `move`/`release` vector: `TypeError` (was `RangeError`) | `motion.ts:170,221,356,398`, `scope.ts:921-961,3540` (`invalidNumber`) | match |
| | out-of-range `maxDuration` number (`0`, `-1`, `NaN`, `Infinity`): `RangeError` (was `TypeError`) | `motion.ts:376-400` (`validateReducedMotion`: number -> `invalidNumber` range) | match |
| `vue-error-classes.md` | `ref(index)`: invalid index number (`-1`, `1.5`, `NaN`, above the largest index) `RangeError` (was `TypeError`); non-number still `TypeError`; code unchanged | `vue/src/ani/use_ani_group.ts:51-60`; diff of 098d7b6 | match |

E1 (7) (a core patch changeset) and (8) (layout and vue patch changesets): all three exist with the bump kinds the ruling names (core, layout, vue: patch). The solid half of 098d7b6 changed docs and tests only (solid delegates to core), so no solid changeset is owed.

## 7. Suggested actions, by authority
- **Doc edit (code or the E1 ruling is authority):** E1R-01 (ani.mdx), E1R-02 (API.md table), E1R-03 (API.md:276, follow.mdx:79), E1R-06 (errors.mdx, layout README), E1R-07 (gesture README).
- **Code change (doc is authority):** E1R-04 (`physics/spring.ts:353,429`: a number passed as the container is a `TypeError`); it needs a failing-first test per the program rules (`physics.spring(5)` and `physics.springConstants(5)`, and the `settleTime(5, ...)` helper at `spring.ts:429`, must throw `TypeError`; today they throw `RangeError`). I did not run it (no vitest); the reading of `numericError` (`error/numeric.ts:19`) is the evidence.
- **Director ruling:** E1R-05 (the class of a length or shape mismatch; recommended default in the row).

## 8. Resolution (stage 3, 2026-11-14; worktree `../ani-wt/p5`, uncommitted; log `p5c_e1r.log`)

| Row | Resolution | Files |
|---|---|---|
| E1R-01 | Resolved (doc): API.md:489's two sentences copied | `packages/web/content/docs/core-api/ani.mdx` |
| E1R-02 | Resolved (doc): "or resolver" dropped from the `ANI_INVALID_OPTIONS` row | `packages/core/src/API.md` |
| E1R-03 | Resolved (doc): follower `spring` states both classes and `ANI_INVALID_NODE` | `packages/core/src/API.md`, `web/.../core-api/follow.mdx` |
| E1R-04 | Resolved (code): `physics.spring(5)`, `springConstants(5)` and `settleTime(5, ...)` throw `createAniError(TypeError, 'ANI_INVALID_CONFIG', ...)`. Failing-first: 3 new tests failed before the fix (`p5c_e1r.log`), pass after | `packages/core/src/physics/spring.ts`; tests `physics/__tests__/spring_constants.test.ts` (+4: three container cases, one NaN-stays-RangeError) |
| E1R-05 | Resolved (ruling applied). A count that differs is `RangeError`, a structure that differs `TypeError`. Only one site's fault was a count: `ani/raf/group.ts` (`from` array length against the first target; its combined check is split: not an array stays `TypeError`, wrong length is `RangeError`). Unchanged by the ruling, stay `TypeError`: `plan_runtime.ts:319` and `:345` (array vs record), `:328` (lane count between a segment and `from`: "lanes differing between segments"), `:357` (missing key), `group.ts:292` (another key set). API.md "Errors" and errors.mdx state the rule | `packages/core/src/ani/raf/group.ts`, `core/src/API.md`, `web/.../errors.mdx` |
| E1R-06 | Resolved (doc): one sentence in errors.mdx `ANI_INVALID_OPTIONS` and in the layout README | `web/.../errors.mdx`, `packages/layout/README.md` |
| E1R-07 | Resolved (doc): both gesture math functions throw `RangeError` for any non-finite-number argument, a wrong type included, by design (no core dependency) | `packages/gesture/README.md` |

Changed assertions (old -> new):
- `core/src/ani/raf/__tests__/group.test.ts`, `rejects %s` table: "a from() whose later array has another length" `TypeError` -> **`RangeError`** (renamed "... (a count)").
- Added (TypeError, unchanged behaviour): "a from() that returns a record for an array target", "... an array for a record target", "... a later record with another key set".
- `ani/raf/__tests__/timeline.test.ts`: new describe "a structure that differs is a TypeError": array `to` + record `from`, record `to` + array `from`, array `to` + another lane count, a property missing from `from`; each `TypeError` / `ANI_INVALID_CONFIG`, status `IDLE`.
- `physics/__tests__/spring_constants.test.ts`: new `physics.spring(5)`, `springConstants(5)`, `settleTime(5,1,0)` -> `TypeError` (were `RangeError`); `spring({duration: NaN})` and `settleTime(NaN, 0)` stay `RangeError`.

Changeset: `.changeset/core-error-classes.md` extended (group `from` length `RangeError`; physics container `TypeError`), no new changeset.

Verification: targeted vitest 120/120; `vitest run packages/core --coverage` 93 files, 1246 tests passed (the only threshold errors are the global ones that a core-only run cannot meet; every `core/src/*` directory is at or above 96 % statements); core `tsc` exit 0; biome check (format included) clean; `spec_check` 279/279; web `fumadocs-mdx` + `next typegen` + `tsc` exit 0 for the mdx edits. The browser gate (`p5a_gate_prod_qualification_webkit.log`) ended `== exit=0` before any vitest ran.
