// The public-surface snapshots (P8 phase A, strategy §3.5, core ARCHITECTURE C-10.1).
//
//   pnpm build && node scripts/surface.ts          check every committed snapshot
//   pnpm build && node scripts/surface.ts --write  rewrite them (a deliberate act:
//                                                  a changeset must say why, see surface_gate.ts)
//
// One snapshot per public entry of every published package, built from the
// packed declarations (`dist/<stem>.d.ts`, the file a consumer's compiler reads):
// every name the entry exports, its kind, each class's public members, each
// function's signature, each constant's type and each exported type's
// declaration. A name or a signature that appears, disappears or changes shows
// as a line of the snapshot, so nothing a consumer can import changes unnoticed.
//
// Declarations of other workspace packages (a re-export) are read from their
// `dist/*.d.ts` too, and the bundler's collision suffix (`Name$1`) is dropped,
// so the text does not move when an unrelated name is added.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export interface SurfaceEntry {
    /** The package directory under `packages/`. */
    readonly dir: string
    /** The public subpath: `''` for the package root, else `/values`. */
    readonly subpath: string
    /** The built declaration file stem: `dist/<stem>.d.ts`. */
    readonly stem: string
    /** The committed snapshot, relative to the repository root. */
    readonly snapshot: string
    /** A declaration file to walk instead of `dist/<stem>.d.ts` (tests). */
    readonly source?: string
}

const entry = (
    dir: string,
    subpath: string,
    stem: string,
    snapshot: string
): SurfaceEntry => ({ dir, subpath, stem, snapshot: `surface/${snapshot}.txt` })

/** Every public entry of every published package (codemod has no importable surface). */
export const ENTRIES: readonly SurfaceEntry[] = [
    entry('core', '', 'index', 'core'),
    entry('core', '/values', 'values', 'core-values'),
    entry('core', '/testing', 'testing', 'core-testing'),
    entry('core', '/adapter', 'adapter', 'core-adapter'),
    entry('core', '/next', 'next', 'core-next'),
    entry('core', '/ani', 'ani', 'core-ani'),
    entry('layout', '', 'index', 'layout'),
    entry('layout', '/adapter', 'adapter', 'layout-adapter'),
    entry('layout', '/next', 'next', 'layout-next'),
    entry('react', '', 'index', 'react'),
    entry('react', '/layout', 'layout', 'react-layout'),
    entry('react', '/gesture', 'gesture', 'react-gesture'),
    entry('react', '/next', 'next', 'react-next'),
    entry('react', '/next/layout', 'next-layout', 'react-next-layout'),
    entry('vue', '', 'index', 'vue'),
    entry('vue', '/next', 'next', 'vue-next'),
    entry('svelte', '', 'index', 'svelte'),
    entry('svelte', '/next', 'next', 'svelte-next'),
    entry('solid', '', 'index', 'solid'),
    entry('solid', '/layout', 'layout', 'solid-layout'),
    entry('solid', '/gesture', 'gesture', 'solid-gesture'),
    entry('gesture', '', 'index', 'gesture'),
    entry('gesture', '/testing', 'testing', 'gesture-testing'),
]

/** The built declaration file of an entry. */
export const declarationFile = (target: SurfaceEntry): string =>
    target.source ??
    join(ROOT, 'packages', target.dir, 'dist', `${target.stem}.d.ts`)

/** Workspace specifiers resolved to their built declarations. */
function paths(): Record<string, string[]> {
    const out: Record<string, string[]> = {}
    for (const known of ENTRIES) {
        out[`@freestylejs/ani-${known.dir}${known.subpath}`] = [
            join(ROOT, 'packages', known.dir, 'dist', `${known.stem}.d.ts`),
        ]
    }
    return out
}

function flat(text: string): string {
    return text
        .replace(/\/\*\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\s+/g, ' ')
        .trim()
}

/** A class declaration's header: modifiers kept, `export` and `declare` dropped, the body cut. */
function classHeader(declaration: ts.ClassDeclaration): string {
    const text = declaration
        .getSourceFile()
        .text.slice(declaration.getStart(), declaration.members.pos - 1)
    return flat(text.replace(/^\s*(export\s+)?(declare\s+)?/, ''))
}

/**
 * The members of a class a consumer can touch: public ones, and the protected
 * ones a subclass overrides (the subclass contract of `FrameEngine`). Private
 * members are the implementation and stay out.
 */
function memberLines(declaration: ts.ClassDeclaration): string[] {
    const lines: string[] = []
    for (const member of declaration.members) {
        const modifiers = ts.getCombinedModifierFlags(member)
        if (modifiers & ts.ModifierFlags.Private) continue
        if (member.name && ts.isPrivateIdentifier(member.name)) continue
        const body = (member as ts.FunctionLikeDeclaration).body
        const raw = member.getText()
        const head = body
            ? raw.slice(0, body.getStart() - member.getStart())
            : raw
        lines.push(`  ${head.replace(/\s+/g, ' ').trim()}`)
    }
    return lines
}

/**
 * A declaration's text under the name the entry exports it by. A consumer imports the
 * exported name, so that name leads the line; when it is not the declaration's own name
 * (`export { type Pan as Pan2 }`, a bundler's `Pan$1`) the target keeps its identity in a
 * trailing note. Renaming a public type is therefore the removal of the old line and the
 * addition of a new one, whatever the runtime exports do.
 */
function asExported(
    text: string,
    declaration: ts.Declaration,
    exportedName: string
): string {
    const own = (declaration as ts.NamedDeclaration).name?.getText()
    if (!own || own === exportedName) return text
    const escaped = own.replace(/[$]/g, '\\$&')
    const renamed = text.replace(
        new RegExp(
            `\\b(type|interface|enum|namespace|class)(\\s+)${escaped}(?![\\w$])`
        ),
        (_match, keyword: string, space: string) =>
            `${keyword}${space}${exportedName}`
    )
    return `${renamed} /* declared as ${own} */`
}

/** The snapshot text of one entry. */
export function surfaceOf(target: SurfaceEntry): string {
    const file = declarationFile(target)
    if (!existsSync(file)) {
        throw new Error(
            `surface: ${file} is not built: run pnpm build (the snapshots are read from the packed declarations)`
        )
    }
    const program = ts.createProgram([file], {
        strict: true,
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        skipLibCheck: true,
        types: [],
        noEmit: true,
        jsx: ts.JsxEmit.ReactJSX,
        baseUrl: ROOT,
        paths: paths(),
    })
    const checker = program.getTypeChecker()
    const source = program.getSourceFile(file)
    if (!source) throw new Error(`surface: ${file} is not a source`)
    const module = checker.getSymbolAtLocation(source)
    if (!module) throw new Error(`surface: ${file} exports nothing`)
    // the declarations of this package's own bundle (its entry and chunk files)
    const bundle = `${dirname(file)}/`
    const own = (declaration: ts.Declaration): boolean => {
        const where = declaration.getSourceFile()
        return where.isDeclarationFile && where.fileName.startsWith(bundle)
    }
    const resolve = (symbol: ts.Symbol): ts.Symbol =>
        symbol.flags & ts.SymbolFlags.Alias
            ? checker.getAliasedSymbol(symbol)
            : symbol
    const lines: string[] = []
    const exports = checker
        .getExportsOfModule(module)
        .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    const listed = new Set<ts.Symbol>(exports.map(resolve))
    // consumer-visible declarations the exports reach but do not name
    const reached = new Map<ts.Symbol, string>()
    const visit = (node: ts.Node): void => {
        const names: ts.Node[] = []
        if (ts.isTypeReferenceNode(node)) names.push(node.typeName)
        else if (ts.isExpressionWithTypeArguments(node))
            names.push(node.expression)
        else if (ts.isTypeQueryNode(node)) names.push(node.exprName)
        for (const name of names) {
            const at = ts.isQualifiedName(name) ? name.right : name
            const found = checker.getSymbolAtLocation(at)
            if (!found) continue
            const symbol = resolve(found)
            if (symbol.flags & ts.SymbolFlags.TypeParameter) continue
            if (listed.has(symbol) || reached.has(symbol)) continue
            const declarations = (symbol.declarations ?? []).filter(own)
            if (declarations.length === 0) continue
            // the name the declarations that reach it use (a bundler import alias)
            reached.set(symbol, at.getText())
            for (const declaration of declarations) visit(declaration)
        }
        ts.forEachChild(node, visit)
    }
    for (const exported of exports) {
        const symbol = resolve(exported)
        // `export type { Pan }` of a class: the name is there for types only
        const typeOnly = (exported.declarations ?? []).some(
            (d) =>
                ts.isExportSpecifier(d) &&
                (d.isTypeOnly || d.parent.parent.isTypeOnly)
        )
        const kind = typeOnly ? 'type ' : ''
        const declaration = symbol.declarations?.[0]
        if (!declaration) {
            lines.push(`unresolved ${exported.name}`)
            continue
        }
        for (const d of symbol.declarations ?? []) visit(d)
        if (ts.isClassDeclaration(declaration)) {
            lines.push(
                `${kind}${asExported(classHeader(declaration), declaration, exported.name)}`
            )
            lines.push(...memberLines(declaration))
            continue
        }
        if (ts.isFunctionDeclaration(declaration)) {
            const overloads = (symbol.declarations ?? []).filter(
                (d): d is ts.FunctionDeclaration => ts.isFunctionDeclaration(d)
            )
            for (const overload of overloads) {
                const signature = checker.getSignatureFromDeclaration(overload)
                if (!signature) continue
                lines.push(
                    `${kind}function ${exported.name}${checker.signatureToString(signature, undefined, ts.TypeFormatFlags.NoTruncation)}`
                )
            }
            continue
        }
        if (ts.isVariableDeclaration(declaration)) {
            lines.push(
                `${kind}const ${exported.name}: ${checker.typeToString(
                    checker.getTypeAtLocation(declaration),
                    undefined,
                    ts.TypeFormatFlags.NoTruncation
                )}`
            )
            continue
        }
        for (const d of symbol.declarations ?? [])
            lines.push(asExported(flat(d.getText()), d, exported.name))
    }
    // the reached declarations, after the exports, by name
    const byName = [...reached.entries()].sort(([x], [y]) =>
        x.name.localeCompare(y.name, 'en')
    )
    for (const [symbol, usedAs] of byName) {
        const note = usedAs === symbol.name ? '' : ` /* as ${usedAs} */`
        for (const d of symbol.declarations ?? []) {
            if (!own(d)) continue
            if (ts.isClassDeclaration(d)) {
                lines.push(`reached ${classHeader(d)}${note}`)
                lines.push(...memberLines(d))
            } else if (ts.isVariableDeclaration(d)) {
                lines.push(`reached const ${flat(d.getText())}${note}`)
            } else {
                const text = flat(d.getText()).replace(
                    /^(export\s+)?(declare\s+)?/,
                    ''
                )
                lines.push(`reached ${text}${note}`)
            }
        }
    }
    return `${lines.join('\n')}\n`
}

/** The names of type aliases that name themselves (an identity the snapshot lost). */
export function selfAliases(snapshot: string): string[] {
    const found: string[] = []
    for (const line of snapshot.split('\n')) {
        const match =
            /^(?:reached )?type ([\w$]+)(?:<[^=]*>)? = ([\w$]+)(?:<|;|$)/.exec(
                line
            )
        if (match && match[1] === match[2]) found.push(match[1] as string)
    }
    return found
}

/** The value names a snapshot lists (what `Object.keys(await import(entry))` must equal). */
export function valueNames(snapshot: string): string[] {
    const names: string[] = []
    for (const line of snapshot.split('\n')) {
        const match =
            /^(?:abstract )?(?:class|function|const|declare namespace) ([A-Za-z0-9_$]+)/.exec(
                line
            )
        if (match?.[1] && !names.includes(match[1])) names.push(match[1])
    }
    return names.sort()
}

/** One line per entry whose committed snapshot differs from its built declarations. */
export function checkSurface(
    entries: readonly SurfaceEntry[] = ENTRIES
): string[] {
    const failures: string[] = []
    for (const target of entries) {
        const path = join(ROOT, target.snapshot)
        const actual = surfaceOf(target)
        if (!existsSync(path)) {
            failures.push(
                `${target.snapshot}: missing (run pnpm build && node scripts/surface.ts --write)`
            )
            continue
        }
        const committed = readFileSync(path, 'utf8')
        if (committed !== actual) {
            const a = new Set(committed.split('\n'))
            const b = new Set(actual.split('\n'))
            const removed = [...a].filter((line) => !b.has(line)).length
            const added = [...b].filter((line) => !a.has(line)).length
            failures.push(
                `${target.snapshot}: the public surface of ${target.dir}${target.subpath} changed (${removed} line(s) removed or changed, ${added} added): update it with pnpm build && node scripts/surface.ts --write and add a changeset`
            )
        }
    }
    return failures
}

export function writeSurface(entries: readonly SurfaceEntry[] = ENTRIES): void {
    for (const target of entries) {
        const path = join(ROOT, target.snapshot)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, surfaceOf(target))
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    if (process.argv.includes('--write')) {
        writeSurface()
        process.stdout.write(`surface: wrote ${ENTRIES.length} snapshots\n`)
    } else {
        const failures = checkSurface()
        for (const line of failures) process.stderr.write(`${line}\n`)
        if (failures.length > 0) process.exit(1)
        process.stdout.write(
            `surface: ${ENTRIES.length} entries match their snapshots\n`
        )
    }
}
