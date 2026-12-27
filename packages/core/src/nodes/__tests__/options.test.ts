import { describe, expect, it } from 'vitest'
import { timing } from '~/timing'
import { delay } from '../delay'
import { loop } from '../loop'
import { parallel } from '../parallel'
import { ani } from '../segment'
import { sequence } from '../sequence'
import { stagger } from '../stagger'

describe('node options-object form unit tests', () => {
    const ease = timing.ease()
    const leaf = () => ani({ to: { x: 10 }, duration: 1 })

    describe('ani', () => {
        it('supports id in props and strips it from node props', () => {
            const node = ani({ to: { x: 1 }, duration: 1, id: 'prop-id' })
            expect(node.id).toBe('prop-id')
            expect('id' in node.props).toBe(false)
        })
    })

    describe('delay', () => {
        it('supports options object form with id', () => {
            const d = delay(0.5, { id: 'd-id' })
            expect(d.id).toBe('d-id')
            expect(d.duration).toBe(0.5)
        })

        it('has no id without options', () => {
            expect(delay(0.5).id).toBeUndefined()
        })
    })

    describe('sequence, parallel, loop', () => {
        it('accepts options object form with timing and id', () => {
            const s = sequence([leaf()], { timing: ease, id: 's' })
            expect(s.id).toBe('s')

            const p = parallel([leaf()], { timing: ease, id: 'p' })
            expect(p.id).toBe('p')

            const l = loop(leaf(), 2, { timing: ease, id: 'l' })
            expect(l.id).toBe('l')
        })

        it('accepts an id without timing', () => {
            const s = sequence([leaf()], { id: 's-id' })
            expect(s.id).toBe('s-id')

            const p = parallel([leaf()], { id: 'p-id' })
            expect(p.id).toBe('p-id')

            const l = loop(leaf(), 2, { id: 'l-id' })
            expect(l.id).toBe('l-id')
        })

        it('throws TypeError for a string count', () => {
            // a coercible string count is a wrong type
            expect(() => loop(leaf(), '2' as never)).toThrow(TypeError)
        })
    })

    describe('stagger', () => {
        it('accepts options object with offset, timing, and id', () => {
            const st = stagger([leaf(), leaf()], {
                offset: 0.2,
                timing: ease,
                id: 'st-id',
            })
            expect(st.id).toBe('st-id')
            expect(st.offset).toBe(0.2)
        })

        it('throws TypeError for a missing or non-number offset, RangeError for an out-of-range one', () => {
            expect(() => stagger([leaf()], { offset: {} as never })).toThrow(
                TypeError
            )
            expect(() => stagger([leaf()], {} as never)).toThrow(TypeError)
            // a coercible string is a wrong type, not a number
            expect(() => stagger([leaf()], { offset: '0.1' as never })).toThrow(
                TypeError
            )
            expect(() => stagger([leaf()], { offset: -0.5 })).toThrow(
                RangeError
            )
            expect(() => stagger([leaf()], { offset: Number.NaN })).toThrow(
                RangeError
            )
        })
    })
})
