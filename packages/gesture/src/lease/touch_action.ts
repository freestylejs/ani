/**
 * `touch-action` derivation and comparison (G-5.4). Pure.
 */

/** What one recognizer needs from `touch-action`. */
export type TouchActionNeed = 'none' | 'manipulation' | 'pan-x' | 'pan-y'

/**
 * The value an attached set of recognizers needs, or `null` for an empty set.
 * `manipulation` yields to any other value; `none` beats `pan-x` and `pan-y`;
 * `pan-x` with `pan-y` gives `none`.
 */
export function touchActionFor(
    needs: Iterable<TouchActionNeed>
): TouchActionNeed | null {
    let manipulation = false
    let panX = false
    let panY = false
    let none = false
    for (const need of needs) {
        if (need === 'manipulation') manipulation = true
        else if (need === 'pan-x') panX = true
        else if (need === 'pan-y') panY = true
        else none = true
    }
    if (none || (panX && panY)) return 'none'
    if (panX) return 'pan-x'
    if (panY) return 'pan-y'
    return manipulation ? 'manipulation' : null
}

const PAN_X = 1
const PAN_Y = 2
const ZOOM = 4
const DOUBLE_TAP = 8

/**
 * The native behaviours a computed `touch-action` value allows, as a bit set.
 * Unknown tokens allow nothing extra; an empty value reads as `auto`.
 */
export function allowedBy(value: string): number {
    const tokens = value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (tokens.length === 0 || tokens.includes('auto'))
        return PAN_X | PAN_Y | ZOOM | DOUBLE_TAP
    let allowed = 0
    for (const token of tokens) {
        if (token === 'manipulation') allowed |= PAN_X | PAN_Y | ZOOM
        else if (
            token === 'pan-x' ||
            token === 'pan-left' ||
            token === 'pan-right'
        )
            allowed |= PAN_X
        else if (
            token === 'pan-y' ||
            token === 'pan-up' ||
            token === 'pan-down'
        )
            allowed |= PAN_Y
        else if (token === 'pinch-zoom') allowed |= ZOOM
    }
    return allowed
}

/** Whether `declared` is at least as restrictive as `needed`. */
export function satisfies(declared: string, needed: TouchActionNeed): boolean {
    const extra = allowedBy(declared) & ~allowedBy(needed)
    return extra === 0
}

/** The pan axes a value reserves to script: `'x'`, `'y'`, both, or none. */
export function reservedAxes(value: string): { x: boolean; y: boolean } {
    const allowed = allowedBy(value)
    return { x: (allowed & PAN_X) === 0, y: (allowed & PAN_Y) === 0 }
}
