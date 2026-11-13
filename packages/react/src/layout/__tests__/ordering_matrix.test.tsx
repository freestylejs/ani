// @vitest-environment jsdom

// P2 2.B, logic W3: the ordering matrix. The six sibling units of the adapter's
// lifecycle (a presence P, participants X and Y, a portal participant Q, a
// Suspense participant Z, a nested presence N) are mounted in all 720 sibling
// orders, with StrictMode on and off, as an initial mount, a later Suspense
// reveal and a later mount of the set into an empty group. Every case must keep
//   I4  every flush has its capture (zero capture-less flushes),
//   I5  every participant's `style` is byte-identical after the unmount,
//   I7  zero console output and zero engine diagnostics,
//   and as many captures as flushes (no orphan capture, no call into a
//   disposed group).
// The React version under test is the one `react` resolves to: 19 by default,
// 18.3 through a vitest config aliasing `react` and `react-dom` (see the report).

import { version } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    listen,
    permutations,
    run,
    type Scenario,
    UNITS,
    violations,
} from './ordering_harness'

vi.mock('@freestylejs/ani-layout', async (original) => {
    const { wrapLayout } = await import('./ordering_tally')
    return wrapLayout(
        await original<typeof import('@freestylejs/ani-layout')>()
    )
})

afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

const ORDERS = permutations(UNITS)
const FAILURES_SHOWN = 5

describe(`adapter ordering matrix (React ${version})`, () => {
    it('has 720 distinct sibling orders', () => {
        expect(ORDERS).toHaveLength(720)
        expect(new Set(ORDERS.map((order) => order.join(''))).size).toBe(720)
    })

    // chunks keep every test far below the hang detector (no per-test timeout)
    const CHUNK = 60
    const chunks = Array.from(
        { length: ORDERS.length / CHUNK },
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
        )('keeps I4, I5, I7, one registration per participant and captures == flushes in orders %i..+59', async (from) => {
            const warn = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            const error = vi
                .spyOn(console, 'error')
                .mockImplementation(() => undefined)
            const failing: string[] = []
            for (const order of ORDERS.slice(from, from + CHUNK)) {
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
                `${failing.length}/${CHUNK} orders fail, e.g.\n${failing.slice(0, FAILURES_SHOWN).join('\n')}`
            ).toBe(0)
        })
    })
})
