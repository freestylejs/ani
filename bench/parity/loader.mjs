// Module hooks for `record.mjs`: run a checkout's core TypeScript sources in
// plain Node, as vitest does (development build: `__ANI_DEV__` is left to
// `env.ts`). Resolves the `~/` alias and extensionless imports, transpiles
// `.ts` with the repo's `typescript` (or the one `ANI_TYPESCRIPT` names) and
// serves a minimal `vitest` for the test-only WAAPI fake.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require(process.env.ANI_TYPESCRIPT ?? 'typescript')

const VITEST = 'ani-parity:vitest'
// What `waapi_fake.ts` uses of `vi`: global stubs, restored in order.
const VITEST_SOURCE = `
const stubs = []
export const vi = {
    stubGlobal(name, value) {
        stubs.push([name, Object.getOwnPropertyDescriptor(globalThis, name)])
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    },
    spyOn(object, key) {
        const original = object[key]
        return {
            mockImplementation(fn) {
                object[key] = fn
                stubs.push([null, () => { object[key] = original }])
            },
        }
    },
    unstubAllGlobals() {
        while (stubs.length) {
            const [name, saved] = stubs.pop()
            if (name === null) saved()
            else if (saved) Object.defineProperty(globalThis, name, saved)
            else delete globalThis[name]
        }
    },
    restoreAllMocks() {},
}
`

const isFile = (path) => existsSync(path) && statSync(path).isFile()

export async function resolve(specifier, context, next) {
    if (specifier === 'vitest') return { url: VITEST, shortCircuit: true }
    const parent = context.parentURL
    if (parent?.endsWith('.ts')) {
        let base = null
        if (specifier.startsWith('.') || specifier.startsWith('/')) {
            base = fileURLToPath(new URL(specifier, parent))
        } else if (specifier.startsWith('~/')) {
            const pkg = fileURLToPath(parent).match(/^(.*\/packages\/[a-z]+)\//)
            if (pkg) base = `${pkg[1]}/src/${specifier.slice(2)}`
        }
        if (base !== null) {
            for (const candidate of [
                base,
                `${base}.ts`,
                `${base}/index.ts`,
                base.replace(/\.js$/, '.ts'),
            ]) {
                if (isFile(candidate))
                    return {
                        url: pathToFileURL(candidate).href,
                        shortCircuit: true,
                    }
            }
        }
    }
    return next(specifier, context)
}

export async function load(url, context, next) {
    if (url === VITEST)
        return { format: 'module', source: VITEST_SOURCE, shortCircuit: true }
    if (url.endsWith('.ts')) {
        const path = fileURLToPath(url)
        const output = ts.transpileModule(readFileSync(path, 'utf8'), {
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                // as vitest and the build compile the sources (the repo's
                // target es2021): native private members, fields assigned
                target: ts.ScriptTarget.ES2022,
                useDefineForClassFields: false,
                verbatimModuleSyntax: false,
                isolatedModules: true,
            },
            fileName: path,
        })
        return {
            format: 'module',
            source: output.outputText,
            shortCircuit: true,
        }
    }
    return next(url, context)
}
