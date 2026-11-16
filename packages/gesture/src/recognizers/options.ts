/**
 * The recognizers' option types (ARCHITECTURE.md §1.4). They live in the
 * recognizer layer because relations hold recognizer instances.
 */
import type {
    CancelReason,
    Clock,
    FailReason,
    GestureEvent,
    PinchEvent,
    RotationEvent,
} from '../types'
import type { Recognizer } from './recognizer'

// biome-ignore lint/suspicious/noExplicitAny: relations hold recognizers of any event type
type AnyRecognizer = Recognizer<any, any>

/** Options every recognizer takes (G-1.4). */
export interface RecognizerOptions<E> {
    /** `false` fails a waiting recognizer and cancels a live one with `'owner'` (G-3.3). */
    enabled?: boolean
    /** Recognizers this one never blocks; symmetric, so declaring one side is enough. */
    simultaneousWith?: readonly AnyRecognizer[]
    /** Recognizers that must fail before this one may begin or recognize (G-5.3). */
    requireFailureOf?: readonly AnyRecognizer[]
    /** At `pointerdown`: `false` keeps the pointer out of this recognizer. */
    shouldReceive?(target: Element): boolean
    /** `false`: never write `touch-action` for this recognizer. */
    touchAction?: false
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

export interface TapOptions extends RecognizerOptions<GestureEvent> {
    taps?: number
    slop?: number
    maxDuration?: number
    interval?: number
    clock?: Clock
    onRecognize?(event: GestureEvent): void
}

export interface LongPressOptions extends RecognizerOptions<GestureEvent> {
    duration?: number
    allowableMovement?: number
    track?: boolean
    clock?: Clock
    /** G-5.8; default `'suppress'`. */
    native?: 'suppress' | 'keep'
}

export interface PinchOptions extends RecognizerOptions<PinchEvent> {
    slop?: number
}

export interface RotationOptions extends RecognizerOptions<RotationEvent> {
    slop?: number
}
