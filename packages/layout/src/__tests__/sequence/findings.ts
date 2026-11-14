/**
 * Open engine findings of the generator (P2 2.A): disagreements between the
 * model (ARCHITECTURE) and the engine, each with its minimized row. Each is
 * recognized precisely, so the generated tiers stay a gate for everything
 * else, and each keeps an `it.fails` row in `seq_rows.test.ts` that turns red
 * the day the engine is fixed; its row then moves to the regression rows and
 * its entry leaves this list (F1–F12 and F17 did; F13 was a harness defect).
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

const isFrame = (op: Op | undefined) =>
    op !== undefined &&
    (op[0] === 'f60' || op[0] === 'f120' || op[0] === 'jank')

export const FINDINGS: readonly Finding[] = [
    {
        id: 'F18',
        summary:
            "a held lead's own resize in place, then cancel (or release) and a handoff before the next flush: the engine takes the handoff's B from the new layout box, not the last painted box (§4.5). With no frame between, L1p starts 29 px right of where L0p was last painted and L1 58 px narrower than L0's painted box; with one frame of the landing between (seed 2146), the engine paints the same frame and misses the landing's painted box by 1.2–3.9 px. The engine's output does not change with the frame, so B ignores what was painted. Same numbers on 2cc1395 and on p2f 8b69c5d",
        ctx: 'K3',
        ops: [
            ['take', 'L0'],
            ['f60'],
            ['c.resize', 'L0'],
            ['cancel', 'L0'],
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
        ],
        invariant: 'I2',
        matches(ops, v) {
            if (v.invariant !== 'I2' || !v.detail.startsWith('handoff '))
                return false
            // before the handoff, back to the last flush or take: a release or cancel after an own resize
            for (let i = 0; i < ops.length && i <= v.at; i++) {
                if (ops[i]![0] !== 'handoff') continue
                let released = false
                for (let j = i - 1; j >= 0; j--) {
                    const op = ops[j]!
                    if (op[0] === 'flush' || op[0] === 'take') break
                    if (op[0] === 'release' || op[0] === 'cancel')
                        released = true
                    if (
                        released &&
                        (op[0] === 'c.resize' || op[0] === 'c.centred')
                    )
                        return true
                }
            }
            return false
        },
    },
    {
        id: 'F14',
        summary:
            "a painted hold's two resizes in place in one task that leave its size as it was but move its layout (c.resize then c.centred), then cancel or release in that task: the next frame draws it at its new A, a 298 px jump, with no landing from the last painted box (§4.5, 2f78c38's rule for one resize holds)",
        ctx: 'K1',
        ops: [
            ['f60'],
            ['take', 'a'],
            ['c.resize', 'a'],
            ['c.centred', 'a'],
            ['cancel', 'a'],
            ['f60'],
        ],
        invariant: 'I2',
        matches(ops, v) {
            if (v.invariant !== 'I2' || !/^(release|cancel)\(/.test(v.detail))
                return false
            let end = -1
            for (let i = Math.min(v.at, ops.length - 1); i >= 0; i--)
                if (
                    (ops[i]![0] === 'release' || ops[i]![0] === 'cancel') &&
                    ops[i]![1] === v.subject
                ) {
                    end = i
                    break
                }
            let changes = 0
            for (let i = end - 1; i >= 0 && !isFrame(ops[i]); i--)
                if (
                    (ops[i]![0] === 'c.resize' || ops[i]![0] === 'c.centred') &&
                    ops[i]![1] === v.subject
                )
                    changes += 1
            return changes >= 2
        },
    },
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
