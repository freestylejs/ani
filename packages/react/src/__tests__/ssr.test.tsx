// @vitest-environment node

import { ani } from '@freestylejs/ani-core'
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useAni, useAniEngine, useAniList, useAniValue } from '../index'
import { createManualClock } from './clock'

it('renders how everything starts without a window, and moves nothing', () => {
    expect(typeof window).toBe('undefined')
    const mc = createManualClock()
    function Page() {
        const card = useAni(
            { opacity: 0.25, translateX: 8 },
            {
                to: { opacity: 1 },
                // it asks for no Web Animations API on a server
                engine: ani.browser,
                clock: mc.clock,
            }
        )
        const rows = useAniList((i) => ({ opacity: i / 10 }), {
            parts: { bar: ({ opacity }) => ({ width: `${opacity}px` }) },
            clock: mc.clock,
        })
        const shown = useAniValue(card, (v) => v.opacity)
        useAniEngine(() => ({ dispose: () => undefined }))
        return (
            <main>
                <p ref={card.ref} style={card.style}>
                    {shown}
                </p>
                <i ref={rows.ref(2)} style={rows.style(2)} />
                <b {...rows.part('bar', 3)} />
            </main>
        )
    }
    const html = renderToString(<Page />)
    expect(html).toContain(
        '<p style="opacity:0.25;transform:translateX(8px)">0.25</p>'
    )
    expect(html).toContain('<i style="opacity:0.2">')
    expect(html).toContain('<b style="width:0.3px">')
    expect(mc.clock.size).toBe(0)
})
