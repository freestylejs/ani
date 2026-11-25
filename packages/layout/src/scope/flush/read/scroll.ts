import { viewportFixed } from '../../../dom'
import { type IdHistory, leadChanges } from '../../../plan'
import type { Participant, Retained } from '../../model'
import { ancestorsAmong } from '../../read/root_watch'
import type { FlushEntry } from '../pass'

export function readScrollActive(
    entry: Pick<FlushEntry, 'scratch' | 'topology' | 'fresh'>,
    participants: { readonly document: Document | null },
    history: {
        retainedValues(): IterableIterator<Retained>
        retained(id: string): Retained | undefined
    },
    stats: { parents: number; styles: number },
    input: {
        ids(): ReadonlyMap<string, IdHistory>
        exiting(p: Participant): boolean
    }
) {
    const { list, parents, flat, tree } = entry.topology
    const { unmeasured } = entry.scratch
    /**
     * §5.8: whether each node would fly from a box measured inside an
     * actively scrolling container that it is outside of now. A handoff
     * takes over the departing node's box (measured at this flush's
     * capture, or retained from the capture before its removal); a
     * reparent takes the node out of a container. Reads (the fixed test of
     * a lead against the document scroller) happen before any write.
     */
    /**
     * H18-A: a late registrant is measured for handoff purposes when its
     * parent is measured, or is itself a late registrant under the same
     * rule (walked parents first). The new detail frame and its nested
     * image mount in one commit; the frame takes the departing frame's
     * box, so the image's parent is measured in this plan. The same
     * eligibility decides the scroll-active handoff check below.
     */
    const lateRegisteredNow = entry.scratch.lateRegisteredNow
    lateRegisteredNow.length = 0
    list.forEach((p, i) => {
        const parent = parents[i]!
        const registered =
            entry.fresh !== null &&
            (p.order <= entry.fresh.registeredThrough ||
                entry.fresh.added.has(p))
        lateRegisteredNow.push(
            entry.fresh !== null &&
                !p.keyChanged &&
                !registered &&
                (parent < 0 ||
                    !unmeasured[parent] ||
                    lateRegisteredNow[parent]!)
        )
    })
    const scrollActive = entry.scratch.scrollActive
    scrollActive.length = list.length
    scrollActive.fill(false)
    if (
        entry.fresh &&
        (entry.fresh.scrolling.size > 0 ||
            [...history.retainedValues()].some((r) => r.scrolling.length > 0))
    ) {
        // every container a departing node was inside, but the document
        const departed = new Set<EventTarget>()
        for (const containers of entry.fresh.scrolling.values()) {
            for (const c of containers) departed.add(c)
        }
        for (const r of history.retainedValues()) {
            for (const c of r.scrolling) departed.add(c)
        }
        departed.delete(participants.document!)
        /** Each node's containers now: one walk per DOM node for the flush. */
        const around = ancestorsAmong(departed, tree)
        const now: (readonly EventTarget[] | undefined)[] = []
        const fixed: (boolean | undefined)[] = []
        /**
         * `containers` holds node `i` no longer: a container that is not a
         * proper flat-tree ancestor now, or the document scroller when the
         * node is viewport-fixed (an `offsetParent` walk, run once).
         */
        const outside = (
            containers: readonly EventTarget[] | undefined,
            i: number
        ) =>
            containers?.some((c) => {
                if (c === participants.document) {
                    fixed[i] ??= viewportFixed(list[i]!.element, stats)
                    return fixed[i]!
                }
                now[i] ??= around(flat[i]!)
                return !now[i]!.includes(c)
            }) ?? false
        const changes = leadChanges(
            list.map((p) => ({
                layoutId: p.keyChanged ? null : (p.options.layoutId ?? null),
                exiting: input.exiting(p),
                order: p.order,
            })),
            input.ids()
        )
        for (const { id, index: i, from } of changes) {
            // without a valid B on either side nothing is handed over; a
            // node registered after the capture may still take the
            // departing lead's box (OPS-10)
            // the same late-registrant cascade as the plan (H18-A)
            const lateWithHandoff = lateRegisteredNow[i]!
            if (from === null || (unmeasured[i] && !lateWithHandoff)) {
                continue
            }
            if (from !== 'retained' && unmeasured[from]) continue
            const departing =
                from === 'retained'
                    ? history.retained(id)?.scrolling
                    : entry.fresh.scrolling.get(list[from]!)
            if (outside(departing, i)) scrollActive[i] = true
        }
        // a reparent: the participant as captured departs, the same one
        // at this flush is the new lead; it can leave the document
        // scroller only by a change of its flat parent since the capture
        list.forEach((p, i) => {
            if (scrollActive[i] || unmeasured[i] || p.keyChanged) return
            const containers = entry.fresh!.scrolling.get(p)
            if (!containers) return
            const reparented = entry.fresh!.flat.get(p) !== flat[i]
            if (
                outside(
                    reparented
                        ? containers
                        : containers.filter((c) => c !== participants.document),
                    i
                )
            ) {
                scrollActive[i] = true
            }
        })
    }
    return { lateRegisteredNow, scrollActive }
}
