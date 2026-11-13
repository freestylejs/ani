/**
 * Open engine findings of the generator (P2 2.A): disagreements between the
 * model (ARCHITECTURE) and the engine, each with its minimized row. Each is
 * recognized precisely, so the generated tiers stay a gate for everything
 * else, and each keeps an `it.fails` row in `seq_rows.test.ts` that turns red
 * the day the engine is fixed; its row then moves to the regression rows and
 * its entry leaves this list (F1, F3, F4, F5, F7, F8, F9, F11, F12 did).
 */
import { type ContextId, FRAME_MS, type Op, type Violation } from './types'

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

const isFrame = (op: Op | undefined) =>
    op !== undefined &&
    (op[0] === 'f60' || op[0] === 'f120' || op[0] === 'jank')

export const FINDINGS: readonly Finding[] = [
    {
        id: 'F6',
        summary:
            "a held element's own resize in place, a capture and flush in the same task, then any later resize or re-layout in place of the same hold: the held element leaves take point + offset (14.6 px easing back over the next frames when the second resize is in the same task; 87.6 px for a c.centred after a frame) instead of staying on the pointer (§5.10); in K3 the flush alone leaves the held lead at 135 × 160, its resize applied twice (presented 180 × 160; row [take L0, c.resize L0, capture, flush, f60])",
        ctx: 'K1',
        ops: [
            ['take', 'a'],
            ['c.resize', 'a'],
            ['capture'],
            ['flush'],
            ['c.resize', 'a'],
            ['f60'],
        ],
        invariant: 'I8',
        // the hold's size is left wrong: what the element does next follows from it
        poison: true,
        matches(ops, v) {
            if (v.invariant !== 'I8') return false
            const size = v.detail.startsWith('held size')
            if (!size && !v.detail.startsWith('held origin')) return false
            const resize = (op: Op) =>
                (op[0] === 'c.resize' || op[0] === 'c.centred') &&
                op[1] === v.subject
            let take = -1
            for (let i = 0; i < v.at; i++)
                if (ops[i]![0] === 'take' && ops[i]![1] === v.subject) take = i
            if (take < 0) return false
            // resize and flush of the subject with no frame between, then a resize
            let stage = 0
            for (let i = take + 1; i < v.at; i++) {
                const op = ops[i]!
                if (isFrame(op)) {
                    if (stage === 1) stage = 0
                } else if (stage === 0 && resize(op)) stage = 1
                else if (stage === 1 && op[0] === 'flush') {
                    if (size) return true
                    stage = 2
                } else if (stage === 2 && resize(op)) return true
            }
            return false
        },
    },
    {
        id: 'F10',
        summary:
            "a take() of a node whose re-plan with a size change is running (c.centred, c.resize, c.class): later frames of the hold draw its origin 7–27 px off take point + offset (25–27 px, half the width change, when its own resize in place follows; 20 px after the size track ends with only a move), as if the size were taken in about the box's left edge instead of its origin (§5.10). The model holds the origin; the director should confirm which side is wrong",
        ctx: 'K1',
        ops: [
            ['capture'],
            ['c.centred', 'c'],
            ['flush'],
            ['take', 'c'],
            ['c.resize', 'c'],
            ['f60'],
        ],
        invariant: 'I8',
        matches(ops, v) {
            if (v.invariant !== 'I8' || !v.detail.startsWith('held origin'))
                return false
            let take = -1
            for (let i = 0; i < v.at; i++)
                if (ops[i]![0] === 'take' && ops[i]![1] === v.subject) take = i
            if (take < 0) return false
            // its take caught a running size re-plan: a size commit of the subject
            // flushed less than its 300 ms timing track before the take
            let elapsed = 0
            let centred = false
            for (let i = take - 1; i >= 0 && elapsed < 300; i--) {
                const op = ops[i]!
                if (isFrame(op)) elapsed += FRAME_MS[op[0] as 'f60']
                if (
                    (op[0] === 'c.centred' ||
                        op[0] === 'c.resize' ||
                        op[0] === 'c.class') &&
                    op[1] === v.subject
                )
                    centred = true
            }
            return centred
        },
    },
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
