// @vitest-environment jsdom
// Director's smoke checks of Pinch and Rotation (G-4.4, G-4.5); the full G2
// matrix lives in pinch.test.ts and rotation.test.ts.
import { expect, it } from 'vitest'
import { Pan, Pinch, Rotation } from '../index'
import type { PinchEvent, RotationEvent } from '../types'
import { Finger, installDomCleanup, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

it('a Pinch begins past its slop and reports scale, startScale and the focal point', () => {
    const el = mount()
    const seen: string[] = []
    const fmt = (name: string) => (e: PinchEvent) =>
        void seen.push(
            `${name} ${e.scale.toFixed(3)} ${e.startScale.toFixed(3)} ${e.focal.x},${e.focal.y} ${e.pointers}`
        )
    use(
        new Pinch({
            onPress: fmt('press'),
            onBegin: fmt('begin'),
            onChange: fmt('change'),
            onEnd: fmt('end'),
            onFail: (r) => void seen.push(`fail ${r}`),
        })
    ).attach(el)
    const a = new Finger('touch', 1, true)
    const b = new Finger('touch', 2, false)
    a.down(el, 100, 100, 0)
    b.down(el, 200, 100, 0)
    b.move(el, 203, 100, 8) // +3 px: under the 4 px slop
    b.move(el, 210, 100, 16) // +10 px: begins at scale 1.1
    a.move(el, 90, 100, 24) // distance 120: scale 1.2
    a.up(el, 90, 100, 32)
    b.up(el, 210, 100, 40)
    expect(seen).toEqual([
        'press 1.000 1.000 100,100 1',
        'begin 1.100 1.100 155,100 2',
        'change 1.200 1.100 150,100 2',
        // after a's lift the focal point is the remaining finger (G-2.5 re-anchors
        // the translation, not the point); scale keeps its last two-pointer value
        'end 1.200 1.100 210,100 1',
    ])
})

it('one finger alone fails a Pinch with pointers, and a Rotation unwraps across ±π', () => {
    const el = mount()
    const pinchLog: string[] = []
    use(new Pinch({ onFail: (r) => void pinchLog.push(r) })).attach(el)
    const one = new Finger('touch', 1, true)
    one.down(el, 10, 10, 0)
    one.move(el, 60, 10, 16)
    one.up(el, 60, 10, 32)
    expect(pinchLog).toEqual(['pointers'])

    const turns: number[] = []
    const rotation = use(
        new Rotation({
            onChange: (e: RotationEvent) => void turns.push(e.rotation),
            onEnd: (e: RotationEvent) => void turns.push(e.rotation),
        })
    )
    rotation.attach(el)
    const a = new Finger('touch', 3, true)
    const b = new Finger('touch', 4, false)
    // b starts left of a (angle π) and swings below it, through −π, a full turn
    a.down(el, 100, 100, 100)
    b.down(el, 0, 100, 100)
    const steps = 12
    for (let i = 1; i <= steps; i++) {
        const angle = Math.PI + (i * 2 * Math.PI) / steps
        b.move(
            el,
            100 + 100 * Math.cos(angle),
            100 + 100 * Math.sin(angle),
            100 + i * 8
        )
    }
    b.up(el, 0, 100, 100 + 13 * 8)
    expect(turns.at(-1)).toBeCloseTo(2 * Math.PI, 9)
    // every change turns forward (no ±2π jump at −π); the end repeats the last value
    for (let i = 1; i < turns.length - 1; i++)
        expect(turns[i]! - turns[i - 1]!).toBeGreaterThan(0)
    expect(turns.at(-1)).toBe(turns.at(-2))
})

it('a Pan simultaneous with a Pinch: one grant each, no arbitration, translation continuous', () => {
    const el = mount()
    const log: string[] = []
    const pinch = new Pinch({
        onBegin: () => void log.push('pinch.begin'),
        onEnd: () => void log.push('pinch.end'),
        onFail: (r) => void log.push(`pinch.fail ${r}`),
        onCancel: (_e, r) => void log.push(`pinch.cancel ${r}`),
    })
    const offsets: number[] = []
    const pan = new Pan({
        simultaneousWith: [pinch],
        onBegin: () => void log.push('pan.begin'),
        onChange: (e) =>
            void offsets.push(e.translation.x - e.startTranslation.x),
        onEnd: () => void log.push('pan.end'),
        onFail: (r) => void log.push(`pan.fail ${r}`),
        onCancel: (_e, r) => void log.push(`pan.cancel ${r}`),
    })
    use(pinch).attach(el)
    use(pan).attach(el)
    const a = new Finger('touch', 1, true)
    const b = new Finger('touch', 2, false)
    a.down(el, 100, 100, 0)
    a.move(el, 110, 100, 8)
    b.down(el, 300, 100, 16)
    b.move(el, 330, 100, 24)
    a.move(el, 120, 100, 32)
    a.up(el, 120, 100, 40) // the Pinch ends; the Pan re-anchors and continues
    b.move(el, 340, 100, 48)
    b.up(el, 340, 100, 56)
    expect(log).toEqual(['pan.begin', 'pinch.begin', 'pinch.end', 'pan.end'])
    for (let i = 1; i < offsets.length; i++)
        expect(Math.abs(offsets[i]! - offsets[i - 1]!)).toBeLessThanOrEqual(15)
})
