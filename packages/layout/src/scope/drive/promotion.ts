import { PROMOTE_PROPERTY, PROMOTE_VALUE } from '../../dom'
import type { Drive, Participant } from '../model'

interface PromotionConfig {
    readonly waapi: boolean
}

interface PromotionWrites {
    writeValue(
        element: HTMLElement,
        d: Drive,
        property: string,
        value: string
    ): void
    queueRestore(
        element: HTMLElement,
        d: Drive,
        properties: readonly string[]
    ): void
}

const PROMOTED: readonly string[] = [PROMOTE_PROPERTY]

/**
 * Layout's one authority on `will-change` (§6, `promote`). A drive owns the
 * declaration only when it saved it empty, so its restore removes exactly
 * the hint layout wrote. A `will-change` someone else wrote (the author, a
 * gesture's press promotion) is never replaced and never restored over: no
 * writer gives back a hint after another writer already gave it back, and
 * no layer outlives the motion that asked for it.
 */
export class Promotion {
    readonly #config: PromotionConfig
    readonly #writes: PromotionWrites

    constructor(config: PromotionConfig, writes: PromotionWrites) {
        this.#config = config
        this.#writes = writes
    }

    /**
     * Whether a starting or continuing drive should save `will-change` now:
     * `promote` is on, the engine writes inline styles (the browser promotes
     * the WAAPI engine's animations itself), the drive does not own it yet
     * and the element has no inline `will-change`.
     */
    wants(p: Participant, d: Drive | null): boolean {
        return (
            !this.#config.waapi &&
            p.options.promote === true &&
            !(d !== null && d.saved.has(PROMOTE_PROPERTY)) &&
            p.element.style.getPropertyValue(PROMOTE_PROPERTY) === ''
        )
    }

    /**
     * With each pose write: the hint lands in the same commit as the first
     * pose. `promote` turned off mid-run gives it back at once; a value
     * another writer put in its place since (taken in as theirs at a flush)
     * is theirs, so layout stops writing and its restore keeps that value.
     */
    write(p: Participant, d: Drive): void {
        const saved = d.saved.get(PROMOTE_PROPERTY)
        if (saved === undefined) return
        if (p.options.promote !== true) {
            this.#writes.queueRestore(p.element, d, PROMOTED)
            d.saved.delete(PROMOTE_PROPERTY)
            d.written.delete(PROMOTE_PROPERTY)
            return
        }
        if (saved[0] === '')
            this.#writes.writeValue(
                p.element,
                d,
                PROMOTE_PROPERTY,
                PROMOTE_VALUE
            )
    }
}
