import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const presenceDir = fileURLToPath(new URL('../../presence/', import.meta.url))
const presenceSources = readdirSync(presenceDir)
    .filter((name) => /\.tsx?$/.test(name))
    .sort()

const sourceOf = (name: string): string =>
    readFileSync(new URL(`../../presence/${name}`, import.meta.url), 'utf8')

const importsOf = (name: string): string[] =>
    [...sourceOf(name).matchAll(/from\s+['"]([^'"]+)['"]/g)]
        .map((match) => match[1]!)
        .sort()

describe('presence import graph', () => {
    it('keeps pop_geometry dependency-free', () => {
        const source = sourceOf('pop_geometry.ts')
        expect(source.match(/^\s*import\b.*$/gm) ?? []).toEqual([])
    })

    it('keeps phase_clock limited to core', () => {
        expect(importsOf('phase_clock.ts')).toEqual(['@freestylejs/ani-core'])
    })

    it('keeps children limited to layout types and React element helpers', () => {
        expect(importsOf('children.ts')).toEqual([
            '@freestylejs/ani-layout',
            'react',
        ])
    })

    it.each(
        presenceSources
    )('%s does not import the presence facade', (name) => {
        expect(sourceOf(name)).not.toMatch(
            /from\s+['"]\.\.\/presence(?:\.tsx)?['"]/
        )
    })
})
