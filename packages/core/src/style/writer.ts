import { noteOwnedWrite, noteWriter, releaseWriter } from '~/dev'
import { createAniError } from '~/error'
import {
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
     * string. `transform` is the declaration `formatTransform` built from the
     * same values, when the caller shares it between writers.
     */
    writeValues(
        plan: ValueStylePlan,
        values: ArrayLike<number>,
        transform?: string
    ): void
}

/** 2^52: from there on every double is an integer, already on any grid. */
const EXACT = 4503599627370496

/**
 * `value` on the grid of `steps` per unit (ARCHITECTURE C-12.2). The step is
 * a power of ten, so the result is the double nearest a short decimal and
 * formats as one. NaN and values too large to carry a fraction pass as they
 * are.
 */
export function quantize(value: number, steps: number): number {
    const scaled = value * steps
    return Math.abs(scaled) < EXACT ? Math.round(scaled) / steps : value
}

/** Formats the transform declaration of `plan` from `values`, each part on its grid. */
export function formatTransform(
    plan: ValueStylePlan,
    values: ArrayLike<number>
): string {
    const parts = plan.parts
    let text = ''
    for (let p = 0; p < parts.length; p++) {
        const part = parts[p]!
        const piece =
            part.open + quantize(values[part.lane]!, part.steps) + part.close
        text = p === 0 ? piece : `${text} ${piece}`
    }
    return text
}

function sameNumber(a: number, b: number): boolean {
    return a === b || (a !== a && b !== b)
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
    const css = style as CSSStyleDeclaration
    const assignable = css as unknown as Record<string, unknown>

    // Generic path: the text written per declaration, `null` when unknown.
    let written: Map<string, string> | null = null
    // Value path: the rounded value written per lane of `plan`; `plan` is
    // `null` when unknown. The lane arrays are kept for reuse.
    let plan: ValueStylePlan | null = null
    let last = new Float64Array(0)
    let seen = new Uint8Array(0)

    const writer: StyleWriter = {
        release() {
            releaseWriter(target, writer)
        },
        forget() {
            written = null
            plan = null
        },
        write(style) {
            plan = null
            const cache = (written ??= new Map<string, string>())
            for (const key in style) {
                const value = style[key]
                const text = String(value)
                if (cache.get(key) === text) continue
                if (__ANI_DEV__) noteWriter(target, writer, key)
                if (key.includes('-')) {
                    css.setProperty(key, text)
                } else {
                    assignable[key] = value
                }
                // after the write: its mutation record is queued first
                if (__ANI_DEV__) noteOwnedWrite(target, key)
                cache.set(key, text)
            }
        },

        writeValues(next, values, sharedTransform) {
            written = null
            if (next !== plan) {
                // a new run with the same key layout keeps what it wrote
                if (plan === null || next.signature !== plan.signature) {
                    if (last.length === next.laneCount) seen.fill(0)
                    else {
                        last = new Float64Array(next.laneCount)
                        seen = new Uint8Array(next.laneCount)
                    }
                }
                plan = next
            }
            const declarations = next.declarations
            const parts = next.parts
            for (let d = 0; d < declarations.length; d++) {
                const declaration = declarations[d]!
                const key = declaration.key
                if (declaration.kind === VALUE_TRANSFORM) {
                    let changed = false
                    for (let p = 0; p < parts.length; p++) {
                        const part = parts[p]!
                        const lane = part.lane
                        if (
                            seen[lane] === 0 ||
                            !sameNumber(
                                quantize(values[lane]!, part.steps),
                                last[lane]!
                            )
                        ) {
                            changed = true
                            break
                        }
                    }
                    if (!changed) continue
                    let text = sharedTransform
                    if (text === undefined) {
                        text = ''
                        for (let p = 0; p < parts.length; p++) {
                            const part = parts[p]!
                            const piece =
                                part.open +
                                quantize(values[part.lane]!, part.steps) +
                                part.close
                            text = p === 0 ? piece : `${text} ${piece}`
                        }
                    }
                    if (__ANI_DEV__) noteWriter(target, writer, key)
                    css.transform = text
                    if (__ANI_DEV__) noteOwnedWrite(target, key)
                    for (let p = 0; p < parts.length; p++) {
                        const part = parts[p]!
                        last[part.lane] = quantize(
                            values[part.lane]!,
                            part.steps
                        )
                        seen[part.lane] = 1
                    }
                    continue
                }

                const lane = declaration.lane
                const value = quantize(values[lane]!, declaration.steps)
                if (seen[lane] !== 0 && sameNumber(value, last[lane]!)) {
                    continue
                }
                if (__ANI_DEV__) noteWriter(target, writer, key)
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
                last[lane] = value
                seen[lane] = 1
            }
        },
    }
    return writer
}
