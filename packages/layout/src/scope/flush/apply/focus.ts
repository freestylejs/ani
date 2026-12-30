import type { Plan } from '../../../plan'
import type { Participant, ParticipantTree } from '../../model'
import type { FlushDecision, FlushReadState } from '../pass'

export function replannedAncestors(
    topology: Pick<ParticipantTree, 'list' | 'parents'>,
    decision: Pick<FlushDecision, 'actions'>
): boolean[] {
    const replanned: boolean[] = []
    for (const parent of topology.parents)
        replanned.push(
            parent >= 0 &&
                (replanned[parent]! ||
                    decision.actions[parent]!.kind === 'track' ||
                    decision.actions[parent]!.kind === 'follow')
        )
    return replanned
}

export function settleFocus(
    topology: Pick<ParticipantTree, 'list' | 'index'>,
    read: Pick<FlushReadState, 'focusChain'> & {
        readonly result: Pick<Plan, 'degraded' | 'leads'>
    },
    settling: { settle(p: Participant): void },
    fades: { dropCrossfade(p: Participant): void },
    diagnostics: {
        diagnose(
            code: 'focus-in-follower',
            action: 'none',
            detail: { readonly element: HTMLElement }
        ): void
    }
): Set<Participant> {
    return read.focusChain !== null || read.result.degraded.length > 0
        ? settleFocused(topology, read, settling, fades, diagnostics)
        : new Set()
}

function settleFocused(
    ...[topology, read, settling, fades, diagnostics]: Parameters<
        typeof settleFocus
    >
): ReturnType<typeof settleFocus> {
    const { list, index } = topology
    // §8: a pair skipped for focus is not coupled, even when one of its
    // nodes is static under a moving ancestor and does not settle here.
    // A held old follower that is now the lead is settled, not left at
    // opacity 0 and the follower pose (H12-03).
    const focusSettled = new Set<Participant>()
    const planFocus = new Set<number>()
    for (const degraded of read.result.degraded) {
        if (degraded.reason === 'focus-in-follower')
            planFocus.add(degraded.index)
    }
    /**
     * H12-04/C5: focus inside a **continuing** live or held follower.
     * Keeping the follower interactive while its fade runs — or after it
     * ends, invisible at opacity 0 — creates the duplicate target §8
     * forbids. End the pair here: restore both opacities, release the
     * presence hold and the authored `inert`, emit the diagnostic, and
     * let presence alone draw the follower. The follower's action is
     * skipped below; the lead's position track may continue to A.
     */
    for (const p of read.focusChain === null ? [] : list) {
        const d = p.drive
        const id = p.options.layoutId
        if (!d || id === undefined || !read.focusChain?.has(p.element)) continue
        if (planFocus.has(index.get(p)!)) continue
        const leadIndex = read.result.leads.get(id)
        if (leadIndex === undefined || !d.lead) continue
        if (index.get(d.lead) !== leadIndex) continue
        if (
            !(d.kind === 'follow' && d.fade?.role === 'follower') &&
            d.kind !== 'held'
        ) {
            continue
        }
        const leadDrive = d.lead.drive
        if (leadDrive?.fade?.role === 'lead') fades.dropCrossfade(d.lead)
        diagnostics.diagnose('focus-in-follower', 'none', {
            element: p.element,
        })
        focusSettled.add(p)
        settling.settle(p)
    }

    const dropFocus = (p: Participant): void => {
        const d = p.drive
        if (d?.kind === 'held') {
            focusSettled.add(p)
            settling.settle(p)
            return
        }
        fades.dropCrossfade(p)
    }
    for (const degraded of read.result.degraded) {
        if (degraded.reason !== 'focus-in-follower') continue
        const follower = list[degraded.index]!
        dropFocus(follower)
        const id = follower.options.layoutId
        const lead = id === undefined ? undefined : read.result.leads.get(id)
        if (lead !== undefined && lead !== degraded.index)
            dropFocus(list[lead]!)
    }
    return focusSettled
}
