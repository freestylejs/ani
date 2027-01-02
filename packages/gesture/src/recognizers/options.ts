/**
 * The recognizers' option types (ARCHITECTURE.md §1.4). They live in the
 * recognizer layer because relations hold recognizer instances.
 */
import type {
    CancelReason,
    FailReason,
    GestureEvent,
    PinchEvent,
    RotationEvent,
    Timers,
} from '../types'
import type { Recognizer } from './recognizer'

/** Relations hold recognizers of any event type. */
type AnyRecognizer = Recognizer<any, any>

/** Options every recognizer takes (G-1.4). */
export interface RecognizerOptions<E> {
    /**
     * `false` fails a waiting recognizer and cancels a live one with `'owner'`
     * (G-3.3), and leaves its element's `touch-action` and selection to the page.
     */
    enabled?: boolean
    /** Recognizers this one never blocks; symmetric, so declaring one side is enough. */
    simultaneousWith?: readonly AnyRecognizer[]
    /** Recognizers that must fail before this one may begin or recognize (G-5.3). */
    requireFailureOf?: readonly AnyRecognizer[]
    /** At `pointerdown`: `false` keeps the pointer out of this recognizer. */
    shouldReceive?(target: Element): boolean
    /** `false`: never write `touch-action` for this recognizer. */
    touchAction?: false
    /**
     * A `will-change` value (e.g. `'transform'`) held on the element from the
     * `pointerdown` that starts a press to the press's terminal (G-5.9), so
     * what the handlers move has its layer before the first moving frame.
     * Never written over an inline `will-change`. Default: none.
     */
    promote?: string | undefined
    onPress?(event: E): void
    onBegin?(event: E): void
    onChange?(event: E): void
    onEnd?(event: E): void
    onCancel?(event: E, reason: CancelReason): void
    onFail?(reason: FailReason): void
}

/** A slop in px, for every pointer type or per type. */
export type Slop = number | { touch?: number; pen?: number; mouse?: number }

export interface PanOptions extends RecognizerOptions<GestureEvent> {
    axis?: 'x' | 'y' | null
    slop?: Slop
    maxPointers?: number
}

/** A tap is discrete: it recognizes, or fails, and never begins, changes, ends or is cancelled. */
export interface TapOptions
    extends Omit<
        RecognizerOptions<GestureEvent>,
        'onBegin' | 'onChange' | 'onEnd' | 'onCancel'
    > {
    taps?: number
    slop?: number
    /** Seconds per press (G-1.5); `Infinity` disables the limit. Default 0.5. */
    maxDuration?: number
    /** Seconds between taps (G-1.5). Default 0.3. */
    interval?: number
    /** Timers for the waiting (G-1.2); default the platform's. */
    timers?: Timers
    onRecognize?(event: GestureEvent): void
}

export interface LongPressOptions extends RecognizerOptions<GestureEvent> {
    /** Seconds of the hold (G-1.5). Default 0.5. */
    duration?: number
    allowableMovement?: number
    track?: boolean
    /** Timers for the hold (G-1.2); default the platform's. */
    timers?: Timers
    /** G-5.8; default `'suppress'`. */
    native?: 'suppress' | 'keep'
}

export interface PinchOptions extends RecognizerOptions<PinchEvent> {
    slop?: number
}

export interface RotationOptions extends RecognizerOptions<RotationEvent> {
    slop?: number
}
