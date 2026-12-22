import { createAniError } from '~/error'
import { createStyleSheet, type Resolver } from '~/style/create_sheet'
import { createStyleWriter, type StyleWriter } from '~/style/writer'
import type { SampledRun } from './sampler'
import type { SlotFormat } from './slot_format'

declare const __ANI_DEV__: boolean

/** An element a native follower can animate: it has inline style and `animate`. */
export type WaapiFollowTarget = HTMLElement | SVGElement

/** The only declarations a native follower writes (ARCHITECTURE C-11.12). */
const WRITABLE = new Set(['transform', 'opacity'])

/** The x control points of a curved segment: its own time (C-11.6). */
const THIRD = 1 / 3
const TWO_THIRDS = 2 / 3

type Sheet = Readonly<Record<string, string | number>>

/** Whether `sheet` declares exactly the properties of `footprint`. */
function declaresExactly(
    sheet: Sheet,
    footprint: ReadonlySet<string>
): boolean {
    const keys = Object.keys(sheet)
    return (
        keys.length === footprint.size &&
        keys.every((key) => footprint.has(key))
    )
}

/**
 * One bound element of a native follower (ARCHITECTURE C-11.3): its style
 * writer and its footprint, the declarations it writes, fixed at bind. Every
 * value it formats, inline or as a keyframe, must resolve to exactly that
 * footprint.
 */
export class FollowBinding implements SlotFormat {
    readonly element: WaapiFollowTarget
    readonly #keys: readonly string[]
    readonly #resolver: Resolver<Record<string, number>> | undefined
    readonly #writer: StyleWriter
    readonly #footprint: ReadonlySet<string>

    /**
     * Resolves the footprint from `value` and creates the writer; writes
     * nothing. Throws `TypeError` `ANI_INVALID_OPTIONS` for a footprint that
     * is empty or outside `{ transform, opacity }`.
     */
    constructor(
        element: WaapiFollowTarget,
        keys: readonly string[],
        resolver: Resolver<Record<string, number>> | undefined,
        value: Readonly<Record<string, number>>
    ) {
        this.element = element
        this.#keys = keys
        this.#resolver = resolver
        const sheet = createStyleSheet(
            value as Record<string, number>,
            resolver
        ) as Sheet
        const declarations = Object.keys(sheet)
        const foreign = declarations.filter((key) => !WRITABLE.has(key))
        if (declarations.length === 0 || foreign.length > 0) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[waapiFollow] a binding writes only transform and opacity (ARCHITECTURE C-11.12); its value resolves to ${declarations.length === 0 ? 'no declaration' : `"${foreign.join('", "')}"`}. Map the keys to transform functions or opacity, or use follow().`
                    : ''
            )
        }
        this.#footprint = new Set(declarations)
        this.#writer = createStyleWriter(element)
    }

    /** The declarations of `value`, checked against the footprint (C-11.3). */
    sheet(value: Readonly<Record<string, number>>): Sheet {
        const sheet = createStyleSheet(
            value as Record<string, number>,
            this.#resolver
        ) as Sheet
        if (!declaresExactly(sheet, this.#footprint)) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[waapiFollow] a resolver must return the same declarations for every value (ARCHITECTURE C-11.3): bound as ${JSON.stringify([...this.#footprint])}, received ${JSON.stringify(Object.keys(sheet))}.`
                    : ''
            )
        }
        return sheet
    }

    /**
     * The keyframes of `run` for this element: one per sample, offsets over
     * the horizon, formatted for the leg's slot (its own footprint on
     * `transform`, C-11.16).
     */
    keyframes(
        run: SampledRun,
        format: SlotFormat = this
    ): PropertyIndexedKeyframes {
        // Property-indexed form: the same keyframes as one object per sample
        // (the footprint is fixed, C-11.3), but the browser builds them from
        // one list per declaration, which measured 1.5x (WebKit) to 2.3x
        // (Chromium) faster to construct than an array of objects.
        const { times, frames, horizon } = run
        const n = frames.length
        const offsets: number[] = new Array(n)
        const lists: Record<string, Array<string | number>> = {}
        const value: Record<string, number> = {}
        for (let i = 0; i < n; i++) {
            const frame = frames[i]!
            for (let k = 0; k < this.#keys.length; k++)
                value[this.#keys[k]!] = frame[k]!
            offsets[i] = i === n - 1 ? 1 : times[i]! / horizon
            const sheet = format.sheet(value)
            for (const property in sheet) {
                const list = lists[property] ?? (lists[property] = new Array(n))
                list[i] = sheet[property]!
            }
        }
        const curves = run.curves
        if (curves === undefined)
            return { ...lists, offset: offsets } as PropertyIndexedKeyframes
        // one easing per keyframe, for the segment it starts (C-11.6)
        const easing: string[] = new Array(n)
        for (let i = 0; i < n; i++) {
            const curve = i < n - 1 ? curves[i] : null
            easing[i] = curve
                ? `cubic-bezier(${THIRD}, ${curve[0]}, ${TWO_THIRDS}, ${curve[1]})`
                : 'linear'
        }
        return { ...lists, offset: offsets, easing } as PropertyIndexedKeyframes
    }

    /**
     * Writes every declaration inline (C-11.2, C-11.3). Each write is an
     * ownership handoff, never per frame, so the writer's cache is not
     * trusted: an inline value replaced by a foreign write while a run flew
     * is overwritten all the same.
     */
    write(sheet: Sheet): void {
        this.#writer.forget()
        this.#writer.write(sheet)
    }

    /** Ends ownership: drops the development conflict entry (C-11.3). */
    release(): void {
        this.#writer.release()
    }
}
