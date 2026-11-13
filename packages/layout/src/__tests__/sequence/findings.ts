/**
 * Open engine findings of the generator (P2 2.A): disagreements between the
 * model (ARCHITECTURE) and the engine, each with its minimized row. Each is
 * recognized precisely, so the generated tiers stay a gate for everything
 * else, and each keeps an `it.fails` row in `seq_rows.test.ts` that turns red
 * the day the engine is fixed; its row then moves to the regression rows and
 * its entry leaves this list (F1, F3–F12 did).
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
        id: 'F2',
        summary:
            'under reduced motion a layoutId handoff whose old lead exits under presence, flushed right after its capture, warns ANI_DEV_LAYOUT_DUPLICATE_ID ("card" and "photo") and ANI_DEV_LAYOUT_STALE and reports capture-less-flush for the new nested rider: the presence \'jump\' exit ends before the flush, so the old lead is no follower and the new pair is planned as if uncaptured (§5.8 says a \'jump\' pair keeps its follower at opacity 0)',
        ctx: 'K3',
        ops: [['reduced'], ['capture'], ['handoff', 'L0'], ['flush'], ['f60']],
        invariant: 'I7',
        // the old lead stays a live participant (a held one stays held)
        poison: true,
        matches(ops, v) {
            if (v.invariant !== 'I7' && v.invariant !== 'I4') return false
            if (
                !/ANI_DEV_LAYOUT_DUPLICATE_ID|ANI_DEV_LAYOUT_STALE|capture-less-flush/.test(
                    v.detail
                )
            )
                return false
            // the flush of a capture window that holds a handoff under reduced motion
            if (ops[v.at]?.[0] !== 'flush') return false
            let reduced = false
            for (let i = 0; i < v.at; i++)
                if (ops[i]![0] === 'reduced') reduced = !reduced
            if (!reduced) return false
            for (let i = v.at - 1; i >= 0 && ops[i]![0] !== 'flush'; i--)
                if (ops[i]![0] === 'handoff') return true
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
