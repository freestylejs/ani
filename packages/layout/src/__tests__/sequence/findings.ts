/**
 * Engine findings of the generator (P2 2.A): disagreements between the model
 * (ARCHITECTURE) and the engine, reported to the director with a minimized
 * row and not fixed here. Each is recognized precisely, so the generated
 * tiers stay a gate for everything else, and each keeps an `it.fails` row in
 * `findings.test.ts` that turns red the day the engine is fixed.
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
        id: 'F1',
        summary:
            "a take() of a second element in the same task as a held element's move() delays that move by one frame: the next frame draws the held element at its previous offset, not at take point + offset (§5.10 'move … applied at the next frame')",
        ctx: 'K1',
        ops: [['take', 'b'], ['f60'], ['move', 'b'], ['take', 'a'], ['f60']],
        invariant: 'I8',
        matches(ops, v) {
            if (v.invariant !== 'I8' || !v.detail.startsWith('held origin'))
                return false
            if (!isFrame(ops[v.at])) return false
            // since the previous frame: a move of the subject, then a take of another
            let moved = false
            for (let i = v.at - 1; i >= 0 && !isFrame(ops[i]); i--) {
                const op = ops[i]!
                if (op[0] === 'take' && op[1] !== v.subject && !moved) {
                    for (let j = i - 1; j >= 0 && !isFrame(ops[j]); j--)
                        if (ops[j]![0] === 'move' && ops[j]![1] === v.subject)
                            moved = true
                }
            }
            return moved
        },
    },
    {
        id: 'F3',
        summary:
            "a held element's own resize in place (no capture, §5.10) in the same frame as its move(), in either order, delays that move by one frame: the next frame draws it at its previous offset, not at take point + offset",
        ctx: 'K1',
        ops: [
            ['take', 'a'],
            ['f60'],
            ['move', 'a'],
            ['c.resize', 'a'],
            ['f60'],
            ['f60'],
        ],
        invariant: 'I8',
        matches(ops, v) {
            if (v.invariant !== 'I8' || !v.detail.startsWith('held origin'))
                return false
            if (!isFrame(ops[v.at])) return false
            // a move and an own resize of the subject since the previous frame, in either order
            let resized = false
            let moved = false
            for (let i = v.at - 1; i >= 0 && !isFrame(ops[i]); i--) {
                const op = ops[i]!
                if (
                    (op[0] === 'c.resize' || op[0] === 'c.centred') &&
                    op[1] === v.subject
                )
                    resized = true
                if (op[0] === 'move' && op[1] === v.subject) moved = true
            }
            return resized && moved
        },
    },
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
        id: 'F7',
        summary:
            'a painted hold released (or cancelled) in the same task as its own resize in place lands with no motion: the next frame draws it at its new A, a 25 px origin step from the held point the last frame drew (§5.10: a resize in place keeps the origin at H; the landing runs from there)',
        ctx: 'K1',
        ops: [
            ['take', 'a'],
            ['f60'],
            ['c.resize', 'a'],
            ['release', 'a', 0],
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
            for (let i = end - 1; i >= 0 && !isFrame(ops[i]); i--)
                if (
                    (ops[i]![0] === 'c.resize' || ops[i]![0] === 'c.centred') &&
                    ops[i]![1] === v.subject
                )
                    return true
            return false
        },
    },
    {
        id: 'F8',
        summary:
            "a hold's own resize in place and its release or cancel in the same task (no frame between, so the hold never took the resize in), then a later uncaptured paint-only change of any participant: the development check warns ANI_DEV_LAYOUT_UNCAPTURED for the held element's resize (-50 × 0 px), which no uncaptured change caused. The CP1-J-001 class (a held-only batch discarded before its wasHeld marking), with F7's jump as its trigger",
        ctx: 'K1',
        ops: [
            ['take', 'c'],
            ['c.resize', 'c'],
            ['cancel', 'c'],
            ['c.style', 'b'],
        ],
        invariant: 'I7',
        matches(ops, v) {
            if (
                v.invariant !== 'I7' ||
                !v.detail.includes('ANI_DEV_LAYOUT_UNCAPTURED')
            )
                return false
            for (let i = 0; i < v.at; i++) {
                const op = ops[i]!
                if (op[0] !== 'release' && op[0] !== 'cancel') continue
                for (let j = i - 1; j >= 0 && !isFrame(ops[j]); j--)
                    if (
                        (ops[j]![0] === 'c.resize' ||
                            ops[j]![0] === 'c.centred') &&
                        ops[j]![1] === op[1]
                    )
                        return true
            }
            return false
        },
    },
    {
        id: 'F9',
        summary:
            'a move() no frame has drawn, then an empty capture and flush, then release or cancel: the landing starts at take point + offset (a 7 px step on its first frame) where without the flush it starts at the presented box, as §4.5 says for a hold no frame has drawn',
        ctx: 'K1',
        ops: [
            ['f60'],
            ['take', 'a'],
            ['move', 'a'],
            ['capture'],
            ['flush'],
            ['cancel', 'a'],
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
            // since its take, no frame, and a move then a flush
            let flushed = false
            for (let i = end - 1; i >= 0; i--) {
                const op = ops[i]!
                if (isFrame(op)) return false
                if (op[0] === 'flush') flushed = true
                if (op[0] === 'move' && op[1] === v.subject && flushed)
                    return true
                if (op[0] === 'take' && op[1] === v.subject) return false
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
        id: 'F11',
        summary:
            "a held node's own resize in place and a layoutKey change in one task (the key invalidates that hold), then a take and move of its rider: stats.holds keeps counting one hold after every handle has ended and the run is idle (a leaked hold)",
        ctx: 'K2',
        ops: [
            ['take', 'P'],
            ['c.centred', 'P'],
            ['key', 'P'],
            ['take', 'r1'],
            ['move', 'r1'],
            ['f60'],
        ],
        invariant: 'I6',
        // the leaked hold keeps its owned writes (I5 at idle)
        poison: true,
        matches(ops, v) {
            if (
                v.invariant !== 'I6' ||
                !/^stats\.holds|hold\(s\) left at idle/.test(v.detail)
            )
                return false
            for (let k = 0; k < ops.length && k <= v.at; k++) {
                if (ops[k]![0] !== 'key') continue
                const x = ops[k]![1]
                // an own resize of the keyed node in the key's task, during its hold
                let resized = false
                for (let i = k - 1; i >= 0 && !isFrame(ops[i]); i--) {
                    const op = ops[i]!
                    if (
                        (op[0] === 'c.resize' || op[0] === 'c.centred') &&
                        op[1] === x
                    )
                        resized = true
                }
                if (
                    resized &&
                    ops
                        .slice(0, k)
                        .some((op) => op[0] === 'take' && op[1] === x)
                )
                    return true
            }
            return false
        },
    },
    {
        id: 'F12',
        summary:
            "a rider taken while its parent's layout re-plan runs (P's class or size), then released or cancelled: the landing's first frames draw the rider at a distorted size (120×35.1 for 120×40; 152.2 wide for 120), as if its correction for the parent's running scale were dropped at the release",
        ctx: 'K2',
        ops: [
            ['capture'],
            ['c.class', 'P'],
            ['flush'],
            ['take', 'r1'],
            ['f60'],
            ['cancel', 'r1'],
        ],
        invariant: 'I2',
        matches(ops, v) {
            if (v.invariant !== 'I2' || !/^(release|cancel)\(/.test(v.detail))
                return false
            if (v.subject !== 'r1' && v.subject !== 'r2') return false
            let take = -1
            for (let i = Math.min(v.at, ops.length - 1); i >= 0; i--)
                if (ops[i]![0] === 'take' && ops[i]![1] === v.subject) {
                    take = i
                    break
                }
            if (take < 0) return false
            let elapsed = 0
            for (let i = take - 1; i >= 0 && elapsed < 300; i--) {
                const op = ops[i]!
                if (isFrame(op)) elapsed += FRAME_MS[op[0] as 'f60']
                if (
                    op[0].startsWith('c.') &&
                    op[0] !== 'c.style' &&
                    op[1] === 'P'
                )
                    return true
            }
            return false
        },
    },
    {
        id: 'F4',
        summary:
            'during a running crossfade, a take() of a participant whose layoutKey changed at the previous flush makes the next frame abort with internal-error (RangeError: Maximum call stack size exceeded, solve.ts boxAt ↔ seenFrom); the frame is lost and the follower is left off its lead. The same shape with a layout change of the keyed node hangs (F5), so after a handoff the model takes nothing once a key has run; this row runs without the guards',
        ctx: 'K3',
        ops: [
            ['capture'],
            ['handoff', 'L0'],
            ['flush'],
            ['key', 's'],
            ['capture'],
            ['flush'],
            ['take', 's'],
            ['f60'],
        ],
        invariant: 'I7',
        poison: true,
        matches(_ops, v) {
            return (
                v.invariant === 'I7' &&
                v.detail.includes('Maximum call stack size exceeded')
            )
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
    {
        id: 'F5',
        summary:
            "in K2 a nested rider's layout change (class, resize, move) flushed while any element is held, or landing from a release with velocity (row [take s, jank, release s v1, f60, capture, c.class r2, flush, f60]), never returns from the next frame; so does any flush while a moved rider is held beside another hold (row [take s, take r1, move r1, capture, flush, f60]): scope.ts epochLayers walks a frame-node parent chain that loops (stack: frameBoundary → step → solveNodes → layersOf → epochLayers). Further rows: [take r1, move r1, f120, cancel r1, key r2, c.move P, flush, jank, capture, c.centred P, flush, jank] (K2, a rider's landing and a key); [key L0, c.resize L0, take s] (K3); [take s, capture, handoff L0, flush, key s, c.style s, f60, capture, c.centred s, flush, take s, f60, release s v1, f60] (K3, F4's shape hanging instead of overflowing). A synchronous hang cannot be observed in-process, so the model keeps the generator off these shapes (model.ts f5, f5Take, keySensitive) and a watchdog (watchdog.ts) turns any other into a printed HANG row",
        ctx: 'K2',
        ops: [
            ['take', 's'],
            ['capture'],
            ['c.class', 'r1'],
            ['flush'],
            ['f60'],
        ],
        invariant: 'hang',
        matches() {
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
