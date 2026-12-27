import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Options } from 'tsup'
import ts from 'typescript'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
/** What the adapters of the frameworks share: a part of each of them. */
const SHARED = 'binding'
/** Of these, none meets another: no name of one is said to one. */
const ADAPTERS = new Set(['react', 'solid', 'svelte', 'vue'])
/** Where the types of a framework are: its names stay too. */
const FRAMEWORK: Record<string, readonly string[]> = {
    react: ['@types/react', '@types/react-dom'],
    solid: ['solid-js/types', '@solidjs/signals/dist/types'],
}
/** Every package that may say a name of another. */
const PACKAGES = readdirSync(join(ROOT, 'packages')).filter(
    (dir) =>
        dir !== 'web' &&
        dir !== 'codemod' &&
        existsSync(join(ROOT, 'packages', dir, 'src'))
)

const SURFACE = join(ROOT, 'surface')
/** The classes applications know. */
const PUBLIC = new Set(
    readdirSync(SURFACE).flatMap((name) =>
        [
            ...readFileSync(join(SURFACE, name), 'utf8').matchAll(
                /\bclass (\w+)/g
            ),
        ].map((match) => match[1]!)
    )
)

/** The names a text says: of the members it declares, of those it reads or writes, and in its strings. */
interface Said {
    readonly declared: Set<string>
    /** Those of a class an application may extend: a member it adds must meet no other. */
    readonly inherited: Set<string>
    readonly used: Set<string>
    readonly quoted: Set<string>
}

function read(text: string, file: string, said: Said): void {
    const walk = (node: ts.Node): void => {
        if (
            ts.isPropertyDeclaration(node) ||
            ts.isPropertySignature(node) ||
            ts.isMethodDeclaration(node) ||
            ts.isMethodSignature(node) ||
            ts.isAccessor(node) ||
            ts.isParameterPropertyDeclaration(node, node.parent)
        ) {
            if (ts.isIdentifier(node.name)) {
                said.declared.add(node.name.text)
                if (
                    ts.isClassLike(node.parent) &&
                    PUBLIC.has(node.parent.name?.text ?? '')
                )
                    said.inherited.add(node.name.text)
            }
        } else if (ts.isPropertyAccessExpression(node))
            said.used.add(node.name.text)
        else if (ts.isStringLiteralLike(node) || ts.isJsxAttribute(node))
            for (const word of node.getText().match(/[\w$]+/g) ?? [])
                said.quoted.add(word)
        else if (
            ts.isBindingElement(node) ||
            ts.isPropertyAssignment(node) ||
            ts.isShorthandPropertyAssignment(node)
        ) {
            const name =
                (ts.isBindingElement(node) && node.propertyName) || node.name
            if (ts.isIdentifier(name)) said.used.add(name.text)
        }
        ts.forEachChild(node, walk)
    }
    walk(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true))
}

const nothing = (): Said => ({
    declared: new Set(),
    inherited: new Set(),
    used: new Set(),
    quoted: new Set(),
})

/** What the sources of a package say, without its tests. */
function sourcesOf(dir: string, said = nothing()): Said {
    const files = readdirSync(join(ROOT, 'packages', dir, 'src'), {
        recursive: true,
        withFileTypes: true,
    })
    for (const { name, parentPath } of files)
        if (
            /\.tsx?$/.test(name) &&
            !/\.test\.tsx?$/.test(name) &&
            !parentPath.includes('__tests__')
        )
            read(readFileSync(join(parentPath, name), 'utf8'), name, said)
    return said
}

const wordsIn = (dir: string, pattern: RegExp): string[] =>
    readdirSync(dir, { encoding: 'utf8', recursive: true })
        .filter((name) => pattern.test(name))
        .flatMap(
            (name) =>
                readFileSync(join(dir, name), 'utf8').match(/[\w$]+/g) ?? []
        )

/**
 * Writes the names of members only this package says in a letter or two. A
 * bundler leaves the names of members alone, since it cannot know who else
 * says them. Here a name must be declared by the package, and it stays as it
 * is where anything else says it, whatever it means there: the public surface,
 * the members of a class an application may extend, another package, the
 * platform, or this package as a text.
 */
export function ownNames(dir: string): NonNullable<Options['esbuildOptions']> {
    const adapter = ADAPTERS.has(dir)
    const own = sourcesOf(dir)
    if (adapter) sourcesOf(SHARED, own)
    const others = nothing()
    for (const other of PACKAGES)
        if (
            other !== dir &&
            !(adapter && (other === SHARED || ADAPTERS.has(other)))
        )
            sourcesOf(other, others)
    const platform = nothing()
    const lib = join(ROOT, 'node_modules/typescript/lib')
    for (const name of readdirSync(lib))
        if (/^lib\..*\.d\.ts$/.test(name))
            read(readFileSync(join(lib, name), 'utf8'), name, platform)
    const kept = new Set([
        ...wordsIn(SURFACE, /\.txt$/),
        ...(FRAMEWORK[dir] ?? []).flatMap((types) =>
            wordsIn(join(ROOT, 'node_modules', types), /\.d\.ts$/)
        ),
        ...others.declared,
        ...others.used,
        ...others.quoted,
        ...platform.declared,
        ...own.quoted,
        ...own.inherited,
    ])
    const names = [...own.declared].filter(
        (name) => name.length > 2 && !name.startsWith('__') && !kept.has(name)
    )
    return (options) => {
        options.mangleProps = new RegExp(`^(?:${names.join('|')})$`)
    }
}
