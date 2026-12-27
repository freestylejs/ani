import { resolve } from 'node:path'
import ts from 'typescript'
import type { ExtractedFence } from './extractor'
import { surfaceNames } from './surface_names'

const CANNOT_FIND = new Set([2304, 2552, 2503, 2693, 2749])

/**
 * Type-checks docs fences against the sources of the public entries (the entries'
 * declaration snapshots are the contract; `surface:check` ties them to the build), in ONE
 * program. A fence that is a declaration listing is checked as ambient declarations: it must
 * parse, its declarations must be consistent, and every type it names must be declared in the
 * block, imported, or exported by some public entry.
 */
export function typecheckFences(
    repoRoot: string,
    fences: readonly ExtractedFence[],
    ambientFile: string
): string[] {
    const checkableFences = fences.filter((f) => f.nocheck === undefined)
    const exported = new Set(surfaceNames(repoRoot).map((n) => n.name))
    const virtualMap = new Map<string, string>()

    for (const fence of checkableFences) {
        virtualMap.set(fence.virtualPath, fence.virtualCode)
    }

    const compilerOptions: ts.CompilerOptions = {
        strict: true,
        target: ts.ScriptTarget.ES2021,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.dom.d.ts', 'lib.dom.iterable.d.ts', 'lib.esnext.d.ts'],
        ignoreDeprecations: '6.0',
        baseUrl: repoRoot,
        paths: {
            '@freestylejs/ani-core': [
                resolve(repoRoot, 'packages/core/src/index.ts'),
            ],
            '@freestylejs/ani-core/adapter': [
                resolve(repoRoot, 'packages/core/src/adapter.ts'),
            ],
            '@freestylejs/ani-core/testing': [
                resolve(repoRoot, 'packages/core/src/testing/index.ts'),
            ],
            '@freestylejs/ani-core/values': [
                resolve(repoRoot, 'packages/core/src/values/index.ts'),
            ],
            '@freestylejs/ani-react': [
                resolve(repoRoot, 'packages/react/src/index.ts'),
            ],
            '@freestylejs/ani-layout': [
                resolve(repoRoot, 'packages/layout/src/index.ts'),
            ],
            // the gesture package and its React hooks, from source like the rest
            // (an example that imports the recognizers is checked against them)
            '@freestylejs/ani-gesture': [
                resolve(repoRoot, 'packages/gesture/src/index.ts'),
            ],
            '@freestylejs/ani-gesture/testing': [
                resolve(repoRoot, 'packages/gesture/src/testing/index.ts'),
            ],
            '@freestylejs/ani-codemod': [
                resolve(repoRoot, 'packages/codemod/src/index.ts'),
            ],
            '@freestylejs/ani-layout/adapter': [
                resolve(repoRoot, 'packages/layout/src/adapter.ts'),
            ],
            '@freestylejs/ani-react/layout': [
                resolve(repoRoot, 'packages/react/src/layout/index.ts'),
            ],
            '@freestylejs/ani-react/gesture': [
                resolve(repoRoot, 'packages/react/src/gesture/index.ts'),
            ],
            '@freestylejs/ani-vue': [
                resolve(repoRoot, 'packages/vue/src/index.ts'),
            ],
            '@freestylejs/ani-solid': [
                resolve(repoRoot, 'packages/solid/src/index.ts'),
            ],
            '@freestylejs/ani-solid/layout': [
                resolve(repoRoot, 'packages/solid/src/layout/index.ts'),
            ],
            '@freestylejs/ani-solid/gesture': [
                resolve(repoRoot, 'packages/solid/src/gesture/index.ts'),
            ],
            '@freestylejs/ani-binding': [
                resolve(repoRoot, 'packages/binding/src/index.ts'),
            ],
            '@freestylejs/ani-core/next': [
                resolve(repoRoot, 'packages/core/src/next.ts'),
            ],
            '@freestylejs/ani-core/ani': [
                resolve(repoRoot, 'packages/core/src/motion/namespace.ts'),
            ],
            '@freestylejs/ani-layout/next': [
                resolve(repoRoot, 'packages/layout/src/next.ts'),
            ],
            '@freestylejs/ani-react/next': [
                resolve(repoRoot, 'packages/react/src/next/index.ts'),
            ],
            '@freestylejs/ani-react/next/layout': [
                resolve(repoRoot, 'packages/react/src/next/layout/index.ts'),
            ],
            '@freestylejs/ani-vue/next': [
                resolve(repoRoot, 'packages/vue/src/next/index.ts'),
            ],
            '@freestylejs/ani-svelte/next': [
                resolve(repoRoot, 'packages/svelte/src/next/index.ts'),
            ],
            '@freestylejs/ani-svelte': [
                resolve(repoRoot, 'packages/svelte/src/index.ts'),
            ],
            '~/*': [resolve(repoRoot, 'packages/core/src/*')],
        },
        noEmit: true,
        skipLibCheck: true,
        jsx: ts.JsxEmit.ReactJSX,
        allowJs: true,
        checkJs: true,
    }

    const host = ts.createCompilerHost(compilerOptions)
    const originalGetSourceFile = host.getSourceFile
    host.getSourceFile = (
        fileName,
        languageVersion,
        onError,
        shouldCreateNewSourceFile
    ) => {
        const normalized = resolve(fileName)
        if (virtualMap.has(normalized)) {
            return ts.createSourceFile(
                normalized,
                virtualMap.get(normalized)!,
                languageVersion
            )
        }
        return originalGetSourceFile(
            fileName,
            languageVersion,
            onError,
            shouldCreateNewSourceFile
        )
    }

    const originalFileExists = host.fileExists
    host.fileExists = (fileName) => {
        const normalized = resolve(fileName)
        if (virtualMap.has(normalized)) return true
        return originalFileExists(fileName)
    }

    const originalReadFile = host.readFile
    host.readFile = (fileName) => {
        const normalized = resolve(fileName)
        if (virtualMap.has(normalized)) return virtualMap.get(normalized)
        return originalReadFile(fileName)
    }

    const program = ts.createProgram({
        rootNames: [ambientFile, ...virtualMap.keys()],
        options: compilerOptions,
        host,
    })

    const diagnostics: string[] = []
    for (const fence of checkableFences) {
        const sf = program.getSourceFile(fence.virtualPath)
        if (!sf) {
            diagnostics.push(
                `${fence.filePath}:${fence.codeLine}: Virtual source file not found: ${fence.virtualPath}`
            )
            continue
        }
        const diags: readonly ts.Diagnostic[] = [
            ...program.getSyntacticDiagnostics(sf),
            ...program.getSemanticDiagnostics(sf),
        ]
        for (const d of diags) {
            // a declaration listing names types it does not import: any public name resolves
            if (fence.signature && CANNOT_FIND.has(d.code)) {
                const named = /'([^']+)'/.exec(
                    ts.flattenDiagnosticMessageText(d.messageText, '\n')
                )?.[1]
                if (named && exported.has(named)) continue
            }
            const pos =
                d.start === undefined
                    ? undefined
                    : sf.getLineAndCharacterOfPosition(d.start)
            const line = pos ? pos.line + 1 : fence.codeLine
            const col = pos ? pos.character + 1 : 1
            const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n')
            diagnostics.push(`${fence.filePath}:${line}:${col} ${msg}`)
        }
    }

    return diagnostics
}
