import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const dir = fileURLToPath(new URL('../', import.meta.url))
const sources = readdirSync(dir).filter((name) => name.endsWith('.ts'))

const importsOf = (name: string): string[] =>
    [
        ...readFileSync(`${dir}${name}`, 'utf8').matchAll(
            /from\s+['"]([^'"]+)['"]/g
        ),
    ].map((match) => match[1]!)

describe('what the adapters share', () => {
    it.each(sources)('%s knows core and layout, and no framework', (name) => {
        for (const from of importsOf(name))
            expect(from).toMatch(
                /^(\.\/[a-z_]+|@freestylejs\/ani-(core|layout)(\/adapter)?)$/
            )
    })

    it('measures an element it is given without a DOM of its own', () => {
        expect(importsOf('pop_geometry.ts')).toEqual([])
    })
})
