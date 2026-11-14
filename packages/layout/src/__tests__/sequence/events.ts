/**
 * I7's event ledger (design note §4, CP2-J-002): the warnings and diagnostics
 * an op must produce, predicted from the model, against what the engine
 * emitted. A diagnostic is predicted per (code, subject) with a required
 * count range; a warning (its subject is not observable in its text) per code
 * with a count range. Whatever was not predicted fails, so do missing,
 * repeated and wrong-subject events. The ledger is drained after every op and
 * then empty: nothing stays allowed once its cause is over.
 */

export interface ObservedDiagnostic {
    readonly code: string
    /** The participant's `data-seq` name, or `-` for an element-less event. */
    readonly subject: string
}

export interface LedgerFailure {
    readonly subject: string
    readonly detail: string
}

interface Range {
    min: number
    max: number
}

export class EventLedger {
    private readonly diagnostics = new Map<string, Range>()
    private readonly warnings = new Map<string, Range>()

    /** `code` on `subject` exactly once more (a definite prediction). */
    diagnostic(code: string, subject: string): void {
        const r = this.range(this.diagnostics, `${code}\0${subject}`)
        r.min += 1
        r.max += 1
    }

    /** `code` on `subject` at most once more (the model cannot decide it). */
    maybeDiagnostic(code: string, subject: string): void {
        this.range(this.diagnostics, `${code}\0${subject}`).max += 1
    }

    /** Between `min` and `max` more warnings with `code`. */
    warning(code: string, min: number, max: number = min): void {
        const r = this.range(this.warnings, code)
        r.min += min
        r.max += max
    }

    /**
     * Compares one drain's observations with the predictions and clears them.
     * `messages` are the warnings' text (`[CODE] message <url>`).
     */
    settle(
        messages: readonly string[],
        events: readonly ObservedDiagnostic[]
    ): LedgerFailure[] {
        const failures: LedgerFailure[] = []
        const seenWarnings = new Map<string, number>()
        for (const message of messages) {
            const code = /^\[([A-Z0-9_]+)\]/.exec(message)?.[1] ?? message
            seenWarnings.set(code, (seenWarnings.get(code) ?? 0) + 1)
        }
        for (const [code, n] of seenWarnings) {
            const r = this.warnings.get(code) ?? { min: 0, max: 0 }
            if (n > r.max)
                failures.push({
                    subject: '-',
                    detail: `warning ${code} ×${n}, the model predicts ${describe(r)}`,
                })
        }
        for (const [code, r] of this.warnings)
            if ((seenWarnings.get(code) ?? 0) < r.min)
                failures.push({
                    subject: '-',
                    detail: `warning ${code} ×${seenWarnings.get(code) ?? 0}, the model predicts ${describe(r)}`,
                })
        const seen = new Map<string, number>()
        for (const event of events) {
            const key = `${event.code}\0${event.subject}`
            seen.set(key, (seen.get(key) ?? 0) + 1)
        }
        for (const [key, n] of seen) {
            const r = this.diagnostics.get(key) ?? { min: 0, max: 0 }
            if (n > r.max) {
                const [code, subject] = key.split('\0') as [string, string]
                failures.push({
                    subject,
                    detail: `diagnostic ${code} ×${n}, the model predicts ${describe(r)}`,
                })
            }
        }
        for (const [key, r] of this.diagnostics)
            if ((seen.get(key) ?? 0) < r.min) {
                const [code, subject] = key.split('\0') as [string, string]
                failures.push({
                    subject,
                    detail: `diagnostic ${code} ×${seen.get(key) ?? 0}, the model predicts ${describe(r)}`,
                })
            }
        this.diagnostics.clear()
        this.warnings.clear()
        return failures
    }

    private range(map: Map<string, Range>, key: string): Range {
        let r = map.get(key)
        if (!r) {
            r = { min: 0, max: 0 }
            map.set(key, r)
        }
        return r
    }
}

function describe(r: Range): string {
    return r.min === r.max ? `${r.min}` : `${r.min}–${r.max}`
}
