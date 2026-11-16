import {
    type PointerSample,
    recordSample,
    sampleVelocity,
    type Velocity,
} from '@freestylejs/ani-gesture'
import { type DeviceTrace, sanitizeSegment } from './trace_format'

/**
 * One recorded pointer gesture in the gesture package's test-trace shape
 * (`packages/gesture/src/__tests__/traces.ts`: `name`, `samples` from
 * `pointerdown` to the lift, `expected` release velocity), plus where it came
 * from. A value of this type is assignable to that `PointerTrace`.
 */
export interface ConvertedTrace {
    readonly name: string
    /** Down, every move (coalesced samples first), then the lift; times in ms. */
    readonly samples: readonly PointerSample[]
    /**
     * The release velocity (px/s) the current contract gives for these samples
     * (`sampleVelocity` over the contract's history). A recorded fixture freezes
     * this value, so a change of the contract shows as a changed fixture.
     */
    readonly expected: Velocity
    readonly pointerId: number
    readonly pointerType: string
    /** `'up'` ends with a lift; `'cancel'` ends with a `pointercancel`. */
    readonly terminal: 'up' | 'cancel'
    readonly bed: string | null
}

interface OpenGesture {
    readonly pointerType: string
    readonly bed: string | null
    readonly samples: PointerSample[]
}

/** Appends under the contract's ordering: older ignored, same time replaced. */
function append(samples: PointerSample[], sample: PointerSample): void {
    const last = samples.at(-1)
    if (last && sample.time < last.time) return
    if (last && sample.time === last.time) samples[samples.length - 1] = sample
    else samples.push(sample)
}

/** The contract's velocity of a complete sample list. */
function expectedVelocity(samples: readonly PointerSample[]): Velocity {
    const history: PointerSample[] = []
    for (const sample of samples) recordSample(history, sample)
    return sampleVelocity(history)
}

/**
 * Splits a device trace into one test trace per pointer gesture
 * (`pointerdown` .. `pointerup` or `pointercancel`). Pure. Moves without a
 * gesture (a hovering mouse) and gestures still open at the end are dropped.
 */
export function toPointerTraces(trace: DeviceTrace): ConvertedTrace[] {
    const open = new Map<number, OpenGesture>()
    const out: ConvertedTrace[] = []
    const bedName = sanitizeSegment(trace.bed)
    const finish = (
        pointerId: number,
        gesture: OpenGesture,
        terminal: 'up' | 'cancel'
    ): void => {
        open.delete(pointerId)
        if (gesture.samples.length === 0) return
        out.push({
            name: `${bedName}-p${pointerId}-g${out.length}`,
            samples: gesture.samples,
            expected: expectedVelocity(gesture.samples),
            pointerId,
            pointerType: gesture.pointerType,
            terminal,
            bed: gesture.bed,
        })
    }
    for (const event of trace.events) {
        const own: PointerSample = { x: event.x, y: event.y, time: event.t }
        if (event.type === 'pointerdown') {
            const gesture: OpenGesture = {
                pointerType: event.pointerType,
                bed: event.bed,
                samples: [],
            }
            append(gesture.samples, own)
            open.set(event.pointerId, gesture)
            continue
        }
        const gesture = open.get(event.pointerId)
        if (!gesture) continue
        if (event.type === 'pointermove') {
            for (const item of event.coalesced ?? [])
                append(gesture.samples, { x: item.x, y: item.y, time: item.t })
            append(gesture.samples, own)
        } else if (event.type === 'pointerup') {
            append(gesture.samples, own)
            finish(event.pointerId, gesture, 'up')
        } else if (event.type === 'pointercancel') {
            finish(event.pointerId, gesture, 'cancel')
        }
    }
    return out
}
