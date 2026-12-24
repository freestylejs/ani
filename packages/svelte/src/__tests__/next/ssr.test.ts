// @vitest-environment node

import type { Component } from 'svelte'
import { compile } from 'svelte/compiler'
import { render } from 'svelte/server'
import ts from 'typescript'
import { expect, it } from 'vitest'
// @ts-expect-error -- compiled Svelte server code uses this untyped runtime
import * as server from '../../../../../node_modules/svelte/src/internal/server/index.js'
import * as next from '../../next'
import { createManualClock } from '../clock'

it('renders how everything starts, and moves nothing', () => {
    expect(typeof document).toBe('undefined')
    const mc = createManualClock()
    const compiled = compile(
        `<script>
            import { useAni, useAniList, useAniValue } from '@freestylejs/ani-svelte/next'
            import { clock } from 'fixture'
            const card = useAni({ opacity: 0.25, translateX: 8 }, { to: () => ({ opacity: 1 }), clock })
            const rows = useAniList((i) => ({ borderRadius: i }), { clock })
            const value = useAniValue(card, (v) => v.opacity)
        </script>
        <div use:card.ref style={card.style}>{$value}</div>
        <i use:rows.ref={2} style={rows.style(2)}></i>`,
        { generate: 'server', filename: 'Next.svelte' }
    )
    const output = ts.transpileModule(compiled.js.code, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText
    const exports: Record<string, unknown> = {}
    new Function('exports', 'require', output)(exports, (name: string) => {
        if (name === 'svelte/internal/server') return server
        if (name === 'fixture') return { clock: mc.clock }
        if (name === '@freestylejs/ani-svelte/next') return next
        throw new Error(`unexpected import ${name}`)
    })
    const { body } = render(exports.default as Component)
    expect(body).toContain(
        '<div style="opacity: 0.25; transform: translateX(8px)">0.25</div>'
    )
    expect(body).toContain('<i style="border-radius: 2px">')
    expect(mc.clock.size).toBe(0)
})
