/**
 * One hook per recognizer (G-10.1). Each creates one stable instance lazily,
 * passes the latest options to `update()` after every render (a render that
 * brings only fresh handler closures swaps them, G-3.2), and returns the
 * instance: `ref={pan.attach}` binds it (a stable callback ref), and React's
 * `ref(null)` at unmount detaches it on a microtask (G-3.5).
 */
import {
    LongPress,
    type LongPressOptions,
    Pan,
    type PanOptions,
    Pinch,
    type PinchOptions,
    type Recognizer,
    Rotation,
    type RotationOptions,
    Tap,
    type TapOptions,
} from '@freestylejs/ani-gesture'
import { useState } from 'react'
import { useIsoLayoutEffect } from '../ani/owned'

function useRecognizer<O extends object, R extends Recognizer<unknown, O>>(
    Kind: new (options: O) => R,
    options: O
): R {
    const [recognizer] = useState(() => new Kind(options))
    useIsoLayoutEffect(() => recognizer.update(options))
    return recognizer
}

/** A Pan (G-4.1) for one element: `const pan = usePan({ onChange }); <div ref={pan.attach} />`. */
export function usePan(options: PanOptions = {}): Pan {
    return useRecognizer(Pan, options)
}

/** A Tap (G-4.2). Relations are instances: `useTap({ requireFailureOf: [double] })`. */
export function useTap(options: TapOptions = {}): Tap {
    return useRecognizer(Tap, options)
}

/** A LongPress (G-4.3). */
export function useLongPress(options: LongPressOptions = {}): LongPress {
    return useRecognizer(LongPress, options)
}

/** A Pinch (G-4.4); combine with a Pan or Rotation through `simultaneousWith`. */
export function usePinch(options: PinchOptions = {}): Pinch {
    return useRecognizer(Pinch, options)
}

/** A Rotation (G-4.5). */
export function useRotation(options: RotationOptions = {}): Rotation {
    return useRecognizer(Rotation, options)
}
