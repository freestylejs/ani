// @vitest-environment jsdom

import * as a from '@freestylejs/ani-core'
import { createClock, rafGroup } from '@freestylejs/ani-core'
import { describe, expect, it } from 'vitest'
import { createManualClockWith } from '../../../core/src/__tests__/integration/harness'
import { useAniGroup } from '../index'

describe('useAniGroup invalid index', () => {
    it('throws synchronously from ref(index): RangeError for a number out of range, TypeError for a non-number', () => {
        const m = createManualClockWith(createClock)
        const group = rafGroup(a.ani({ to: { opacity: 1 }, duration: 1 }), {
            stagger: 0.1,
            clock: m.clock,
        })
        const { ref } = useAniGroup(group)
        expect(() => ref(-1)).toThrow(RangeError)
        expect(() => ref(1.5)).toThrow(RangeError)
        expect(() => ref(Number.NaN)).toThrow(RangeError)
        expect(() => ref(2 ** 32)).toThrow(RangeError)
        expect(() => ref('0' as never)).toThrow(TypeError)
        expect(() => ref(undefined as never)).toThrow(TypeError)
        expect(() => ref(0)).not.toThrow()
    })
})
