// Shared RAF run settlement/id/pending tracker; depends only on the core RunResult type.
import type { RunResult } from '~/ani/core'

export class RunTracker {
    #resolve: ((result: RunResult) => void) | null = null
    #id = 0
    #pending = false
    #pendingRunId = 0

    public get id(): number {
        return this.#id
    }

    public begin(): Promise<RunResult> {
        return new Promise<RunResult>((resolve) => {
            this.#resolve = resolve
        })
    }

    public settle(result: RunResult): void {
        const resolve = this.#resolve
        if (resolve === null) return
        this.#resolve = null
        resolve(result)
    }

    public bump(): void {
        this.#id++
    }

    public markPending(): void {
        this.#pending = true
        this.#pendingRunId = this.#id
    }

    public takePending(): boolean {
        if (!this.#pending) return false
        this.#pending = false
        return this.#pendingRunId === this.#id
    }

    public clearPending(): void {
        this.#pending = false
    }
}
