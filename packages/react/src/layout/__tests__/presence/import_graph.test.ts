import { readdirSync, readFileSync } from 'node:fs'
import { dirname, normalize } from 'node:path/posix'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const presenceDir = fileURLToPath(new URL('../../presence/', import.meta.url))
const presenceSources = readdirSync(presenceDir)
    .filter((name) => /\.tsx?$/.test(name))
    .sort()

const sourceOf = (name: string): string =>
    readFileSync(new URL(`../../presence/${name}`, import.meta.url), 'utf8')

const importsOf = (name: string): string[] =>
    [...sourceOf(name).matchAll(/from\s+['"]([^'"]+)['"]/g)]
        .map((match) => match[1]!)
        .sort()

const graphNodes = [
    'presence.tsx',
    'presence/animate_presence.tsx',
    'presence/exit_registry.ts',
    'presence/use_presence.ts',
    'presence/use_presence_control.ts',
    'presence/children.ts',
    'presence/phase_clock.ts',
    'presence/pop_geometry.ts',
    'context.ts',
    'layout_group.tsx',
    'use_layout.ts',
    'use_drive.ts',
] as const

type GraphNode = (typeof graphNodes)[number]

const graphSourceOf = (name: GraphNode): string =>
    readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8')

const graphImportsOf = (name: GraphNode): string[] =>
    [...graphSourceOf(name).matchAll(/from\s+['"]([^'"]+)['"]/g)].map(
        (match) => match[1]!
    )

const resolveGraphImport = (
    from: GraphNode,
    specifier: string
): GraphNode | null => {
    if (!specifier.startsWith('.')) return null
    const base = normalize(`${dirname(from)}/${specifier}`)
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`]) {
        if ((graphNodes as readonly string[]).includes(candidate)) {
            return candidate as GraphNode
        }
    }
    return null
}

const graph = Object.fromEntries(
    graphNodes.map((name) => [
        name,
        graphImportsOf(name)
            .map((specifier) => resolveGraphImport(name, specifier))
            .filter((target): target is GraphNode => target !== null)
            .sort(),
    ])
) as Record<GraphNode, GraphNode[]>

describe('presence import graph', () => {
    it('keeps pop_geometry dependency-free', () => {
        const source = sourceOf('pop_geometry.ts')
        expect(source.match(/^\s*import\b.*$/gm) ?? []).toEqual([])
    })

    it('keeps phase_clock limited to core', () => {
        expect(importsOf('phase_clock.ts')).toEqual(['@freestylejs/ani-core'])
    })

    it('keeps children limited to layout types and React element helpers', () => {
        expect(importsOf('children.ts')).toEqual([
            '@freestylejs/ani-layout',
            'react',
        ])
    })

    it('keeps exit_registry limited to layout presence state', () => {
        expect(importsOf('exit_registry.ts')).toEqual([
            '@freestylejs/ani-layout',
            '@freestylejs/ani-layout/adapter',
        ])
    })

    it('keeps use_presence on the planned hook dependencies', () => {
        expect(importsOf('use_presence.ts')).toEqual([
            '../../ani/owned',
            '../context',
            '../env',
            './phase_clock',
            './pop_geometry',
            '@freestylejs/ani-core',
            '@freestylejs/ani-core/adapter',
            '@freestylejs/ani-layout',
            '@freestylejs/ani-layout/adapter',
            'react',
        ])
    })

    it('keeps use_presence_control on the planned hook dependencies', () => {
        expect(importsOf('use_presence_control.ts')).toEqual([
            '../../ani/owned',
            '../context',
            './phase_clock',
            '@freestylejs/ani-layout/adapter',
            'react',
        ])
    })

    it('keeps the final local dependency direction explicit', () => {
        expect(graph).toEqual({
            'presence.tsx': [
                'presence/animate_presence.tsx',
                'presence/use_presence.ts',
                'presence/use_presence_control.ts',
            ],
            'presence/animate_presence.tsx': [
                'context.ts',
                'presence/children.ts',
                'presence/exit_registry.ts',
            ],
            'presence/exit_registry.ts': [],
            'presence/use_presence.ts': [
                'context.ts',
                'presence/phase_clock.ts',
                'presence/pop_geometry.ts',
            ],
            'presence/use_presence_control.ts': [
                'context.ts',
                'presence/phase_clock.ts',
            ],
            'presence/children.ts': [],
            'presence/phase_clock.ts': [],
            'presence/pop_geometry.ts': [],
            'context.ts': [],
            'layout_group.tsx': ['context.ts'],
            'use_layout.ts': ['context.ts'],
            'use_drive.ts': ['context.ts'],
        })
    })

    it('keeps the final local dependency graph acyclic', () => {
        const visiting = new Set<GraphNode>()
        const visited = new Set<GraphNode>()
        const visit = (node: GraphNode): void => {
            expect(visiting.has(node)).toBe(false)
            if (visited.has(node)) return
            visiting.add(node)
            for (const target of graph[node]) visit(target)
            visiting.delete(node)
            visited.add(node)
        }
        for (const node of graphNodes) visit(node)
        expect(visited.size).toBe(graphNodes.length)
    })

    it.each([
        'exit_registry.ts',
        'pop_geometry.ts',
        'phase_clock.ts',
        'children.ts',
    ] as const)('%s stays free of React hooks and DOM globals', (name) => {
        const source = sourceOf(name)
        expect(source).not.toMatch(/\buse[A-Z][A-Za-z0-9_]*\b/)
        expect(source).not.toMatch(
            /\b(?:window|document|getComputedStyle|getBoundingClientRect)\b/
        )
    })

    it.each(
        presenceSources
    )('%s does not import the presence facade', (name) => {
        expect(sourceOf(name)).not.toMatch(
            /from\s+['"]\.\.\/presence(?:\.tsx)?['"]/
        )
    })
})
