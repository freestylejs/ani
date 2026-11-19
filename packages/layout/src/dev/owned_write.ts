/**
 * The owned-write check (ARCHITECTURE §6.1, §7.6): a foreign write of a
 * property layout reserves on a participant with a live track, measured, never
 * guessed. Two measurements: (1) a record's first old value against the
 * current value, for reserved longhands and the held `inert` attribute,
 * explained only by the write ledger of §7.5; (2) every declaration layout is
 * the active writer of, and a held `inert`, against layout's last applied
 * write. A plain inline replacement of a declaration layout writes is the
 * author's own (§6: taken in at the next flush or settle), not a foreign write.
 * Reads inline declarations and attributes only, never layout.
 */
import { ownedWritesOf } from '@freestylejs/ani-core/adapter'
import { lastAttributeWrite, lastStyleWrite, OWNED_PRIORITY } from '../dom'
import { presenceOf } from '../presence_link'
import type { DevScopeView, LiveTrack } from './index'
import { changedLonghands, expandLonghands } from './inline'
import { describe } from './io'

export class OwnedWriteCheck {
    constructor(private readonly view: DevScopeView) {}

    /**
     * A batch of observer records, delivered or taken at a read phase: both
     * measurements run on it before anything drops it as covered.
     */
    records(records: readonly MutationRecord[]): void {
        if (records.length === 0) return
        const tracks = this.tracks()
        if (tracks.size === 0) return
        const styles = new Map<Element, string | null>()
        const inerts = new Map<Element, string | null>()
        for (const record of records) {
            if (record.type !== 'attributes') continue
            const target = record.target as Element
            if (!tracks.has(target)) continue
            const map =
                record.attributeName === 'style'
                    ? styles
                    : record.attributeName === 'inert'
                      ? inerts
                      : null
            if (map !== null && !map.has(target))
                map.set(target, record.oldValue)
        }
        const named = new Set<Element>()
        for (const [element, old] of styles) {
            named.add(element)
            const track = tracks.get(element)!
            const ledger = this.ledger(element)
            for (const longhand of changedLonghands(old, element)) {
                if (!this.reserved(track, longhand) || ledger.has(longhand))
                    continue
                if (this.authored(track, element, longhand)) continue
                this.report(track.element, longhand)
                break
            }
        }
        for (const [element, old] of inerts) {
            named.add(element)
            const track = tracks.get(element)!
            if (!track.inertHeld) continue
            if (element.getAttribute('inert') === old) continue
            if (ownedWritesOf(element)?.has('inert')) continue
            this.report(track.element, 'inert')
        }
        // (2) on delivery: the participants these records name
        for (const element of named) this.verify(tracks.get(element)!)
    }

    /** A capture or flush read phase: (2) over every live participant. */
    verifyAll(): void {
        for (const track of this.tracks().values()) this.verify(track)
    }

    private tracks(): Map<Element, LiveTrack> {
        const tracks = new Map<Element, LiveTrack>()
        for (const track of this.view.liveTracks?.() ?? [])
            tracks.set(track.element, track)
        return tracks
    }

    /** Reserved on `track` (§6.1, §7.6): layout's active declarations and presence's opacity. */
    private reserved(track: LiveTrack, longhand: string): boolean {
        if (track.written.has(longhand)) return true
        return (
            longhand === 'opacity' &&
            presenceOf(track.element)?.opacity === true
        )
    }

    /**
     * The author's replacement of §6: a declaration layout writes (always
     * `!important`) now held plainly, or removed, is what layout takes in as
     * the authored value at the next flush or settle; the run keeps its frozen
     * composition, so the drawn pose is layout's.
     */
    private authored(
        track: LiveTrack,
        element: Element,
        longhand: string
    ): boolean {
        return (
            track.written.has(longhand) &&
            (element as HTMLElement).style.getPropertyPriority(longhand) !==
                OWNED_PRIORITY
        )
    }

    /**
     * (2): each declaration layout is the active writer of, as last applied;
     * a declaration queued but not applied yet is not judged.
     */
    private verify(track: LiveTrack): void {
        const { element } = track
        for (const [property, value] of track.written) {
            const last = lastStyleWrite(element, property)
            if (last === undefined || last[0] !== value) continue
            if (this.authored(track, element, property)) continue
            if (
                element.style.getPropertyValue(property) !== last[0] ||
                element.style.getPropertyPriority(property) !== last[1]
            ) {
                this.report(element, property)
                return
            }
        }
        if (!track.inertHeld) return
        const last = lastAttributeWrite(element, 'inert')
        if (last !== undefined && element.getAttribute('inert') !== last)
            this.report(element, 'inert')
    }

    private report(element: HTMLElement, property: string): void {
        this.view.warn(
            'ANI_DEV_LAYOUT_OWNED_WRITE',
            element,
            `A layout participant (${describe(element)}) had its ${property === 'inert' ? '`inert` attribute' : `\`${property}\``} changed by code that is not Ani while layout owns it, in a form layout cannot take in as the author's value, so the drawn pose no longer matches the run. During a run layout owns translate, scale and its corner radius, overflow-anchor, a crossfade's opacity and a held follower's inert, and presence owns the opacity it animates; replace a translate, scale or radius with a plain inline write (taken in at the next flush), or animate transform, filter, clip-path or custom properties instead.`
        )
    }

    /** The longhands the ledger says Ani wrote on `element` in this batch. */
    private ledger(element: Element): Set<string> {
        const written = ownedWritesOf(element)
        const longhands = new Set<string>()
        if (written === undefined) return longhands
        for (const key of written.keys()) {
            for (const longhand of expandLonghands(key, element))
                longhands.add(longhand)
        }
        return longhands
    }
}
