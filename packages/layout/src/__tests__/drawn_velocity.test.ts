import { describe, expect, it } from 'vitest'
import {
    carriesDrawnVelocity,
    type DrawnMotionState,
    isStill,
    originVelocity,
} from '../drawn_velocity'

const still: DrawnMotionState = {
    waapi: false,
    ownTrack: false,
    delayed: false,
    underHold: false,
    held: false,
}

describe('drawn velocity: one source for plan, handoff and take (§4.2, §5.10)', () => {
    it('an origin moves with the box and with its size rate scaled by the origin fraction', () => {
        expect(originVelocity({ x: 10, y: -4, w: 6, h: 2 }, 0.5, 0.25)).toEqual(
            { x: 13, y: -3.5 }
        )
        expect(originVelocity({ x: 10, y: -4, w: 6, h: 2 }, 0, 1)).toEqual({
            x: 10,
            y: -2,
        })
    })

    it('a box that moves no faster than 0.001 px/s on any channel stands still', () => {
        const box = { x: 0, y: 0, w: 0, h: 0 }
        expect(isStill({ x: 0.001, y: -0.001, w: 0.001, h: -0.001 })).toBe(true)
        for (const key of ['x', 'y', 'w', 'h'] as const)
            for (const rate of [0.0011, -0.0011])
                expect(isStill({ ...box, [key]: rate })).toBe(false)
    })

    it.each<[string, Partial<DrawnMotionState>, boolean]>([
        ['at rest', {}, false],
        ['its own track moves it', { ownTrack: true }, true],
        [
            'its own track is still in its delay',
            { ownTrack: true, delayed: true },
            false,
        ],
        [
            'it rides a live hold with no track of its own (L3)',
            { underHold: true },
            true,
        ],
        [
            'it rides a hold while its own track is delayed',
            { underHold: true, ownTrack: true, delayed: true },
            true,
        ],
        ['it is the held node itself', { underHold: true, held: true }, false],
        [
            'the WAAPI engine has no velocity term',
            { waapi: true, ownTrack: true, underHold: true },
            false,
        ],
    ])('%s → %s', (_, state, carries) => {
        expect(carriesDrawnVelocity({ ...still, ...state })).toBe(carries)
    })
})
