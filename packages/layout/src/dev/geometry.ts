/**
 * The geometry checks of decision Q-C (ARCHITECTURE §4.2, §4.6, §7.5): a
 * non-translating transform on a non-participant ancestor, and a
 * viewport-fixed descendant inside a participant. Recorded at `add` and
 * evaluated in the scope's next capture or flush read phase, where computed
 * transforms resolve without forcing a layout; the ancestors are walked again
 * at the participant's first flush.
 */
import { flatParent } from '../dom'
import type { DevScopeView } from './index'
import { type DevIO, type DevStyle, describe } from './io'

const NUMBER = /-?[\d.]+(?:e[-+]?\d+)?/gi

/** The computed transform, scale or rotate that is more than a translation, if any. */
export function nonTranslating(style: DevStyle): string | null {
    // an engine without a property reports it empty or absent: none
    const scale = style.scale || 'none'
    const rotate = style.rotate || 'none'
    if (scale !== 'none' && scale !== '1' && scale !== '1 1')
        return `scale: ${scale}`
    if (rotate !== 'none' && !/^0(deg|rad|turn|grad)?$/.test(rotate))
        return `rotate: ${rotate}`
    const transform = style.transform || 'none'
    if (transform === 'none' || transform === '') return null
    const args = transform.slice(transform.indexOf('(') + 1)
    const m = (args.match(NUMBER) ?? []).map(Number)
    if (transform.startsWith('matrix3d(') && m.length >= 16) {
        // column-major; m[12..14] is the translation
        const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
        for (let i = 0; i < 12; i++)
            if (Math.abs(m[i]! - identity[i]!) > 1e-9) return transform
        return Math.abs(m[15]! - 1) > 1e-9 ? transform : null
    }
    if (transform.startsWith('matrix(') && m.length >= 6) {
        const [a, b, c, d] = m
        return a === 1 && b === 0 && c === 0 && d === 1 ? null : transform
    }
    return transform
}

export class GeometryChecks {
    /** Added participants whose add-time checks are pending. */
    private readonly atAdd = new Set<HTMLElement>()
    /** Participants whose first flush has not run. */
    private readonly firstFlush = new Set<HTMLElement>()
    /** Participants already warned for an ancestor: the walk is not repeated. */
    private readonly warnedAncestor = new WeakSet<HTMLElement>()

    constructor(
        private readonly view: DevScopeView,
        private readonly io: DevIO
    ) {}

    added(element: HTMLElement): void {
        this.atAdd.add(element)
        this.firstFlush.add(element)
    }

    removed(element: HTMLElement): void {
        this.atAdd.delete(element)
        this.firstFlush.delete(element)
    }

    captureRead(list: readonly { element: HTMLElement }[]): void {
        this.runAdded(list, new Map())
    }

    flushRead(list: readonly { element: HTMLElement }[]): void {
        const memo = new Map<Element, string | null>()
        this.runAdded(list, memo)
        if (this.firstFlush.size === 0) return
        for (const { element } of list) {
            if (!this.firstFlush.delete(element)) continue
            this.ancestors(element, memo)
        }
    }

    private runAdded(
        list: readonly { element: HTMLElement }[],
        memo: Map<Element, string | null>
    ): void {
        if (this.atAdd.size === 0) return
        for (const { element } of list) {
            if (!this.atAdd.delete(element)) continue
            this.ancestors(element, memo)
            this.fixedDescendant(element)
        }
    }

    /** Non-participant ancestors up to the nearest participant (§4.2). */
    private ancestors(
        element: HTMLElement,
        memo: Map<Element, string | null>
    ): void {
        if (this.warnedAncestor.has(element)) return
        for (
            let ancestor = flatParent(element);
            ancestor && !this.view.isParticipant(ancestor);
            ancestor = flatParent(ancestor)
        ) {
            let found = memo.get(ancestor)
            if (found === undefined) {
                found = nonTranslating(this.io.style(ancestor))
                memo.set(ancestor, found)
            }
            if (found === null) continue
            this.warnedAncestor.add(element)
            this.view.warn(
                'ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM',
                element,
                `A non-participant ancestor (${describe(ancestor)}) of a layout participant (${describe(element)}) has a non-translating transform (${found}); layout assumes such ancestors only translate (§4.2), so this participant animates at the wrong scale. Make that ancestor a participant, or remove its transform.`
            )
            return
        }
    }

    /** A viewport-fixed descendant re-contained by the participant's pose (§4.6). */
    private fixedDescendant(element: HTMLElement): void {
        const all = element.getElementsByTagName('*')
        for (let i = 0; i < all.length; i++) {
            const descendant = all[i]!
            if (this.io.style(descendant).position !== 'fixed') continue
            this.view.warn(
                'ANI_DEV_LAYOUT_FIXED_DESCENDANT',
                element,
                `A layout participant (${describe(element)}) contains a position: fixed descendant (${describe(descendant)}); while the participant is posed, its pose becomes that descendant's containing block (§4.6), so it moves and scales with the participant. Render it through a portal outside the participant.`
            )
            return
        }
    }
}
