/**
 * The public value types of `@freestylejs/ani-gesture` (ARCHITECTURE.md §1.4).
 * No runtime code lives here.
 */
/** A position or a vector in client px. */
export interface Point {
    readonly x: number
    readonly y: number
}

/** A pointer's input type. An unknown `pointerType` is read as `'mouse'`. */
export type PointerKind = 'touch' | 'pen' | 'mouse'

/**
 * Why a live (began) recognizer was cancelled (G-3.4). Members may be added in
 * a minor release: treat an unknown reason like `'owner'`.
 */
export type CancelReason =
    | 'browser'
    | 'lost-capture'
    | 'blur'
    | 'unmount'
    | 'input'
    | 'handler'
    | 'owner'
    | 'arbitration'

/**
 * Why a recognizer failed before it began, or a discrete one before it
 * recognized (G-3.4). Members may be added in a minor release: treat an
 * unknown reason like `'owner'`.
 */
export type FailReason =
    | 'lifted'
    | 'axis'
    | 'slop'
    | 'timeout'
    | 'pointers'
    | 'arbitration'
    | 'browser'
    | 'blur'
    | 'unmount'
    | 'input'
    | 'handler'
    | 'owner'

/** A velocity in px/s. */
export type Velocity = Point

/** The timer source of the recognizers that wait (Tap, LongPress). */
export interface Clock {
    now(): number
    setTimeout(callback: () => void, ms: number): unknown
    clearTimeout(handle: unknown): void
}

/** Receives development diagnostics: a stable code and a plain detail object (§8). */
export type DiagnosticSink = (
    code: string,
    detail: Readonly<Record<string, unknown>>
) => void

/** The `.code` of every `RangeError` the package throws (§8). */
export type GestureErrorCode =
    | 'ANI_GESTURE_INVALID_OPTIONS'
    | 'ANI_GESTURE_RELATION_CYCLE'

/** What a recognizer's handlers receive (G-1.4). */
export interface GestureEvent {
    /** The centroid of the recognizer's pointers (client px), latest dispatched positions. */
    readonly point: Point
    /** The centroid at press: the translation's origin, re-anchored when the finger count changes. */
    readonly press: Point
    /** `point − press`. */
    readonly translation: Point
    /** The translation at the recognizing event; subtract it to absorb the slop. */
    readonly startTranslation: Point
    /** The centroid's velocity (px/s) under the velocity contract (G-6.1). */
    readonly velocity: Velocity
    readonly pointerType: PointerKind
    /** How many pointers the recognizer tracks. */
    readonly pointers: number
    /** The pressed element: the `pointerdown`'s innermost element. */
    readonly target: Element
    /** The causing event's `timeStamp` (ms), or the clock's time for a timer. */
    readonly time: number
}

/** A Pinch's event (G-4.4). */
export interface PinchEvent extends GestureEvent {
    readonly scale: number
    /** `scale` at the recognizing event. */
    readonly startScale: number
    /** 1/s. */
    readonly scaleVelocity: number
    readonly focal: Point
}

/** A Rotation's event (G-4.5). */
export interface RotationEvent extends GestureEvent {
    /** Radians, unwrapped across ±π. */
    readonly rotation: number
    /** `rotation` at the recognizing event. */
    readonly startRotation: number
    /** rad/s. */
    readonly rotationVelocity: number
    readonly focal: Point
}
