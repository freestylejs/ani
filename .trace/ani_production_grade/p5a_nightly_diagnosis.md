# P5 5.A nightly sequence failures: diagnosis (fix applied in p5n, see Resolution column and p5a_nightly_fix.log)

Worktree `../ani-wt/p5n` (`feat/ani-pg-p5n`, 638f609). Input: `p5a_gate_sequence_nightly.log`,
`p5a_seq_nightly_failures.txt` (41 cases: K1 6, K2 31, K3 2, K4 1, K5 1).

**Method.**
- **Shrinking.** Every vanilla seed (K1–K4) was re-run and shrunk with the tier's own `seededCase` +
  `shrink`, in a scratch `zz_nightly_probe.test.ts` (deleted). All 40 reproduce on 638f609.
- **K5 was not re-run.** K5 3168 is the React harness, so it is classed by its printed signature only.
- **Temporary instrumentation.** For diagnosis only, I added logging to `scope.ts` (finish-branch and
  take/read values) and `exec.ts` (it exposed the observation log). Both files were restored
  byte-for-byte from copies; `git status` shows no tracked change.
- **Oracle hypotheses.** Each oracle-side fix (R2–R5) was tried as a temporary harness patch. All the
  minimal rows of those groups then pass. The patch is kept as evidence only:
  `/private/tmp/claude-501/-Users-june-Documents-project-freestylejs-ani/ba35bc77-297b-40d2-9418-e529a5e2765f/scratchpad/nightly/oracle_hypotheses.diff`.
- **Line numbers** are at 638f609.

**Why the PR budget missed all of this.**
- In K2 the pair matrix commits on `r1` and drives `P` (`generate.ts:33-41`). It never builds a commit
  on the held node itself (`take P` × `c.class P`).
- Most minimal rows start with `take` before any frame has run. That prefix is rare in 200 seeds.

## Summary table

| # | Root cause | Seeds (41 total) | Class | Proposed fix (where) | Resolution (5.A fix, p5n; paths under `packages/layout/`) |
|---|---|---|---|---|---|
| R1 | A size continuation aimed at a stale size never reaches A. After an uncaptured resize of a moving leaf (`c.bare`), `take` keeps the running track as the size channel but moves its target to the take read's A. The landing then never finishes, so the hold leaks. | K1 1820, 3168, 4500; K2 7677, 8557 (5) | **(a) engine** | `scope.ts` `releaseHold` + `takeDrive`: re-aim a continuation whose end ≠ target | engine: `src/scope.ts` (`aimHeldSize`, take, `releaseHold`), `src/held_size.ts` (`aimedAt`); doc: ARCHITECTURE §5.10 take and release rows, §11.3 `c.bare`; rows N-R1 ×3; rows.json §5.10-09, §5.10-16 |
| R2 | The oracle's release origin for a hold no frame has drawn adds the unpainted `move` offset. | K1 2768, 2992, 4228; K2 6041, 8125, 9993 (6) | **(b) oracle** | `exec.ts:1407-1410`: fall back to the take point, without the offset | oracle: `sequence/exec.ts` (release fallback = take box); doc §11.3 I2; rows N-R2 ×3; rows.json §4.5-04, §5.10-16 |
| R3 | The oracle re-plans a rider at a flush while its parent is held or landing only when the rider's own A moved. It misses the case where `h` moved: the held parent's A changed, or its size channel is mid-flight. | K2 1589, 1725, 2825, 3053, 3177, 3497, 4957, 5309, 5561, 7785, 9885 (11) | **(b) oracle**, plus §11.3 I8 wording | `exec.ts:1774`: plan every riding descendant (planResidual decides rest); amend §11.3 l.1746 | oracle: `sequence/exec.ts` (every riding descendant planned except a running residual whose own A is unchanged); doc §11.3 I8; rows N-R3 ×5; rows.json §5.10-30 |
| R4 | A reduced-motion `'jump'` release lands at once, but the oracle does not record the restored box as presented. | K3 7366 (1) | **(b) oracle** | `exec.ts:1443`: record `it.layout` when it landed at once under reduced | oracle: `sequence/exec.ts` (reduced jump landing presented); doc §11.3 I2; row N-R4; rows.json §5.10-32 |
| R5 | A flush under reduced motion marks every node presented at its layout, including a held node (and its riders). | K4 7039 (1) | **(b) oracle** | `exec.ts:1179-1181`: skip held nodes and their riders when not in snap mode | oracle: `sequence/exec.ts` (reduced flush skips held nodes and riders); doc §11.3 I2; row N-R5; rows.json §5.10-32 |
| R6 | A `layoutKey` restore (`set()`, §4.7) changes presented boxes outside a frame. The take baseline, or a live hold's last drawn box, then reads that change as camera motion, so the held origin is off for a frame. | K2 3545, 4181, 8157, 8509, 8541, 9445, 9701 (7) | **(a) engine** | `takeDrive` baseline from the take read; the key restore re-baselines live holds in its subtree | engine: `src/scope.ts` (`keyRestored` take baseline; `DriveHold.keyRebase`: the next held read of live holds in the subtree takes no camera shift); doc §5.10 held-point bullet; rows N-R6 ×6; rows.json §5.10-25, §4.7-01 |
| R7 | Take of a node whose track is a kept pose timeline freezes the size channel. §5.10 says the size channels keep their track. | K2 3849; K5 3168 (by signature) (2) | **(a) engine** (or (c) if the freeze is intended) | `scope.ts:3284-3300`: start a size continuation toward A instead of freezing | engine: `src/scope.ts` (kept timeline seeds the size rate, then `aimHeldSize` over `timelineRemaining`); K5 3168 reclassified: harness busy window, fixed in `packages/react/src/layout/__tests__/seq_react.test.tsx` (row N-K5); stale tests `drive_held.test.ts`, `time_origin.test.ts` (renamed); doc §5.10 take row; row N-R7; rows.json §5.10-09, §5.10-26, §4.5-05 (titles) |
| R8 | The flush retarget of a landing no frame has drawn re-plans from the capture's measured rect. That rect shows an unpainted pose or an unpainted re-layout. | K2 2049, 3189, 4617 (3) | **(a) engine** | `scope.ts:7242`: an undrawn landing keeps its release B and v | engine: `src/scope.ts` (`DriveHold.releaseDrawn`, flush retarget from the release start box); doc §4.5 release bullet; rows N-R8 ×3; rows.json §4.5-04 |
| R9 | A nested running node with an unchanged A under a re-planned ancestor. The engine keeps its local poses, so the node follows the parent's new path; the oracle predicts its own view-space re-plan. Visible only on a 120 ms frame. | K2 2673 (1) | **(c) under-specified** | Ruling needed: §5.7 path 1 vs §5.5 / I2 | **re-ruled: engine** (H18-B on every axis): `src/measure.ts` (`frameJump`, `jumpUnchanged`, `KeepPathInput.inFrame`), `src/scope.ts` (reexpress passes `inFrame`); oracle `sequence/exec.ts` predicts the kept own track (`keptUnderReplan` removed); test `src/__tests__/kept_compose.test.ts` (R9-K ×4); doc §5.7 path 1 'Under a re-planned parent', §11.3 I8; row N-R9; rows.json §5.7-11, §5.7-12 |
| R10 | A handoff right after a held in-place resize and a cancel in the same task. The engine takes L0's CSS size (240), the oracle L0's last painted size (144). | K3 2146 (1) | **(c) under-specified** (leans (b)) | Ruling: is a held CSS resize presented at once? | oracle: `sequence/exec.ts` (`heldResized`: adopted CSS size presented; release segment at the adopted size); doc §11.3 I2; rows N-R10 ×2; rows.json §5.10-26 |
| R11 | A held child of a parent animating in scale, resized in place, then flushed: its size loses the parent's counter-projection (drawn 40 × parent scale) and its origin drifts. | K2 5113 (1) | **(a) engine (probable)** | Needs an engine trace of the flush-while-held branch | engine (traced): `src/scope.ts` flush-while-held resize divides the whole drawn map; doc §5.10 held-read bullet; row N-R11; rows.json §5.10-26 |
| R12 | Re-plan of an undrawn residual (two flushes, one frame), or a residual after a landing. Sub-2 px timing and size drift. | K2 1265, 5421 (2) | **(a) probable / needs trace** | Needs an engine trace (§4.5 two-flushes rule) | engine (traced): `src/scope.ts` `planResidual` keeps an undrawn from-rest residual (`!track.moving`) from rest on its origin, a retake carries `RetakeState.restOrigins`, a flush uses a rider's analytic drawn velocity; doc §4.5 moving bullet, §5.10 flush-while-held bullet; rows N-R12 ×5; rows.json §4.5-03, §5.10-30 |

Coordinator's groups: **I6** = R1. **I8** = R3 (its I8 rows), R6, R7, R11. **I2** = R2, R3 (its I2 rows), R4,
R5, R8, R9, R10, R12.

Totals: 6 engine causes (R1, R6, R7, R8, R11, R12; 20 cases), 4 oracle causes (R2–R5; 19 cases) and
2 that need a spec ruling (R9, R10; 2 cases).

---

## R1 (I6): a size continuation aimed at a stale size, so the hold never ends (engine)

**Minimal row:** `row("K1", [["capture"],["c.move","a"],["flush"],["c.bare","c"],["take","c"]])`.
It is the same shape in all five seeds; K2 7677 uses r2 under P, and K2 8557 adds a `cancel`.

**What happens.**
- `c` is moving because of the reorder. `c.bare` changes its CSS width 200 → 150 with no capture.
- `take c` keeps the running track as the hold's size continuation. That track ends at the old size,
  200.
- `size.retarget(g.a.w, g.a.h)` (`scope.ts:3304`) only sets `targetW/H` to the take read's A (150).
  The continuation's own end stays at 200.
- The end-of-sequence `cancel()` reaches `releaseHold`. It plans a new size continuation only when
  `!hold.size.track` (`scope.ts:3667`), so the stale track is kept.

**Observed** (instrumented release-finish branch, 480 frames):
`releaseEnded: true, sizeEnded: true, hx: 0, hy: 0, size 200×40, target 150×40`.

**Effect.**
- The finish condition `Math.abs(hold.size.w - target.w) <= HOLD_ORIGIN_TOL` (`scope.ts:4119`) is never
  true, so the hold stays live forever: `stats.holds` 1 at idle (I6).
- The clock never idles, because `running = true` is set every frame.
- The completion promise never resolves.
- The element is left at `scale: 1.333333 1 !important` (I5).

**Why this is an engine defect.**
- §5.10 completion table, l.901: the landing must settle at the element's layout, and the promise
  resolves once.
- §5.10 l.937: at take, "size channels keep their track". Read together with the take's own
  `retarget`, the channel's target and its track must agree.

**Proposed fix** (smallest; no new reads, so Tier 0 read counts are unchanged):
1. Add a helper: a continuation is aimed at `(w, h)` when `trackSize(track, ∞)` is within
   `HOLD_SIZE_TOL` of `(w, h)`.
2. In `releaseHold`, change the condition at 3667 to "no continuation **or** one not aimed at the
   target" (and not already `near` it).
3. Plan the replacement from the current `(w, h)` with the current `(vw, vh)` as the w/h velocity,
   so the size stays continuous.
4. Apply the same check right after `size.retarget` at take (3304), so the held phase also grows
   toward the take read's A. This is I8's "presented size".

Blast radius: only holds whose continuation disagrees with A, which means contract misses. In every
contract-obeying path the track already ends at A, so behaviour there is unchanged.

**Side note, no fix proposed.**
- §11.3 l.1688-1689 says `c.bare` targets a "resting, unheld leaf". The generator
  (`model.ts:317-333`) also enables it on a moving leaf, matching the R-D text in 01_decisions
  ("non-held participant").
- I suggest aligning §11.3's text with the generator rather than narrowing the generator. An
  uncaptured resize during an animation is a realistic case (a window resize).

## R2: the oracle's unpainted release origin includes the move offset (oracle)

**Minimal row:** `row("K1", [["take","b"],["move","b"],["release","b",2]])`. The error is 6.958 px for
every velocity, which is |(7, −4)|, the first `move` offset. It is the same in K2 (s, r1).

- **Oracle** (`exec.ts:1405-1412`): when `lastPainted` is empty, `from` = take point + offset. Its
  comment cites §5.10 but contradicts it.
- **Spec:**
  - §5.10 state table, `release(v)` row: the track starts "from the presented origin of the last
    painted frame".
  - l.975: "a pose written since without a frame … was never on screen".
  - The `move` row: the offset is "applied at the next frame".
- **Engine** (`scope.ts:3634-3641`): uses the painted box (the take box when no frame ran). `H` is
  used only when the element cannot be read. This matches the spec.

**Fix:** the fallback is the take box: `d.origin` centred, with no offset. With that change all six
minimal rows pass. A `[["f60"], …]` prefix already passed before, because `lastPainted` exists then.

## R3: a rider at a flush while its parent is held or landing (oracle, plus a wording fix in §11.3)

**Minimal row:** `row("K2", [["take","P"],["capture"],["c.class","P"],["flush"],["f60"]])`.

**Observed per frame.**
- P is held. Its height animates 160 → 190 about the fixed H (y 80): P is drawn at top −0.83 with
  height 161.67, then −1.67 / 163.33, and so on.
- The engine draws rider r1 at y −0.83, −1.67, …: exactly on P's drawn top edge. The rider stays
  attached.
- The oracle wants r1 at A + h = −15 at once (h = H − A_new centre = −15). That would put the rider
  14.17 px above the card's drawn edge.

**The spec contradicts itself.**
- §5.10 l.994: "A flush while held or landing plans a descendant's residual from its measured
  (B − h(t_k), v − ḣ(t_k)) … and keeps or retargets it by §5.7 on the residual." The engine does
  this.
- §11.3 I8 l.1746, and the oracle at `exec.ts:1774` (`diff(old, it.layout) > 1e-9`): re-plan "when
  the rider's A moved (kept otherwise)".
- A held parent's commit (or an empty flush while its size channel runs) moves `h` and not the
  rider's A. The oracle's narrower rule then predicts a detached rider.

**Variants.**
- The parent's A moved (rows 1589/2825/4957/9885/3053/3497, and the landing rows 1725/3177): these
  pass when the oracle also re-plans on "parent A moved".
- An empty flush while P's size is mid-flight (5309/5561/7785): these need "re-plan every riding
  descendant". `planResidual` already decides at rest. With that, all 11 rows pass.
- 3177 then exposes R12 (sub-2 px).

**Fix.**
- Oracle: re-plan every riding descendant at such a flush.
- §11.3 I8: "from (B − h, v − ḣ) when the rider's A **or `h`** moved" (or plainly "every flush").
- No engine change.

## R4: a reduced-motion jump landing at once (oracle)

**Minimal row:** `row("K3", [["f60"],["reduced"],["take","s"],["c.centred","s"],["cancel","s"],["reduced"],["take","s"],["release","s",0]])`.

- The reduced `cancel` lands at once at A ('ended'; §5.10 l.901 "reduced motion 'jump' … restores the
  element in the release() task").
- `exec.ts:1443-1450` records the restored box only when `!world.reduced`. `lastPainted` therefore
  keeps the box from before the `c.centred`.
- The second release's "landed at once" check then reads 300 px.

**Fix:** under reduced, `ended` ⇒ `lastPainted.set(it.name, it.layout)`. The row then passes. This is
the reduced counterpart of the F18 ruling.

## R5: a flush under reduced motion moves a held node in the oracle (oracle)

**Minimal row:** `row("K4", [["take","x0"],["reduced"],["capture"],["c.move","a"],["flush"],["reduced"],["release","x0",0]])`.

- The engine starts the landing at the held point: y 49.57 → 0, identical to the same row with
  reduced off.
- The oracle wants y 0, because `exec.ts:1179-1181` sets every item to its layout after a reduced
  flush.
- Spec: §5.10 l.1014, "a policy change while held never ends the hold"; l.952, "A flush updates A …,
  never the held point".

**Fix:** under reduced (not snap), skip held nodes and their riders. The row then passes.

## R6: a layoutKey restore read as camera motion (engine)

**Minimal rows:**
- `row("K2", [["capture"],["c.resize","P"],["flush"],["key","r2"],["take","r2"],["f60"]])`
- `["key","P"]` before the take (3545)
- `["take","r2"],["key","P"]` after it (9445: 20 px; 9701 with `c.centred P`: 280 px)

**Instrumented take (key r2).**
- The take read is rect (80, w 160), centre 160, so `takeX` = 160.
- `analytic = drawnMap.get(p) ?? g.a` (`scope.ts:3247`). r2 has no frame node after its restore, so
  it falls back to g.a = (60, w 120). That fallback ignores the parent P, which is still drawn scaled.
- `shiftX = rect.x − analytic.x = 20` (3326).
- The first held read takes 20 as camera shift. Frame 1 draws r2's origin at 140, which is 20 px off
  H. Frame 2 is back at 160.

**Variants.**
- With `key P`, `drawnMap` holds a stale (100, w 120) from before the restore, against a presented
  (75, w 90). Same mechanism.
- With the key after the take, `readHolds` compares the new rect with `lastDrawn`. The restore
  changed it outside a frame, and the offsets did not change, so it is taken as camera motion.

**Why this is an engine defect.**
- §5.10 l.961: "The held point is fixed on screen: H = take point + offset".
- §4.7 l.546: the restore happens in `set()`. Only the engine knows it wrote it, so the read cannot
  tell it apart from camera motion.

**Fix** (no new reads):
1. In `takeDrive`, baseline `lastDrawn`/`paintedBox` from the take read with shift 0 when the node
   has no current analytic box (it is not in the frame), or when a key restore touched it or an
   ancestor since the last solve.
2. The key-change restore sets `hold.lastDrawn = null` for live holds in its subtree.
   `readHolds`' existing `if (!last)` branch then re-baselines without a camera estimate, and the
   solve keeps the origin at H through the parent's new map.

## R7: take freezes the size of a kept pose timeline (engine, or a spec gap)

**Minimal row:** `row("K2", [["capture"],["c.centred","r2"],["flush"],["f60"],["jank"],["capture"],["flush"],["jank"],["take","r2"],["f60"],["jank"],["f60"]])`.

- The empty flush keeps r2's track as a pose timeline.
- At take, `scope.ts:3284-3300` ("a kept pose timeline has no single size channel to continue:
  freeze the presented size") freezes the size at 78.93×57.11.
- It stays frozen for three frames, past the time its track would have ended (t = 1300). A is
  72×60. I8 says: "at its presented size when no size track runs" (l.1741).
- §5.10 l.937 says "size channels keep their track". The freeze is a code-only exception.
- K5 3168 has the same signature (194.6×40 ≠ 200×40) after a kept retarget. It was not re-run.

**Fix:** with a kept timeline, start a size continuation at take, from the presented size and the
timeline's size rate toward A. Use the same `createTrack` the release uses (3667-3683), with time
origin = the drive's origin. No new reads.

**Alternative:** if the freeze is intended, it is (c). Then §5.10 must state it, and I8 must expect
the frozen size.

## R8: flush retarget of an undrawn landing (engine)

**Minimal rows:**
- `row("K2", [["f60"],["take","s"],["move","s"],["capture"],["flush"],["release","s",1],["capture"],["c.move","P"],["flush"]])`: 6.958 px.
- `row("K2", [["take","r1"],["c.centred","r1"],["cancel","r1"],["capture"],["c.centred","P"],["flush"]])`: 99.4 px.

**Mechanism.** The retarget at `scope.ts:7242` takes `b = fresh?.rects.get(p)`, the capture's rect.
For a landing that no frame has drawn (`hold.releaseOrigin !== null`), that rect shows something the
user never saw:
- In 2049, the empty flush wrote the pose at H = take + offset without a frame.
- In 4617, the held `c.centred` moved the box 100 px in CSS, and no frame has re-posed it.

The release itself (correctly) started from the last painted origin. So frame 1 jumps by the offset
(7 px), or by 100 px.

**Spec.**
- §5.10 l.975: a pose written since without a frame (a flush, a resize in place in the same task)
  was never on screen.
- §4.5 l.491: a track no frame has drawn keeps its origin.
- §11.3 I8: "an undrawn one keeps its track's origin". The oracle does exactly this
  (`exec.ts:1808-1835`).

**Fix:** when the landing is undrawn, take B and v from the release track at elapsed 0 (its start box
and incoming velocity), re-planned toward the new A. No new reads.

## R9: a nested kept track under a re-planned parent (needs a ruling)

**Minimal row:** `row("K2", [["capture"],["c.centred","P"],["flush"],["f60"],["capture"],["c.class","P"],["flush"],["jank"]])`.

- The engine draws r1 at exactly P's drawn left edge (134.165 vs 134.165).
- The oracle re-plans r1 from its own `(B, v)` (`exec.ts:1886-1897`) and wants 138.49.
- With `f60` in place of the 120 ms `jank` the difference stays under the 1 px tolerance, which is
  why only `jank` exposes it.

**The two readings.**
- §5.7 path 1 (l.748): a kept track "writes exactly the poses it would have written". Its local
  poses are kept, so the drawn box follows the parent's new map. The engine does this.
- §5.5 and I2: each node's drawn box comes from its own track, and the oracle is "independent".

The two disagree under a timing kind with a momentum term. **Ruling needed:**
- If the engine is the contract: the oracle must not predict (or must compose) a nested node whose
  ancestor re-planned in that flush.
- Otherwise: the engine re-expresses so V continues its own path.

## R10: handoff after a held in-place resize and cancel (needs a ruling, leans oracle)

**Minimal row:** `row("K3", [["take","L0"],["c.centred","L0"],["f60"],["c.resize","L0"],["cancel","L0"],["capture"],["handoff","L0"],["flush"]])`.

**What happens.**
- `c.resize` puts L0's CSS width back to 240 with no frame. The f60 frame had painted 144.
- `cancel`'s last read adopts the presented size, through `adoptPresented` / `settleAt`.
- The handoff B is the measured rect, 240 wide, so L1's frame 1 is 236.54 wide. The oracle starts
  from L0's last painted box and wants 143.31. Both have origin x 328.35.

**What the spec says.**
- §5.10 fixes the release's *origin* to the last painted frame (l.975).
- Its "translate-only" rule makes size real CSS.
- It does not say which size a handoff takes in that task.

**Ruling needed.** If the CSS size counts as presented at once (the engine), then the oracle must
record a held in-place resize's size as presented (as it already does for `c.bare`, `exec.ts:1206`).
That is the R2/F18 family.

## R11: a held child of a parent animating in scale, after a resize in place and a flush (engine, probable)

**Minimal row:** `row("K2", [["capture"],["c.class","P"],["flush"],["take","r2"],["c.centred","r2"],["capture"],["flush"],["f60"]])`.

**Observed.**
- After the flush, r2 is drawn 72×34.04, which is 40 × P's scale-y (161.67/190). "tracks" goes 2 → 3.
- The held origin then drifts (x 124 → 41 over the landing).
- Without the flush, or without the resize, the row passes.

**Spec:** §5.10 l.961-965 says the hold solves "through the parents' current maps, with the size
channels' current values".

**Next step:** the flush-while-held branch (`scope.ts:~7160-7210`) seems to plan or adopt from the
parent-scaled rect. An engine trace is needed before an exact fix can be proposed.

## R12: residual timing after an undrawn re-plan or a landing (engine probable, sub-2 px)

**Minimal rows:**
- `row("K2", [["take","P"],["capture"],["c.class","r2"],["flush"],["release","P",0],["capture"],["c.resize","r2"],["flush"]])`
- 5421 (same pattern)
- 3177 after the R3 fix

**Observed.**
- The error is 0.694 / 1.152 / 1.487 / 1.672 px on frames 1–4, identical across all three rows.
- In 1265 only the newly changed size channel lags: width at 0.6 % of its change on frame 1, against
  5.6 % for height.
- In the 3177 variant the engine's residual offset is a constant ¼ of the oracle's.

**Spec:** §4.5 l.491 (two flushes in one frame keep the track's origin) favours the oracle.

**Next step:** an engine trace before a fix is proposed. The size is below 2 px.

---

## Read cost

None of the proposed engine fixes adds a read. R1, R7 and R8 use state the engine already holds. R6
reuses the take read and the existing first-read branch of `readHolds`. So Tier 0 read counts
(`bench/layout`) should not change. They will be re-checked with the implementation.
