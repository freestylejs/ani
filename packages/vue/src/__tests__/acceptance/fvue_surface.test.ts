// @vitest-environment node

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as vue from '../../index'
import * as next from '../../next/index'

const vueRoot = join(__dirname, '..', '..', '..')
const aniDir = join(vueRoot, 'src', 'ani')
const docsDir = join(vueRoot, '..', 'web', 'content', 'docs', 'vue')

const stripComments = (code: string) =>
    code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const sources = () =>
    readdirSync(aniDir)
        .filter((file) => file.endsWith('.ts'))
        .map((file) => ({
            file,
            code: stripComments(readFileSync(join(aniDir, file), 'utf8')),
        }))

describe('vue package surface', () => {
    it('A1: exports the six primitives', () => {
        for (const name of [
            'useTimeline',
            'useAni',
            'useAniRef',
            'useAniGroup',
            'useAniStates',
            'useFollow',
        ] as const) {
            expect(typeof vue[name], name).toBe('function')
        }
    })

    it('A2: no event helpers are exported', () => {
        const names = Object.keys(vue)
        expect(names).not.toContain('EventManager')
        expect(names).not.toContain('AniRefContext')
        expect(names).not.toContain('createEventManager')
    })

    it('A3: the sources never use the removed events API', () => {
        const files = sources()
        expect(files.length).toBeGreaterThan(0)
        for (const { file, code } of files) {
            expect(code, file).not.toMatch(/EventManager/)
            expect(code, file).not.toMatch(/AniRefContext/)
            expect(code, file).not.toMatch(/cleanupEvents/)
        }
    })

    it('A4: writes go through core only (no applyStyleSheet, no direct element.style writes)', () => {
        for (const { file, code } of sources()) {
            expect(code, file).not.toMatch(/applyStyleSheet/)
            expect(code, file).not.toMatch(/\.style\.[A-Za-z-]+\s*=[^=]/)
            expect(code, file).not.toMatch(/\.style\[[^\]]+\]\s*=[^=]/)
            expect(code, file).not.toMatch(/\.style\.setProperty/)
            expect(code, file).not.toMatch(/\.style\.cssText/)
            expect(code, file).not.toMatch(/\.setAttribute\(\s*['"]style/)
        }
    })

    it('A5: no source file other than use_ani.ts creates a timeline controller', () => {
        for (const { file, code } of sources()) {
            if (file === 'use_ani.ts') continue
            expect(code, file).not.toMatch(/createTimelineController/)
        }
    })

    it('A6: the docs folder has a page for each hook, listed in meta.json, and names no events API', () => {
        const meta = JSON.parse(
            readFileSync(join(docsDir, 'meta.json'), 'utf8')
        ) as { pages: string[] }
        const files = readdirSync(docsDir).filter((f) => /\.mdx?$/.test(f))
        expect(meta.pages).toEqual(['use-ani', 'use-ani-list'])
        expect(files.sort()).toEqual(['use-ani-list.mdx', 'use-ani.mdx'])
        for (const file of files)
            expect(readFileSync(join(docsDir, file), 'utf8'), file).not.toMatch(
                /EventManager|AniRefContext|cleanupEvents/
            )
    })

    it('A7: the docs document every primitive', () => {
        const pages = ['use-ani.mdx', 'use-ani-list.mdx']
            .map((file) => readFileSync(join(docsDir, file), 'utf8'))
            .join('\n')
        for (const name of Object.keys(next))
            expect(pages, name).toContain(`\`${name}(`)
    })
})
