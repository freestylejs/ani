/**
 * The recorded device presses as test input (G-9.1 "Recorded traces as tests"):
 * the trimmed fixtures under `fixtures/device/`, their loader, a replay that
 * feeds dispatched pointer events to the real tracker with a manual clock, and
 * the independent oracles the replay assertions compare against.
 *
 * The oracles are written from the contract's text with its numbers as
 * literals (8 ms, 32 ms, 100 ms), not from the library's constants or code, so
 * that a mutated constant changes the library and not the expectation.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { PointerSample } from '../kinematics/velocity'
import type { ManualClock } from './harness'
import { pointerEvent } from './pointer'

export const DEVICE_DIR = path.resolve(import.meta.dirname, 'fixtures/device')

export type Kind = 'touch' | 'mouse' | 'pen'

export interface Sample {
    readonly x: number
    readonly y: number
    readonly t: number
}

/** One recorded pointer event of a press window. */
export interface Ev extends Sample {
    readonly type: 'd' | 'm' | 'u' | 'c' | 'g' | 'l'
    readonly id: number
    /** `d` only. */
    readonly primary: boolean
    /** `m` only. */
    readonly buttons: number
    /** `m` only: the coalesced samples as recorded. */
    readonly coalesced: readonly Sample[]
}

export interface PressWindow {
    readonly file: string
    readonly index: number
    readonly kind: Kind
    /** How many presses overlap in this window (2: a two-finger window). */
    readonly presses: number
    readonly events: readonly Ev[]
}

export interface ManifestEntry {
    readonly file: string
    readonly source: string
    readonly revision: string
    readonly presses: number
    readonly windows: number
    readonly bytes: number
    readonly sha256: string
}

export interface Manifest {
    readonly format: string
    readonly note: string
    readonly fixtures: readonly ManifestEntry[]
}

export function loadManifest(): Manifest {
    return JSON.parse(
        readFileSync(path.join(DEVICE_DIR, 'manifest.json'), 'utf8')
    )
}

type RawRow = readonly unknown[]

function parseRow(row: RawRow): Ev {
    const type = row[0] as Ev['type']
    const id = row[1] as number
    if (type === 'd')
        return {
            type,
            id,
            primary: row[2] === 1,
            x: row[3] as number,
            y: row[4] as number,
            t: row[5] as number,
            buttons: 1,
            coalesced: [],
        }
    if (type === 'm')
        return {
            type,
            id,
            primary: true,
            x: row[2] as number,
            y: row[3] as number,
            t: row[4] as number,
            buttons: row[5] as number,
            coalesced: ((row[6] as number[][] | undefined) ?? []).map(
                ([x, y, t]) => ({
                    x: x!,
                    y: y!,
                    t: t!,
                })
            ),
        }
    return {
        type,
        id,
        primary: true,
        x: row[2] as number,
        y: row[3] as number,
        t: row[4] as number,
        buttons: 0,
        coalesced: [],
    }
}

export function loadWindows(): PressWindow[] {
    const out: PressWindow[] = []
    for (const entry of loadManifest().fixtures) {
        const body = JSON.parse(
            readFileSync(path.join(DEVICE_DIR, entry.file), 'utf8')
        ) as {
            windows: { kind: Kind; presses: number; events: RawRow[] }[]
        }
        body.windows.forEach((w, index) =>
            out.push({
                file: entry.file,
                index,
                kind: w.kind,
                presses: w.presses,
                events: w.events.map(parseRow),
            })
        )
    }
    return out
}

/** The window's single press (one pointerdown to its terminal), for `presses === 1`. */
export interface Press {
    readonly window: PressWindow
    readonly kind: Kind
    readonly down: Ev
    /** Moves, in order. */
    readonly moves: readonly Ev[]
    readonly end: Ev
    readonly duration: number
}

export function pressOf(window: PressWindow): Press {
    const down = window.events[0]!
    const end = window.events.find((e) => e.type === 'u' || e.type === 'c')!
    return {
        window,
        kind: window.kind,
        down,
        moves: window.events.filter((e) => e.type === 'm'),
        end,
        duration: end.t - down.t,
    }
}

/** The position samples a pointermove carries, oldest first: its coalesced ones up to its own time, then itself. */
export function samplesOf(event: Ev): Sample[] {
    if (event.type !== 'm') return [event]
    return [...event.coalesced.filter((s) => s.t <= event.t), event]
}

export const distance = (a: Sample, b: Sample): number =>
    Math.hypot(a.x - b.x, a.y - b.y)

/** The farthest any dispatched, coalesced or up position got from the press (px). */
export function maxDisplacement(press: Press): number {
    let max = 0
    for (const move of press.moves)
        for (const s of samplesOf(move))
            max = Math.max(max, distance(s, press.down))
    if (press.end.type === 'u')
        max = Math.max(max, distance(press.end, press.down))
    return max
}

// ---- the velocity contract as an oracle (G-6.1), numbers as literals ----------

/** Appends under the contract: equal time replaces, older time restarts. */
export function appendSample(
    history: PointerSample[],
    sample: PointerSample
): void {
    const last = history.at(-1)
    if (last && sample.time < last.time) history.length = 0
    if (last && sample.time === last.time) history[history.length - 1] = sample
    else history.push(sample)
}

/** The velocity (px/s) of a history: window 8..32 ms (oldest), else the nearest 8..100 ms, else 0. */
export function contractVelocity(history: readonly PointerSample[]): {
    x: number
    y: number
} {
    const newest = history.at(-1)
    if (!newest) return { x: 0, y: 0 }
    const older = history.slice(0, -1).filter((s) => newest.time - s.time >= 8)
    const windowed = older.filter((s) => newest.time - s.time <= 32)
    const nearest = older.at(-1)
    const base =
        windowed[0] ??
        (nearest && newest.time - nearest.time <= 100 ? nearest : null)
    if (!base) return { x: 0, y: 0 }
    const seconds = (newest.time - base.time) / 1000
    return {
        x: (newest.x - base.x) / seconds,
        y: (newest.y - base.y) / seconds,
    }
}

/** The history of one pointer's press up to `last`: down, every sample of every move, then the up. */
export function pressHistory(
    press: Press,
    includeUp: boolean
): PointerSample[] {
    const history: PointerSample[] = []
    const push = (s: Sample) =>
        appendSample(history, { x: s.x, y: s.y, time: s.t })
    push(press.down)
    for (const move of press.moves) for (const s of samplesOf(move)) push(s)
    if (includeUp && press.end.type === 'u') push(press.end)
    return history
}

// ---- replay -----------------------------------------------------------------

export interface Dispatched {
    readonly ev: Ev
    readonly event: PointerEvent
}

/**
 * Feeds the window to `target` as dispatched pointer events, advancing the
 * manual clock to each event's recorded time first (so Tap and LongPress
 * timers fire where they fell due). `after` runs after each event.
 */
export function replay(
    window: PressWindow,
    target: EventTarget,
    clock: ManualClock,
    after?: (dispatched: Dispatched) => void
): Dispatched[] {
    const primary = new Map<number, boolean>()
    const out: Dispatched[] = []
    clock.time = window.events[0]!.t
    for (const ev of window.events) {
        clock.advance(Math.max(0, ev.t - clock.time))
        if (ev.type === 'd') primary.set(ev.id, ev.primary)
        const options = {
            id: ev.id,
            kind: window.kind,
            primary: primary.get(ev.id) ?? true,
            ...(ev.type === 'm' && {
                buttons: ev.buttons,
                coalesced: ev.coalesced.map((s) => ({
                    x: s.x,
                    y: s.y,
                    time: s.t,
                })),
            }),
        }
        const name = {
            d: 'pointerdown',
            m: 'pointermove',
            u: 'pointerup',
            c: 'pointercancel',
            g: 'gotpointercapture',
            l: 'lostpointercapture',
        }[ev.type]
        const event = pointerEvent(name, ev.x, ev.y, ev.t, options)
        target.dispatchEvent(event)
        const dispatched = { ev, event }
        out.push(dispatched)
        after?.(dispatched)
    }
    return out
}
