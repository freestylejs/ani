/**
 * Independent statements of the two-pointer values (G-4.4, G-4.5), for the
 * replay and the synthetic scripts: the distance of the first two pointers
 * measured from the second pointer's join, the rotation unwrapped across ±π,
 * the criteria on every coalesced position (G-2.4), the centroid for the focal
 * point (G-2.5), and both scalar velocities under the contract (G-6.1).
 *
 * Written from the architecture text, not from the library's code: the unwrap
 * is `atan2(sin Δ, cos Δ)` (which lands in [−π, π]), not the library's modulo.
 */
import type { PointerSample } from '../kinematics/velocity'
import { appendSample, contractVelocity, type Ev, samplesOf } from './device'

export type TwoPointerKind = 'pinch' | 'rotation'

export interface TwoPointerEvent {
    readonly kind: 'press' | 'begin' | 'change' | 'end' | 'fail'
    readonly scale: number
    readonly startScale: number
    readonly rotation: number
    readonly startRotation: number
    readonly scaleVelocity: number
    readonly rotationVelocity: number
    readonly pointers: number
    readonly focal: { x: number; y: number }
    readonly time: number
}

export interface TwoPointerModel {
    readonly events: TwoPointerEvent[]
    /** The largest and smallest scale reached (before the pointers leave). */
    readonly maxScale: number
    readonly minScale: number
}

const wrapped = (delta: number): number =>
    Math.atan2(Math.sin(delta), Math.cos(delta))

export function twoPointerModel(
    rows: readonly Ev[],
    kind: TwoPointerKind,
    slop = 4
): TwoPointerModel {
    const tracked = new Map<number, { x: number; y: number }>()
    const events: TwoPointerEvent[] = []
    const scales: PointerSample[] = []
    const rotations: PointerSample[] = []
    let baseDistance: number | null = null
    let rawAngle = 0
    let distance = 0
    let scale = 1
    let rotation = 0
    let startScale = 1
    let startRotation = 0
    let begun = false
    let done = false
    let lastTime = 0
    let maxScale = 1
    let minScale = 1

    const centroid = () => {
        let x = 0
        let y = 0
        for (const p of tracked.values()) {
            x += p.x
            y += p.y
        }
        const n = tracked.size || 1
        return { x: x / n, y: y / n }
    }
    // G-6.1: a history whose newest sample is over 100 ms older than the
    // event reads 0
    const fresh = (
        history: readonly { x: number; y: number; time: number }[]
    ) => {
        const newest = history[history.length - 1]
        return newest && lastTime - newest.time <= 100
            ? contractVelocity(history).x
            : 0
    }
    const emit = (what: TwoPointerEvent['kind'], leaving = 0) =>
        events.push({
            kind: what,
            scale,
            startScale,
            rotation,
            startRotation,
            scaleVelocity: fresh(scales),
            rotationVelocity: fresh(rotations),
            pointers: tracked.size - leaving,
            focal: centroid(),
            time: lastTime,
        })
    /** A centroid sample at `time`: the values are measured when two pointers are down. */
    const recorded = (time: number) => {
        lastTime = time
        if (tracked.size < 2) return
        const [a, b] = [...tracked.values()] as [
            { x: number; y: number },
            { x: number; y: number },
        ]
        distance = Math.hypot(b.x - a.x, b.y - a.y)
        const angle = Math.atan2(b.y - a.y, b.x - a.x)
        if (baseDistance === null) {
            if (distance === 0) return
            baseDistance = distance
            rawAngle = angle
        } else {
            rotation += wrapped(angle - rawAngle)
            rawAngle = angle
        }
        scale = distance / baseDistance
        maxScale = Math.max(maxScale, scale)
        minScale = Math.min(minScale, scale)
        appendSample(scales, { x: scale, y: 0, time })
        appendSample(rotations, { x: rotation, y: 0, time })
    }
    const criteria = (): boolean => {
        if (baseDistance === null || tracked.size < 2) return false
        return kind === 'pinch'
            ? Math.abs(distance - baseDistance) >= slop
            : distance * Math.abs(rotation) >= slop
    }

    for (const row of rows) {
        if (done) break
        if (row.type === 'd') {
            if (tracked.size >= 2) continue // a third pointer is not taken
            tracked.set(row.id, { x: row.x, y: row.y })
            lastTime = row.t
            if (tracked.size === 1) emit('press')
            else recorded(row.t)
        } else if (row.type === 'm') {
            if (!tracked.has(row.id)) continue
            let met = false
            for (const s of samplesOf(row)) {
                tracked.set(row.id, { x: s.x, y: s.y })
                recorded(s.t)
                if (!begun && criteria()) met = true
            }
            if (met && !begun) {
                begun = true
                startScale = scale
                startRotation = rotation
                emit('begin')
            } else if (begun) emit('change')
        } else if (row.type === 'u') {
            if (!tracked.has(row.id)) continue
            if (tracked.size === 1) {
                tracked.set(row.id, { x: row.x, y: row.y })
                recorded(row.t)
            } else lastTime = row.t // the lift is the event's time (G-1.4), not a sample
            if (begun) {
                // the terminal repeats the last delivered geometry: the pointer
                // leaves after the event (G-3.2), and is not counted in it
                emit('end', 1)
                tracked.delete(row.id)
            } else {
                tracked.delete(row.id)
                emit('fail')
            }
            done = true
        }
    }
    return { events, maxScale, minScale }
}

// ---- synthetic rows ----------------------------------------------------------

const base = {
    buttons: 1,
    coalesced: [] as readonly { x: number; y: number; t: number }[],
}

export const row = {
    d: (
        id: number,
        x: number,
        y: number,
        t: number,
        primary = id === 1
    ): Ev => ({
        type: 'd',
        id,
        primary,
        x,
        y,
        t,
        ...base,
    }),
    m: (
        id: number,
        x: number,
        y: number,
        t: number,
        coalesced: readonly { x: number; y: number; t: number }[] = []
    ): Ev => ({ type: 'm', id, primary: true, x, y, t, buttons: 1, coalesced }),
    u: (id: number, x: number, y: number, t: number): Ev => ({
        type: 'u',
        id,
        primary: true,
        x,
        y,
        t,
        buttons: 0,
        coalesced: [],
    }),
}
