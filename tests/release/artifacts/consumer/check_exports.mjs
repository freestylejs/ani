// Runs inside the temp consumer, under the Node being qualified: imports and
// requires every public entry of the packed packages, and compares them.
//   node [--conditions=development] check_exports.mjs '<entries json>'
// An entry: { specifier, cjs: boolean, values: string[] | null }. `cjs: false` marks an
// ESM-only entry, which a require must not be asked to load.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const entries = JSON.parse(process.argv[2] ?? '[]')
const dev = process.execArgv.some((arg) => arg.includes('development'))
const failures = []
const report = []

const names = (module) =>
    Object.keys(module)
        .filter((k) => k !== 'default')
        .sort()

for (const entry of entries) {
    const { specifier } = entry
    try {
        const esm = await import(specifier)
        const esmNames = names(esm)
        if (esmNames.length === 0)
            failures.push(`${specifier}: import has no exports`)
        // the packed entry exports exactly the value names of its committed
        // surface snapshot (scripts/surface.ts): the snapshot is what ships
        if (Array.isArray(entry.values)) {
            const expected = [...entry.values].sort()
            const missing = expected.filter((n) => !esmNames.includes(n))
            const extra = esmNames.filter((n) => !expected.includes(n))
            if (missing.length || extra.length) {
                failures.push(
                    `${specifier}: the packed exports differ from surface snapshot (only in the snapshot: ${missing.join(',') || '-'}; only packed: ${extra.join(',') || '-'})`
                )
            }
        }
        let esmPath = null
        if (typeof import.meta.resolve === 'function') {
            try {
                esmPath = import.meta.resolve(specifier)
            } catch {
                esmPath = null
            }
        }
        if (esmPath && /\/dist\/dev\//.test(esmPath) !== dev) {
            failures.push(
                `${specifier}: import resolved to ${esmPath}, expected the ${dev ? 'development' : 'production'} build`
            )
        }
        let cjsCount = null
        if (entry.cjs) {
            const cjs = require(specifier)
            const cjsNames = names(cjs)
            cjsCount = cjsNames.length
            const missing = esmNames.filter((n) => !cjsNames.includes(n))
            const extra = cjsNames.filter((n) => !esmNames.includes(n))
            if (missing.length || extra.length) {
                failures.push(
                    `${specifier}: import and require disagree (only in ESM: ${missing.join(',') || '-'}; only in CJS: ${extra.join(',') || '-'})`
                )
            }
            const cjsPath = require.resolve(specifier)
            if (/\/dist\/dev\//.test(cjsPath) !== dev) {
                failures.push(
                    `${specifier}: require resolved to ${cjsPath}, expected the ${dev ? 'development' : 'production'} build`
                )
            }
        } else {
            let threw = false
            try {
                require(specifier)
            } catch {
                threw = true
            }
            // an ESM-only entry may load through require() on a Node that
            // supports it, or throw; either way import() above already passed
            void threw
        }
        report.push(
            `${specifier}: ${esmNames.length} exports (esm)${cjsCount === null ? ' esm-only' : `, ${cjsCount} (cjs)`}`
        )
    } catch (error) {
        failures.push(`${specifier}: ${error?.stack ?? error}`)
    }
}

process.stdout.write(`${report.join('\n')}\n`)
if (failures.length > 0) {
    process.stderr.write(`${failures.join('\n')}\n`)
    process.exit(1)
}
