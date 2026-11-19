/**
 * The frozen public surface (ARCHITECTURE.md G-11.2): every name the entry
 * exports, its kind, each class's public members and each exported type's
 * declaration, as one committed snapshot. Changing §1.4 means updating this
 * snapshot on purpose, with a changeset.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import * as entry from '../index'

const HERE = dirname(fileURLToPath(import.meta.url))
const INDEX = join(HERE, '../index.ts')
const TESTING = join(HERE, '../testing/index.ts')

function surface(entryFile: string = INDEX): string {
    const program = ts.createProgram([entryFile], {
        strict: true,
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        skipLibCheck: true,
        noEmit: true,
    })
    const checker = program.getTypeChecker()
    const source = program.getSourceFile(entryFile)!
    const module = checker.getSymbolAtLocation(source)!
    const lines: string[] = []
    const exports = checker
        .getExportsOfModule(module)
        .sort((a, b) => a.name.localeCompare(b.name))
    for (const exported of exports) {
        const symbol =
            exported.flags & ts.SymbolFlags.Alias
                ? checker.getAliasedSymbol(exported)
                : exported
        const declaration = symbol.declarations?.[0]
        if (!declaration) continue
        if (ts.isClassDeclaration(declaration)) {
            lines.push(`class ${exported.name}`)
            for (const member of declaration.members) {
                const modifiers = ts.getCombinedModifierFlags(member)
                if (
                    modifiers &
                    (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)
                )
                    continue
                if (member.name && ts.isPrivateIdentifier(member.name)) continue
                const body = (member as ts.FunctionLikeDeclaration).body
                const raw = member.getText()
                const head = body
                    ? raw.slice(0, body.getStart() - member.getStart())
                    : raw
                const text = head.replace(/\s+/g, ' ').trim()
                lines.push(`  ${text}`)
            }
            continue
        }
        if (ts.isFunctionDeclaration(declaration)) {
            const signature = checker.getSignatureFromDeclaration(declaration)!
            lines.push(
                `function ${exported.name}${checker.signatureToString(signature)}`
            )
            continue
        }
        if (ts.isVariableDeclaration(declaration)) {
            lines.push(
                `const ${exported.name}: ${checker.typeToString(checker.getTypeAtLocation(declaration))}`
            )
            continue
        }
        lines.push(
            declaration
                .getText()
                .replace(/\/\*\*[\s\S]*?\*\//g, '')
                .replace(/\/\/[^\n]*/g, '')
                .replace(/\s+/g, ' ')
                .trim()
        )
    }
    return `${lines.join('\n')}\n`
}

describe('public surface (G-11.2)', () => {
    it('runtime exports are exactly the documented values', () => {
        expect(Object.keys(entry).sort()).toEqual([
            'DECELERATION_NORMAL',
            'LongPress',
            'Pan',
            'Pinch',
            'PointerTracker',
            'Recognizer',
            'Rotation',
            'ScrollModel',
            'Tap',
            'decayPosition',
            'decayVelocity',
            'finiteClamp',
            'project',
            'recordSample',
            'rubberBand',
            'sampleVelocity',
            'snapTarget',
        ])
    })

    it('names, kinds, class members and type declarations match the committed snapshot', async () => {
        await expect(surface()).toMatchFileSnapshot('./surface/exports.txt')
    })

    it('the /testing entry (G-1.6) matches its committed snapshot', async () => {
        await expect(surface(TESTING)).toMatchFileSnapshot(
            './surface/testing.txt'
        )
    })

    it('the removed names are not exported (G-1.4, G-11.1)', () => {
        for (const name of [
            'Clock',
            'createVelocityEstimator',
            'VelocityEstimator',
            'VELOCITY_WINDOW_MS',
            'VELOCITY_MIN_SPAN_MS',
            'VELOCITY_FALLBACK_MS',
            'VELOCITY_MAX_SAMPLES',
        ])
            expect(name in entry, name).toBe(false)
    })
})
