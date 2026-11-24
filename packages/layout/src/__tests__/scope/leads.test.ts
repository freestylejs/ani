import { describe, expect, it } from 'vitest'
import { LeadHistory } from '../../scope/ledger/leads'
import type { Participant, Retained } from '../../scope/model'

function entry(until: number): Retained {
    return {
        box: { x: 1, y: 2, w: 3, h: 4 },
        velocity: null,
        radius: null,
        scrolling: [],
        until,
    }
}

describe('scope/leads', () => {
    it('expires only entries strictly older than the group time', () => {
        const history = new LeadHistory()
        const a = entry(100)
        const b = entry(101)
        const c = entry(99)
        history.retain('a', a)
        history.retain('b', b)
        history.retain('c', c)
        history.expire(100)
        expect(history.retained('a')).toBe(a)
        expect(history.retained('b')).toBe(b)
        expect(history.retained('c')).toBeUndefined()
        expect([...history.retainedValues()]).toEqual([a, b])
        history.expire(101)
        expect([...history.retainedValues()]).toEqual([b])
        history.expire(102)
        expect(history.hasRetained).toBe(false)
    })

    it('keeps lead identity separate from an earlier retained sample', () => {
        const history = new LeadHistory()
        const old = {} as Participant
        const next = {} as Participant
        const retained = entry(100)
        history.setLead('a', old)
        history.retain('a', retained)
        history.setLead('a', next)
        expect(history.lead('a')).toBe(next)
        history.dropLead('a')
        expect(history.lead('a')).toBeUndefined()
        expect(history.retained('a')).toBe(retained)
        expect(history.hasRetained).toBe(true)
        history.setLead('a', next)
        history.forget('a')
        expect(history.lead('a')).toBeUndefined()
        expect(history.retained('a')).toBeUndefined()
        expect(history.hasRetained).toBe(false)
    })

    it('clears both maps on disposal', () => {
        const history = new LeadHistory()
        const p = {} as Participant
        history.setLead('a', p)
        history.setLead('b', p)
        history.retain('a', entry(100))
        history.retain('c', entry(200))
        history.clear()
        expect(history.lead('a')).toBeUndefined()
        expect(history.lead('b')).toBeUndefined()
        expect(history.retained('a')).toBeUndefined()
        expect(history.retained('c')).toBeUndefined()
        expect([...history.retainedValues()]).toEqual([])
    })
})
