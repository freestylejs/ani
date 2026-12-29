// Owns page-visibility attachment and sticky suspension state; reports failures upward to the clock.
import type { VisibilitySource } from './types'

// `true` resolves the environment document lazily, so server rendering and
// documents without event support are a silent no-op.
function defaultVisibilitySource(): VisibilitySource | null {
    const doc = (globalThis as { document?: VisibilitySource }).document
    return typeof doc?.addEventListener === 'function' &&
        typeof doc.removeEventListener === 'function'
        ? doc
        : null
}

export class VisibilityWatch {
    readonly #option: boolean | VisibilitySource
    readonly #report: (error: unknown) => void
    readonly #resolveDefault: () => VisibilitySource | null

    // What it listens to: only while the loop is armed.
    #source: VisibilitySource | null = null
    // Sticky for one frame.
    #suspended = false
    // One function per clock; it reads the source's state at event time, which
    // is what makes only real hidden events suspend.
    readonly #listener = (): void => {
        if (this.#source?.hidden) this.#suspended = true
    }

    public constructor(
        option: boolean | VisibilitySource,
        report: (error: unknown) => void,
        resolveDefault: () => VisibilitySource | null = defaultVisibilitySource
    ) {
        this.#option = option
        this.#report = report
        this.#resolveDefault = resolveDefault
    }

    /**
     * Listens only while the loop is armed: `true` resolves the environment
     * document, a broken or missing source is skipped silently. Attaching
     * happens once per armed period, so re-arms never add a second listener.
     */
    public attach(): void {
        if (this.#source || this.#option === false) return
        const source =
            this.#option === true ? this.#resolveDefault() : this.#option
        if (!source) return
        this.#source = source
        try {
            source.addEventListener('visibilitychange', this.#listener)
        } catch (error) {
            this.#report(error)
        }
    }

    public detach(): void {
        this.#suspended = false
        const source = this.#source
        if (!source) return
        try {
            source.removeEventListener('visibilitychange', this.#listener)
        } catch (error) {
            this.#report(error)
        }
        this.#source = null
    }

    public takeSuspended(): boolean {
        const suspended = this.#suspended
        this.#suspended = false
        return suspended
    }
}
