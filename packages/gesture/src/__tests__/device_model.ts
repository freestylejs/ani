/**
 * A second, independent statement of a multi-pointer Pan under G-2.5 (centroid,
 * re-anchoring, translation from the press) and G-6.1 (velocity of the centroid
 * history), written for the recorded two-finger windows. It shares no code with
 * the library; the replay test compares the two event by event.
 *
 * The history is kept in translation space (centroid minus press, as it was when
 * recorded), so the shift of G-2.5 step 2 needs no bookkeeping: shifting the
 * press and the history by the same delta leaves every recorded translation as
 * it was.
 */
import type { PointerSample } from '../kinematics/velocity'
import { appendSample, contractVelocity, type Ev, samplesOf } from './device'

export interface ModelEvent {
    readonly kind: 'begin' | 'change' | 'end'
    readonly translation: { x: number; y: number }
    readonly velocity: { x: number; y: number }
    readonly pointers: number
    /** How far the finger that caused this event moved (px). */
    readonly ownDisplacement: number
}

export interface PanModel {
    readonly events: ModelEvent[]
    readonly start: { x: number; y: number }
    /** The centroid jump the first lift would cause without the shift (px). */
    readonly liftJump: number
}

export function panModel(rows: readonly Ev[], slop: number): PanModel {
    const positions = new Map<number, { x: number; y: number }>()
    const history: PointerSample[] = []
    const events: ModelEvent[] = []
    let press = { x: 0, y: 0 }
    let begun = false
    let start = { x: 0, y: 0 }
    let liftJump = Number.NaN

    const centroid = () => {
        let x = 0
        let y = 0
        for (const p of positions.values()) {
            x += p.x
            y += p.y
        }
        const n = positions.size || 1
        return { x: x / n, y: y / n }
    }
    const translation = () => {
        const c = centroid()
        return { x: c.x - press.x, y: c.y - press.y }
    }
    const record = (time: number) => {
        const t = translation()
        appendSample(history, { x: t.x, y: t.y, time })
    }
    const emit = (kind: ModelEvent['kind'], own: number) =>
        events.push({
            kind,
            translation: translation(),
            velocity: contractVelocity(history),
            pointers: positions.size,
            ownDisplacement: own,
        })
    const shift = (before: { x: number; y: number }) => {
        const after = centroid()
        press = {
            x: press.x + after.x - before.x,
            y: press.y + after.y - before.y,
        }
        return Math.hypot(after.x - before.x, after.y - before.y)
    }

    for (const row of rows) {
        if (row.type === 'd') {
            if (positions.size === 0) {
                positions.set(row.id, { x: row.x, y: row.y })
                press = { x: row.x, y: row.y }
                history.length = 0
                record(row.t)
            } else {
                const before = centroid()
                positions.set(row.id, { x: row.x, y: row.y })
                shift(before)
                record(row.t)
            }
        } else if (row.type === 'm') {
            const previous = positions.get(row.id)!
            let met = false
            for (const s of samplesOf(row)) {
                positions.set(row.id, { x: s.x, y: s.y })
                record(s.t)
                const t = translation()
                if (!begun && Math.hypot(t.x, t.y) >= slop) met = true
            }
            const own = Math.hypot(row.x - previous.x, row.y - previous.y)
            if (met && !begun) {
                begun = true
                start = translation()
                emit('begin', own)
            } else if (begun) emit('change', own)
        } else if (row.type === 'u') {
            if (positions.size === 1) {
                const previous = positions.get(row.id)!
                const wasBegun = begun
                positions.set(row.id, { x: row.x, y: row.y })
                record(row.t)
                const t = translation()
                if (!begun && Math.hypot(t.x, t.y) >= slop) {
                    begun = true
                    start = t
                    emit(
                        'begin',
                        Math.hypot(row.x - previous.x, row.y - previous.y)
                    )
                }
                // a lift that moved a live Pan is delivered through onChange
                // before onEnd (G-3.2)
                if (wasBegun && (row.x !== previous.x || row.y !== previous.y))
                    emit(
                        'change',
                        Math.hypot(row.x - previous.x, row.y - previous.y)
                    )
                if (begun)
                    emit(
                        'end',
                        Math.hypot(row.x - previous.x, row.y - previous.y)
                    )
                positions.delete(row.id)
            } else {
                const before = centroid()
                positions.delete(row.id)
                const jump = shift(before)
                if (Number.isNaN(liftJump)) liftJump = jump
            }
        }
    }
    return { events, start, liftJump }
}
