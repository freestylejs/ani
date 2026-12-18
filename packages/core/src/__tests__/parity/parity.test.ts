import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as waapiFake from '~/ani/waapi/__tests__/waapi_fake'
import * as core from '~/index'
import { resetDefaultClock } from '~/loop/clock'
import { runParity } from './scenarios'

/**
 * Byte parity with the engine before the efficiency work: every scenario's
 * log (each style write, value, velocity, payload, promise result, WAAPI
 * keyframe and physics reading, as text) hashes to the digest recorded from
 * that engine (`bench/parity/record.mjs`). A digest that differs is a change
 * of observable output, however small.
 */

interface Digest {
    lines: number
    sha256: string
}

const golden = JSON.parse(
    readFileSync(new URL('./golden.json', import.meta.url), 'utf8')
) as { engine: string | null; scenarios: Record<string, Digest> }

const digests: Record<string, Digest> = {}

beforeAll(async () => {
    const logs = await runParity({
        ...core,
        __waapiFake: waapiFake,
        __vi: vi,
        resetDefaultClock,
    })
    for (const [name, lines] of Object.entries(logs)) {
        digests[name] = {
            lines: lines.length,
            sha256: createHash('sha256').update(lines.join('\n')).digest('hex'),
        }
    }
})

describe(`byte parity with ${golden.engine ?? 'the recorded engine'}`, () => {
    it('runs exactly the recorded scenarios', () => {
        expect(Object.keys(digests)).toEqual(Object.keys(golden.scenarios))
    })

    for (const [name, digest] of Object.entries(golden.scenarios)) {
        it(name, () => {
            expect(digests[name]).toEqual(digest)
        })
    }
})
