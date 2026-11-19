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
    type PointerSample,
    recordSample,
    sampleVelocity,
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
    DiagnosticSink,
    FailReason,
    GestureErrorCode,
    GestureEvent,
    PinchEvent,
    Point,
    PointerKind,
    RotationEvent,
    Timers,
    Velocity,
} from './types'
