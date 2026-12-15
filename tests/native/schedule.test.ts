// The session plan: sides interleaved by round, cold rounds followed by
// their warm runs, and a fresh page exactly when a job needs one.
//
//   node --test tests/native/schedule.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { OPTIMIZATION_SCENES } from './scene_shapes.ts'
import { jobId, jobTag, PageLoads, planJobs } from './schedule.ts'

test('without a base, each scene runs once per round in order; a cold scene adds its warm runs', () => {
    const jobs = planJobs({
        scenes: ['raf_probe', 'opt_raf_timeline_n300'],
        runs: 2,
        sides: ['head'],
        warm: 2,
    })
    assert.deepEqual(jobs.map(jobId), [
        'head:raf_probe#1',
        'head:opt_raf_timeline_n300#1 cold',
        'head:opt_raf_timeline_n300#1',
        'head:opt_raf_timeline_n300#2',
        'head:raf_probe#2',
        'head:opt_raf_timeline_n300#2 cold',
        'head:opt_raf_timeline_n300#3',
        'head:opt_raf_timeline_n300#4',
    ])
    assert.equal(jobTag(jobs[1]!), 'opt_raf_timeline_n300_cold1')
    assert.equal(jobTag(jobs[0]!), 'raf_probe_1')
})

test('with a base, the sides alternate which goes first, round by round', () => {
    const jobs = planJobs({
        scenes: ['raf_probe'],
        runs: 3,
        sides: ['base', 'head'],
        warm: 0,
    })
    assert.deepEqual(
        jobs.map((j) => j.side),
        ['base', 'head', 'head', 'base', 'base', 'head']
    )
    assert.equal(jobTag(jobs[0]!), 'base_raf_probe_1')
})

test("the optimization session runs each block's replace and compose retarget scenes back to back, cold then warm on each side", () => {
    const retargets = OPTIMIZATION_SCENES.filter((scene) =>
        scene.startsWith('opt_follow_retarget_')
    )
    assert.deepEqual(retargets, [
        'opt_follow_retarget_replace_block0',
        'opt_follow_retarget_compose_block0',
        'opt_follow_retarget_replace_block50',
        'opt_follow_retarget_compose_block50',
        'opt_follow_retarget_replace_block120',
        'opt_follow_retarget_compose_block120',
    ])
    const jobs = planJobs({
        scenes: retargets.slice(4),
        runs: 1,
        sides: ['base', 'head'],
        warm: 1,
    })
    assert.deepEqual(jobs.map(jobId), [
        'base:opt_follow_retarget_replace_block120#1 cold',
        'base:opt_follow_retarget_replace_block120#1',
        'head:opt_follow_retarget_replace_block120#1 cold',
        'head:opt_follow_retarget_replace_block120#1',
        'base:opt_follow_retarget_compose_block120#1 cold',
        'base:opt_follow_retarget_compose_block120#1',
        'head:opt_follow_retarget_compose_block120#1 cold',
        'head:opt_follow_retarget_compose_block120#1',
    ])
})

test('the plan refuses runs, warm or sides that make no sense, and unknown scenes', () => {
    const ok = {
        scenes: ['raf_probe'],
        runs: 1,
        sides: ['head'] as const,
        warm: 0,
    }
    assert.throws(() => planJobs({ ...ok, runs: 0 }))
    assert.throws(() => planJobs({ ...ok, warm: -1 }))
    assert.throws(() => planJobs({ ...ok, sides: [] }))
    assert.throws(() => planJobs({ ...ok, sides: ['head', 'head'] }))
    assert.throws(
        () => planJobs({ ...ok, scenes: ['nope'] }),
        /unknown scene nope/
    )
})

test('a page is loaded for a cold job once the page has run one, and for the other side', () => {
    const loads = new PageLoads()
    const job = (side: 'head' | 'base', cold: boolean) => ({
        scene: 'opt_raf_timeline_n300',
        run: 1,
        side,
        cold,
    })
    // the first page is the head's, fresh: a head cold job runs in it
    assert.equal(loads.before(job('head', true)), undefined)
    loads.ran()
    assert.equal(loads.before(job('head', false)), undefined)
    loads.ran()
    // a second cold job needs a fresh page
    assert.deepEqual(loads.before(job('head', true)), { load: 1, side: 'head' })
    loads.ran()
    // the base's job needs the base's bundle
    assert.deepEqual(loads.before(job('base', false)), {
        load: 2,
        side: 'base',
    })
    assert.equal(loads.sideOf(2), 'base')
    assert.equal(loads.sideOf(9), undefined)
    assert.deepEqual(loads.current, { load: 2, side: 'base' })
})
