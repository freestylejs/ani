import { noteOwnedWrite, noteWriter, releaseWriter } from '~/dev'
import { filledArray } from '~/utils/array'
import {
    quantize,
    VALUE_PROPERTY,
    VALUE_PX,
    VALUE_TRANSFORM,
    type ValueStylePlan,
} from './create_sheet'

declare const __ANI_DEV__: boolean

export interface StyleWriter {
    /** Writes the declarations of `style` that changed since this writer's previous write. */
    write(style: Readonly<Record<string, unknown>>): void
    /** @private `write({ [key]: value })`, without the record: `key` is a string. */
    writeOne(key: string, value: unknown): void
    /** @private Drops this writer's development conflict-tracking entry. */
    release(): void
    /**
     * @private Forgets what this writer wrote, so its next write writes every
     * declaration: for an ownership handoff, where the inline value may no
     * longer be the one this writer wrote last (a native follower's landing).
     */
    forget(): void
    /**
     * @private The frame-clock write path (ARCHITECTURE C-12): writes runtime
     * values through a compiled plan, each lane rounded to its kind's grid
     * first, so an unchanged rounded value writes nothing and allocates no
     * string. `transform` is the `TransformText` that holds the declaration
     * of the same values, when the caller shares it between writers.
     */
    writeValues(
        plan: ValueStylePlan,
        values: ArrayLike<number>,
        transform?: TransformText
    ): void
}

/** The transform declaration of `parts` from lane-indexed values on their grids. */
function joinParts(
    parts: ValueStylePlan['parts'],
    lanes: ArrayLike<number>
): string {
    let text = ''
    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]!
        const piece = part.open + lanes[part.lane]! + part.close
        text = p === 0 ? piece : `${text} ${piece}`
    }
    return text
}

/**
 * The transform declaration of one source of values (a group runtime),
 * shared by the writers of every target it drives. The text is built again
 * only when a part's rounded value changed, so a source that holds builds
 * no text (ARCHITECTURE C-12.4).
 */
export class TransformText {
    readonly #plan: ValueStylePlan
    readonly #rounded: Float64Array
    #text: string | null = null
    #revision = 0

    public constructor(plan: ValueStylePlan) {
        this.#plan = plan
        this.#rounded = new Float64Array(plan.laneCount)
    }

    /** The declaration of `values`, each part rounded to its grid. */
    public of(values: ArrayLike<number>): string {
        const parts = this.#plan.parts
        const rounded = this.#rounded
        let changed = this.#text === null
        for (let p = 0; p < parts.length; p++) {
            const part = parts[p]!
            const value = quantize(values[part.lane]!, part.steps)
            if (!sameNumber(value, rounded[part.lane]!)) {
                rounded[part.lane] = value
                changed = true
            }
        }
        if (changed) {
            this.#text = joinParts(parts, rounded)
            this.#revision++
        }
        return this.#text!
    }

    /** Bumped each time `of` builds the text again. */
    public get revision(): number {
        return this.#revision
    }

    /** The declaration last built by `of`, if any. */
    public get text(): string | undefined {
        return this.#text ?? undefined
    }
}

function sameNumber(a: number, b: number): boolean {
    return a === b || (a !== a && b !== b)
}

/** Whether two written values are one declaration text (`1` and `'1'` are). */
function sameText(a: string | number, b: string | number): boolean {
    return typeof a === 'number' && typeof b === 'number'
        ? sameNumber(a, b)
        : String(a) === String(b)
}

/** Shared until a writer first takes each path: never stored to. */
const NO_ENTRIES: (string | number)[] = []
const NO_LANES: number[] = []

/**
 * Writer for one element. camelCase keys are assigned, `--custom` / hyphenated
 * keys go through `setProperty` (property assignment silently ignores them).
 * Declarations whose written value equals the one this writer wrote last are
 * skipped. The first write writes everything.
 *
 * The two paths keep one record each of what is inline: `write` the value per
 * declaration, `writeValues` the rounded number per lane. A write through
 * one path makes the other's record stale (it no longer knows what is
 * inline), so it is dropped, and a writer that changes path writes every
 * declaration of its next write (ARCHITECTURE C-12.3).
 */
class Writer implements StyleWriter {
    readonly target: { style: CSSStyleDeclaration } | HTMLElement
    readonly css: CSSStyleDeclaration
    // Generic path: `[key, value, ...]` as written.
    written = NO_ENTRIES
    // Value path: the plan whose lanes `lanes` holds, `null` when unknown.
    plan: ValueStylePlan | null = null
    /** The rounded value written per lane, then whether it is known, 0 or 1. */
    lanes = NO_LANES
    // The shared transform text written last (its source and revision), when
    // the value path wrote one; its parts' lanes are then unknown, so either
    // record alone describes what is inline.
    shared: TransformText | null = null
    sharedRevision = 0

    constructor(target: { style: CSSStyleDeclaration } | HTMLElement) {
        this.target = target
        this.css = target.style
    }

    release(): void {
        releaseWriter(this.target, this)
    }

    forget(): void {
        this.written = NO_ENTRIES
        this.plan = null
    }

    write(style: Readonly<Record<string, unknown>>): void {
        this.plan = null
        for (const key in style) this.writeOne(key, style[key])
    }

    writeOne(key: string, value: unknown): void {
        this.plan = null
        const { target, css, written } = this
        let at = 0
        while (at < written.length && written[at] !== key) at += 2
        const known = at < written.length
        const text = typeof value === 'number' ? value : String(value)
        if (known && sameText(written[at + 1]!, text)) return
        if (__ANI_DEV__) noteWriter(target, this, key)
        if (key.includes('-')) css.setProperty(key, String(text))
        else (css as unknown as Record<string, unknown>)[key] = value
        // after the write: its mutation record is queued first
        if (__ANI_DEV__) noteOwnedWrite(target, key)
        if (known) written[at + 1] = text
        else this.written = [...written, key, text]
    }

    /** Takes `plan`; a new run with the same key layout keeps what it wrote. */
    private take(plan: ValueStylePlan): void {
        const { laneCount } = plan
        if (this.plan?.signature !== plan.signature) {
            this.shared = null
            if (this.lanes.length === 2 * laneCount)
                this.lanes.fill(0, laneCount)
            else this.lanes = filledArray(2 * laneCount, 0)
        }
        this.plan = plan
    }

    writeValues(
        plan: ValueStylePlan,
        values: ArrayLike<number>,
        source?: TransformText
    ): void {
        this.written = NO_ENTRIES
        if (plan !== this.plan) this.take(plan)
        const { target, css, lanes } = this
        const assignable = css as unknown as Record<string, unknown>
        const { declarations, parts, laneCount } = plan
        for (let d = 0; d < declarations.length; d++) {
            const { key, kind, lane, steps } = declarations[d]!
            if (kind === VALUE_TRANSFORM) {
                let text = source?.text
                if (text === undefined) {
                    let changed = false
                    for (let p = 0; p < parts.length; p++) {
                        const part = parts[p]!
                        const at = part.lane
                        const value = quantize(values[at]!, part.steps)
                        if (
                            lanes[laneCount + at] !== 0 &&
                            sameNumber(value, lanes[at]!)
                        )
                            continue
                        lanes[at] = value
                        lanes[laneCount + at] = 1
                        changed = true
                    }
                    if (!changed) continue
                    text = joinParts(parts, lanes)
                } else if (
                    // the source's revision stands for its parts, so the
                    // writers of a shared runtime round and compare nothing
                    source === this.shared &&
                    source!.revision === this.sharedRevision
                )
                    continue
                if (__ANI_DEV__) noteWriter(target, this, key)
                css.transform = text
                if (__ANI_DEV__) noteOwnedWrite(target, key)
                this.shared = null
                if (source?.text === undefined) continue
                this.shared = source
                this.sharedRevision = source.revision
                for (let p = 0; p < parts.length; p++)
                    lanes[laneCount + parts[p]!.lane] = 0
                continue
            }
            const value = quantize(values[lane]!, steps)
            if (
                lanes[laneCount + lane] !== 0 &&
                sameNumber(value, lanes[lane]!)
            )
                continue
            if (__ANI_DEV__) noteWriter(target, this, key)
            if (kind === VALUE_PX) assignable[key] = `${value}px`
            else if (kind === VALUE_PROPERTY)
                css.setProperty(key, String(value))
            else assignable[key] = value
            if (__ANI_DEV__) noteOwnedWrite(target, key)
            lanes[lane] = value
            lanes[laneCount + lane] = 1
        }
    }
}

/** Writer for one element (see {@link Writer}). */
export function createStyleWriter(
    target: { style: CSSStyleDeclaration } | HTMLElement
): StyleWriter {
    return new Writer(target)
}
