/**
 * One hook per recognizer (G-10.1). Each creates one stable instance lazily,
 * passes the latest options to `update()` after every render, and returns the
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
import { useEffect, useLayoutEffect, useState } from 'react'
import { wireDiagnostics } from './diagnostics'

// `useLayoutEffect` warns during SSR (React 18); effects never run there anyway.
const useCommitEffect =
    typeof window === 'undefined' ? useEffect : useLayoutEffect

function useRecognizer<O, R extends Recognizer<unknown, O & object>>(
    create: (options: O) => R,
    options: O
): R {
    const [recognizer] = useState(() => create(options))
    useCommitEffect(() => {
        recognizer.update(options as Partial<O & object>)
    })
    useEffect(() => {
        wireDiagnostics(document)
    }, [])
    return recognizer
}

/** A Pan (G-4.1) for one element: `const pan = usePan({ onChange }); <div ref={pan.attach} />`. */
export function usePan(options: PanOptions = {}): Pan {
    return useRecognizer((o: PanOptions) => new Pan(o), options)
}

/** A Tap (G-4.2). Relations are instances: `useTap({ requireFailureOf: [double] })`. */
export function useTap(options: TapOptions = {}): Tap {
    return useRecognizer((o: TapOptions) => new Tap(o), options)
}

/** A LongPress (G-4.3). */
export function useLongPress(options: LongPressOptions = {}): LongPress {
    return useRecognizer((o: LongPressOptions) => new LongPress(o), options)
}

/** A Pinch (G-4.4); combine with a Pan or Rotation through `simultaneousWith`. */
export function usePinch(options: PinchOptions = {}): Pinch {
    return useRecognizer((o: PinchOptions) => new Pinch(o), options)
}

/** A Rotation (G-4.5). */
export function useRotation(options: RotationOptions = {}): Rotation {
    return useRecognizer((o: RotationOptions) => new Rotation(o), options)
}
