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
const SCOPES = [join(SRC, 'ani/raf'), join(SRC, 'loop')] as const
const ROOTS = new Set([
    'ani/raf/timeline.ts',
    'ani/raf/group.ts',
    'loop/clock.ts',
])
const LEGACY = new Set([
    'ani/raf/index.ts',
    'ani/raf/follow.ts',
    'ani/raf/states.ts',
    'loop/index.ts',
])

// Higher tiers may depend on lower tiers, never the reverse. This list includes
// every unit named by the approved phase plan so the test need not change when
// those units appear.
const TIER = new Map<string, number>([
    ['ani/raf/timeline.ts', 3],
    ['ani/raf/group.ts', 3],
    ['ani/raf/notifier.ts', 2],
    ['ani/raf/run.ts', 2],
    ['ani/raf/group_bindings.ts', 2],
    ['ani/raf/bindings.ts', 1],
    ['ani/raf/guards.ts', 1],
    ['ani/raf/shared.ts', 1],
    ['ani/raf/velocity_seed.ts', 1],
    ['ani/raf/repeat.ts', 1],
    ['ani/raf/motion_policy.ts', 1],
    ['ani/raf/group_prepare.ts', 1],
    ['loop/clock.ts', 3],
    ['loop/environment.ts', 2],
    ['loop/subscribers.ts', 2],
    ['loop/types.ts', 1],
    ['loop/options.ts', 1],
    ['loop/time_base.ts', 1],
    ['loop/frame_source.ts', 1],
    ['loop/visibility_watch.ts', 1],
    ['loop/read_queue.ts', 1],
])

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
        const relativePath = projectPath(path)
        return relativePath.startsWith('ani/raf/') ||
            relativePath.startsWith('loop/')
            ? path
            : null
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

function graph(): { files: string[]; edges: Edge[] } {
    const files = SCOPES.flatMap(sourceFiles)
    return {
        files: files.map(projectPath),
        edges: files.flatMap(edgesOf),
    }
}

describe('core runtime module graph', () => {
    it('has no runtime import cycle inside ani/raf or loop', () => {
        const { edges } = graph()
        expect(findValueCycle(edges)).toBeNull()
    })

    it('keeps planned units independent of orchestration roots at runtime', () => {
        const { files, edges } = graph()
        const units = new Set(
            files.filter((file) => !ROOTS.has(file) && !LEGACY.has(file))
        )
        const violations = edges
            .filter(
                (edge) =>
                    units.has(edge.from) && ROOTS.has(edge.to) && !edge.typeOnly
            )
            .map((edge) => `${edge.from} -> ${edge.to}`)

        expect(violations).toEqual([])
    })

    it('allows dependencies only from orchestration to collaborators to pure logic', () => {
        const { files, edges } = graph()
        const unknown = files.filter(
            (file) => !LEGACY.has(file) && !TIER.has(file)
        )
        expect(unknown).toEqual([])

        const violations = edges
            .filter((edge) => {
                const fromTier = TIER.get(edge.from)
                const toTier = TIER.get(edge.to)
                return (
                    fromTier !== undefined &&
                    toTier !== undefined &&
                    toTier > fromTier
                )
            })
            .map(
                (edge) =>
                    `${edge.from} (tier ${TIER.get(edge.from)}) -> ` +
                    `${edge.to} (tier ${TIER.get(edge.to)})`
            )

        expect(violations).toEqual([])
    })
})
