import assert from 'node:assert/strict'
import test from 'node:test'
import { generate } from './generator.ts'
import type { Op } from './ops.ts'
import { createRng } from './rng.ts'
import { type CoreModules, World } from './world.ts'

/** Runs `ops` for 200 frames; the values its subjects end with. */
async function run(core: CoreModules, ops: (world: World) => Iterable<Op>) {
    const world = new World({ core })
    const done: Op[] = []
    for (const op of ops(world)) {
        // a listener of the runner throws on purpose, which is not for here
        if (op.k === 'sub') continue
        world.exec(op)
        await world.settleAfter(op)
        done.push(op)
        if (world.frameNo >= 200) break
    }
    assert.equal(world.violation, null)
    return {
        done,
        values: JSON.stringify([...world.all()].map((s) => world.valuesOf(s))),
    }
}

test('a run replays from its op list alone', async () => {
    const dist = new URL('../../packages/core/dist/', import.meta.url)
    const core = {
        ...(await import(new URL('index.js', dist).href)),
        ...(await import(new URL('testing.js', dist).href)),
    } as CoreModules
    const { done, values } = await run(core, (world) =>
        generate(createRng(7), world, 20)
    )
    assert.ok(done.some((op) => op.k === 'to'))
    const again = JSON.parse(JSON.stringify(done)) as Op[]
    assert.equal((await run(core, () => again)).values, values)
})
