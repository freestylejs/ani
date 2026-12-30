/** Solid examples of the docs, run as published: compiled by Solid's own compiler, rendered by Solid. */
import * as core from '@freestylejs/ani-core'
import * as engine from '@freestylejs/ani-core/engine'
import * as gestures from '@freestylejs/ani-gesture'
import * as web from '@solidjs/web'
import * as solid from 'solid-js'
import ts from 'typescript'
import { compileSolid } from '../../../../scripts/solid_jsx'
import {
    componentsOf,
    exposeComponents,
    samplePropsOf,
} from '../../../core/src/__tests__/docs/exercise'
import type { ExtractedFence } from '../../../core/src/__tests__/docs/extractor'
import * as gesture from '../gesture'
import * as ani from '../index'
import * as layout from '../layout'

const MODULES: Record<string, unknown> = {
    '@freestylejs/ani-core': core,
    '@freestylejs/ani-core/engine': engine,
    '@freestylejs/ani-gesture': gestures,
    '@freestylejs/ani-solid': ani,
    '@freestylejs/ani-solid/gesture': gesture,
    '@freestylejs/ani-solid/layout': layout,
    'solid-js': solid,
    '@solidjs/web': web,
}

type Component = (props: Record<string, unknown>) => never

export interface Mounted {
    readonly container: HTMLElement
    dispose(): void
}

/**
 * The components of a Solid fence that no other one renders, each rendered into its own container, with sample props
 * by their types or the ones given.
 */
export async function mountSolidFence(
    fence: ExtractedFence,
    props?: Record<string, unknown>
): Promise<Mounted[]> {
    const where = `${fence.filePath}:${fence.codeLine}`
    const { all, roots } = componentsOf(fence.rawCode)
    const { code } = await compileSolid(
        `${fence.rawCode}\n${exposeComponents(fence.rawCode)}`,
        'fence.tsx'
    )
    const { outputText } = ts.transpileModule(code, {
        fileName: 'fence.ts',
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    })
    const exports: Record<string, unknown> = {}
    new Function('exports', 'require', outputText)(
        exports,
        (specifier: string) => {
            if (!(specifier in MODULES))
                throw new Error(
                    `${where}: "${specifier}" is not a public entry the suite provides`
                )
            return MODULES[specifier]
        }
    )
    const components = exports.__components as Record<string, Component>
    return (roots.length > 0 ? roots : all).map((name) => {
        const container = document.createElement('div')
        document.body.append(container)
        const dispose = web.render(
            () =>
                solid.createComponent(
                    components[name]!,
                    props ?? samplePropsOf(fence.rawCode, name)
                ),
            container
        )
        solid.flush()
        return { container, dispose }
    })
}
