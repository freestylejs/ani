/**
 * Drivers for the Pinch and Rotation tests: the recognizer under test with its
 * events recorded in the model's shape, the two-finger geometry the tests share,
 * and the comparison against the independent model.
 */
import { expect } from 'vitest'
import { Pinch, Rotation } from '../index'
import type { PinchOptions, RotationOptions } from '../recognizers/options'
import type {
    CancelReason,
    FailReason,
    PinchEvent,
    RotationEvent,
} from '../types'
import { type Ev, type PressWindow, replay } from './device'
import { ManualClock, mount, use } from './harness'
import {
    row,
    type TwoPointerEvent,
    type TwoPointerKind,
} from './two_finger_model'

export interface Observed extends Partial<Omit<TwoPointerEvent, 'kind'>> {
    kind: TwoPointerEvent['kind'] | 'cancel'
    reason?: CancelReason | FailReason | undefined
}

type Event2 = PinchEvent & RotationEvent

export function observe(
    kind: TwoPointerKind,
    options: PinchOptions & RotationOptions = {},
    managed = true
): { recognizer: Pinch | Rotation; seen: Observed[] } {
    const seen: Observed[] = []
    const take =
        (what: Observed['kind']) =>
        (
            event: PinchEvent | RotationEvent,
            reason?: CancelReason | FailReason
        ): void => {
            const e = event as Event2
            seen.push({
                kind: what,
                scale: e.scale,
                ...(e.zoom !== undefined && { startScale: e.scale / e.zoom }),
                rotation: e.rotation,
                ...(e.turn !== undefined && {
                    startRotation: e.rotation - e.turn,
                }),
                scaleVelocity: e.scaleVelocity,
                rotationVelocity: e.rotationVelocity,
                pointers: e.pointers,
                focal: e.focal,
                time: e.time,
                reason,
            })
        }
    const handlers = {
        onPress: take('press'),
        onBegin: take('begin'),
        onChange: take('change'),
        onEnd: take('end'),
        onCancel: (e: PinchEvent | RotationEvent, reason: CancelReason) =>
            take('cancel')(e, reason),
        onFail: (reason: FailReason) =>
            void seen.push({ kind: 'fail', reason }),
    }
    const created =
        kind === 'pinch'
            ? new Pinch({ ...handlers, ...options })
            : new Rotation({ ...handlers, ...options })
    // `managed`: the harness detaches it after the test (and so holds it until then)
    const recognizer = managed ? use(created) : created
    return { recognizer, seen }
}

/** A window of synthetic rows for `replay`. */
export const window2 = (events: readonly Ev[]): PressWindow => ({
    file: 'synthetic',
    index: 0,
    kind: 'touch',
    presses: 2,
    events,
})

/** Replays `rows` on a fresh element for one recognizer; returns what it saw. */
export function run(
    kind: TwoPointerKind,
    rows: readonly Ev[],
    options: PinchOptions & RotationOptions = {}
) {
    const el = mount()
    const clock = new ManualClock()
    const { recognizer, seen } = observe(kind, options)
    recognizer.attach(el)
    replay(window2(rows), el, clock)
    return { el, recognizer, seen }
}

const FIELDS = {
    pinch: ['scale', 'startScale', 'scaleVelocity'],
    rotation: ['rotation', 'startRotation', 'rotationVelocity'],
} as const

/** The recognizer's events equal the model's, kind by kind and value by value. */
export function expectModel(
    kind: TwoPointerKind,
    seen: readonly Observed[],
    model: readonly TwoPointerEvent[],
    label = ''
): void {
    expect(
        seen.map((s) => s.kind),
        label
    ).toEqual(model.map((m) => m.kind))
    model.forEach((expected, i) => {
        const got = seen[i]!
        if (expected.kind === 'fail') return
        for (const field of FIELDS[kind]) {
            const tolerance = field.endsWith('Velocity') ? 1e-6 : 1e-9
            expect(
                got[field]!,
                `${label} event ${i} ${expected.kind} ${field}`
            ).toBeCloseTo(expected[field], -Math.log10(tolerance))
        }
        expect(got.pointers, `${label} event ${i} pointers`).toBe(
            expected.pointers
        )
        expect(got.focal!.x, `${label} event ${i} focal.x`).toBeCloseTo(
            expected.focal.x,
            9
        )
        expect(got.focal!.y, `${label} event ${i} focal.y`).toBeCloseTo(
            expected.focal.y,
            9
        )
        expect(got.time, `${label} event ${i} time`).toBe(expected.time)
    })
}

/**
 * A random two-finger script as rows (seeded): finger 1 down, finger 2 down
 * (sometimes on the same spot, sometimes at the same instant), then random
 * moves of either finger with coalesced samples, equal times and rare stale
 * (older) timestamps, sometimes a third finger, then the lifts.
 */
export function randomTwoFingerRows(rng: () => number): Ev[] {
    const rows: Ev[] = []
    let t = 1000
    const pos = new Map<number, { x: number; y: number }>()
    const at = (id: number) => pos.get(id)!
    const down = (id: number, x: number, y: number) => {
        pos.set(id, { x, y })
        rows.push(row.d(id, x, y, t, id === 1))
    }
    down(1, 100 + rng() * 50, 100 + rng() * 50)
    if (rng() < 0.4) t += Math.floor(rng() * 20)
    if (rng() < 0.15) down(2, at(1).x, at(1).y)
    else down(2, at(1).x + (rng() - 0.5) * 300, at(1).y + (rng() - 0.5) * 300)
    const steps = 6 + Math.floor(rng() * 40)
    for (let i = 0; i < steps; i++) {
        const roll = rng()
        t +=
            roll < 0.1
                ? 0
                : roll < 0.13
                  ? -3
                  : 1 + Math.floor(rng() * (rng() < 0.15 ? 140 : 24))
        if (i === 3 && rng() < 0.25) down(3, 300, 300)
        const id = pick(rng, [1, 2, 2, 2, 3])
        if (!pos.has(id)) continue
        const p = at(id)
        const next = {
            x: p.x + (rng() - 0.5) * 30,
            y: p.y + (rng() - 0.5) * 30,
        }
        const coalesced: { x: number; y: number; t: number }[] = []
        if (rng() < 0.3)
            for (let k = 0; k < 1 + Math.floor(rng() * 2); k++)
                coalesced.push({
                    x: p.x + (next.x - p.x) * (rng() * 2 - 0.5),
                    y: p.y + (next.y - p.y) * (rng() * 2 - 0.5),
                    t: t - 1 - k,
                })
        coalesced.sort((u, v) => u.t - v.t)
        rows.push(row.m(id, next.x, next.y, t, coalesced))
        pos.set(id, next)
    }
    const order = rng() < 0.5 ? [1, 2] : [2, 1]
    for (const id of order) {
        t += 5
        rows.push(row.u(id, at(id).x, at(id).y, t))
    }
    if (pos.has(3)) rows.push(row.u(3, at(3).x, at(3).y, t + 5))
    return rows
}

function pick<T>(rng: () => number, items: readonly T[]): T {
    return items[Math.floor(rng() * items.length)]!
}
