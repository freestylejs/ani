/** What a definition comes to, without playing it. */
import { rejectEach } from './aims'
import { wayOf } from './core'
import { isFields, Node } from './node'

/** The value a motion of one key ends with. What never ends counts by the end of a turn. */
function leafOf(motion: Node, how: ReturnType<typeof wayOf>): unknown {
    if (motion.read === null) return motion.body
    const { steps, cycle } = motion.read(motion, how).keys[0]?.[1] ?? {
        steps: [],
        cycle: null,
    }
    return (cycle?.steps.at(-1) ?? steps.at(-1))?.to
}

/** The values a motion of one item leaves the keys it names with. */
export function endOf(
    motion: unknown,
    transition?: unknown
): Record<string, unknown> {
    const how = wayOf(transition)
    const end: Record<string, unknown> = {}
    if (motion instanceof Node && motion.deal !== null) rejectEach()
    if (motion instanceof Node && motion.read !== null) {
        for (const [key, { steps, cycle }] of motion.read(motion, how).keys)
            end[key] = (cycle?.steps.at(-1) ?? steps.at(-1))?.to
        return end
    }
    const fields = motion instanceof Node ? motion.body : motion
    if (isFields(fields))
        for (const key in fields) {
            const field = fields[key]
            if (field === undefined) continue
            end[key] = field instanceof Node ? leafOf(field, how) : field
        }
    return end
}
