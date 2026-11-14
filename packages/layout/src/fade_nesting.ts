/**
 * Nested crossfade pairs (§5.8 Nested pairs): which fades take an enclosing
 * pair's fade clock. Pure: indices only, no DOM, no clock.
 *
 * Opacities multiply down the tree, so a pair whose lead sits inside another
 * pair's lead (and whose followers sit inside that pair's followers) is drawn
 * at `L_inner · L_outer` against `F_inner · F_outer`. Coverage stays 1 only
 * while every `in` phase completes before any `out` phase begins, which holds
 * at every frame exactly when both pairs run on one fade clock.
 */

export interface FadeNode {
    /** Index of the nearest participant ancestor, or -1. Parents come first. */
    readonly parent: number
    /** Its live fade's role, or `null` without one. */
    readonly role: 'lead' | 'follower' | null
    /** A follower's lead index, else -1. */
    readonly leadOf: number
    /** A lead whose fade starts in this flush (only a new pair is aligned). */
    readonly fresh: boolean
}

/**
 * For every node, the index of the lead whose fade clock it takes, or -1.
 * A fresh lead takes the clock of its nearest fading lead ancestor when each
 * of its followers has a follower of that ancestor's pair above it; its
 * followers take the same clock. Leads are visited parents first, so a pair
 * nested two deep takes the outermost clock through its parent's.
 */
export function enclosingFades(nodes: readonly FadeNode[]): Int32Array {
    const clockOf = new Int32Array(nodes.length).fill(-1)
    const followersOf = new Map<number, number[]>()
    nodes.forEach((node, i) => {
        if (node.role !== 'follower' || node.leadOf < 0) return
        const list = followersOf.get(node.leadOf)
        if (list) list.push(i)
        else followersOf.set(node.leadOf, [i])
    })
    nodes.forEach((node, i) => {
        if (node.role !== 'lead' || !node.fresh) return
        const followers = followersOf.get(i)
        if (!followers) return
        let outer = node.parent
        while (outer >= 0 && nodes[outer]!.role !== 'lead') {
            outer = nodes[outer]!.parent
        }
        if (outer < 0) return
        const enclosed = followers.every((f) =>
            hasFollowerAncestorOf(nodes, f, outer)
        )
        if (!enclosed) return
        const clock = clockOf[outer]! >= 0 ? clockOf[outer]! : outer
        clockOf[i] = clock
        for (const f of followers) clockOf[f] = clock
    })
    return clockOf
}

function hasFollowerAncestorOf(
    nodes: readonly FadeNode[],
    i: number,
    lead: number
): boolean {
    for (let k = nodes[i]!.parent; k >= 0; k = nodes[k]!.parent) {
        const node = nodes[k]!
        if (node.role === 'follower' && node.leadOf === lead) return true
    }
    return false
}
