// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import type { ComponentPublicInstance } from 'vue'
import { resolveTarget } from '../element'

const instance = (el: unknown) => ({ $el: el }) as ComponentPublicInstance

describe('resolveTarget', () => {
    it('returns an element, or the $el of a component instance', () => {
        const el = document.createElement('div')
        expect(resolveTarget(el)).toBe(el)
        expect(resolveTarget(instance(el))).toBe(el)
    })

    it('ignores null and nodes without a style', () => {
        expect(resolveTarget(null)).toBeNull()
        expect(resolveTarget(instance(document.createTextNode('x')))).toBeNull()
        expect(resolveTarget(instance(null))).toBeNull()
        expect(resolveTarget(instance('text'))).toBeNull()
    })
})
