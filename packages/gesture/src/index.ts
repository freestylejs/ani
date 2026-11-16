/**
 * `@freestylejs/ani-gesture`: the single authority for touch, pen and mouse
 * input in Ani (ARCHITECTURE.md). Importing touches no global.
 */
export type { GestureRangeError } from './errors'
export {
    DECELERATION_NORMAL,
    decayPosition,
    decayVelocity,
    project,
    snapTarget,
} from './kinematics/decay'
export { finiteClamp, rubberBand } from './kinematics/math'
export {
    ScrollModel,
    type ScrollModelOptions,
} from './kinematics/scroll_model'
export {
    createVelocityEstimator,
    type PointerSample,
    recordSample,
    sampleVelocity,
    VELOCITY_FALLBACK_MS,
    VELOCITY_MAX_SAMPLES,
    VELOCITY_MIN_SPAN_MS,
    VELOCITY_WINDOW_MS,
    type VelocityEstimator,
} from './kinematics/velocity'
export type { RecognizerState } from './recognizers/core'
export { LongPress } from './recognizers/long_press'
export type {
    LongPressOptions,
    PanOptions,
    PinchOptions,
    RecognizerOptions,
    RotationOptions,
    Slop,
    TapOptions,
} from './recognizers/options'
export { Pan } from './recognizers/pan'
export { Pinch } from './recognizers/pinch'
export { Recognizer } from './recognizers/recognizer'
export { Rotation } from './recognizers/rotation'
export { Tap } from './recognizers/tap'
export { PointerTracker } from './tracker/tracker'
export type {
    CancelReason,
    Clock,
    DiagnosticSink,
    FailReason,
    GestureErrorCode,
    GestureEvent,
    PinchEvent,
    Point,
    PointerKind,
    RotationEvent,
    Velocity,
} from './types'
