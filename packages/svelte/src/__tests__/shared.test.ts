// @vitest-environment node

import { describe, expect, it } from 'vitest'
import { isReadable, toDeclarations } from '../shared'

describe('svelte shared helpers', () => {
    it('toDeclarations writes CSS names and keeps custom properties', () => {
        expect(toDeclarations({ opacity: 0.5 })).toBe('opacity: 0.5')
        expect(
            toDeclarations({
                marginTop: '3px',
                transform: 'translateX(4px) scale(2)',
                '--x': 1,
            })
        ).toBe('margin-top: 3px; transform: translateX(4px) scale(2); --x: 1')
        expect(toDeclarations({})).toBe('')
    })

    it('isReadable detects stores only', () => {
        expect(isReadable({ subscribe: () => () => undefined })).toBe(true)
        expect(isReadable({})).toBe(false)
        expect(isReadable(null)).toBe(false)
    })
})
