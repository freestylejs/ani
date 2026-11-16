/**
 * The public face of every recognizer (G-1.4): `state`, a bound `attach`,
 * `update` and `cancel`. The state machine lives in an internal core, so this
 * surface stays frozen. Exported for typing; subclassing is unsupported.
 */
import type { GestureEvent } from '../types'
import { type RecognizerCore, type RecognizerState, registerCore } from './core'
import type { RecognizerOptions } from './options'

export abstract class Recognizer<
    E,
    O extends RecognizerOptions<E> = RecognizerOptions<E>,
> {
    readonly #core: RecognizerCore<
        GestureEvent,
        RecognizerOptions<GestureEvent>
    >

    /**
     * Binds the recognizer to one element; `null` detaches on a microtask, and
     * a re-attach to the same element before it runs keeps a live gesture
     * (G-3.5). A bound property: `ref={pan.attach}` is a stable callback ref.
     */
    readonly attach: (element: Element | null) => void

    protected constructor(core: object) {
        const typed = core as RecognizerCore<
            GestureEvent,
            RecognizerOptions<GestureEvent>
        >
        this.#core = typed
        registerCore(this, typed)
        this.attach = (element) => typed.attach(element)
    }

    get state(): RecognizerState {
        return this.#core.state
    }

    /** Changes any option, thresholds included; handlers apply from the next event. */
    update(options: Partial<O>): void {
        this.#core.update(options as Partial<RecognizerOptions<GestureEvent>>)
    }

    /** Ends the press: `onCancel('owner')` when live, `onFail('owner')` before. */
    cancel(): void {
        this.#core.cancelByOwner()
    }
}
