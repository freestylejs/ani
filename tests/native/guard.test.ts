import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    type Frame,
    type GuardCheck,
    type GuardWindow,
    isOurActivation,
    WindowGuard,
} from './guard.ts'
import {
    DEFAULT_SCENES,
    DIAGNOSTIC_SCENES,
    OPTIMIZATION_SCENES,
    SCENE_SHAPES,
    shapeProblems,
} from './scene_shapes.ts'

const OWNERS = ['frame_probe', 'ani-track-b-host']
const SPOT: Frame = [4, 57, 480, 40]
const VISIBLE: Frame = [0, 53, 1512, 896]

const window = (
    index: number,
    owner: string,
    frame: Frame,
    layer = 0
): GuardWindow => ({
    index,
    number: 100 + index,
    owner,
    pid: 1000 + index,
    layer,
    alpha: 1,
    frame,
})
const host = (index: number, frame: Frame = SPOT) =>
    window(index, 'ani-track-b-host', frame)
const dock = window(0, 'Dock', [0, 0, 1512, 982], 20)

let clock = 1_000_000
const check = (
    n: number,
    windows: GuardWindow[],
    extra: Partial<GuardCheck> = {}
): GuardCheck => ({
    check: n,
    t: (clock += 100),
    locked: false,
    frontmost: 'Ghostty#1',
    visibleFrame: VISIBLE,
    windows,
    ...extra,
})
const kinds = (guard: WindowGuard, raw: unknown) =>
    guard.evaluate(raw).map((p) => p.kind)

test('a placed window at the back of an uncovered spot passes, with the Dock over the visible frame ignored', () => {
    const guard = new WindowGuard(OWNERS, SPOT)
    guard.expect('ani-track-b-host', clock)
    assert.deepEqual(kinds(guard, check(1, [dock, host(1)])), [])
    // a window of another app elsewhere on screen is not in the check at all
    assert.deepEqual(kinds(guard, check(2, [dock, host(1)])), [])
})

test('negative control: another app window over ours is "covered"', () => {
    const guard = new WindowGuard(OWNERS, SPOT)
    guard.evaluate(check(1, [dock, host(1)]))
    const over = window(1, 'Safari', [0, 40, 600, 300])
    const problems = guard.evaluate(check(2, [dock, over, host(2)]))
    assert.deepEqual(
        problems.map((p) => p.kind),
        ['covered']
    )
    assert.match(problems[0]!.detail, /Safari.*is above ani-track-b-host/)
})

test('negative control: ours above an overlapping normal window of another app is "above"', () => {
    const guard = new WindowGuard(OWNERS, SPOT)
    const under = window(2, 'Ghostty', [0, 53, 1512, 896])
    assert.deepEqual(kinds(guard, check(1, [dock, host(1), under])), ['above'])
    // a desktop widget (negative layer) under ours is not another app's window to cover
    const widget = window(
        2,
        'NotificationCenter',
        [0, 40, 200, 200],
        -2147483601
    )
    assert.deepEqual(
        kinds(new WindowGuard(OWNERS, SPOT), check(1, [dock, host(1), widget])),
        []
    )
})

test('negative control: the Dock over a window outside the visible frame is "covered", and the window "outside"', () => {
    const guard = new WindowGuard(OWNERS, [4, 4, 480, 40])
    assert.deepEqual(
        kinds(guard, check(1, [dock, host(1, [4, 4, 480, 40])])).sort(),
        ['covered', 'outside']
    )
})

test('negative control: an expected window that disappears is "missing"; one that never appears is "missing" after the wait', () => {
    const guard = new WindowGuard(OWNERS, SPOT, 500, 1000)
    guard.expect('ani-track-b-host', clock)
    // not seen yet: no problem
    assert.deepEqual(kinds(guard, check(1, [dock])), [])
    assert.deepEqual(kinds(guard, check(2, [dock, host(1)])), [])
    assert.deepEqual(kinds(guard, check(3, [dock])), ['missing'])
    // released on purpose: gone is fine
    guard.release('ani-track-b-host')
    assert.deepEqual(kinds(guard, check(4, [dock])), [])

    const late = new WindowGuard(OWNERS, SPOT, 500, 1000)
    late.expect('frame_probe', clock)
    late.evaluate(check(1, [dock]))
    assert.deepEqual(
        late.idle(clock + 50).map((p) => p.kind),
        []
    )
    assert.deepEqual(
        late.idle(clock + 1500).map((p) => p.kind),
        ['gap', 'missing']
    )
})

test('negative control: a locked screen, a moved window and a raised level fail', () => {
    const guard = new WindowGuard(OWNERS, SPOT)
    assert.deepEqual(
        kinds(guard, check(1, [dock, host(1)], { locked: true })),
        ['locked']
    )
    assert.deepEqual(
        kinds(guard, check(2, [dock, host(1, [40, 57, 480, 40])])),
        ['moved']
    )
    assert.deepEqual(kinds(guard, check(3, [dock, { ...host(1), layer: 3 }])), [
        'level',
    ])
})

test('negative control: a skipped check, a late check, silence and an unreadable check fail; a held caller is not silence', () => {
    const guard = new WindowGuard(OWNERS, SPOT, 500)
    guard.evaluate(check(1, [dock, host(1)]))
    assert.deepEqual(kinds(guard, check(3, [dock, host(1)])), ['gap'])
    clock += 900
    assert.deepEqual(kinds(guard, check(4, [dock, host(1)])), ['gap'])
    assert.deepEqual(
        guard.idle(guard.lastMs! + 600).map((p) => p.kind),
        ['gap']
    )
    // a timer held with its process is not the probe going silent; the
    // checks read afterwards carry their own counter and timestamps
    const held = new WindowGuard(OWNERS, SPOT, 500)
    held.evaluate(check(1, [dock, host(1)]))
    assert.deepEqual(held.idle(held.lastMs! + 2000, 2000), [])
    assert.deepEqual(kinds(held, check(2, [dock, host(1)])), [])
    assert.deepEqual(
        held.idle(held.lastMs! + 600, 100).map((p) => p.kind),
        ['gap']
    )
    assert.deepEqual(kinds(guard, { check: 5, t: clock }), ['malformed'])
    assert.deepEqual(
        kinds(guard, { ...check(5, []), windows: [{ owner: 'x' }] }),
        ['malformed']
    )
    assert.deepEqual(kinds(guard, 'not a check'), ['malformed'])
})

test('negative control: silence and late or skipped checks at startup fail', () => {
    const silent = new WindowGuard(OWNERS, SPOT)
    silent.expect('frame_probe', clock)
    assert.deepEqual(kinds(silent, check(1, [])), [])
    const noFirst = new WindowGuard(OWNERS, SPOT)
    noFirst.expect('frame_probe', clock)
    assert.deepEqual(noFirst.idle(clock + 500), [])
    assert.deepEqual(
        noFirst.idle(clock + 501).map((p) => p.kind),
        ['gap']
    )
    const lateFirst = new WindowGuard(OWNERS, SPOT)
    lateFirst.expect('frame_probe', clock)
    assert.deepEqual(kinds(lateFirst, check(1, [], { t: clock + 501 })), [
        'gap',
    ])
    assert.deepEqual(kinds(new WindowGuard(OWNERS, SPOT), check(2, [])), [
        'gap',
    ])
})

test('negative control: a check with a regressing timestamp fails', () => {
    const guard = new WindowGuard(OWNERS, SPOT)
    const first = check(1, [])
    guard.evaluate(first)
    assert.deepEqual(kinds(guard, check(2, [], { t: first.t - 1 })), ['gap'])
})

test('negative control: an activation of ours is told from the person switching apps', () => {
    assert.equal(isOurActivation('ani-track-b-host#4242', OWNERS, []), true)
    assert.equal(isOurActivation('Ani Track B#4242', OWNERS, [4242]), true)
    assert.equal(isOurActivation('Safari#64592', OWNERS, [4242]), false)
})

test('every scene has one canonical shape, and a report must match it', () => {
    assert.deepEqual(
        Object.keys(SCENE_SHAPES).sort(),
        [
            ...new Set([
                ...DEFAULT_SCENES,
                ...DIAGNOSTIC_SCENES,
                ...OPTIMIZATION_SCENES,
            ]),
        ].sort()
    )
    const late = {
        scene: 'follow_late_block',
        signal: 'position',
        fastMs: 600,
        blockMs: 120,
        blockEpoch: [1, 121],
    }
    assert.deepEqual(shapeProblems(late), [])
    assert.deepEqual(shapeProblems({ ...late, blockEpoch: undefined }), [
        'no block instants',
    ])
    assert.deepEqual(shapeProblems({ ...late, blockAt: 'start' }), [
        'block at start, not late',
    ])
    const marked = {
        ...late,
        scene: 'follow_catch_block',
        markEpoch: 121,
        fastAfterMarkMs: 60,
    }
    assert.deepEqual(shapeProblems(marked), [])
    assert.deepEqual(shapeProblems({ ...marked, markEpoch: undefined }), [
        'no mark instant',
    ])
    assert.deepEqual(
        shapeProblems({ scene: 'raf_probe', signal: 'position', fastMs: 0 }),
        []
    )
    assert.deepEqual(shapeProblems({ scene: 'nope' }), ['unknown scene nope'])
    assert.deepEqual(
        shapeProblems({
            scene: 'follow_release',
            signal: 'position',
            fastMs: 500,
            blockMs: 120,
            blockEpoch: [1, 2],
        }),
        ['an unexpected block']
    )
})

test('the optimization gate: a probed scene needs its frame probe and steady window, a parse scene its times', () => {
    const frames = {
        raf: [0, 8.3, 16.7],
        script: [1, 1, 1],
        main: [2, 2, 2],
        input: 0,
    }
    const drag = {
        scene: 'opt_follow_drag_n50_b0',
        signal: 'position',
        fastMs: 1500,
        frames,
        steadyFromMs: 150,
    }
    assert.deepEqual(shapeProblems(drag), [])
    assert.deepEqual(shapeProblems({ ...drag, frames: undefined }), [
        'no frame probe',
    ])
    assert.deepEqual(shapeProblems({ ...drag, steadyFromMs: undefined }), [
        'a frame probe without its steady window',
    ])
    assert.deepEqual(
        shapeProblems({ ...drag, frames: { ...frames, main: [2, 2] } }),
        ['a frame probe whose lists differ in length']
    )
    assert.deepEqual(
        shapeProblems({
            scene: 'raf_probe',
            signal: 'position',
            fastMs: 0,
            frames,
        }),
        ['an unexpected frame probe']
    )
    const parse = {
        scene: 'opt_parse_layout',
        signal: 'position',
        fastMs: 0,
        parse: { bundle: 'layout', bytes: 10, constructMs: 1, firstCallMs: 1 },
    }
    assert.deepEqual(shapeProblems(parse), [])
    assert.deepEqual(shapeProblems({ ...parse, parse: undefined }), [
        'no parse times',
    ])
})

test('the optimization gate: a retarget scene is probed and marked at the retarget, and blocked after it unless the block is 0 ms', () => {
    for (const retarget of ['replace', 'compose'])
        for (const ms of [0, 50, 120]) {
            const name = `opt_follow_retarget_${retarget}_block${ms}`
            assert.ok((OPTIMIZATION_SCENES as readonly string[]).includes(name))
            assert.deepEqual(SCENE_SHAPES[name], {
                signal: 'position',
                motion: true,
                probe: true,
                cold: true,
                mark: true,
                ...(ms > 0 ? { block: 'late' } : {}),
            })
        }
    const frames = {
        raf: [150, 158.3, 166.7],
        script: [1, 1, 1],
        main: [2, 2, 2],
        input: 0,
    }
    const unblocked = {
        scene: 'opt_follow_retarget_compose_block0',
        signal: 'position',
        fastMs: 560,
        fastAfterMarkMs: 410,
        markEpoch: 150,
        frames,
        steadyFromMs: 150,
    }
    assert.deepEqual(shapeProblems(unblocked), [])
    assert.deepEqual(shapeProblems({ ...unblocked, markEpoch: undefined }), [
        'no mark instant',
    ])
    assert.deepEqual(
        shapeProblems({ ...unblocked, blockMs: 0, blockEpoch: [150, 150] }),
        ['an unexpected block']
    )
    const blocked = {
        ...unblocked,
        scene: 'opt_follow_retarget_replace_block120',
        fastMs: 680,
        markEpoch: 270,
        blockMs: 120,
        blockEpoch: [150, 270],
        steadyFromMs: 270,
    }
    assert.deepEqual(shapeProblems(blocked), [])
    assert.deepEqual(shapeProblems({ ...blocked, blockEpoch: undefined }), [
        'no block instants',
    ])
    assert.deepEqual(shapeProblems({ ...blocked, blockAt: 'start' }), [
        'block at start, not late',
    ])
    assert.deepEqual(shapeProblems({ ...blocked, frames: undefined }), [
        'no frame probe',
    ])
})
