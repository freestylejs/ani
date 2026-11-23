import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const presenceDir = fileURLToPath(new URL('../../presence/', import.meta.url))
const presenceSources = readdirSync(presenceDir)
    .filter((name) => /\.tsx?$/.test(name))
    .sort()

const sourceOf = (name: string): string =>
    readFileSync(new URL(`../../presence/${name}`, import.meta.url), 'utf8')

describe('presence import graph', () => {
    it('keeps pop_geometry dependency-free', () => {
        const source = sourceOf('pop_geometry.ts')
        expect(source.match(/^\s*import\b.*$/gm) ?? []).toEqual([])
    })

    it.each(
        presenceSources
    )('%s does not import the presence facade', (name) => {
        expect(sourceOf(name)).not.toMatch(
            /from\s+['"]\.\.\/presence(?:\.tsx)?['"]/
        )
    })
})
