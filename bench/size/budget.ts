// Size budgets (decision O4): budget = measured + 3 %, ratchet-only. A budget
// may fall freely (`--update` lowers it); it rises, over the budget the change
// started from (the merge base's `budget.json`), only through an owner-approved
// changeset line that names the entry and the reason, cited in `approvedBy`.
import type { Size } from './measure.ts'

export const HEADROOM = 1.03

export interface BudgetEntry {
    /** What the entry measured when its budget was set. */
    readonly measured: { readonly gzip: number; readonly brotli: number }
    readonly budget: { readonly gzip: number; readonly brotli: number }
    /** A changeset (repo path) whose `size budget:` line approves a raise. */
    readonly approvedBy?: string
}

export type Budget = Record<string, BudgetEntry>

export const ceilBudget = (measured: number): number =>
    Math.ceil(measured * HEADROOM)

export function entryFor(size: Size, approvedBy?: string): BudgetEntry {
    return {
        measured: { gzip: size.gzip, brotli: size.brotli },
        budget: {
            gzip: ceilBudget(size.gzip),
            brotli: ceilBudget(size.brotli),
        },
        ...(approvedBy ? { approvedBy } : {}),
    }
}

export interface Verdict {
    readonly name: string
    readonly gzip: number
    readonly brotli: number
    readonly budgetGzip: number
    readonly budgetBrotli: number
    readonly ok: boolean
    readonly reason: string
}

/** Every entry must exist, and fit its gzip and its brotli budget. */
export function evaluate(
    sizes: Record<string, Size>,
    budget: Budget
): Verdict[] {
    const names = [...new Set([...Object.keys(sizes), ...Object.keys(budget)])]
    return names.map((name) => {
        const size = sizes[name]
        const entry = budget[name]
        if (!size || !entry) {
            return {
                name,
                gzip: size?.gzip ?? 0,
                brotli: size?.brotli ?? 0,
                budgetGzip: entry?.budget.gzip ?? 0,
                budgetBrotli: entry?.budget.brotli ?? 0,
                ok: false,
                reason: size
                    ? 'no budget for this entry'
                    : 'entry not measured',
            }
        }
        const over: string[] = []
        if (size.gzip > entry.budget.gzip) {
            over.push(`gzip ${size.gzip} > ${entry.budget.gzip}`)
        }
        if (size.brotli > entry.budget.brotli) {
            over.push(`brotli ${size.brotli} > ${entry.budget.brotli}`)
        }
        return {
            name,
            gzip: size.gzip,
            brotli: size.brotli,
            budgetGzip: entry.budget.gzip,
            budgetBrotli: entry.budget.brotli,
            ok: over.length === 0,
            reason: over.join('; '),
        }
    })
}

/**
 * The ratchet, against the budget the change started from (`baseline`: the
 * committed `budget.json` at the merge base, read at the edge by `baseline.ts`).
 *
 * 1. Consistency: a budget is measured + 3 %, or an approved raise.
 * 2. Ratchet: a gzip or brotli budget above the baseline's needs the same
 *    approval, however `measured` was changed with it (measured is a note, the
 *    baseline is the authority). Unchanged and lowered budgets pass; an entry
 *    the baseline lacks is new and passes at measured + 3 %. With no baseline
 *    (null) every entry is new: only the consistency rule applies.
 *
 * An approval is a changeset (`approvedBy`) with a `size budget: <entry> ...` line.
 */
export function ratchetProblems(
    budget: Budget,
    exists: (path: string) => string | null,
    baseline: Budget | null = null
): string[] {
    const problems: string[] = []
    const approved = (name: string, entry: BudgetEntry): boolean => {
        const text = entry.approvedBy ? exists(entry.approvedBy) : null
        return (
            text !== null &&
            new RegExp(`size budget:.*\\b${name}\\b`, 'i').test(text)
        )
    }
    const needs = (name: string): string =>
        `needs an approving changeset line "size budget: ${name} ..." (approvedBy)`
    for (const [name, entry] of Object.entries(budget)) {
        const expected = {
            gzip: ceilBudget(entry.measured.gzip),
            brotli: ceilBudget(entry.measured.brotli),
        }
        const consistent =
            entry.budget.gzip === expected.gzip &&
            entry.budget.brotli === expected.brotli
        if (!consistent) {
            if (
                entry.budget.gzip < expected.gzip ||
                entry.budget.brotli < expected.brotli
            ) {
                problems.push(
                    `${name}: a budget below measured + 3 % is not a ratchet step`
                )
                continue
            }
            if (!approved(name, entry)) {
                problems.push(
                    `${name}: budget above measured + 3 % ${needs(name)}`
                )
                continue
            }
        }
        const before = baseline?.[name]
        if (!before) continue
        const raised: string[] = []
        if (entry.budget.gzip > before.budget.gzip)
            raised.push(`gzip ${before.budget.gzip} -> ${entry.budget.gzip}`)
        if (entry.budget.brotli > before.budget.brotli)
            raised.push(
                `brotli ${before.budget.brotli} -> ${entry.budget.brotli}`
            )
        if (raised.length > 0 && !approved(name, entry)) {
            problems.push(
                `${name}: budget raised over the accepted baseline (${raised.join(', ')}) ${needs(name)}`
            )
        }
    }
    return problems
}
