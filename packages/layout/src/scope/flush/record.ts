import { devKey } from '@freestylejs/ani-core/adapter'
import { DEV } from '../../env'
import type { Plan } from '../../plan'
import { MOVER_HEADROOM } from '../constants'
import { descendantsOf } from '../drive/residual'
import type { ScopeConfig } from '../ledger/config'
import type { Diagnostics } from '../ledger/diagnostics'
import { warn } from '../ledger/diagnostics'
import type { LeadHistory } from '../ledger/leads'
import type { Participants } from '../ledger/participants'
import type { ReadCounts } from '../ledger/read_stats'
import type { Participant, ParticipantTree } from '../model'
import type { RootWatch } from '../read/root_watch'
import { isLiveHold } from '../track_math'
import type { FlushEntry } from './pass'

interface RecordView {
    readonly topology: Pick<ParticipantTree, 'list' | 'parents'>
    readonly scratch: Pick<FlushEntry['scratch'], 'geometry' | 'rects'>
}

interface RecordPlanPorts {
    readonly roots: Pick<RootWatch, 'sharedCount'>
    readonly history: Pick<LeadHistory, 'setLead' | 'lead'>
    readonly diagnostics: Pick<Diagnostics, 'subject'>
}

interface CapMoverPorts {
    readonly participants: Pick<Participants, 'values'>
    readonly config: Pick<ScopeConfig, 'maxNodes'>
    readonly diagnostics: Pick<
        Diagnostics,
        'subject' | 'movers' | 'countMovers'
    >
    readonly stats: Pick<ReadCounts, 'lastMovers'>
}

export function recordPlan(
    view: RecordView,
    result: Plan,
    input: { exiting(p: Participant): boolean },
    ports: RecordPlanPorts
): void {
    const { list, parents } = view.topology
    const { geometry, rects } = view.scratch
    // bookkeeping that does not depend on the outcome
    list.forEach((p, i) => {
        p.parent = parents[i]! >= 0 ? list[parents[i]!]! : null
        if (geometry[i]) p.geometry = geometry[i]
        p.lastBox = geometry[i]?.a ?? rects[i]!
        p.changed = false
        p.keyChanged = false
        p.dependency =
            'layoutDependency' in p.options
                ? { value: p.options.layoutDependency }
                : null
    })
    for (const [id, lead] of result.leads)
        ports.history.setLead(id, list[lead]!)
    if (ports.roots.sharedCount > 0)
        for (const p of list) {
            const id = p.options.layoutId
            if (id === undefined || result.leads.has(id) || input.exiting(p)) {
                continue
            }
            const current = ports.history.lead(id)
            if (!current || current.removed || p.order >= current.order) {
                ports.history.setLead(id, p)
            }
        }
    for (const warning of result.warnings) {
        if (warning.kind === 'duplicate-id') {
            warn(
                'ANI_DEV_LAYOUT_DUPLICATE_ID',
                devKey(ports.diagnostics.subject, warning.id),
                DEV
                    ? `two live participants share layoutId "${warning.id}"; the newest leads and the other animates on its own.`
                    : ''
            )
        } else if (warning.kind === 'spring-timeout') {
            const m = list[warning.index]!.motion?.value
            warn(
                'ANI_DEV_LAYOUT_SPRING_TIMEOUT',
                list[warning.index]!.element,
                DEV
                    ? `a spring would take longer than 10 s to settle${m?.kind === 'spring' ? ` (duration ${m.duration} s, bounce ${m.bounce})` : ''}, so the node snaps 'unsupported'. Lower the bounce or the duration.`
                    : ''
            )
        } else {
            warn(
                'ANI_DEV_LAYOUT_PRESENCE_OPACITY',
                list[warning.index]!.element,
                DEV
                    ? 'presence animates opacity on a layoutId participant, so it hands off without a crossfade. Animate opacity on a child instead.'
                    : ''
            )
        }
    }
    // §5.8 degradations are not snaps: `report.snapped` does not list
    // them; their reason names the diagnostic
    // §5.8 degradations are not snaps: `report.snapped` does not list
    // them; their diagnostic names the degradation (emitted at outcome)
}

export function enforceMoverCap(
    topology: Pick<ParticipantTree, 'list' | 'index'>,
    anyHold: boolean,
    result: Plan,
    ports: CapMoverPorts
): Plan {
    const { list, index } = topology
    /**
     * P4-C4: a held node and its riding descendants are visible movers.
     * The plan does not count them (their origin is outside the track
     * plan), so fold them into the mover cap here; exceeding it caps the
     * whole flush and invalidates every hold.
     */
    const holdMoverIndices = new Set<number>()
    if (anyHold)
        for (let i = 0; i < list.length; i++) {
            const held = isLiveHold(list[i]!.hold)
            if (!held) continue
            holdMoverIndices.add(i)
            for (const q of descendantsOf(
                list[i]!.element,
                ports.participants
            )) {
                const qi = index.get(q)
                if (qi !== undefined) holdMoverIndices.add(qi)
            }
        }
    const actionMovers = result.actions.filter(
        (action) =>
            action.kind === 'track' ||
            action.kind === 'keep' ||
            action.kind === 'follow'
    ).length
    if (
        result.status !== 'capped' &&
        holdMoverIndices.size > 0 &&
        actionMovers + holdMoverIndices.size > ports.config.maxNodes
    ) {
        const cappedSnaps = [...result.snapped]
        const seen = new Set(cappedSnaps.map((entry) => entry.index))
        for (let i = 0; i < result.actions.length; i++) {
            const kind = result.actions[i]!.kind
            if (
                (kind === 'track' || kind === 'keep' || kind === 'follow') &&
                !seen.has(i)
            ) {
                seen.add(i)
                cappedSnaps.push({ index: i, reason: 'capped' })
            }
        }
        for (const i of holdMoverIndices) {
            if (seen.has(i)) continue
            seen.add(i)
            cappedSnaps.push({ index: i, reason: 'capped' })
        }
        result = {
            ...result,
            status: 'capped',
            actions: list.map(() => ({ kind: 'none' as const })),
            snapped: cappedSnaps,
            degraded: [],
        }
    }

    // §9.1: the visible movers this flush counted against maxNodes (the
    // plan's and the held ones), and its headroom
    ports.diagnostics.countMovers(result.movers + holdMoverIndices.size)
    ports.stats.lastMovers = ports.diagnostics.movers
    if (
        DEV &&
        result.status !== 'capped' &&
        ports.diagnostics.movers > 0 &&
        ports.diagnostics.movers >= MOVER_HEADROOM * ports.config.maxNodes
    ) {
        warn(
            'ANI_DEV_LAYOUT_MOVER_HEADROOM',
            ports.diagnostics.subject,
            DEV
                ? `a flush moved ${ports.diagnostics.movers} visible participants, at least 80 % of maxNodes (${ports.config.maxNodes}); past ${ports.config.maxNodes} the whole change jumps instead of animating. Narrow the scope (one LayoutGroup per region) or raise maxNodes after measuring on your slowest device.`
                : ''
        )
    }
    return result
}
