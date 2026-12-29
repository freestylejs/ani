// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
    compare,
    type Golden,
    pack,
    readGolden,
    writeGolden,
} from './motion_golden'
import { SCENARIOS } from './motion_traces'

/**
 * The beds on `ani.value` move exactly as their engines of before did. They
 * may differ by nothing but the rounding of a last printed digit, which a
 * number that sits on the half falls either way of.
 */
const writes = process.env.MOTION_GOLDEN === 'write'
const golden: Golden = writes ? {} : readGolden()

describe('the beds move as they did', () => {
    if (writes) {
        it('records them', async () => {
            for (const [name, record] of Object.entries(SCENARIOS))
                golden[name] = pack(await record())
            writeGolden(golden)
        })
        return
    }

    it('has every scenario on record', () => {
        expect(Object.keys(golden)).toEqual(Object.keys(SCENARIOS))
    })

    it.each(Object.keys(SCENARIOS))('%s', async (name) => {
        const { values, off } = compare(
            golden[name]!,
            pack(await SCENARIOS[name]!())
        )
        expect(off.filter(({ apart }) => apart > 1.001).slice(0, 5)).toEqual([])
        expect(values).toBeGreaterThan(100)
        // a half now and then, never a drift
        expect(off.length, off.map(({ line }) => line).join('\n')).toBeLessThan(
            values / 500
        )
    })
})
