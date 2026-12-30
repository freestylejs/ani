// @vitest-environment jsdom

// P2 2.B, logic W3: the ordering matrix. The six sibling units of the adapter's
// lifecycle (a presence P, participants X and Y, a portal participant Q, a
// Suspense participant Z, a nested presence N) are mounted in sibling orders:
// all 720 with `ANI_ORDERING_FULL=1` (nightly), otherwise a deterministic
// covering family (the identity, its reverse, and enough orders for every
// ordered triple), with StrictMode on and off, as an initial mount, a later
// Suspense reveal and a later mount of the set into an empty group. Every case must keep
//   I4  every flush has its capture (zero capture-less flushes),
//   I5  every participant's `style` is byte-identical after the unmount,
//   I7  zero console output and zero engine diagnostics,
//   and as many captures as flushes (no orphan capture, no call into a
//   disposed group).
// The React version under test is the one `react` resolves to: 19 by default,
// 18.3 through `pnpm test:react18` (packages/react/vitest.react18.config.mts).

import { version } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    coveringFamily,
    listen,
    orderedTriples,
    permutations,
    run,
    type Scenario,
    UNITS,
    violations,
} from './ordering_harness'

vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const { wrapLayout } = await import('./ordering_tally')
    return wrapLayout(
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    )
})

afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

const ORDERS = permutations(UNITS)
const FAMILY = coveringFamily(ORDERS)
/** `ANI_ORDERING_FULL=1` (the nightly job): all 720 orders; otherwise the covering family. */
const FULL = process.env.ANI_ORDERING_FULL === '1'
const TIER = FULL ? ORDERS : FAMILY
const FAILURES_SHOWN = 5

describe(`adapter ordering matrix (React ${version}, ${TIER.length} orders)`, () => {
    it('has 720 distinct sibling orders', () => {
        expect(ORDERS).toHaveLength(720)
        expect(new Set(ORDERS.map((order) => order.join(''))).size).toBe(720)
    })

    it('the PR family covers every ordered pair and all 120 ordered triples', () => {
        const triples = new Set(
            FAMILY.flatMap((order) => orderedTriples(order))
        )
        expect(triples.size).toBe(
            UNITS.length * (UNITS.length - 1) * (UNITS.length - 2)
        )
        // the identity and its reverse are in the family: every ordered pair
        expect(FAMILY[0]).toEqual([...UNITS])
        expect(FAMILY[1]).toEqual([...UNITS].reverse())
        // far smaller than the full matrix, and deterministic
        expect(FAMILY.length).toBeLessThan(40)
        expect(coveringFamily(ORDERS)).toEqual(FAMILY)
    })

    // chunks keep every test far below the hang detector (no per-test timeout)
    const CHUNK = 60
    const chunks = Array.from(
        { length: Math.ceil(TIER.length / CHUNK) },
        (_, index) => index * CHUNK
    )
    const scenarios: Scenario[] = ['initial', 'reveal', 'toggle']
    describe.each(
        scenarios.flatMap((scenario) =>
            [false, true].map((strict) => ({ scenario, strict }))
        )
    )('$scenario, StrictMode $strict', ({ scenario, strict }) => {
        it.each(
            chunks
        )('keeps I4, I5, I7, one registration per participant and captures == flushes in orders %i..+59 of the tier', async (from) => {
            const warn = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            const error = vi
                .spyOn(console, 'error')
                .mockImplementation(() => undefined)
            const failing: string[] = []
            const orders = TIER.slice(from, from + CHUNK)
            for (const order of orders) {
                const noise = listen([warn, error])
                const observation = await run(order, strict, scenario)
                noise.stop()
                const found = violations(observation, noise, 4)
                warn.mockClear()
                error.mockClear()
                if (found.length > 0)
                    failing.push(`${order.join('')}: ${found.join('; ')}`)
            }
            expect(
                failing.length,
                `${failing.length}/${orders.length} orders fail, e.g.\n${failing.slice(0, FAILURES_SHOWN).join('\n')}`
            ).toBe(0)
        })
    })
})
