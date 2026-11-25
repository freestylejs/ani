import { ownsRadius } from '../../../motion'
import type { RadiusBlend } from '../../../solve'
import type { Participant, Retained } from '../../model'
import { currentFadeOpacity, fadeEnded } from '../../track_math'
import type { FlushDecision, FlushEntry } from '../pass'

export function sampleRadius(
    entry: Pick<FlushEntry, 'fresh'> & {
        readonly topology: Pick<FlushEntry['topology'], 'list'>
        readonly scratch: Pick<FlushEntry['scratch'], 'geometry'>
    },
    decision: Pick<FlushDecision, 'actions'>,
    roots: { readonly sharedCount: number },
    history: { retained(id: string): Pick<Retained, 'radius'> | undefined }
): Map<number, Pick<RadiusBlend, 'from' | 'to'>> {
    const { list } = entry.topology
    const { geometry } = entry.scratch
    // Radius handoff state comes from B's radii, measured by the fresh
    // capture, or from a retained removed lead (§4.1, §5.8, §5.9).
    const radiusBlendFrom = new Map<number, Pick<RadiusBlend, 'from' | 'to'>>()
    if (roots.sharedCount > 0)
        decision.actions.forEach((action, i) => {
            if (action.kind !== 'track' || !ownsRadius(list[i]!.options)) return
            const target = geometry[i]?.radius
            if (!target) return
            let source: readonly number[] | null = null
            if (action.handoffFrom !== undefined) {
                if (action.handoffFrom >= 0) {
                    const previous = list[action.handoffFrom]!
                    if (!ownsRadius(previous.options)) return
                    source = entry.fresh?.radius.get(previous) ?? null
                } else {
                    const id = list[i]!.options.layoutId
                    source =
                        id === undefined
                            ? null
                            : (history.retained(id)?.radius ?? null)
                }
            } else if (list[i]!.drive?.radiusBlend) {
                // A retarget of a running blend starts from what is painted.
                source = entry.fresh?.radius.get(list[i]!) ?? null
            }
            if (!source) return
            radiusBlendFrom.set(i, { from: source, to: target })
        })
    return radiusBlendFrom
}

export function sampleFade(
    list: readonly Participant[],
    decision: Pick<FlushDecision, 'actions'>,
    roots: { readonly sharedCount: number }
): Map<number, { readonly lead: number; readonly follower: number }> {
    // A pair that reverses mid-crossfade swaps roles. Sample both
    // layers before any drive is mutated so neither opacity pops (§5.6).
    const fadeFrom = new Map<
        number,
        { readonly lead: number; readonly follower: number }
    >()
    if (roots.sharedCount > 0)
        decision.actions.forEach((action, i) => {
            if (action.kind !== 'track' || !action.fadeLead) return
            const leadFade = list[i]!.drive?.fade
            if (leadFade?.role !== 'follower' || fadeEnded(leadFade)) return
            const followerIndex = decision.actions.findIndex(
                (candidate) =>
                    candidate.kind === 'follow' &&
                    candidate.start &&
                    candidate.lead === i
            )
            const followerFade =
                followerIndex >= 0 ? list[followerIndex]!.drive?.fade : null
            fadeFrom.set(i, {
                lead: currentFadeOpacity(leadFade),
                follower:
                    followerFade?.role === 'lead' && !fadeEnded(followerFade)
                        ? currentFadeOpacity(followerFade)
                        : 1,
            })
        })
    return fadeFrom
}
