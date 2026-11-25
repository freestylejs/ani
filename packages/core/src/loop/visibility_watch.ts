// Owns page-visibility attachment and sticky suspension state; reports failures upward to the clock.
import type { VisibilitySource } from './types'

// `true` resolves the environment document lazily, so server rendering and
// documents without event support are a silent no-op.
function defaultVisibilitySource(): VisibilitySource | null {
    const doc = (globalThis as { document?: VisibilitySource }).document
    if (!doc) return null
    return typeof doc.addEventListener === 'function' &&
        typeof doc.removeEventListener === 'function'
        ? doc
        : null
}

export class VisibilityWatch {
    readonly #option: boolean | VisibilitySource
    readonly #report: (error: unknown) => void
    readonly #resolveDefault: () => VisibilitySource | null

    // Page visibility: the listener exists only while the loop is armed and is
    // created once per clock. `suspended` is sticky for one frame.
    #source: VisibilitySource | null = null
    #attached = false
    #listener: (() => void) | null = null
    #suspended = false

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
        if (this.#attached || this.#option === false) return
        const source =
            this.#option === true ? this.#resolveDefault() : this.#option
        if (!source) return
        this.#attached = true
        this.#source = source
        if (!this.#listener) {
            // One function per clock; it reads the source's state at event
            // time, which is what makes only real hidden events suspend.
            this.#listener = () => {
                if (this.#source?.hidden) this.#suspended = true
            }
        }
        try {
            source.addEventListener('visibilitychange', this.#listener)
        } catch (error) {
            this.#report(error)
        }
    }

    public detach(): void {
        this.#suspended = false
        if (!this.#attached) return
        this.#attached = false
        const source = this.#source
        if (!source || !this.#listener) return
        try {
            source.removeEventListener('visibilitychange', this.#listener)
        } catch (error) {
            this.#report(error)
        }
    }

    public takeSuspended(): boolean {
        const suspended = this.#suspended
        this.#suspended = false
        return suspended
    }
}
