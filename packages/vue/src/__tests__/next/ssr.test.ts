// @vitest-environment node

import { ani } from '@freestylejs/ani-core/next'
import { renderToString } from '@vue/server-renderer'
import { expect, it } from 'vitest'
import { createSSRApp, defineComponent, h } from 'vue'
import { useAni, useAniList, useAniValue } from '../../next'
import { createManualClock } from '../clock'

it('renders how everything starts, and moves nothing', async () => {
    expect(typeof document).toBe('undefined')
    const mc = createManualClock()
    const html = await renderToString(
        createSSRApp(
            defineComponent(() => {
                const card = useAni(
                    { opacity: 0.25, translateX: 8 },
                    {
                        to: () => ({ opacity: 1 }),
                        engine: ani.browser,
                        clock: mc.clock,
                    }
                )
                const rows = useAniList((i) => ({ opacity: i / 10 }), {
                    parts: {
                        bar: ({ opacity }) => ({ width: `${opacity}px` }),
                    },
                    clock: mc.clock,
                })
                const value = useAniValue(card, (v) => v.opacity)
                return () => [
                    h('div', { ref: card.ref, style: card.style }, value.value),
                    h('i', { ref: rows.ref(2), style: rows.style(2) }),
                    h('b', rows.part('bar', 3)),
                ]
            })
        )
    )
    expect(html).toContain('opacity:0.25;transform:translateX(8px);">0.25<')
    expect(html).toContain('<i style="opacity:0.2;">')
    expect(html).toContain('<b style="width:0.3px;">')
    expect(mc.clock.size).toBe(0)
})
