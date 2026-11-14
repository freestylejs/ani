// The throttled-device budget of the scale curve (3.E, perf W3, O6). A mid-tier
// phone is modelled as Chromium's 4× CPU slowdown (the CDP throttling
// convention) applied to the measured desktop Chromium CPU thread time, which
// a loaded host does not inflate. Budgets:
// - a steady frame: half a 60 Hz frame (8 ms) for the engine, the rest left to
//   the browser and the app. 8 ms / 4 = 2 ms, the §11.5 steady-frame gate at
//   300 movers, so the two agree by construction;
// - a commit (capture + the app's DOM change + flush, one task): 50 ms, half
//   the 100 ms response budget of an input.
// The envelope is the largest N on the curve up to which every animating row
// stays within a budget. Pure, so `node --test` decides it from curve.json.

export const THROTTLED_BUDGET = {
    throttle: 4,
    frameMs: 8,
    commitMs: 50,
} as const

export interface EnvelopeRow {
    readonly engine: string
    readonly n: number
    readonly capStatus: string
    readonly frameThreadP95: number | null
    readonly commitThreadMs: number | null
}

export interface Envelope {
    /** Largest N whose throttled frame p95 (and every smaller N's) fits; null if none. */
    readonly frameN: number | null
    readonly commitN: number | null
}

function largestWithin(
    rows: readonly EnvelopeRow[],
    value: (row: EnvelopeRow) => number | null,
    limit: number
): number | null {
    let best: number | null = null
    for (const row of [...rows].sort((a, b) => a.n - b.n)) {
        const v = value(row)
        if (v === null || !(v * THROTTLED_BUDGET.throttle <= limit)) break
        best = row.n
    }
    return best
}

/** The envelope over Chromium's animating rows (capped rows draw no motion). */
export function budgetEnvelope(rows: readonly EnvelopeRow[]): Envelope {
    const animating = rows.filter(
        (row) => row.engine === 'chromium' && row.capStatus === 'animates'
    )
    return {
        frameN: largestWithin(
            animating,
            (row) => row.frameThreadP95,
            THROTTLED_BUDGET.frameMs
        ),
        commitN: largestWithin(
            animating,
            (row) => row.commitThreadMs,
            THROTTLED_BUDGET.commitMs
        ),
    }
}

/** Whether `maxNodes` lies within both envelopes. */
export function withinBudget(maxNodes: number, envelope: Envelope): boolean {
    return (
        envelope.frameN !== null &&
        envelope.commitN !== null &&
        maxNodes <= envelope.frameN &&
        maxNodes <= envelope.commitN
    )
}
