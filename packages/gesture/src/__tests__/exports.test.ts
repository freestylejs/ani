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

const INDEX = join(dirname(fileURLToPath(import.meta.url)), '../index.ts')

function surface(): string {
    const program = ts.createProgram([INDEX], {
        strict: true,
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        skipLibCheck: true,
        noEmit: true,
    })
    const checker = program.getTypeChecker()
    const source = program.getSourceFile(INDEX)!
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
            'VELOCITY_FALLBACK_MS',
            'VELOCITY_MAX_SAMPLES',
            'VELOCITY_MIN_SPAN_MS',
            'VELOCITY_WINDOW_MS',
            'createVelocityEstimator',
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
})
