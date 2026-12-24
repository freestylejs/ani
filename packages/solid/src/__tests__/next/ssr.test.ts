// @vitest-environment node

import { renderToString, ssrElement } from 'solid-js/web'
import { expect, it, vi } from 'vitest'
import { createAni, createAniList, createAniValue } from '../../next'
import { createManualClock } from '../clock'

// the repository's Vitest resolver selects the client build even for node tests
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

it('renders how everything starts, and moves nothing', () => {
    expect(typeof document).toBe('undefined')
    const mc = createManualClock()
    const html = renderToString(() => {
        const card = createAni(
            { opacity: 0.25, translateX: 8 },
            { to: () => ({ opacity: 1 }), clock: mc.clock }
        )
        const rows = createAniList((i) => ({ borderRadius: i }), {
            clock: mc.clock,
        })
        const opacity = createAniValue(card, (v) => v.opacity)
        return [
            ssrElement('div', { style: card.style }, String(opacity()), false),
            ssrElement('i', { style: rows.style(2) }, '', false),
        ]
    })
    expect(html).toContain('opacity:0.25;transform:translateX(8px)')
    expect(html).toContain('>0.25<')
    expect(html).toContain('border-radius:2px')
    expect(mc.clock.size).toBe(0)
})
