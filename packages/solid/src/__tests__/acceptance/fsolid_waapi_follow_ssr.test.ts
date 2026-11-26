// @vitest-environment node

import { renderToString, ssrElement } from 'solid-js/web'
import { describe, expect, it, vi } from 'vitest'
import { createWaapiFollow } from '../../index'

// The repository's Vitest resolver selects the Solid client build even
// for node tests. Use the actual server builds for this markup render.
vi.mock(
    'solid-js',
    async () =>
        // @ts-expect-error -- the explicit server JS subpath has no declaration
        import('../../../../../node_modules/solid-js/dist/server.js')
)
vi.mock(
    'solid-js/web',
    async () =>
        // @ts-expect-error -- the explicit server JS subpath has no declaration
        import('../../../../../node_modules/solid-js/web/dist/server.js')
)

describe('Solid native follower server render', () => {
    it('renders the resolved initial style without the DOM or Web Animations', () => {
        expect(typeof window).toBe('undefined')
        expect(typeof document).toBe('undefined')
        expect(typeof Animation).toBe('undefined')
        expect(typeof KeyframeEffect).toBe('undefined')
        const html = renderToString(() => {
            const { style, follower } = createWaapiFollow(
                { x: 4 },
                {
                    resolver: {
                        x: (v) => ({
                            key: 'transform',
                            value: `translateX(${2 * v}px)`,
                        }),
                    },
                }
            )
            expect(follower.status).toBe('IDLE')
            return ssrElement('div', { style: style() }, '', false)
        })
        expect(html).toContain('transform:translateX(8px)')
    })
})
