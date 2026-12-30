import type { ResultRow } from './report.ts'

/** Release budgets for one element count, stored in `budget.json`. */
export interface Budget {
    /** Element count the budget applies to. */
    n: number
    /** Maximum script p95 per frame of `values` (ms). */
    valuesP95Ms: number
    /** Maximum script p95 per frame of `list` (ms). */
    listP95Ms: number
    /** Minimum `listGain`: `values` p95 over `list` p95. */
    minListGain: number
    /** Maximum style recalcs per frame of `read`. */
    maxReadStyleRecalcsPerFrame: number
}

/** Metrics derived from several scenarios at one element count. */
export interface DerivedMetrics {
    n: number
    /** Median script p95 of `values` over that of `list`. */
    listGain: number
    /** CDP style recalculations per frame of `read`. */
    readStyleRecalcsPerFrame: number
    /** CDP style recalculations per frame of `thrash`. */
    thrashStyleRecalcsPerFrame: number
    /** CDP layouts per frame of `read`. */
    readLayoutsPerFrame: number
}

export interface BudgetCheck {
    name: string
    ok: boolean
    message: string
}

/** Scenarios the budget needs, in run order. */
export const BUDGET_SCENARIOS: readonly string[] = ['values', 'list', 'read']

/** Element count the release budgets are measured at. */
export const BUDGET_N = 5000
/** The guard for a list: at least this much faster than its values one by one. */
export const MIN_LIST_GAIN = 2.5
/** Approved hard ceiling for `list` p95; `--update-budget` never raises it. */
export const LIST_P95_HARD_MS = 4.5
/** One recalc per frame is the browser's own; the 5% is measurement slack. */
export const MAX_READ_STYLE_RECALCS_PER_FRAME = 1.05
/** Headroom applied to a measured p95 when a budget is written. */
export const BUDGET_HEADROOM = 1.25

function find(
    rows: readonly ResultRow[],
    scenario: string,
    n: number
): ResultRow | undefined {
    return rows.find((row) => row.scenario === scenario && row.n === n)
}

/**
 * Derived metrics per element count, in row order. A value is `NaN` when the
 * scenarios it needs were not run at that count.
 */
export function deriveMetrics(rows: readonly ResultRow[]): DerivedMetrics[] {
    const ns = [...new Set(rows.map((row) => row.n))]
    return ns.map((n) => {
        const values = find(rows, 'values', n)
        const list = find(rows, 'list', n)
        return {
            n,
            listGain:
                values && list
                    ? values.metrics.tickP95 / list.metrics.tickP95
                    : Number.NaN,
            readStyleRecalcsPerFrame:
                find(rows, 'read', n)?.metrics.styleRecalcsPerFrame ??
                Number.NaN,
            thrashStyleRecalcsPerFrame:
                find(rows, 'thrash', n)?.metrics.styleRecalcsPerFrame ??
                Number.NaN,
            readLayoutsPerFrame:
                find(rows, 'read', n)?.metrics.layoutsPerFrame ?? Number.NaN,
        }
    })
}

/** Rounds up to 0.1, ignoring floating point noise below 1e-6. */
function ceilTenth(value: number): number {
    return Math.ceil(Number((value * 10).toFixed(6))) / 10
}

function measured(rows: readonly ResultRow[], scenario: string, n: number) {
    const row = find(rows, scenario, n)
    if (!row) throw new Error(`budget needs ${scenario} at n=${n}`)
    return row
}

/** Budget written by `--update-budget` from a fresh run at `n`. */
export function createBudget(rows: readonly ResultRow[], n: number): Budget {
    return {
        n,
        valuesP95Ms: ceilTenth(
            measured(rows, 'values', n).metrics.tickP95 * BUDGET_HEADROOM
        ),
        listP95Ms: Math.min(
            ceilTenth(
                measured(rows, 'list', n).metrics.tickP95 * BUDGET_HEADROOM
            ),
            LIST_P95_HARD_MS
        ),
        minListGain: MIN_LIST_GAIN,
        maxReadStyleRecalcsPerFrame: MAX_READ_STYLE_RECALCS_PER_FRAME,
    }
}

function isBudget(value: unknown): value is Budget {
    if (typeof value !== 'object' || value === null) return false
    const candidate = value as Record<keyof Budget, unknown>
    return (
        Number.isInteger(candidate.n) &&
        typeof candidate.valuesP95Ms === 'number' &&
        typeof candidate.listP95Ms === 'number' &&
        typeof candidate.minListGain === 'number' &&
        typeof candidate.maxReadStyleRecalcsPerFrame === 'number'
    )
}

/** Parse the text of `budget.json`. */
export function parseBudget(text: string): Budget {
    const parsed: unknown = JSON.parse(text)
    if (!isBudget(parsed)) {
        throw new Error(
            'invalid budget JSON: expected { n, valuesP95Ms, listP95Ms, minListGain, maxReadStyleRecalcsPerFrame }'
        )
    }
    return parsed
}

/** Serialize a budget with the repo's 4-space indentation. */
export function stringifyBudget(budget: Budget): string {
    return `${JSON.stringify(budget, null, 4)}\n`
}

function limit(
    name: string,
    value: number,
    bound: number,
    kind: 'max' | 'min',
    unit: string
): BudgetCheck {
    const ok = kind === 'max' ? value <= bound : value >= bound
    const shown = `${value.toFixed(3)}${unit}`
    const relation = kind === 'max' ? '<=' : '>='
    return {
        name,
        ok,
        message: `${ok ? 'ok  ' : 'FAIL'} ${name}: ${shown} (${relation} ${bound}${unit})`,
    }
}

/** Compares a run against the budget. A missing or `NaN` value fails. */
export function checkBudget(
    rows: readonly ResultRow[],
    budget: Budget
): BudgetCheck[] {
    const { n } = budget
    const derived = deriveMetrics(rows).find((entry) => entry.n === n)
    return [
        limit(
            'values script p95',
            find(rows, 'values', n)?.metrics.tickP95 ?? Number.NaN,
            budget.valuesP95Ms,
            'max',
            ' ms'
        ),
        limit(
            'list script p95',
            find(rows, 'list', n)?.metrics.tickP95 ?? Number.NaN,
            budget.listP95Ms,
            'max',
            ' ms'
        ),
        limit(
            'listGain',
            derived?.listGain ?? Number.NaN,
            budget.minListGain,
            'min',
            'x'
        ),
        limit(
            'read style recalcs per frame',
            derived?.readStyleRecalcsPerFrame ?? Number.NaN,
            budget.maxReadStyleRecalcsPerFrame,
            'max',
            ''
        ),
    ]
}
