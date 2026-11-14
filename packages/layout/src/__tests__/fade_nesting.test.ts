import { describe, expect, it } from 'vitest'
import { enclosingFades, type FadeNode } from '../fade_nesting'

const node = (
    parent: number,
    role: FadeNode['role'] = null,
    leadOf = -1,
    fresh = false
): FadeNode => ({ parent, role, leadOf, fresh })

describe('nested pairs take the enclosing fade clock (§5.8)', () => {
    it('a new pair inside a fading pair takes its clock, lead and follower', () => {
        // 0 outer follower ⊃ 1 inner follower; 2 outer lead ⊃ 3 inner lead
        const clocks = enclosingFades([
            node(-1, 'follower', 2),
            node(0, 'follower', 3),
            node(-1, 'lead', -1, true),
            node(2, 'lead', -1, true),
        ])
        expect([...clocks]).toEqual([-1, 2, -1, 2])
    })

    it('a pair two deep takes the outermost clock', () => {
        const clocks = enclosingFades([
            node(-1, 'follower', 3),
            node(0, 'follower', 4),
            node(1, 'follower', 5),
            node(-1, 'lead', -1, true),
            node(3, 'lead', -1, true),
            node(4, 'lead', -1, true),
        ])
        expect([...clocks]).toEqual([-1, 3, 3, -1, 3, 3])
    })

    it('a follower outside the enclosing follower keeps its own clock', () => {
        const clocks = enclosingFades([
            node(-1, 'follower', 2),
            node(-1, 'follower', 3),
            node(-1, 'lead', -1, true),
            node(2, 'lead', -1, true),
        ])
        expect([...clocks]).toEqual([-1, -1, -1, -1])
    })

    it('a continuing inner fade is not re-timed', () => {
        const clocks = enclosingFades([
            node(-1, 'follower', 2),
            node(0, 'follower', 3),
            node(-1, 'lead', -1, true),
            node(2, 'lead', -1, false),
        ])
        expect([...clocks]).toEqual([-1, -1, -1, -1])
    })

    it('a lead with no fading ancestor keeps its own clock', () => {
        const clocks = enclosingFades([
            node(-1),
            node(0, 'follower', 3),
            node(-1),
            node(2, 'lead', -1, true),
        ])
        expect([...clocks]).toEqual([-1, -1, -1, -1])
    })
})
