// Vue single-file components of the docs, compiled the way a Vue build does (P8 phase E, E-01).
import * as core from '@freestylejs/ani-core'
import * as coreNext from '@freestylejs/ani-core/next'
import * as testing from '@freestylejs/ani-core/testing'
import * as gesture from '@freestylejs/ani-gesture'
import * as layout from '@freestylejs/ani-layout'
import * as layoutNext from '@freestylejs/ani-layout/next'
import ts from 'typescript'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import type { Modules } from '../../../core/src/__tests__/docs/fence_runner'
import * as ani from '../index'
import * as aniNext from '../next/index'

export const MODULES: Modules = {
    vue,
    '@freestylejs/ani-core': core,
    '@freestylejs/ani-core/next': coreNext,
    '@freestylejs/ani-core/testing': testing,
    '@freestylejs/ani-vue': ani,
    '@freestylejs/ani-vue/next': aniNext,
    '@freestylejs/ani-gesture': gesture,
    '@freestylejs/ani-layout': layout,
    '@freestylejs/ani-layout/next': layoutNext,
}

/** The component a single-file-component fence defines, compiled the way a Vue build does. */
export function compileFence(
    source: string,
    extra: Modules = {}
): vue.Component {
    const { descriptor } = parse(source)
    const script = compileScript(descriptor, {
        id: 'docs',
        inlineTemplate: true,
    })
    const output = ts.transpileModule(script.content, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText
    const modules = { ...MODULES, ...extra }
    const exports: Record<string, unknown> = {}
    new Function('exports', 'require', output)(exports, (specifier: string) => {
        if (!(specifier in modules))
            throw new Error(
                `the fence imports "${specifier}", which is not a public entry`
            )
        return modules[specifier]
    })
    return exports.default as vue.Component
}
