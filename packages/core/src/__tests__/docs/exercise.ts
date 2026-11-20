// Helpers of the generic runtime suites (P8 phase E, E-01): they run a published usage example as the reader
// would: mount the component or run the script, press every control, move the pointer, let frames pass, and
// release the owner, failing on anything the page's own code throws. They import no Ani package: the suites
// hand in the modules, so the helpers type-check in every package that uses them.
import ts from 'typescript'
import type { ExtractedFence } from './extractor'
import type { FrameLoop, Modules } from './fence_runner'

// ------------------------------------------------------------------ what a page's own code throws

export interface ErrorLog {
    readonly errors: unknown[]
    stop(): void
}

/** Collects what is thrown outside the test's own call stack: an event handler, a frame callback, a promise. */
export function captureErrors(window: Window & typeof globalThis): ErrorLog {
    const errors: unknown[] = []
    const onError = (event: ErrorEvent): void => {
        errors.push(event.error ?? event.message)
        event.preventDefault()
    }
    const onRejection = (event: PromiseRejectionEvent): void => {
        errors.push(event.reason)
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return {
        errors,
        stop() {
            window.removeEventListener('error', onError)
            window.removeEventListener('unhandledrejection', onRejection)
        },
    }
}

// ------------------------------------------------------------------ pressing every control

/** Every event a reader's pointer and keyboard can raise on an element, in an order a reader would. */
const EVENTS: readonly [string, () => Event][] = [
    [
        'mouseover',
        () =>
            new MouseEvent('mouseover', {
                bubbles: true,
                clientX: 40,
                clientY: 30,
            }),
    ],
    [
        'mouseenter',
        () => new MouseEvent('mouseenter', { clientX: 40, clientY: 30 }),
    ],
    [
        'pointerdown',
        () =>
            new MouseEvent('pointerdown', {
                bubbles: true,
                clientX: 40,
                clientY: 30,
            }),
    ],
    [
        'pointermove',
        () =>
            new MouseEvent('pointermove', {
                bubbles: true,
                clientX: 60,
                clientY: 40,
            }),
    ],
    [
        'pointerup',
        () =>
            new MouseEvent('pointerup', {
                bubbles: true,
                clientX: 60,
                clientY: 40,
            }),
    ],
    [
        'click',
        () =>
            new MouseEvent('click', {
                bubbles: true,
                clientX: 60,
                clientY: 40,
            }),
    ],
    ['mouseout', () => new MouseEvent('mouseout', { bubbles: true })],
    ['mouseleave', () => new MouseEvent('mouseleave')],
]

/**
 * Raises each event on every element under `root` (and on the window for `pointermove`, which a page may
 * listen to there), letting `settle` run between events so a handler's effect is visible to the next.
 */
export async function exerciseElements(
    root: Element,
    window: Window & typeof globalThis,
    settle: () => Promise<void>
): Promise<void> {
    for (const [name, make] of EVENTS) {
        const targets = [root, ...root.querySelectorAll('*')]
        for (const target of targets) {
            if (target.hasAttribute('hidden')) continue
            target.dispatchEvent(make())
            await settle()
        }
        if (name === 'pointermove') window.dispatchEvent(make())
    }
}

// ------------------------------------------------------------------ the application a fragment assumes

/** What the prose around a README or API fragment defines (application code, never an Ani name). */
export function installAmbient(window: Window & typeof globalThis): void {
    const g = window as unknown as Record<string, unknown>
    const div = () => window.document.createElement('div')
    for (const name of [
        'element',
        'scroller',
        'container',
        'box',
        'hero',
        'list',
        'swatch',
        'card',
    ])
        g[name] = g[name] ?? div()
    g.items = [div(), div(), div()]
    g.thumb = { x: 0, y: 0 }
    g.baseScale = 1
    g.baseAngle = 0
    g.source = 'export const x = 1'
    for (const name of [
        'place',
        'settle',
        'coastTo',
        'zoomAbout',
        'turnTo',
        'openMenu',
    ])
        g[name] = () => undefined
}

/**
 * Creates the elements a fragment selects by a literal (`querySelector('#card')`, `getElementById('x')`,
 * `querySelectorAll('.card')`), in `document.body`, once each.
 */
export function installFixtures(
    code: string,
    document: Document
): HTMLElement[] {
    const made: HTMLElement[] = []
    const make = (selector: string): void => {
        if (document.querySelector(selector)) return
        const element = document.createElement('div')
        const id = /^#([\w-]+)$/.exec(selector)
        const cls = /^\.([\w-]+)$/.exec(selector)
        if (id) element.id = id[1] as string
        else if (cls) element.className = cls[1] as string
        else if (/^[a-z]+$/.test(selector)) return
        else return
        document.body.append(element)
        made.push(element)
    }
    for (const m of code.matchAll(
        /querySelector(?:All)?(?:<[^>]*>)?\(\s*['"]([^'"]+)['"]/g
    ))
        make(m[1] as string)
    for (const m of code.matchAll(/getElementById\(\s*['"]([^'"]+)['"]/g))
        make(`#${m[1]}`)
    return made
}

// ------------------------------------------------------------------ components of a published fence

/** The PascalCase components a fence declares at its top level, and the ones no other component renders. */
export function componentsOf(code: string): { all: string[]; roots: string[] } {
    const sf = ts.createSourceFile(
        'f.tsx',
        code,
        ts.ScriptTarget.ESNext,
        true,
        ts.ScriptKind.TSX
    )
    const all: string[] = []
    for (const node of sf.statements) {
        if (
            ts.isFunctionDeclaration(node) &&
            node.name &&
            /^[A-Z]/.test(node.name.text)
        )
            all.push(node.name.text)
        else if (ts.isVariableStatement(node))
            for (const d of node.declarationList.declarations)
                if (
                    ts.isIdentifier(d.name) &&
                    /^[A-Z]/.test(d.name.text) &&
                    d.initializer &&
                    (ts.isArrowFunction(d.initializer) ||
                        ts.isFunctionExpression(d.initializer))
                )
                    all.push(d.name.text)
    }
    const roots = all.filter(
        (name) =>
            !all.some(
                (other) =>
                    other !== name && new RegExp(`<${name}[\\s/>]`).test(code)
            )
    )
    return { all, roots }
}

/** Sample props for a component from the type of its first parameter (`{ items: string[] }` -> `{ items: ['a','b','c'] }`). */
export function samplePropsOf(
    code: string,
    name: string
): Record<string, unknown> {
    const sf = ts.createSourceFile(
        'f.tsx',
        code,
        ts.ScriptTarget.ESNext,
        true,
        ts.ScriptKind.TSX
    )
    let fn: ts.SignatureDeclarationBase | undefined
    for (const node of sf.statements) {
        if (ts.isFunctionDeclaration(node) && node.name?.text === name)
            fn = node
        else if (ts.isVariableStatement(node))
            for (const d of node.declarationList.declarations)
                if (
                    ts.isIdentifier(d.name) &&
                    d.name.text === name &&
                    d.initializer &&
                    (ts.isArrowFunction(d.initializer) ||
                        ts.isFunctionExpression(d.initializer))
                )
                    fn = d.initializer
    }
    const param = fn?.parameters[0]
    if (!param) return {}
    const props: Record<string, unknown> = {}
    const sample = (node: ts.TypeNode): unknown => {
        if (ts.isTypeLiteralNode(node)) {
            const object: Record<string, unknown> = {}
            for (const member of node.members)
                if (
                    ts.isPropertySignature(member) &&
                    member.name &&
                    member.type
                )
                    object[member.name.getText(sf)] = sample(member.type)
            return object
        }
        if (ts.isArrayTypeNode(node))
            return node.elementType.kind === ts.SyntaxKind.StringKeyword
                ? ['a', 'b', 'c']
                : []
        if (ts.isFunctionTypeNode(node)) return () => undefined
        if (node.kind === ts.SyntaxKind.StringKeyword) return 'a'
        if (node.kind === ts.SyntaxKind.NumberKeyword) return 1
        if (node.kind === ts.SyntaxKind.BooleanKeyword) return true
        return undefined
    }
    if (param.type && ts.isTypeLiteralNode(param.type)) {
        for (const member of param.type.members)
            if (ts.isPropertySignature(member) && member.name && member.type)
                props[member.name.getText(sf)] = sample(member.type)
    } else if (ts.isObjectBindingPattern(param.name)) {
        for (const element of param.name.elements)
            if (element.name.getText(sf) === 'items')
                props.items = ['a', 'b', 'c']
    }
    return props
}

/** A fence's module, with the components it declares exposed (`exports.__components`) for the suite to mount. */
export function exposeComponents(code: string): string {
    const { all } = componentsOf(code)
    return `exports.__components = { ${all.join(', ')} }`
}

// ------------------------------------------------------------------ Solid's JSX, without the Solid compiler

/**
 * Compiles the JSX of a Solid example to Solid's own hyperscript (`solid-js/h`). The repository has no
 * `babel-preset-solid`, so this does the one thing it does for the shapes an example uses: every
 * dynamic expression of an attribute or a child becomes a function, which `solid-js/h` makes reactive
 * (`style={style()}` -> `style: () => style()`); `ref`, event handlers and functions are left as they are.
 */
export function compileSolidJsx(code: string): string {
    const wrap: ts.TransformerFactory<ts.SourceFile> = (context) => (root) => {
        const f = context.factory
        const isStatic = (e: ts.Expression): boolean =>
            ts.isArrowFunction(e) ||
            ts.isFunctionExpression(e) ||
            ts.isStringLiteralLike(e) ||
            ts.isNumericLiteral(e) ||
            e.kind === ts.SyntaxKind.TrueKeyword ||
            e.kind === ts.SyntaxKind.FalseKeyword ||
            e.kind === ts.SyntaxKind.NullKeyword
        const visit = (node: ts.Node): ts.Node => {
            if (
                ts.isJsxExpression(node) &&
                node.expression &&
                !node.dotDotDotToken
            ) {
                const parent = node.parent
                const attribute = ts.isJsxAttribute(parent)
                    ? parent.name.getText()
                    : undefined
                const keep =
                    isStatic(node.expression) ||
                    attribute === 'ref' ||
                    (attribute !== undefined && /^on[A-Z]/.test(attribute))
                const inner = ts.visitEachChild(node, visit, context)
                if (keep) return inner
                return f.updateJsxExpression(
                    node,
                    f.createArrowFunction(
                        undefined,
                        undefined,
                        [],
                        undefined,
                        f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
                        f.createParenthesizedExpression(node.expression)
                    )
                )
            }
            return ts.visitEachChild(node, visit, context)
        }
        return ts.visitNode(root, visit) as ts.SourceFile
    }
    const body = ts.transpileModule(code, {
        fileName: 'solid.tsx',
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.React,
            jsxFactory: 'h',
            jsxFragmentFactory: 'h.Fragment',
        },
        transformers: { before: [wrap] },
    }).outputText
    return `const h = require('solid-js/h').default;\n${body}`
}

// ------------------------------------------------------------------ plain scripts

/**
 * Runs a plain script fence (top-level `await` allowed) against the modules, and lets frames pass until it
 * ends: a script that awaits a release or a flush waits for the frames of the fake loop.
 */
export async function runScript(
    fence: ExtractedFence,
    modules: Modules,
    loop: FrameLoop,
    microtasks: () => Promise<void>
): Promise<void> {
    const tests = createTestRunner()
    modules = {
        ...modules,
        vitest: { ...(modules.vitest as object), ...tests.api },
    }
    const output = ts.transpileModule(fence.rawCode, {
        fileName: 'script.ts',
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText
    const require = (specifier: string): unknown => {
        if (!(specifier in modules))
            throw new Error(
                `${fence.filePath}:${fence.codeLine}: the fence imports "${specifier}", which is not a public entry the suite provides`
            )
        return modules[specifier]
    }
    const AsyncFunction = Object.getPrototypeOf(async () => undefined)
        .constructor as new (
        ...args: string[]
    ) => (...args: unknown[]) => Promise<void>
    let finished = false
    let failure: unknown
    new AsyncFunction('exports', 'require', 'module', output)({}, require, {
        exports: {},
    }).then(
        () => {
            finished = true
        },
        (error: unknown) => {
            finished = true
            failure = error
        }
    )
    for (let i = 0; i < 600 && !finished; i++) {
        await microtasks()
        loop.frame(16)
    }
    await microtasks()
    if (failure !== undefined) throw failure
    // a reader's own test file (the testing guide): its tests run now, with its hooks, in order
    await tests.run(async () => {
        await microtasks()
        loop.frame(16)
    })
    if (!finished)
        throw new Error(
            `${fence.filePath}:${fence.codeLine}: the script did not finish in 600 frames`
        )
}

/**
 * A fence that is the body of a component without the component (hook calls and a `return` of JSX at its top level,
 * as an API reference shows them) becomes one: its imports stay, every other statement is the body of `__Fence`.
 */
export function asComponent(code: string): string {
    const sf = ts.createSourceFile(
        'f.tsx',
        code,
        ts.ScriptTarget.ESNext,
        true,
        ts.ScriptKind.TSX
    )
    const imports: string[] = []
    const body: string[] = []
    for (const node of sf.statements)
        (ts.isImportDeclaration(node) ? imports : body).push(
            node.getFullText(sf)
        )
    // the declarations of the example stay visible to the JSX it returns
    const hasReturn = body.some((s) => /^\s*return\b/m.test(s))
    return `${imports.join('')}\nexport function __Fence() {\n${body.join('')}\n${hasReturn ? '' : 'return null\n'}}\n`
}

/**
 * `vitest` for a fence that is a test file of the reader's: `it`, `describe` and the hooks register, `run`
 * executes the registered tests in order with their hooks; `expect` and `vi` are the real ones.
 */
export function createTestRunner(): {
    api: Record<string, unknown>
    run(settle: () => Promise<void>): Promise<void>
} {
    const tests: { name: string; fn: () => unknown }[] = []
    const before: (() => unknown)[] = []
    const after: (() => unknown)[] = []
    const register = (name: string, fn: () => unknown): void => {
        tests.push({ name, fn })
    }
    const api = {
        describe: (_name: string, fn: () => void) => fn(),
        it: register,
        test: register,
        beforeEach: (fn: () => unknown) => before.push(fn),
        afterEach: (fn: () => unknown) => after.push(fn),
    }
    return {
        api,
        async run(settle) {
            for (const { name, fn } of tests) {
                for (const hook of before) await hook()
                try {
                    await fn()
                } catch (error) {
                    throw new Error(
                        `the reader's test "${name}" fails: ${String(error)}`
                    )
                }
                await settle()
                for (const hook of after) await hook()
            }
        },
    }
}
