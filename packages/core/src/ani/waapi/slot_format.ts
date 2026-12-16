/** Declarations of one value. */
type Sheet = Readonly<Record<string, string | number>>

/** Formats one slot's values of a binding as declarations (C-11.16). */
export interface SlotFormat {
    sheet(value: Readonly<Record<string, number>>): Sheet
}

/**
 * The `translate` slot's format: ani's `translate` key is CSS `translate(v)`,
 * an X translation, so `x = translate + translateX`, `y = translateY`, and
 * `z = translateZ` when the follower has that key (the same arity in every
 * keyframe).
 */
export class TranslateFormat implements SlotFormat {
    readonly #depth: boolean

    constructor(keys: readonly string[]) {
        this.#depth = keys.includes('translateZ')
    }

    sheet(value: Readonly<Record<string, number>>): Sheet {
        const x = (value.translate ?? 0) + (value.translateX ?? 0)
        const y = value.translateY ?? 0
        return {
            translate: this.#depth
                ? `${x}px ${y}px ${value.translateZ ?? 0}px`
                : `${x}px ${y}px`,
        }
    }
}
