import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'

export interface ExtractedFence {
    /** File path relative to repo root */
    filePath: string
    /** 1-based line number of fence opening in markdown */
    fenceLine: number
    /** 1-based line number where code actually begins */
    codeLine: number
    /** Full fence info string */
    info: string
    /** Language for typechecking: 'ts' | 'tsx' | 'js' */
    lang: 'ts' | 'tsx' | 'js'
    /** Original language specified on fence (e.g. 'vue', 'svelte', 'typescript') */
    sourceLang: string
    /** Raw code content */
    rawCode: string
    /** Virtual code content (padded with newlines to align line numbers) */
    virtualCode: string
    /** Virtual file path */
    virtualPath: string
    /** Optional title from fence meta */
    title?: string | undefined
    /** True if fence is expected to throw AniError when run */
    throws: boolean
    /** Opt-out reason if nocheck is specified */
    nocheck?: string | undefined
    /** True if runnable as core example */
    isCoreOnly: boolean
    /** The whole body of the fence (a `.vue` or `.svelte` file with its template, not only its script) */
    source: string
    /** `recipe`: a copy-source script a recipe suite runs as published (fence_runner.ts); `smoke`: a framework example a smoke suite mounts */
    execution: 'recipe' | 'smoke' | null
    /** True if the example intentionally leaves a timeline playing (the harness resets the default clock after it) */
    live: boolean
    /** True for a declaration listing (signatures only): checked as ambient declarations, not run */
    signature: boolean
}

const FENCE_BLOCK =
    /^([ \t]*)(`{3,}|~{3,})([^\r\n]*)\r?\n((?:[\s\S]*?\r?\n)??)[ \t]*(?:\2`*|\2~*)[ \t]*(?=\r?\n|$)/gm
const SCRIPT_BLOCK = /<script\b([^>]*)>([\s\S]*?)<\/script>/i
const TS_LANG = /\blang\s*=\s*["']?(?:ts|typescript)\b/i
const CORE_SPECIFIERS = new Set([
    '@freestylejs/ani-core',
    '@freestylejs/ani-core/engine',
    '@freestylejs/ani-core/testing',
    '@freestylejs/ani-core/values',
])

function collectDocsFiles(dir: string): string[] {
    const entries = readdirSync(dir, { withFileTypes: true })
    const files: string[] = []
    for (const entry of entries) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
            files.push(...collectDocsFiles(full))
        } else if (entry.name.endsWith('.md') || entry.name.endsWith('.mdx')) {
            files.push(full)
        }
    }
    return files
}

/**
 * The public documents of the repository, as absolute paths: the docs site content, the
 * root README, and each package's README and `src/API.md`. ARCHITECTURE.md files state
 * contracts, not usage, and are not public documents.
 */
export function publicDocFiles(repoRoot: string): string[] {
    const files = collectDocsFiles(join(repoRoot, 'packages/web/content/docs'))
    const readme = join(repoRoot, 'README.md')
    if (existsSync(readme)) files.push(readme)
    for (const entry of readdirSync(join(repoRoot, 'packages'), {
        withFileTypes: true,
    })) {
        if (!entry.isDirectory() || entry.name === 'web') continue
        for (const doc of ['README.md', 'src/API.md']) {
            const full = join(repoRoot, 'packages', entry.name, doc)
            if (existsSync(full)) files.push(full)
        }
    }
    return files.sort()
}

function checkImportsAndJsx(
    code: string,
    isTsx: boolean
): { isCoreOnly: boolean } {
    const sf = ts.createSourceFile(
        'temp.' + (isTsx ? 'tsx' : 'ts'),
        code,
        ts.ScriptTarget.ESNext,
        true
    )
    const imports: string[] = []
    let hasJsx = false

    function walk(node: ts.Node): void {
        if (ts.isImportDeclaration(node)) {
            if (ts.isStringLiteral(node.moduleSpecifier)) {
                imports.push(node.moduleSpecifier.text)
            }
        } else if (
            ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword
        ) {
            const arg = node.arguments[0]
            if (arg && ts.isStringLiteral(arg)) {
                imports.push(arg.text)
            }
        } else if (
            ts.isJsxElement(node) ||
            ts.isJsxSelfClosingElement(node) ||
            ts.isJsxFragment(node)
        ) {
            hasJsx = true
        }
        ts.forEachChild(node, walk)
    }

    walk(sf)
    const isCoreOnly =
        !hasJsx &&
        imports.length > 0 &&
        imports.every((imp) => CORE_SPECIFIERS.has(imp))
    return { isCoreOnly }
}

const DECLARATION_ONLY = new Set([
    ts.SyntaxKind.ImportDeclaration,
    ts.SyntaxKind.ExportDeclaration,
    ts.SyntaxKind.InterfaceDeclaration,
    ts.SyntaxKind.TypeAliasDeclaration,
    ts.SyntaxKind.EnumDeclaration,
    ts.SyntaxKind.ModuleDeclaration,
    ts.SyntaxKind.EmptyStatement,
])

/**
 * A signature block lists declarations (functions without bodies, classes whose members have
 * none, interfaces, types, constants without initializers). It is the reference form of
 * `API.md`: checked as ambient declarations, never run.
 */
export function isSignatureBlock(
    code: string,
    lang: 'ts' | 'tsx' | 'js'
): boolean {
    if (lang === 'js') return false
    const sf = ts.createSourceFile(
        'block.ts',
        code,
        ts.ScriptTarget.ESNext,
        true,
        lang === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
    let declarations = 0
    for (const node of sf.statements) {
        if (DECLARATION_ONLY.has(node.kind)) {
            if (!ts.isImportDeclaration(node)) declarations++
            continue
        }
        if (ts.isFunctionDeclaration(node) && !node.body) {
            declarations++
            continue
        }
        if (ts.isClassDeclaration(node)) {
            const bodies = node.members.some(
                (member) =>
                    (ts.isMethodDeclaration(member) ||
                        ts.isConstructorDeclaration(member) ||
                        ts.isGetAccessorDeclaration(member) ||
                        ts.isSetAccessorDeclaration(member)) &&
                    member.body !== undefined
            )
            if (bodies) return false
            declarations++
            continue
        }
        if (
            ts.isVariableStatement(node) &&
            node.declarationList.declarations.every((d) => !d.initializer)
        ) {
            declarations++
            continue
        }
        return false
    }
    return declarations > 0
}

/**
 * The same block as ambient declarations a program can check: every top-level function, class,
 * constant and enum is `declare`d, and the file is a module so that blocks do not share scope.
 * Line numbers are kept (`declare ` is inserted on the declaration's own line).
 */
export function asAmbient(code: string, lang: 'ts' | 'tsx'): string {
    const sf = ts.createSourceFile(
        'block.ts',
        code,
        ts.ScriptTarget.ESNext,
        true,
        lang === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    )
    const inserts: number[] = []
    for (const node of sf.statements) {
        const needs =
            ts.isFunctionDeclaration(node) ||
            ts.isClassDeclaration(node) ||
            ts.isVariableStatement(node) ||
            ts.isEnumDeclaration(node)
        if (!needs) continue
        const modifiers = ts.getModifiers(node) ?? []
        if (modifiers.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword))
            continue
        const exported = modifiers.find(
            (m) => m.kind === ts.SyntaxKind.ExportKeyword
        )
        inserts.push(exported ? exported.getEnd() + 1 : node.getStart())
    }
    let out = code
    for (const at of inserts.sort((a, b) => b - a))
        out = `${out.slice(0, at)}declare ${out.slice(at)}`
    return `${out}\nexport {}\n`
}

/**
 * Extracts and classifies all code fences from docs markdown files.
 */
export function extractDocsFences(repoRoot: string): ExtractedFence[] {
    const fences: ExtractedFence[] = []
    for (const filePath of publicDocFiles(repoRoot)) {
        fences.push(
            ...extractFences(
                repoRoot,
                relative(repoRoot, filePath),
                readFileSync(filePath, 'utf8'),
                fences.length
            )
        )
    }
    return fences
}

/** The fences of one markdown document; `counter` numbers the virtual files after the ones before. */
export function extractFences(
    repoRoot: string,
    relPath: string,
    rawContent: string,
    counterStart = 0
): ExtractedFence[] {
    const fences: ExtractedFence[] = []
    let counter = counterStart
    const content = rawContent.replace(/\r\n/g, '\n')
    let line = 1
    let lastIdx = 0

    for (const match of content.matchAll(FENCE_BLOCK)) {
        const pre = content.slice(lastIdx, match.index)
        line += (pre.match(/\n/g) || []).length
        lastIdx = match.index

        const [, , , infoRaw = '', rawCode = ''] = match
        const info = infoRaw.trim()
        const parts = info.split(/\s+/)
        const rawLang = (parts[0] || '').toLowerCase()

        const nocheckMatch = info.match(
            /\bnocheck(?:=(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/
        )
        const nocheck = nocheckMatch
            ? (nocheckMatch[1] ??
              nocheckMatch[2] ??
              nocheckMatch[3] ??
              'unspecified')
            : undefined

        const throws = /\bthrows\b/.test(info)
        const titleMatch = info.match(
            /\btitle=(?:"([^"]*)"|'([^']*)'|([^\s]+))/
        )
        const title = titleMatch?.[1] ?? titleMatch?.[2] ?? titleMatch?.[3]

        let lang: 'ts' | 'tsx' | 'js' | undefined
        let code = rawCode
        let codeLine = line + 1

        if (rawLang === 'ts' || rawLang === 'typescript') {
            lang = 'ts'
        } else if (rawLang === 'tsx') {
            lang = 'tsx'
        } else if (rawLang === 'vue' || rawLang === 'svelte') {
            const scriptMatch = rawCode.match(SCRIPT_BLOCK)
            if (scriptMatch) {
                const attrs = scriptMatch[1] || ''
                code = scriptMatch[2] || ''
                const isTs = TS_LANG.test(attrs)
                lang = isTs ? 'ts' : 'js'
                const beforeScript = rawCode.slice(
                    0,
                    (scriptMatch.index ?? 0) +
                        (scriptMatch[0]?.indexOf(code) ?? 0)
                )
                codeLine = line + 1 + (beforeScript.match(/\n/g) || []).length
            }
        }

        if (!lang) continue

        counter++
        const ext = lang === 'tsx' ? '.tsx' : lang === 'js' ? '.js' : '.ts'
        const virtualPath = resolve(
            repoRoot,
            `packages/web/content/docs/__virtual_fence_${counter}${ext}`
        )

        // Pad with newlines so virtual file lines match source markdown lines
        const padLines = Math.max(0, codeLine - 1)
        let virtualCode = '\n'.repeat(padLines) + code

        // Solid JSX pragma when compiling in a React JSX program
        const isSolid =
            relPath.includes('/solid/') ||
            code.includes('@freestylejs/ani-solid')
        if (lang === 'tsx' && isSolid) {
            virtualCode =
                padLines >= 1
                    ? '/* @jsxImportSource @solidjs/web */\n' +
                      '\n'.repeat(padLines - 1) +
                      code
                    : '/* @jsxImportSource @solidjs/web */ ' + code
        }

        const signature =
            (rawLang === 'ts' ||
                rawLang === 'typescript' ||
                rawLang === 'tsx') &&
            isSignatureBlock(code, lang)
        // a block is a module of its own: its names never collide with another block's
        if (signature && lang !== 'js')
            virtualCode = asAmbient(virtualCode, lang)
        else virtualCode = `${virtualCode}\nexport {}\n`
        const { isCoreOnly } =
            lang === 'ts' && !nocheck && !signature
                ? checkImportsAndJsx(code, false)
                : { isCoreOnly: false }

        fences.push({
            filePath: relPath,
            fenceLine: line,
            codeLine,
            info,
            lang,
            sourceLang: rawLang,
            rawCode: code,
            virtualCode,
            virtualPath,
            title,
            throws,
            nocheck,
            isCoreOnly,
            live: /\blive\b/.test(info),
            source: rawCode,
            execution: /\brecipe\b/.test(info)
                ? 'recipe'
                : /\bsmoke\b/.test(info)
                  ? 'smoke'
                  : null,
            signature,
        })
    }

    return fences
}
