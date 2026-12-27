import { readFile } from 'node:fs/promises'
import type { Options } from 'tsup'

/** One number and its name on a line of its own: `const LIMIT = 256`. */
const NAMED = /^(export )?const (\w+) = -?\d[\w.+-]*$/gm
const FROM = 'ani-numbers'

/**
 * Lets esbuild write the numbers a module names in place of their names.
 * With `minifySyntax` it does so for a module that starts with them and
 * imports nothing, since a name read any earlier would have no value yet. So
 * each module takes its numbers from one that holds nothing else.
 */
export const numbers: NonNullable<Options['esbuildPlugins']>[number] = {
    name: FROM,
    setup(build) {
        build.onLoad(
            { filter: /[\\/]src[\\/].*\.ts$/, namespace: 'file' },
            async ({ path }) => {
                const source = await readFile(path, 'utf8')
                const named = [...source.matchAll(NAMED)]
                if (named.length === 0) return null
                const from = JSON.stringify(`${FROM}:${path}`)
                const names = named.map(([, , name]) => name)
                const shared = named.filter(([, shares]) => shares)
                return {
                    contents: [
                        `import { ${names.join(', ')} } from ${from}`,
                        `export { ${shared.map(([, , name]) => name).join(', ')} }`,
                        source.replace(NAMED, ''),
                    ].join('\n'),
                    loader: 'ts',
                }
            }
        )
        build.onResolve({ filter: /^ani-numbers:/ }, ({ path }) => ({
            path: path.slice(FROM.length + 1),
            namespace: FROM,
            sideEffects: false,
        }))
        build.onLoad({ filter: /./, namespace: FROM }, async ({ path }) => {
            const source = await readFile(path, 'utf8')
            const named = source.match(NAMED) ?? []
            return {
                contents: named
                    .map((line) => line.replace(/^(?:export )?/, 'export '))
                    .join('\n'),
            }
        })
    },
}
