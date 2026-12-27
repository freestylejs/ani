/**
 * One hook per recognizer (G-10.1). Each creates one stable instance, passes
 * what the options say to `update()` whenever it changes (one that brings only
 * fresh handler closures swaps them, G-3.2), and returns the instance:
 * `ref={pan.attach}` binds it once the element is in the page, and it is
 * detached on a microtask when the element goes (G-3.5).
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
import { NotReadyError, untrack } from 'solid-js'
import { read, type Said, useElement } from '../reading'

function useRecognizer<O extends object, R extends Recognizer<unknown, O>>(
    Kind: new (options: O) => R,
    options: Said<O>
): R {
    let made: O | null = null
    let recognizer = null as R | null
    let thrown: unknown
    const ref = useElement(
        (element) => {
            attach(element)
            return () => attach(null)
        },
        () => {
            try {
                const now = read(options)
                if (recognizer === null) {
                    made = now
                    recognizer = untrack(() => new Kind(now))
                }
                return now
            } catch (error) {
                thrown = error
                throw error
            }
        },
        // they may have changed before the page was there
        (now) => {
            if (now !== made) recognizer!.update(now)
            made = null
        }
    )
    if (recognizer === null) {
        // options that wait for data are given once it is there
        if (!(thrown instanceof NotReadyError)) throw thrown
        recognizer = new Kind({} as O)
    }
    const own = recognizer
    const { attach } = own
    ;(own as { attach: typeof attach }).attach = ref
    return own
}

/** A Pan (G-4.1) for one element: `const pan = usePan({ onChange }); <div ref={pan.attach} />`. */
export function usePan(options: Said<PanOptions> = {}): Pan {
    return useRecognizer(Pan, options)
}

/** A Tap (G-4.2). Relations are instances: `useTap({ requireFailureOf: [double] })`. */
export function useTap(options: Said<TapOptions> = {}): Tap {
    return useRecognizer(Tap, options)
}

/** A LongPress (G-4.3). */
export function useLongPress(options: Said<LongPressOptions> = {}): LongPress {
    return useRecognizer(LongPress, options)
}

/** A Pinch (G-4.4); combine with a Pan or Rotation through `simultaneousWith`. */
export function usePinch(options: Said<PinchOptions> = {}): Pinch {
    return useRecognizer(Pinch, options)
}

/** A Rotation (G-4.5). */
export function useRotation(options: Said<RotationOptions> = {}): Rotation {
    return useRecognizer(Rotation, options)
}
