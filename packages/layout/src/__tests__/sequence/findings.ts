/**
 * Open engine findings of the generator (P2 2.A): disagreements between the
 * model (ARCHITECTURE) and the engine, each with its minimized row. Each is
 * recognized precisely, so the generated tiers stay a gate for everything
 * else, and each keeps an `it.fails` row in `seq_rows.test.ts` that turns red
 * the day the engine is fixed; its row then moves to the regression rows and
 * its entry leaves this list (F1–F12, F14 and F17 did; F13 and F18 were harness defects).
 */
import type { ContextId, Op, Violation } from './types'

export interface Finding {
    readonly id: string
    readonly summary: string
    readonly ctx: ContextId
    /** The minimized row. */
    readonly ops: readonly Op[]
    readonly invariant: string
    /** Everything the run reports from this violation on is its consequence. */
    readonly poison?: boolean
    matches(ops: readonly Op[], v: Violation): boolean
}

export const FINDINGS: readonly Finding[] = [
    {
        id: 'F16',
        summary:
            "a handoff whose nested shared rider is re-planning (L0p's own layout change), with a long first frame (jank, 120 ms): the nested pair's coverage dips to 0.87–0.90 for that frame and the next ones (I1 needs 0.99), as if the lead's fade and the follower's fade advanced by different first-frame times (§4.5 cap)",
        ctx: 'K3',
        ops: [
            ['capture'],
            ['c.centred', 'L0p'],
            ['flush'],
            ['f60'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
            ['jank'],
        ],
        invariant: 'I1',
        matches(ops, v) {
            if (
                v.invariant !== 'I1' ||
                !v.detail.startsWith('shared-pair coverage')
            )
                return false
            // the first frame after a handoff's flush was a jank
            for (let i = 0; i < ops.length; i++) {
                if (ops[i]![0] !== 'handoff') continue
                let j = i + 1
                while (j < ops.length && ops[j]![0] !== 'flush') j++
                if (ops[j + 1]?.[0] === 'jank' && v.at >= j + 1) return true
            }
            return false
        },
    },
]

/** The finding a violation belongs to, if any. */
export function findingOf(ops: readonly Op[], v: Violation): Finding | null {
    return FINDINGS.find((f) => f.matches(ops, v)) ?? null
}

/**
 * The violations no finding explains; `known` counts the findings met. A
 * poisoning finding (an aborted frame) explains everything from its op on.
 */
export function unexplained(
    ops: readonly Op[],
    violations: readonly Violation[],
    known: Map<string, number>
): Violation[] {
    let poisonAt = Number.POSITIVE_INFINITY
    let poisoner: Finding | null = null
    for (const v of violations) {
        const f = findingOf(ops, v)
        if (f?.poison && v.at < poisonAt) {
            poisonAt = v.at
            poisoner = f
        }
    }
    return violations.filter((v) => {
        const f = findingOf(ops, v) ?? (v.at >= poisonAt ? poisoner : null)
        if (f) known.set(f.id, (known.get(f.id) ?? 0) + 1)
        return f === null
    })
}
