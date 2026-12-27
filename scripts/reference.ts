// The generated reference of the public surface (P8 phase E, strategy §3.6).
//
//   node scripts/reference.ts           check that every page is what the snapshots generate
//   node scripts/reference.ts --write   rewrite the pages
//
// One page per public entry under `packages/web/content/docs/reference/`, generated from the
// committed declaration snapshots (`surface/*.txt`, see surface.ts): every exported name has an
// entry with its kind, how to import it and its exact declaration. The prose of a concept stays
// in the guides and in each package's API.md; this is the part that cannot drift, because a
// snapshot change that is not in the pages fails `pnpm check`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENTRIES, type SurfaceEntry } from './surface.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = 'packages/web/content/docs/reference'

/** Where the prose of an entry lives (a docs route, or the package README for the packages the site has no page for). */
const PROSE: Record<string, string> = {
    core: '[Core API](/en/docs/core-api/ani) and `packages/core/src/API.md`',
    'core-values': '[Values](/en/docs/core-api/values)',
    'core-testing': '[Testing](/en/docs/guides/testing)',
    'core-adapter':
        '[Building bindings](/en/docs/core-api/advanced/building-bindings)',
    'core-next': 'the motion engine, `packages/core/ARCHITECTURE.md` §14',
    'core-ani':
        'the same names as `ani` of `@freestylejs/ani-core/next`, one by one',
    layout: '[Layout](/en/docs/guides/layout) and `packages/layout/README.md`',
    'layout-adapter': '[Layout](/en/docs/guides/layout)',
    'layout-next':
        'layout and presence on the motion engine, `packages/layout/ARCHITECTURE.md` §7.7',
    'react-next':
        'the bindings of the motion engine, `packages/core/ARCHITECTURE.md` §14.6',
    'react-next-layout': '`packages/layout/ARCHITECTURE.md` §7.7',
    'vue-next':
        'the bindings of the motion engine, `packages/core/ARCHITECTURE.md` §14.6',
    'svelte-next':
        'the bindings of the motion engine, `packages/core/ARCHITECTURE.md` §14.6',
    'solid-layout':
        '[Layout](/en/docs/solid/layout) and [Presence](/en/docs/solid/presence)',
    'solid-gesture': '[Gestures](/en/docs/solid/gesture)',
    react: '[React hooks](/en/docs/react/use-ani) and `packages/react/src/API.md`',
    'react-layout': '[Layout](/en/docs/guides/layout)',
    'react-gesture':
        '`packages/react/README.md` and `packages/gesture/README.md`',
    vue: '[Vue composables](/en/docs/vue/use-ani) and `packages/vue/src/API.md`',
    svelte: '[Svelte primitives](/en/docs/svelte/use-ani) and `packages/svelte/src/API.md`',
    solid: '[Solid hooks](/en/docs/solid/use-ani) and `packages/solid/src/API.md`',
    gesture: '`packages/gesture/README.md`',
    'gesture-testing': '`packages/gesture/README.md`',
}

export interface ReferenceName {
    readonly name: string
    readonly keyword: string
    /** The snapshot lines of the declaration (the line and the members under it). */
    readonly lines: readonly string[]
}

const DECLARATION =
    /^(?:export )?(?:declare )?(type )?(abstract class|class|function|const|interface|type|enum|namespace) ([\w$]+)/

/** The exported names of one snapshot, in snapshot order, `reached` declarations left out. */
export function namesOf(snapshot: string): ReferenceName[] {
    const names: ReferenceName[] = []
    let current: { name: string; keyword: string; lines: string[] } | null =
        null
    for (const line of snapshot.split('\n')) {
        if (line === '') continue
        if (line.startsWith(' ')) {
            current?.lines.push(line)
            continue
        }
        current = null
        if (line.startsWith('reached ')) continue
        const match = DECLARATION.exec(line)
        if (!match) continue
        const name = (match[3] as string).replace(/\$\d+$/, '')
        let entry = names.find((n) => n.name === name)
        if (!entry) {
            entry = { name, keyword: match[2] as string, lines: [] }
            names.push(entry)
        }
        entry.lines.push(line)
        current = entry as { name: string; keyword: string; lines: string[] }
    }
    return names
}

export const pagePath = (target: SurfaceEntry): string =>
    `${OUT}/${target.snapshot.replace(/^surface\//, '').replace(/\.txt$/, '')}.mdx`

const specifierOf = (target: SurfaceEntry): string =>
    `@freestylejs/ani-${target.dir}${target.subpath}`

const stemOf = (target: SurfaceEntry): string =>
    target.snapshot.replace(/^surface\//, '').replace(/\.txt$/, '')

/** The generated page of one entry. */
export function pageOf(target: SurfaceEntry, snapshot: string): string {
    const specifier = specifierOf(target)
    const names = namesOf(snapshot)
    const out: string[] = [
        '---',
        `title: '${specifier}'`,
        `description: Every name ${specifier} exports, with its exact declaration.`,
        '---',
        '',
        `{/* Generated by scripts/reference.ts from ${target.snapshot}: edit neither. */}`,
        '',
        `Every name \`${specifier}\` exports (${names.length}), with its kind, how to import it and its exact declaration from the packed \`.d.ts\`. Prose and examples: ${PROSE[stemOf(target)] ?? 'the package README'}.`,
        '',
    ]
    for (const entry of names) {
        const valueKind =
            /^(abstract class|class|function|const|namespace)$/.test(
                entry.keyword
            )
        const typeOnly =
            entry.lines[0]?.startsWith('type ') && entry.keyword !== 'type'
        const how = valueKind && !typeOnly ? 'import' : 'import type'
        out.push(
            `## \`${entry.name}\``,
            '',
            `*${entry.keyword}* · \`${how} { ${entry.name} } from '${specifier}'\``,
            '',
            '```text',
            ...entry.lines,
            '```',
            ''
        )
    }
    return `${out.join('\n').trimEnd()}\n`
}

/** One line per page that is missing or differs from what its snapshot generates. */
export function checkReference(
    entries: readonly SurfaceEntry[] = ENTRIES,
    root: string = ROOT
): string[] {
    const failures: string[] = []
    for (const target of entries) {
        const snapshot = readFileSync(join(root, target.snapshot), 'utf8')
        const path = join(root, pagePath(target))
        if (!existsSync(path)) {
            failures.push(
                `${pagePath(target)}: missing (run node scripts/reference.ts --write)`
            )
        } else if (readFileSync(path, 'utf8') !== pageOf(target, snapshot)) {
            failures.push(
                `${pagePath(target)}: is not what ${target.snapshot} generates (run node scripts/reference.ts --write)`
            )
        }
    }
    return failures
}

export function writeReference(
    entries: readonly SurfaceEntry[] = ENTRIES,
    root: string = ROOT
): void {
    mkdirSync(join(root, OUT), { recursive: true })
    for (const target of entries) {
        const snapshot = readFileSync(join(root, target.snapshot), 'utf8')
        writeFileSync(join(root, pagePath(target)), pageOf(target, snapshot))
    }
    const pages = entries.map(stemOf)
    writeFileSync(
        join(root, OUT, 'meta.json'),
        `${JSON.stringify({ title: 'Reference', pages }, null, 4)}\n`
    )
    process.stdout.write(`reference: wrote ${pages.length} pages\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    if (process.argv.includes('--write')) {
        writeReference()
    } else {
        const failures = checkReference()
        if (failures.length > 0) {
            process.stderr.write(`${failures.join('\n')}\n`)
            process.exit(1)
        }
        process.stdout.write(
            `reference: ${ENTRIES.length} pages match their snapshots\n`
        )
    }
}
