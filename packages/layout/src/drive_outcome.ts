import type { LayoutDriveResult } from './types'

/**
 * How one drive hold ended (ARCHITECTURE §5.10, "Completion"). The hold owns
 * one outcome; every terminal site of the hold settles it with its result,
 * and the first settle wins, so the completion resolves exactly once and never
 * rejects. The promise is created by the first `release()` / `cancel()` (or
 * terminal call): a hold that ends while nobody awaits it allocates none, and
 * every later call returns the same promise.
 */
export class DriveOutcome {
    private result: LayoutDriveResult | null = null
    private promise: Promise<LayoutDriveResult> | null = null
    private resolve: ((result: LayoutDriveResult) => void) | null = null

    /** An outcome that is already over (a handle returned terminal). */
    static ended(result: LayoutDriveResult): DriveOutcome {
        const outcome = new DriveOutcome()
        outcome.settle(result)
        return outcome
    }

    /** Whether a terminal site has settled it. */
    get settled(): boolean {
        return this.result !== null
    }

    /** The completion promise: one object per outcome. */
    completion(): Promise<LayoutDriveResult> {
        if (this.promise === null) {
            const result = this.result
            this.promise =
                result === null
                    ? new Promise<LayoutDriveResult>((resolve) => {
                          this.resolve = resolve
                      })
                    : Promise.resolve(result)
        }
        return this.promise
    }

    /** Records how the hold ended; a later call changes nothing. */
    settle(result: LayoutDriveResult): void {
        if (this.result !== null) return
        this.result = result
        const resolve = this.resolve
        this.resolve = null
        resolve?.(result)
    }
}
