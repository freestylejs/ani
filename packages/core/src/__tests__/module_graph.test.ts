import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

type Edge = {
    readonly from: string
    readonly to: string
    readonly typeOnly: boolean
}

const SRC = fileURLToPath(new URL('../', import.meta.url))

function sourceFiles(directory: string): string[] {
    const out: string[] = []
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name)
        if (entry.isDirectory()) {
            if (entry.name !== '__tests__') out.push(...sourceFiles(path))
            continue
        }
        if (entry.isFile() && extname(entry.name) === '.ts') out.push(path)
    }
    return out
}

function projectPath(path: string): string {
    return relative(SRC, path).replaceAll('\\', '/')
}

function resolveImport(from: string, specifier: string): string | null {
    let candidate: string
    if (specifier.startsWith('.')) {
        candidate = resolve(dirname(from), specifier)
    } else if (specifier.startsWith('~/')) {
        candidate = resolve(SRC, specifier.slice(2))
    } else {
        return null
    }

    for (const path of [
        candidate,
        `${candidate}.ts`,
        join(candidate, 'index.ts'),
    ]) {
        if (!existsSync(path)) continue
        if (path.endsWith('.ts')) return path
    }
    return null
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
    const clause = node.importClause
    if (!clause) return false
    if (clause.isTypeOnly) return true
    if (clause.name) return false
    const bindings = clause.namedBindings
    if (!bindings) return true
    if (ts.isNamespaceImport(bindings)) return false
    return bindings.elements.every((element) => element.isTypeOnly)
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
    if (node.isTypeOnly) return true
    const clause = node.exportClause
    if (!clause || !ts.isNamedExports(clause)) return false
    return clause.elements.every((element) => element.isTypeOnly)
}

function edgesOf(file: string): Edge[] {
    const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS
    )
    const edges: Edge[] = []
    for (const node of source.statements) {
        if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) {
            continue
        }
        const module = node.moduleSpecifier
        if (!module || !ts.isStringLiteral(module)) continue
        const target = resolveImport(file, module.text)
        if (!target) continue
        edges.push({
            from: projectPath(file),
            to: projectPath(target),
            typeOnly: ts.isImportDeclaration(node)
                ? isTypeOnlyImport(node)
                : isTypeOnlyExport(node),
        })
    }
    return edges
}

function findValueCycle(edges: readonly Edge[]): string[] | null {
    const graph = new Map<string, string[]>()
    for (const edge of edges) {
        if (edge.typeOnly) continue
        const next = graph.get(edge.from) ?? []
        next.push(edge.to)
        graph.set(edge.from, next)
    }

    const visiting = new Set<string>()
    const visited = new Set<string>()
    const stack: string[] = []

    const visit = (node: string): string[] | null => {
        if (visiting.has(node)) {
            const start = stack.indexOf(node)
            return [...stack.slice(start), node]
        }
        if (visited.has(node)) return null

        visiting.add(node)
        stack.push(node)
        for (const next of graph.get(node) ?? []) {
            const cycle = visit(next)
            if (cycle) return cycle
        }
        stack.pop()
        visiting.delete(node)
        visited.add(node)
        return null
    }

    for (const node of graph.keys()) {
        const cycle = visit(node)
        if (cycle) return cycle
    }
    return null
}

describe('core runtime module graph', () => {
    it('has no runtime import cycle', () => {
        const edges = sourceFiles(SRC).flatMap(edgesOf)
        expect(edges.length).toBeGreaterThan(100)
        expect(findValueCycle(edges)).toBeNull()
    })
})
