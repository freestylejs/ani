// @vitest-environment node

import type { Component } from 'svelte'
import { compile } from 'svelte/compiler'
import { render } from 'svelte/server'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- compiled Svelte server code uses this untyped runtime
import * as server from '../../../../../node_modules/svelte/src/internal/server/index.js'
import { useWaapiFollow } from '../../index'

describe('Svelte native follower server render', () => {
    it('renders the resolved style in a real component and releases the server owner', () => {
        expect(typeof window).toBe('undefined')
        expect(typeof document).toBe('undefined')
        expect(typeof Animation).toBe('undefined')
        expect(typeof KeyframeEffect).toBe('undefined')
        // Use the same compiler/transpilation seam as the Svelte docs harness,
        // but the server runtime here must be real (not a mocked onDestroy).
        const compiled = compile(
            `<script>
                import { create } from 'fixture'
                const { action, style } = create()
            </script>
            <div use:action {style}></div>`,
            { generate: 'server', filename: 'Native.svelte' }
        )
        const output = ts.transpileModule(compiled.js.code, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2022,
            },
        }).outputText
        let handle: ReturnType<typeof useWaapiFollow<{ x: number }>> | undefined
        const create = () => {
            handle = useWaapiFollow(
                { x: 6 },
                {
                    resolver: {
                        x: (v) => ({
                            key: 'transform',
                            value: `translateY(${2 * v}px)`,
                        }),
                    },
                }
            )
            expect(handle.follower.status).toBe('IDLE')
            return handle
        }
        const exports: Record<string, unknown> = {}
        new Function('exports', 'require', output)(exports, (name: string) => {
            if (name === 'svelte/internal/server') return server
            if (name === 'fixture') return { create }
            throw new Error(`unexpected import ${name}`)
        })
        const { body } = render(exports.default as Component)
        expect(body).toContain('transform: translateY(12px)')
        expect(handle?.follower.disposed).toBe(true)
    })
})
