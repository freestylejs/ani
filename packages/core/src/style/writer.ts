import { noteOwnedWrite, noteWriter, releaseWriter } from '~/dev'
import { createAniError } from '~/error'
import { defineAt, filledArray } from '~/utils/array'
import {
    quantize,
    VALUE_NUMBER,
    VALUE_OPACITY,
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

/**
 * The transform declaration of `parts` from lane-indexed values already on
 * their grids, the first `width` of `lanes`: a lane past them reads as
 * `undefined`, as past the end of a typed array.
 */
function joinParts(
    parts: ValueStylePlan['parts'],
    lanes: ArrayLike<number>,
    width: number
): string {
    if (parts.length === 1) {
        // the loop's one piece, without its template
        const part = parts[0]!
        const lane = part.lane
        // each branch its own concatenation: a value that is a number or
        // `undefined` would be boxed to carry it to one
        return lane < width
            ? part.open + lanes[lane]! + part.close
            : part.open + undefined + part.close
    }
    let text = ''
    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]!
        const lane = part.lane
        const piece =
            lane < width
                ? part.open + lanes[lane]! + part.close
                : part.open + undefined + part.close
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
            this.#text = joinParts(parts, rounded, rounded.length)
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

function sameNumber(a: unknown, b: unknown): boolean {
    return a === b || (a !== a && b !== b)
}

/**
 * What the generic path wrote, as `[key, value, key, value, ...]`: the value
 * is the number written (`String` is injective on numbers but for ±0, which
 * compare equal) or the text of anything else. The array grows to its exact
 * size, so the entries of a writer hold no spare slots. One object per write
 * record, as the `Map` it replaces: a write in progress keeps the record it
 * started with when a re-entrant call drops the writer's record.
 */
class Written {
    entries: unknown[] = NO_ENTRIES
}

const NO_ENTRIES: unknown[] = []
/** Shared until a writer first takes the value path: never stored to. */
const NO_LANES: number[] = []

/** The index of `key` in `entries`, or -1. */
function entryOf(entries: unknown[], key: string): number {
    for (let i = 0; i < entries.length; i += 2) if (entries[i] === key) return i
    return -1
}

/**
 * Writer for one element. camelCase keys are assigned, `--custom` / hyphenated
 * keys go through `setProperty` (property assignment silently ignores them).
 * Declarations whose written value equals the one this writer wrote last are
 * skipped. The first write writes everything.
 *
 * The two paths keep one record each of what is inline: `write` the text per
 * declaration, `writeValues` the rounded number per lane. A write through
 * one path makes the other's record stale (it no longer knows what is
 * inline), so it is dropped, and a writer that changes path writes every
 * declaration of its next write (ARCHITECTURE C-12.3).
 *
 * A class: its methods live once on the prototype, not as closures over a
 * context per element. The value path's record is one plain double array,
 * `[last..., seen...]` (the rounded value written per lane, then whether it
 * is known, 0 or 1), allocated on the first value-path write, so a writer
 * that only takes the generic path allocates none. A style setter may
 * re-enter the writer and replace it, so it is read from the writer after
 * each write. A lane past `width` (a plan of the same signature with more
 * lanes, as `['a\0b']` then `['a', 'b']`) is neither read nor stored, as
 * past the end of the fixed-length typed arrays the record replaces. The
 * value path keeps their order of reads, conversions and stores: a lane may
 * hold what a user timing's `step` returned, whose conversion runs user
 * code (`quantize`, and the store's `+`, as the `Float64Array` store did).
 */
class Writer implements StyleWriter {
    readonly target: { style: CSSStyleDeclaration } | HTMLElement
    readonly css: CSSStyleDeclaration
    // Generic path: what each declaration wrote, `null` when unknown.
    written: Written | null = null
    // Value path: the plan whose lanes `lanes` holds, `null` when unknown.
    // The record is kept for reuse.
    plan: ValueStylePlan | null = null
    lanes: number[] = NO_LANES
    width = 0
    // The shared transform text written last (its source and revision), when
    // the value path wrote one; its parts' lanes are then unseen, so either
    // record alone describes what is inline.
    shared: TransformText | null = null
    sharedRevision = 0

    constructor(
        target: { style: CSSStyleDeclaration } | HTMLElement,
        css: CSSStyleDeclaration
    ) {
        this.target = target
        this.css = css
    }

    release(): void {
        releaseWriter(this.target, this)
    }

    forget(): void {
        this.written = null
        this.plan = null
    }

    write(style: Readonly<Record<string, unknown>>): void {
        this.plan = null
        const written = (this.written ??= new Written())
        for (const key in style) this.declare(written, key, style[key])
    }

    writeOne(key: string, value: unknown): void {
        this.plan = null
        this.declare((this.written ??= new Written()), key, value)
    }

    /** Writes one declaration unless `written` holds the same text for it. */
    private declare(written: Written, key: string, value: unknown): void {
        // a number is compared as a number: its text is built only to be
        // written by `setProperty` (`String` of a number runs no user code).
        // Anything else is converted first, as base did before it looked the
        // key up: its `toString` may re-enter this writer and write the key.
        let text: string | undefined
        let at: number
        if (typeof value === 'number') {
            at = entryOf(written.entries, key)
            if (at !== -1) {
                const last = written.entries[at + 1]
                if (typeof last === 'number') {
                    if (value === last || (value !== value && last !== last))
                        return
                } else {
                    text = String(value)
                    if (last === text) return
                }
            }
        } else {
            text = String(value)
            at = entryOf(written.entries, key)
            if (at !== -1) {
                const last = written.entries[at + 1]
                if (
                    typeof last === 'number'
                        ? String(last) === text
                        : last === text
                )
                    return
            }
        }
        const target = this.target
        if (__ANI_DEV__) noteWriter(target, this, key)
        if (key.includes('-')) {
            this.css.setProperty(key, text ?? String(value))
        } else {
            ;(this.css as unknown as Record<string, unknown>)[key] = value
        }
        // after the write: its mutation record is queued first
        if (__ANI_DEV__) noteOwnedWrite(target, key)
        const stored = typeof value === 'number' ? value : text
        // a style setter may have written this record meanwhile (the
        // entries only grow, so a known index holds)
        if (at === -1) at = entryOf(written.entries, key)
        if (at !== -1) {
            written.entries[at + 1] = stored
            return
        }
        // a copy of exact size, its elements defined (see `defineAt`)
        const entries = written.entries
        const n = entries.length
        const grown: unknown[] = new Array(n + 2)
        for (let i = 0; i < n; i++) defineAt(grown, i, entries[i])
        defineAt(grown, n, key)
        defineAt(grown, n + 1, stored)
        written.entries = grown
    }

    writeValues(
        next: ValueStylePlan,
        values: ArrayLike<number>,
        source?: TransformText
    ): void {
        this.written = null
        if (next !== this.plan) {
            // a new run with the same key layout keeps what it wrote
            const plan = this.plan
            if (plan === null || next.signature !== plan.signature) {
                this.shared = null
                const count = next.laneCount
                if (this.width === count) {
                    const lanes = this.lanes
                    for (let i = 0; i < count; i++) lanes[count + i] = 0
                } else {
                    this.lanes = filledArray(2 * count, 0)
                    this.width = count
                }
            }
            this.plan = next
        }
        const target = this.target
        const css = this.css
        const assignable = css as unknown as Record<string, unknown>
        const declarations = next.declarations
        const parts = next.parts
        for (let d = 0; d < declarations.length; d++) {
            const declaration = declarations[d]!
            const key = declaration.key
            if (declaration.kind === VALUE_TRANSFORM) {
                const text = source?.text
                if (text !== undefined) {
                    // already on the grid: the source's revision stands
                    // for its parts, so a writer per target of a shared
                    // runtime rounds and compares no text
                    if (
                        source === this.shared &&
                        source!.revision === this.sharedRevision
                    )
                        continue
                    if (__ANI_DEV__) noteWriter(target, this, key)
                    css.transform = text
                    if (__ANI_DEV__) noteOwnedWrite(target, key)
                    this.shared = source!
                    this.sharedRevision = source!.revision
                    const lanes = this.lanes
                    const width = this.width
                    for (let p = 0; p < parts.length; p++) {
                        const lane = parts[p]!.lane
                        if (lane < width) lanes[width + lane] = 0
                    }
                    continue
                }
                // as the typed arrays did: compared up to the first change,
                // each part rounded again when stored. A lane value that is
                // not a number (a user timing's step) runs its `valueOf` in
                // `quantize` and in the store's conversion, which may
                // re-enter this writer: the record is read after each.
                let changed = false
                for (let p = 0; p < parts.length; p++) {
                    const part = parts[p]!
                    const lane = part.lane
                    // whether the lane is known, then, after the rounding,
                    // its rounded value, each read from the record as it is
                    // then; past its width a lane reads as `undefined`, as
                    // past the end of a typed array. Read here, not by a
                    // helper: a double or `undefined` out of one is boxed.
                    const known = this.width
                    if (lane < known && this.lanes[known + lane] === 0) {
                        changed = true
                        break
                    }
                    const value = quantize(values[lane]!, part.steps)
                    const width = this.width
                    if (
                        lane < width
                            ? !sameNumber(value, this.lanes[lane])
                            : !sameNumber(value, undefined)
                    ) {
                        changed = true
                        break
                    }
                }
                if (!changed) continue
                for (let p = 0; p < parts.length; p++) {
                    const part = parts[p]!
                    const lane = part.lane
                    // the record the assignment targets is read first
                    const lanes = this.lanes
                    const width = this.width
                    const number = +quantize(values[lane]!, part.steps)
                    if (lane < width) lanes[lane] = number
                    this.see(lane)
                }
                if (__ANI_DEV__) noteWriter(target, this, key)
                css.transform = joinParts(parts, this.lanes, this.width)
                if (__ANI_DEV__) noteOwnedWrite(target, key)
                this.shared = null
                continue
            }

            const lane = declaration.lane
            const value = quantize(values[lane]!, declaration.steps)
            // whether the lane is known, then its rounded value, as in the
            // transform's check
            const known = this.width
            if (!(lane < known) || this.lanes[known + lane] !== 0) {
                const width = this.width
                if (
                    lane < width
                        ? sameNumber(value, this.lanes[lane])
                        : sameNumber(value, undefined)
                )
                    continue
            }
            if (__ANI_DEV__) noteWriter(target, this, key)
            if (declaration.kind === VALUE_OPACITY) {
                assignable[key] = value
            } else if (declaration.kind === VALUE_PX) {
                assignable[key] = `${value}px`
            } else if (declaration.kind === VALUE_NUMBER) {
                assignable[key] = value
            } else {
                css.setProperty(key, String(value))
            }
            if (__ANI_DEV__) noteOwnedWrite(target, key)
            this.store(lane, value)
        }
    }

    /**
     * Stores `value` as `lane`'s rounded value and marks it known, as the
     * typed arrays did: the record is read before `value` is converted to a
     * number (user code for an object), and a lane past the width converts
     * and stores nothing.
     */
    private store(lane: number, value: number): void {
        const lanes = this.lanes
        const width = this.width
        const number = +value
        if (lane < width) lanes[lane] = number
        this.see(lane)
    }

    /** Marks `lane` known in the record as it is now (none past its width). */
    private see(lane: number): void {
        const width = this.width
        if (lane < width) this.lanes[width + lane] = 1
    }
}

/**
 * Writer for one element (see {@link Writer}). Throws a `TypeError` for a
 * target without a `style` object.
 */
export function createStyleWriter(
    target: { style: CSSStyleDeclaration } | HTMLElement
): StyleWriter {
    const style = (target as { style?: unknown } | null | undefined)?.style
    if (typeof style !== 'object' || style === null) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? '[StyleWriter] target must be an element or an object with a `style` object.'
                : ''
        )
    }
    return new Writer(target, style as CSSStyleDeclaration)
}
