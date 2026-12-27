import type {
    LongPress as GestureLongPress,
    Pan as GesturePan,
    Pinch as GesturePinch,
    Rotation as GestureRotation,
    Tap as GestureTap,
} from '@freestylejs/ani-gesture'

export type {
    CancelReason,
    FailReason,
    GestureEvent,
    LongPressOptions,
    PanOptions,
    PinchEvent,
    PinchOptions,
    Point,
    PointerKind,
    RotationEvent,
    RotationOptions,
    TapOptions,
    Velocity,
} from '@freestylejs/ani-gesture'
/**
 * The recognizer instances the hooks return, as types only: the classes are
 * values of `@freestylejs/ani-gesture`, and this entry exports no class, so its
 * declarations say exactly what it exports at runtime.
 */
export type LongPress = GestureLongPress
export type Pan = GesturePan
export type Pinch = GesturePinch
export type Rotation = GestureRotation
export type Tap = GestureTap
export type { Said } from '../reading'
export { useLongPress, usePan, usePinch, useRotation, useTap } from './hooks'
