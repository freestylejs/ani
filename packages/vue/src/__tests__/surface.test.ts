// @vitest-environment node

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as vue from '../index'

const vueRoot = join(__dirname, '..', '..')
const srcDir = join(vueRoot, 'src')
const docsDir = join(vueRoot, '..', 'web', 'content', 'docs', 'vue')

const stripComments = (code: string) =>
    code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const sources = () =>
    readdirSync(srcDir)
        .filter((file) => file.endsWith('.ts'))
        .map((file) => ({
            file,
            code: stripComments(readFileSync(join(srcDir, file), 'utf8')),
        }))

describe('vue package surface', () => {
    it('A1: exports the hooks', () => {
        expect(Object.keys(vue).sort()).toEqual([
            'useAni',
            'useAniEngine',
            'useAniList',
            'useAniValue',
        ])
    })

    it('A2: writes go through core only (no direct element.style writes)', () => {
        for (const { file, code } of sources()) {
            expect(code, file).not.toMatch(/\.style\.[A-Za-z-]+\s*=[^=]/)
            expect(code, file).not.toMatch(/\.style\[[^\]]+\]\s*=[^=]/)
            expect(code, file).not.toMatch(/\.style\.setProperty/)
            expect(code, file).not.toMatch(/\.style\.cssText/)
            expect(code, file).not.toMatch(/\.setAttribute\(\s*['"]style/)
        }
    })

    it('A3: the docs folder has a page for each hook, listed in meta.json', () => {
        const meta = JSON.parse(
            readFileSync(join(docsDir, 'meta.json'), 'utf8')
        ) as { pages: string[] }
        const files = readdirSync(docsDir).filter((f) => /\.mdx?$/.test(f))
        expect(meta.pages).toEqual(['use-ani', 'use-ani-list'])
        expect(files.sort()).toEqual(['use-ani-list.mdx', 'use-ani.mdx'])
    })

    it('A4: the docs document every primitive', () => {
        const pages = ['use-ani.mdx', 'use-ani-list.mdx']
            .map((file) => readFileSync(join(docsDir, file), 'utf8'))
            .join('\n')
        for (const name of Object.keys(vue))
            expect(pages, name).toContain(`\`${name}(`)
    })
})
