# Soak test

Unit tests check one behavior at a time. A product that runs ANI for hours
mixes thousands of motions, interruptions, binds, unbinds and disposals. The soak runner does that on purpose: a seeded random run drives a
population of `ani.value` and `ani.list` objects on a manual clock and checks global invariants after every frame. A leak or a
lifecycle bug shows up as a failing seed you can replay.

## Requirements

- Node 24 (TypeScript is run directly, with erasable syntax only).
- The built core: the runner imports `packages/core/dist/index.js` and
  `packages/core/dist/testing.js`.
- `--expose-gc` (the memory check needs `gc()`).

## Run

```sh
pnpm soak                          # builds core, then 30 s
pnpm soak -- --seconds 120
node --expose-gc bench/soak/run.ts --smoke --seed 1   # what CI runs, ~seconds
```

| Option | Meaning |
| :--- | :--- |
| `--seconds <n>` | Wall time budget (default 30). |
| `--frames <n>` | Fixed number of frames; overrides `--seconds`. |
| `--seed <n>` | Seed (default random). Always printed first. |
| `--max <n>` | Most live objects (default 300). |
| `--checkpoints <n>` | Heap checkpoints (default 5, `0` turns I6 off). |
| `--smoke` | `--frames 3000 --max 100`. |
| `--replay <file>` | Run the ops of a JSON file instead of generating them. |

The exit code is `1` on any invariant violation or uncaught error, `2` on bad
usage or a missing build, else `0`.

## Replay a seed

A failure prints the seed, the frame, the last 20 operations and a command:

```
replay: node --expose-gc bench/soak/run.ts --seed 1234 --max 300 --frames 4821
```

The same seed, `--max` and frame count perform exactly the same operations, so
the same failure happens at the same frame. Everything printed is identical
between runs of one seed, except the lines that start with `heap` and `time`
(measurements). With `--seconds` the number of frames depends on the machine;
the report shows how many ran, replay with `--frames`. I6 is a measurement of
the heap, not of the operations: replay it with the original arguments.

Operations are plain data and never consult the RNG while they execute (even
the choice "does this listener call throw" is a hash of the listener's seed and
call count), so a list of ops replays by itself. A replay file is
`{ "name": "...", "description": "...", "max": 100, "ops": [ ... ] }` where `ops`
are the objects shown in the failure report (`{"k":"to","s":12,...}`; see
`ops.ts`). An op that names an object that no longer exists does nothing, so an
op list can be shortened by deleting ops.

## What a run does

One frame is 16 ms of manual-clock time. Per frame the generator

1. moves the population toward a target in bounded steps,
2. performs 0 to 5 random operations (below),
3. advances the clock one frame,
4. with probability 1/200 does one of: `advance(2000)` without a frame,
   `setHidden(true/false)`, `setReducedMotion(true/false)` (reduced motion
   switches itself off again after 30 frames, so it does not dominate).

The population churns between 0 and `--max` for the first 1000 frames, then
holds at `--max`: a random `dispose` is followed by a `create`. The heap
checkpoints are spread evenly over that steady phase.

A motion is a random small tree of `ani.to`, `ani.set`, `ani.sequence`,
`ani.parallel`, `ani.stagger`, `ani.delay` and `ani.loop` over 1 to 3 numeric
keys, by curves and springs; a loop may have no end. The browser engine is out
(no Web Animations in Node). Bind targets are fake elements `{ style }` that
record the last text written per property.

### Operations

| Op | What it calls |
| :--- | :--- |
| `create` | `ani.value`, or `ani.list` with 2 to 20 items. Most also get a listener that never throws, so I4 can watch them. |
| `to` | `to(motion)`, sometimes with a `velocity`; on a list for all its items, staggered or not, or for one of them. |
| `pause`, `play`, `seek`, `finish` | On one of the last four timelines of the object, also one that ended or was cut. |
| `set`, `stop`, `resize` | On the object; `set` on one item too. |
| `bind`, `unbind` | A fresh fake target: `bind`, `bindAt` and a list's `bind([...])`, which it grows to. `unbind` calls the returned function twice (idempotent). |
| `sub`, `unsub` | `onUpdate` listeners; about 1 call in 50 throws on purpose. |
| `dispose` | `dispose()`, twice (idempotent). |
| `frame`, `advance`, `hidden`, `rm` | Clock: one frame, `advance(2000)`, `setHidden`, `setReducedMotion`. |

Inputs are always valid, so an operation that throws is itself a violation.

## Invariants

A violation stops the run and prints the seed, the frame number, the last 20
operations and the invariant.

| | Checked | Rule |
| :--- | :--- | :--- |
| **I1** settle once | after every op | Every `finished` promise settles once, and only because of an op that ends it: `'ended'` in a frame, by an op on the same object, or a task later where the motion took no time; `'interrupted'` by a later op on the same object, or in a frame after one; `'disposed'` by `dispose` on that object. After `dispose()` none is pending. |
| **I2** subscription accounting | after every frame, and at teardown | `clock.size` equals the number of live objects whose status is `PLAYING`, and is 0 after teardown. |
| **I3** values | after every frame | `value` and `velocity` hold only finite numbers. Every bound target holds the numbers of its item (parsed back from the written text), on the grid of a frame's write. |
| **I4** containment | after every frame | A listener is called at most once a frame, and is called in every frame that moved its object, however many others threw. The clock's `onError` never fires. At teardown, listeners threw N times and N errors surfaced. |
| **I5** disposal | continuously | After `dispose()`, `unbind` or `unsub` no target is written and no listener is called. |
| **I6** memory | at `--checkpoints` points | Spread evenly over the steady phase, with the population at `--max`: `gc()` twice, read `heapUsed`. The heap must not exceed the first checkpoint by more than 10 %. |

At the end everything is disposed, frames run until the clock is idle, and I1,
I2, I4 and I5 are checked once more.

## Output

```
seed 1
frames 3000, max 100, checkpoints 5

frames 3000
operations create=... to=... (every kind, executed ops)
peak population 100
heap 1/5 frame 1440 11.52 MB (+0.0%)
...
time 4.1 s
result PASS
```

## Files

| File | Role |
| :--- | :--- |
| `run.ts` | CLI, main loop, heap checkpoints, report. |
| `generator.ts` | The stream of ops: phases, weights, population control. |
| `world.ts` | Executes ops against the built core; the invariants. |
| `spec.ts`, `ops.ts` | Plain-data motions, subjects and ops; building them. |
| `fake_element.ts` | The bind target. |
| `rng.ts` | mulberry32 and a pure hash. |
| `spec.test.ts` | A run replays from its op list alone. |
