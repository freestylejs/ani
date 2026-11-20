// Solid examples of the docs, run as published (P8 phase E, E-01). Solid compiles JSX with babel-preset-solid,
// which the repository does not have; `compileSolidJsx` turns the JSX of an example into Solid's own hyperscript
// (`solid-js/h`), whose function props and children are the reactive ones. The component then renders with
// `solid-js/web`'s `render`, so signals, effects, refs, delegated events and `onCleanup` are Solid's.
import * as core from '@freestylejs/ani-core'
import * as ani from '@freestylejs/ani-solid'
import * as solid from 'solid-js'
import * as hyper from 'solid-js/h'
import * as web from 'solid-js/web'
import {
    compileSolidJsx,
    componentsOf,
    exposeComponents,
    samplePropsOf,
} from '../../../core/src/__tests__/docs/exercise'
import type { ExtractedFence } from '../../../core/src/__tests__/docs/extractor'

const MODULES: Record<string, unknown> = {
    '@freestylejs/ani-core': core,
    '@freestylejs/ani-solid': ani,
    'solid-js': solid,
    'solid-js/h': hyper,
    'solid-js/web': web,
}

type Component = (props: Record<string, unknown>) => unknown

export interface Mounted {
    container: HTMLElement
    name: string
    dispose(): void
}

/** The components of a Solid fence that no other one renders, each rendered into its own container. */
export function mountSolidFence(fence: ExtractedFence): Mounted[] {
    const { all, roots } = componentsOf(fence.rawCode)
    const code = `${fence.rawCode}\n${exposeComponents(fence.rawCode)}`
    const exports: Record<string, unknown> = {}
    new Function('exports', 'require', compileSolidJsx(code))(
        exports,
        (specifier: string) => {
            if (!(specifier in MODULES))
                throw new Error(
                    `${fence.filePath}:${fence.codeLine}: "${specifier}" is not a public entry the suite provides`
                )
            return MODULES[specifier]
        }
    )
    const components = exports.__components as Record<string, Component>
    const names = roots.length > 0 ? roots : all
    const h = hyper.default as unknown as (...args: unknown[]) => unknown
    return names.map((name) => {
        const container = document.createElement('div')
        document.body.append(container)
        const dispose = web.render(
            () =>
                h(
                    components[name],
                    samplePropsOf(fence.rawCode, name)
                ) as never,
            container
        )
        return { container, name, dispose }
    })
}
