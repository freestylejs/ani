// Touch input for the browser cases, one interface over two sources:
// - Chromium: real touch through the DevTools protocol (`aniTouch`), with the
//   events' own times and any number of fingers;
// - every engine: SYNTHETIC `PointerEvent`s, one step per animation frame,
//   for engines Playwright cannot drag (WebKit has `touchscreen.tap` only).
//   Pointer capture is stubbed on the recognizer's element, since the engine
//   has no such pointer; results that use it say so through `label`.
import { nextFrame } from './assert'

export interface Point {
    readonly x: number
    readonly y: number
}

/** One finger of a step. */
export interface TouchPoint extends Point {
    readonly id: number
}

/**
 * One step of a multi-finger gesture, listing the fingers down (as the
 * DevTools protocol does): `start` presses the listed fingers not yet down,
 * `move` moves the listed ones that changed (an unlisted finger stays where
 * it is), `end` lifts the listed ones (or every finger when it lists none).
 */
export interface TouchStep {
    readonly type: 'start' | 'move' | 'end'
    readonly points: readonly TouchPoint[]
}

export interface Driver {
    readonly label: string
    /** A one-finger drag: down at `path[0]`, a move per point `stepMs` apart, lifted at the last. */
    drag(path: readonly Point[], stepMs: number, lift?: boolean): Promise<void>
    /** Any number of fingers, one step every `stepMs`. */
    gesture(steps: readonly TouchStep[], stepMs: number): Promise<void>
}

/** A one-finger drag as gesture steps. */
function dragSteps(path: readonly Point[], lift: boolean): TouchStep[] {
    const steps: TouchStep[] = path.map((p, i) => ({
        type: i === 0 ? 'start' : 'move',
        points: [{ id: 1, x: p.x, y: p.y }],
    }))
    if (lift) steps.push({ type: 'end', points: [] })
    return steps
}

/** Real touch through the DevTools protocol, with the events' own times (Chromium). */
export const cdpTouch: Driver = {
    label: 'CDP touch',
    drag(path, stepMs, lift = true) {
        return cdpTouch.gesture(dragSteps(path, lift), stepMs)
    },
    async gesture(steps, stepMs) {
        await window.aniTouch(
            steps.map((step, i) => ({
                type: step.type,
                points: step.points.map((p) => ({ id: p.id, x: p.x, y: p.y })),
                t: i * stepMs,
            })),
            Date.now() / 1000
        )
        await nextFrame()
    },
}

/** The synthetic pointer id of a finger (the first keeps the historical 41). */
const pointerId = (finger: number) => 40 + finger

/**
 * SYNTHETIC pointer events, one step per animation frame: the library's side
 * in an engine Playwright cannot drag. Finger 1 is the primary pointer, so
 * one gesture can be driven over several calls; a `start` and an `end` fire
 * at once, a `move` one frame after the step before it, so a lift comes right
 * after the last move, as a flick ends.
 *
 * Event times follow `stepMs`, as the DevTools driver's do: step `i` of a
 * `gesture` call is stamped `stepMs · i` after the call began (its
 * `timeStamp`, which the recognizers' velocity reads). With `stepMs` 0 (`drag`
 * and one-step calls) every event carries the real time it fires at. Without
 * this a flick's speed was the host's frame interval: 14 px per frame clears a
 * card at 60 Hz and stays on it at 30 (a slow runner's headless WebKit). Times
 * never go back across calls.
 */
export function syntheticTouch(element: HTMLElement): Driver {
    /** The fingers down, across calls. */
    const down = new Map<number, Point>()
    /** The last event time stamped (ms), so a later call never goes back. */
    let lastStamp = Number.NEGATIVE_INFINITY
    const driver: Driver = {
        label: 'SYNTHETIC pointer events',
        drag(path, _stepMs, lift = true) {
            return driver.gesture(dragSteps(path, lift), 0)
        },
        async gesture(steps, stepMs) {
            Object.assign(element, {
                setPointerCapture: () => undefined,
                releasePointerCapture: () => undefined,
                hasPointerCapture: () => false,
            })
            let begun = Number.NaN
            let index = 0
            const stampOf = () => {
                const now = performance.now()
                if (Number.isNaN(begun)) begun = Math.max(now, lastStamp)
                const at = stepMs > 0 ? begun + index * stepMs : now
                lastStamp = Math.max(lastStamp, at)
                return lastStamp
            }
            const fire = (type: string, p: TouchPoint) => {
                const target = document.elementFromPoint(p.x, p.y) ?? element
                const event = new PointerEvent(type, {
                    pointerId: pointerId(p.id),
                    pointerType: 'touch',
                    isPrimary: p.id === 1,
                    clientX: p.x,
                    clientY: p.y,
                    buttons: type === 'pointerup' ? 0 : 1,
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                })
                // an own data property shadows Event.prototype's getter
                Object.defineProperty(event, 'timeStamp', { value: stampOf() })
                target.dispatchEvent(event)
            }
            try {
                for (const [i, step] of steps.entries()) {
                    index = i
                    if (step.type === 'move') await nextFrame()
                    if (step.type === 'start')
                        for (const p of step.points) {
                            if (down.has(p.id)) continue
                            down.set(p.id, p)
                            fire('pointerdown', p)
                        }
                    else if (step.type === 'move')
                        for (const p of step.points) {
                            const at = down.get(p.id)
                            if (at && at.x === p.x && at.y === p.y) continue
                            down.set(p.id, p)
                            fire('pointermove', p)
                        }
                    else {
                        const lifted =
                            step.points.length > 0
                                ? step.points
                                : [...down].map(([id, p]) => ({ id, ...p }))
                        for (const p of lifted) {
                            const at = down.get(p.id) ?? p
                            down.delete(p.id)
                            fire('pointerup', { id: p.id, x: at.x, y: at.y })
                        }
                    }
                }
            } finally {
                for (const key of [
                    'setPointerCapture',
                    'releasePointerCapture',
                    'hasPointerCapture',
                ])
                    Reflect.deleteProperty(element, key)
            }
            await nextFrame()
        },
    }
    return driver
}

/** A vertical path from `y` in `count` steps of `step` px. */
export function line(
    x: number,
    y: number,
    step: number,
    count: number
): Point[] {
    return Array.from({ length: count + 1 }, (_, i) => ({ x, y: y + i * step }))
}
