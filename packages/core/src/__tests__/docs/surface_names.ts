import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** A name a public entry exports, and the entry (`surface/<entry>.txt`) that does. */
export interface SurfaceName {
    readonly name: string
    readonly entry: string
    /** `value` for a class, function or constant; `type` for the rest. */
    readonly kind: 'value' | 'type'
}

const DECLARATION =
    /^(?:export )?(?:declare )?(?:type )?(abstract class|class|function|const|interface|type|enum|namespace) ([\w$]+)/

const VALUE = /^(?:abstract )?(?:class|function|const) /

/** Every exported name of the committed declaration snapshots (`reached` lines are not exports). */
export function surfaceNames(repoRoot: string): SurfaceName[] {
    const dir = join(repoRoot, 'surface')
    const found: SurfaceName[] = []
    for (const file of readdirSync(dir).sort()) {
        if (!file.endsWith('.txt')) continue
        const entry = file.slice(0, -'.txt'.length)
        const seen = new Set<string>()
        for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
            if (line.startsWith('reached ') || line.startsWith(' ')) continue
            const match = DECLARATION.exec(line)
            if (!match) continue
            const name = (match[2] as string).replace(/\$\d+$/, '')
            if (seen.has(name)) continue
            seen.add(name)
            found.push({
                name,
                entry,
                kind: VALUE.test(line) ? 'value' : 'type',
            })
        }
    }
    return found
}
