// Svelte components of the docs, compiled with Svelte's own compiler and mounted against its client runtime
// (P8 phase E, E-01). The importing test mocks `svelte` with the client build: the default entry of a node run
// is the server one, which has no components.
import * as core from '@freestylejs/ani-core'
import * as coreNext from '@freestylejs/ani-core/next'
import * as gesture from '@freestylejs/ani-gesture'
import * as layout from '@freestylejs/ani-layout'
import * as layoutNext from '@freestylejs/ani-layout/next'
import { compile } from 'svelte/compiler'
import ts from 'typescript'
import * as client from '../../../../node_modules/svelte/src/internal/client/index.js'
import * as legacy from '../../../../node_modules/svelte/src/internal/flags/legacy.js'
import type { Modules } from '../../../core/src/__tests__/docs/fence_runner'
import * as ani from '../index'
import * as aniNext from '../next/index'

/** Compiles `source` (a `.svelte` file's text) and mounts it in `target`; `extra` replaces public entries. */
export async function mountSource(
    source: string,
    target: HTMLElement,
    extra: Modules = {}
) {
    const svelte = await import('svelte')
    const compiled = compile(source, {
        generate: 'client',
        filename: 'Example.svelte',
    })
    const output = ts.transpileModule(compiled.js.code, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText
    const modules: Modules = {
        svelte,
        'svelte/internal/client': client,
        'svelte/internal/disclose-version': {},
        'svelte/internal/flags/legacy': legacy,
        '@freestylejs/ani-core': core,
        '@freestylejs/ani-core/next': coreNext,
        '@freestylejs/ani-svelte': ani,
        '@freestylejs/ani-svelte/next': aniNext,
        '@freestylejs/ani-gesture': gesture,
        '@freestylejs/ani-layout': layout,
        '@freestylejs/ani-layout/next': layoutNext,
        ...extra,
    }
    const exports: Record<string, unknown> = {}
    new Function('exports', 'require', output)(exports, (specifier: string) => {
        if (!(specifier in modules))
            throw new Error(
                `the fence imports "${specifier}", which is not a public entry`
            )
        return modules[specifier]
    })
    const instance = svelte.mount(exports.default as never, { target })
    await svelte.tick()
    return { svelte, instance }
}
