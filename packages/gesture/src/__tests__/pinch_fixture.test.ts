// @vitest-environment jsdom
/**
 * The mandatory fixture test of G-2.5: both pinches of the recording
 * `09-51-30` (two fingers, two windows), through the real tracker and arena.
 * A Pinch and a simultaneous Pan get one grant each, with no arbitration and no
 * lost event; scale matches the independent model at every event;
 * `translation − startTranslation` and the centroid velocity are continuous
 * across the first finger's lift. The named mutation "delete the re-anchoring
 * shift" fails it (a centroid jump of 130.2 and 92.6 px at the lift).
 *
 * DATA (the recording is the authority; ARCH quotes ×3.25 and ×3.56):
 * - window 1: scale rises to 3.149 (before the first lift), the fingers lift
 *   25 ms apart; window 2: scale 3.562, the lifts 134 ms apart;
 * - both fingers of each pinch go down on one timestamp; the second finger
 *   delivers 8 (window 1) and 4 (window 2) moves stamped with its own pointerdown
 *   time while its position advances; the first finger's first move comes 117 ms
 *   after the downs, in both windows.
 */
import { describe, expect, it } from 'vitest'
import { Pan, Pinch, Rotation } from '../index'
import { PointerTracker } from '../tracker/tracker'
import type {
    CancelReason,
    FailReason,
    GestureEvent,
    PinchEvent,
} from '../types'
import { distance, loadWindows, replay } from './device'
import { panModel } from './device_model'
import { installDomCleanup, ManualClock, mount, use } from './harness'
import { stubPointerCapture } from './pointer'
import { expectModel, type Observed } from './two_finger'
import { twoPointerModel } from './two_finger_model'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

const windows = loadWindows().filter((w) => w.presses === 2)

interface PanLog {
    kind: 'begin' | 'change' | 'end' | 'cancel' | 'fail'
    e?: GestureEvent
    reason?: CancelReason | FailReason
}

function runWindow(w: (typeof windows)[number]) {
    const clock = new ManualClock()
    const el = mount()
    const pinchSeen: Observed[] = []
    const panSeen: PanLog[] = []
    const take =
        (kind: Observed['kind']) =>
        (e: PinchEvent, reason?: CancelReason | FailReason): void => {
            pinchSeen.push({
                kind,
                scale: e.scale,
                startScale: e.scale / e.zoom,
                scaleVelocity: e.scaleVelocity,
                pointers: e.pointers,
                focal: e.focal,
                time: e.time,
                reason,
            })
        }
    const pinch = use(
        new Pinch({
            onPress: take('press'),
            onBegin: take('begin'),
            onChange: take('change'),
            onEnd: take('end'),
            onCancel: (e, r) => take('cancel')(e, r),
            onFail: (reason) => void pinchSeen.push({ kind: 'fail', reason }),
        })
    )
    const pan = use(
        new Pan({
            simultaneousWith: [pinch],
            onBegin: (e) => void panSeen.push({ kind: 'begin', e }),
            onChange: (e) => void panSeen.push({ kind: 'change', e }),
            onEnd: (e) => void panSeen.push({ kind: 'end', e }),
            onCancel: (e, reason) =>
                void panSeen.push({ kind: 'cancel', e, reason }),
            onFail: (reason) => void panSeen.push({ kind: 'fail', reason }),
        })
    )
    pinch.attach(el)
    pan.attach(el)
    const dispatched = replay(w, el, clock)
    return { el, pinch, pan, pinchSeen, panSeen, dispatched }
}

describe.each(
    windows.map((w, i) => [i + 1, w] as const)
)('pinch window %i of 09-51-30', (n, w) => {
    it('a Pinch and a simultaneous Pan get one grant each: no arbitration, no cancel, no fail, one end each', () => {
        const { pinchSeen, panSeen, pinch, pan } = runWindow(w)
        for (const log of [
            pinchSeen.map((s) => s.kind),
            panSeen.map((s) => s.kind),
        ]) {
            expect(log.filter((k) => k === 'begin')).toHaveLength(1)
            expect(log.filter((k) => k === 'end')).toHaveLength(1)
            expect(log.filter((k) => k === 'cancel' || k === 'fail')).toEqual(
                []
            )
        }
        expect(
            [...pinchSeen, ...panSeen].some((s) => s.reason === 'arbitration')
        ).toBe(false)
        expect(pinch.state).toBe('possible')
        expect(pan.state).toBe('possible')
    })

    it('no event is lost: each recognizer sees exactly the events the independent models derive from the rows', () => {
        const { pinchSeen, panSeen } = runWindow(w)
        const pinchModel = twoPointerModel(w.events, 'pinch')
        const panExpected = panModel(w.events, 4)
        expect(pinchSeen.map((s) => s.kind)).toEqual(
            pinchModel.events.map((e) => e.kind)
        )
        expect(panSeen.map((s) => s.kind)).toEqual(
            panExpected.events.map((e) => e.kind)
        )
        // the Pinch ends at the first lift, the Pan at the second: the Pan saw the moves after it
        expect(
            panExpected.events.filter((e) => e.pointers === 1).length
        ).toBeGreaterThan(0)
        expect(pinchModel.events.at(-1)!.kind).toBe('end')
        expect(pinchSeen.length).toBeGreaterThan(20)
    })

    it('scale, startScale, scale velocity and the focal point match the independent oracle at every event', () => {
        const { pinchSeen } = runWindow(w)
        expectModel(
            'pinch',
            pinchSeen,
            twoPointerModel(w.events, 'pinch').events,
            `window ${n}`
        )
    })

    it('the measured scales (ARCH quotes x3.25 and x3.56)', () => {
        const model = twoPointerModel(w.events, 'pinch')
        expect(model.maxScale).toBeCloseTo(n === 1 ? 3.149 : 3.562, 3)
        const { pinchSeen } = runWindow(w)
        const scales = pinchSeen
            .filter((s) => s.scale !== undefined)
            .map((s) => s.scale!)
        expect(Math.max(...scales)).toBeCloseTo(model.maxScale, 12)
        // started near 1 and ended near its maximum
        expect(scales[0]).toBe(1)
        expect(
            Math.abs(pinchSeen.find((s) => s.kind === 'begin')!.scale! - 1)
        ).toBeGreaterThan(0)
    })

    it('translation, travel and the centroid velocity equal the re-anchoring model and are continuous across the first lift', () => {
        const { panSeen } = runWindow(w)
        const model = panModel(w.events, 4)
        const moving = panSeen.filter((p) => p.e)
        expect(moving).toHaveLength(model.events.length)
        for (const [i, expected] of model.events.entries()) {
            const got = moving[i]!.e!
            expect(got.translation.x, `event ${i}`).toBeCloseTo(
                expected.translation.x,
                9
            )
            expect(got.translation.y, `event ${i}`).toBeCloseTo(
                expected.translation.y,
                9
            )
            expect(got.translation.x - got.travel.x).toBeCloseTo(
                model.start.x,
                9
            )
            expect(got.translation.y - got.travel.y).toBeCloseTo(
                model.start.y,
                9
            )
            expect(got.velocity.x, `event ${i}`).toBeCloseTo(
                expected.velocity.x,
                6
            )
            expect(got.velocity.y, `event ${i}`).toBeCloseTo(
                expected.velocity.y,
                6
            )
            expect(got.pointers).toBe(expected.pointers)
        }
        // continuity without the model: a step of the translation is at most the moving finger's
        // own travel, so the lift (a centroid jump of half the distance between the fingers)
        // adds nothing; likewise the velocity cannot spike at it
        const afterLift = moving.findIndex((p) => p.e!.pointers === 1)
        expect(afterLift).toBeGreaterThan(0)
        const step = (a: GestureEvent, b: GestureEvent) =>
            Math.hypot(
                b.translation.x - a.translation.x,
                b.translation.y - a.translation.y
            )
        const across = step(moving[afterLift - 1]!.e!, moving[afterLift]!.e!)
        expect(across).toBeLessThan(model.liftJump / 10)
        const spike = Math.hypot(
            moving[afterLift]!.e!.velocity.x -
                moving[afterLift - 1]!.e!.velocity.x,
            moving[afterLift]!.e!.velocity.y -
                moving[afterLift - 1]!.e!.velocity.y
        )
        // without the shift the centroid would move `liftJump` px within the 32 ms window
        expect(spike).toBeLessThan(model.liftJump / 0.032 / 4)
        // travel never leaps by more than a finger's reach in one event
        let largest = 0
        for (let i = 1; i < moving.length; i++)
            largest = Math.max(largest, step(moving[i - 1]!.e!, moving[i]!.e!))
        expect(largest).toBeLessThan(model.liftJump / 4)
        expect(model.liftJump).toBeCloseTo(n === 1 ? 130.24 : 92.63, 1)
    })

    it('the first finger lifts 25 / 134 ms before the second and the delivery hold of 117 ms fails nothing (no criterion on silence)', () => {
        const downs = w.events.filter((e) => e.type === 'd')
        const ups = w.events.filter((e) => e.type === 'u')
        expect(downs[0]!.t).toBe(downs[1]!.t)
        expect(ups[1]!.t - ups[0]!.t).toBe(n === 1 ? 25 : 134)
        // the first finger's first move: 117 ms after the downs; the second finger's first
        // moves carry its own pointerdown time (8 and 4 of them) while their position advances
        const firstMove = w.events.find(
            (e) => e.type === 'm' && e.id === downs[0]!.id
        )!
        expect(firstMove.t - downs[0]!.t).toBe(117)
        const stale = w.events.filter(
            (e) =>
                e.type === 'm' && e.id === downs[1]!.id && e.t === downs[1]!.t
        )
        expect(stale).toHaveLength(n === 1 ? 8 : 4)
        expect(distance(stale[0]!, stale.at(-1)!)).toBeGreaterThan(5)

        // replayed on a clock that is advanced through the hold: nothing fails, nothing cancels,
        // the recognizers are alive (possible or began) when the first finger first moves
        const clock = new ManualClock()
        const el = mount()
        const states: string[] = []
        const pinch = use(new Pinch())
        const rotation = use(new Rotation({ simultaneousWith: [pinch] }))
        const pan = use(new Pan({ simultaneousWith: [pinch, rotation] }))
        for (const r of [pinch, pan, rotation]) r.attach(el)
        replay(w, el, clock, ({ ev }) => {
            if (ev.type === 'g' && ev.t - downs[0]!.t > 100)
                states.push(`${pinch.state}/${pan.state}/${rotation.state}`)
        })
        expect(clock.time - downs[0]!.t).toBeGreaterThanOrEqual(117)
        // at the late capture event of the first finger (119 ms), the hold is over and all is well
        expect(states.length).toBeGreaterThan(0)
        for (const s of states) expect(s).not.toMatch(/failed|cancelled/)
    })

    it('a Rotation simultaneous with the Pinch matches its model too (the centroid is not its business)', () => {
        const clock = new ManualClock()
        const el = mount()
        const seen: Observed[] = []
        const rotation = use(
            new Rotation({
                onPress: (e) =>
                    void seen.push({
                        kind: 'press',
                        rotation: e.rotation,
                        startRotation: e.rotation - e.turn,
                        rotationVelocity: e.rotationVelocity,
                        pointers: e.pointers,
                        focal: e.focal,
                        time: e.time,
                    }),
                onBegin: (e) =>
                    void seen.push({
                        kind: 'begin',
                        rotation: e.rotation,
                        startRotation: e.rotation - e.turn,
                        rotationVelocity: e.rotationVelocity,
                        pointers: e.pointers,
                        focal: e.focal,
                        time: e.time,
                    }),
                onChange: (e) =>
                    void seen.push({
                        kind: 'change',
                        rotation: e.rotation,
                        startRotation: e.rotation - e.turn,
                        rotationVelocity: e.rotationVelocity,
                        pointers: e.pointers,
                        focal: e.focal,
                        time: e.time,
                    }),
                onEnd: (e) =>
                    void seen.push({
                        kind: 'end',
                        rotation: e.rotation,
                        startRotation: e.rotation - e.turn,
                        rotationVelocity: e.rotationVelocity,
                        pointers: e.pointers,
                        focal: e.focal,
                        time: e.time,
                    }),
                onFail: (reason) => void seen.push({ kind: 'fail', reason }),
            })
        )
        rotation.attach(el)
        replay(w, el, clock)
        expectModel(
            'rotation',
            seen,
            twoPointerModel(w.events, 'rotation').events,
            `rotation window ${n}`
        )
    })
})
