/**
 * The jsdom tier's entry (design note §3): the pair matrix and the seeded
 * sequences of one vanilla context, each failure shrunk to a printed row.
 * Seeds `s` with `s mod 4` = the context's index belong to that context, so
 * the four entry files share one `ANI_SEQUENCE_SEEDS` budget.
 */
import { appendFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { runSequence } from './exec'
import { unexplained } from './findings'
import {
    type Case,
    pairCases,
    printRow,
    SEQUENCE_TIMEOUT_MS,
    seedBudget,
    seededCase,
    shrink,
} from './generate'
import { createJsdomPlatform } from './jsdom'
import type { Op, Violation } from './types'
import { watchdog } from './watchdog'

type Vanilla = 'K1' | 'K2' | 'K3' | 'K4'
const INDEX: Readonly<Record<Vanilla, number>> = { K1: 0, K2: 1, K3: 2, K4: 3 }

async function runOnce(
    c: { ctx: Vanilla; ops: readonly Op[] },
    firstOnly = false
) {
    const platform = createJsdomPlatform()
    watchdog().begin(`row(${JSON.stringify(c.ctx)}, ${JSON.stringify(c.ops)})`)
    try {
        return await runSequence(c.ctx, c.ops, platform, { firstOnly })
    } finally {
        watchdog().end()
        platform.dispose()
    }
}

/** Runs `cases`; returns the printed rows of the failures (first per invariant shrunk). */
async function runCases(
    cases: readonly Case[],
    replay: boolean
): Promise<{
    rows: string[]
    failures: number
    known: Map<string, number>
    ms: number
}> {
    const known = new Map<string, number>()
    const started = performance.now()
    const rows: string[] = []
    const shrunk = new Set<string>()
    let failures = 0
    const slow: [number, string][] = []
    for (const c of cases) {
        const ctx = c.ctx as Vanilla
        const t0 = performance.now()
        if (process.env.ANI_SEQUENCE_TRACE)
            appendFileSync(process.env.ANI_SEQUENCE_TRACE, `${c.id}\n`)
        const result = await runOnce({ ctx, ops: c.ops })
        slow.push([performance.now() - t0, `${c.id} ${result.frames}f`])
        let violations: readonly Violation[] = unexplained(
            c.ops,
            result.violations,
            known
        )
        if (replay && result.violations.length === 0) {
            const again = await runOnce({ ctx, ops: c.ops })
            if (again.hash !== result.hash)
                violations = [
                    {
                        invariant: 'I9',
                        subject: '-',
                        at: -1,
                        detail: `replay hash ${again.hash} ≠ ${result.hash}`,
                    },
                ]
        }
        if (violations.length === 0) continue
        failures += 1
        const v = violations[0]!
        const key = `${v.invariant}:${v.subject}`
        if (shrunk.has(key) || shrunk.size >= 4) {
            rows.push(
                `${c.id}: ${v.invariant} ${v.subject} @${v.at}: ${v.detail}`
            )
            continue
        }
        shrunk.add(key)
        const minimal =
            v.invariant === 'I9'
                ? c.ops
                : await shrink(
                      ctx,
                      c.ops,
                      v,
                      async (ops) =>
                          (await runOnce({ ctx, ops }, true)).violations
                  )
        rows.push(printRow(c, minimal, v))
        // the mutation gate needs the first kill only
        if (process.env.ANI_SEQUENCE_GATE) {
            const out = process.env.ANI_SEQUENCE_GATE_OUT
            if (out)
                appendFileSync(
                    out,
                    `${JSON.stringify({ case: c.id, invariant: v.invariant, subject: v.subject, detail: v.detail, ops: minimal })}\n`
                )
            break
        }
    }
    if (process.env.ANI_SEQUENCE_PROFILE)
        // biome-ignore lint/suspicious/noConsole: profiling
        console.log(
            slow
                .sort((x, y) => y[0] - x[0])
                .slice(0, 8)
                .map(([ms, id]) => `${ms.toFixed(1)} ${id}`)
                .join('\n')
        )
    return { rows, failures, known, ms: performance.now() - started }
}

export function sequenceSuite(ctx: Vanilla): void {
    const offsets: ('now' | 'mid')[] =
        process.env.ANI_SEQUENCE_OFFSETS === 'mid' ? ['mid'] : ['now', 'mid']

    it(
        `${ctx}: every ordered pair of the alphabet, at each offset, keeps I1–I8`,
        async () => {
            const cases = pairCases(ctx, offsets)
            const { rows, failures, known, ms } = await runCases(cases, false)
            // biome-ignore lint/suspicious/noConsole: the runtime record of the PR tier
            console.log(
                `[sequence] ${ctx} pairs: ${cases.length} cases, ${failures} failing, known findings ${JSON.stringify([...known])}, ${ms.toFixed(0)} ms`
            )
            expect(rows, rows.join('\n\n')).toEqual([])
        },
        SEQUENCE_TIMEOUT_MS
    )

    it(
        `${ctx}: seeded sequences keep I1–I9 (ANI_SEQUENCE_SEEDS)`,
        async () => {
            const { seeds, only } = seedBudget(process.env)
            const list: number[] = []
            if (only === null) {
                for (let s = 1; s <= seeds; s++)
                    if (s % 4 === INDEX[ctx]) list.push(s)
            } else if (only % 4 === INDEX[ctx]) list.push(only)
            const cases = list.map((s) => seededCase(ctx, s))
            const { rows, failures, known, ms } = await runCases(cases, true)
            // biome-ignore lint/suspicious/noConsole: the runtime record of the PR tier
            console.log(
                `[sequence] ${ctx} seeds: ${cases.length} cases, ${failures} failing, known findings ${JSON.stringify([...known])}, ${ms.toFixed(0)} ms`
            )
            expect(rows, rows.join('\n\n')).toEqual([])
        },
        SEQUENCE_TIMEOUT_MS
    )
}
