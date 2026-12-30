// Test-only: the sibling orders of the adapter ordering matrix (P2 2.B). They
// know no framework: Solid's matrix (`packages/solid`) is played in the same ones.

/** The six sibling units of logic W3. */
export const UNITS = ['P', 'X', 'Y', 'Q', 'Z', 'N'] as const
export type Unit = (typeof UNITS)[number]

export function permutations<T>(items: readonly T[]): T[][] {
    if (items.length <= 1) return [[...items]]
    return items.flatMap((item, index) =>
        permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
            (rest) => [item, ...rest]
        )
    )
}

/** Every ordered triple `abc` of units that occur in this order (a before b before c) in `order`. */
export function orderedTriples<T extends string>(
    order: readonly T[]
): string[] {
    const found: string[] = []
    for (let i = 0; i < order.length; i++) {
        for (let j = i + 1; j < order.length; j++) {
            for (let k = j + 1; k < order.length; k++) {
                found.push(`${order[i]}>${order[j]}>${order[k]}`)
            }
        }
    }
    return found
}

/**
 * The PR tier of the ordering matrix: the identity and its reverse (together
 * they cover every ordered pair), then, greedily and deterministically (most
 * uncovered triples first, ties to the earliest permutation), orders until every
 * ordered triple of units occurs in some order. Layout effects run in tree
 * order, so what an ordering can break is the relative order of two or three
 * units; the full 720 run when `ANI_ORDERING_FULL=1`.
 */
export function coveringFamily<T extends string>(all: readonly T[][]): T[][] {
    const uncovered = new Set(all.flatMap((order) => orderedTriples(order)))
    const family: T[][] = []
    const take = (order: T[]): void => {
        family.push(order)
        for (const triple of orderedTriples(order)) uncovered.delete(triple)
    }
    take([...all[0]!])
    take([...all[0]!].reverse())
    while (uncovered.size > 0) {
        let best = all[0]!
        let bestGain = -1
        for (const order of all) {
            const gain = orderedTriples(order).filter((t) =>
                uncovered.has(t)
            ).length
            if (gain > bestGain) {
                best = order
                bestGain = gain
            }
        }
        take([...best])
    }
    return family
}
