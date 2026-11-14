// React 18.3.1 under vitest (see vitest.react18.config.mts): `react-dom-18` is
// CommonJS and `require`s `react` and `react-dom` by their bare names, which
// Node resolves to the hoisted React 19 (a Vite alias never reaches a native
// `require`). Resolve them, for requests made from inside `react-dom-18`, to the
// React 18 packages, so the tests and react-dom share one React instance.
import Module from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const nodeModules = (name: string): string =>
    resolve(here, '../../node_modules', name)
const react18 = nodeModules('react-18')
const reactDom18 = nodeModules('react-dom-18')

type Resolve = (
    request: string,
    parent: { filename?: string } | null | undefined,
    ...rest: unknown[]
) => string
const internals = Module as unknown as { _resolveFilename: Resolve }
const resolveFilename = internals._resolveFilename

internals._resolveFilename = function patched(request, parent, ...rest) {
    const from = parent?.filename ?? ''
    let target = request
    if (from.includes('/react-dom-18/') || from.includes('/react-18/')) {
        if (request === 'react') target = react18
        if (request === 'react-dom') target = reactDom18
    }
    return resolveFilename.call(Module, target, parent, ...rest)
}
