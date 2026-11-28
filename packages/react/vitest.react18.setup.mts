// React 18.3.1 under vitest (see vitest.react18.config.mts): `react-dom-18` is
// CommonJS and `require`s `react` and `react-dom` by their bare names, which
// Node resolves to the hoisted React 19 (a Vite alias never reaches a native
// `require`). Resolve them, for requests made from inside `react-dom-18`, to the
// React 18 packages, so the tests and react-dom share one React instance.
import { realpathSync } from 'node:fs'
import Module from 'node:module'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const nodeModules = (name: string): string =>
    resolve(here, '../../node_modules', name)
const react18 = nodeModules('react-18')
const reactDom18 = nodeModules('react-dom-18')
const reactDom18RealPath = realpathSync(reactDom18)
const pnpmVirtualStore = realpathSync(nodeModules('.pnpm'))

function isWithin(root: string, filename: string): boolean {
    return filename === root || filename.startsWith(root + sep)
}

/**
 * CJS parent filenames normally resolve through pnpm's virtual store, not the
 * react-dom-18 symlink name. Match both the alias and its real package path,
 * with a virtual-store fallback constrained to the ReactDOM 18 package layout.
 */
function isReactDom18Parent(filename: string): boolean {
    const absolute = resolve(filename)
    if (
        isWithin(reactDom18, absolute) ||
        isWithin(reactDom18RealPath, absolute)
    ) {
        return true
    }
    const segments = absolute.split(sep)
    return (
        isWithin(pnpmVirtualStore, absolute) &&
        segments.some((segment) => segment.startsWith('react-dom@18.')) &&
        segments.some(
            (segment, index) =>
                segment === 'node_modules' &&
                segments[index + 1] === 'react-dom'
        )
    )
}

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
    if (isReactDom18Parent(from)) {
        if (request === 'react') target = react18
        if (request === 'react-dom') target = reactDom18
    }
    return resolveFilename.call(Module, target, parent, ...rest)
}
