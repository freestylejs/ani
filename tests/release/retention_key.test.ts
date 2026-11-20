// FINAL-J-001 (ARCHITECTURE §9.5 Retention, 5.A R6): an idle `layoutKey`
// change must not make a scope own a participant past its departure, its
// last departure, or the group's disposal while the application still holds
// the group. Public operations only, against the built production artifact,
// with forced collection (WeakRef). The unchanged-key runs are the control.
// The browser tier's heap-snapshot row is layout_soak:KEY_RESTORE.
//
//   pnpm build && node --test tests/release/retention_key.test.ts
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

// jsdom ships no types in this repository; only its constructor is used
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
    JSDOM: new (
        html: string,
        options: { pretendToBeVisual: boolean }
    ) => { window: Window }
}

setFlagsFromString('--expose_gc')
const gc = runInNewContext('gc') as () => void

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    pretendToBeVisual: true,
})
const view = dom.window as unknown as Record<string, unknown>
const globals = globalThis as unknown as Record<string, unknown>
for (const key of [
    'window',
    'document',
    'navigator',
    'Node',
    'Element',
    'HTMLElement',
    'Document',
    'DocumentFragment',
    'ShadowRoot',
    'MutationObserver',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'matchMedia',
    'CSS',
]) {
    if (globals[key] === undefined && view[key] !== undefined) {
        const value = view[key]
        globals[key] =
            typeof value === 'function' && /^[a-z]/.test(key)
                ? (value as (...args: unknown[]) => unknown).bind(dom.window)
                : value
    }
}

const RUNS = 10

type Scenario = 'departure' | 'last' | 'dispose'

const tasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function collect(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await tasks()
        gc()
    }
}

test('an idle layoutKey change leaves no departed or disposed participant owned (§9.5, FINAL-J-001)', async () => {
    const layout = (await import(
        new URL('../../packages/layout/dist/index.js', import.meta.url).href
    )) as typeof import('../../packages/layout/src/index')
    const core = (await import(
        new URL('../../packages/core/dist/testing.js', import.meta.url).href
    )) as typeof import('../../packages/core/src/testing/index')
    /** Groups the application keeps referencing for the whole test. */
    const held: unknown[] = []

    /** One run: the departed element's weak reference, the group kept alive. */
    function once(scenario: Scenario, changeKey: boolean): WeakRef<object> {
        const mc = core.createManualClock()
        const group = layout.createLayoutGroup({ clock: mc.clock })
        held.push(group)
        const element = document.createElement('div')
        document.body.append(element)
        const remove = group.add(element, { layoutKey: 0 })
        if (scenario === 'departure') {
            // a sibling keeps the scope populated
            const other = document.createElement('div')
            document.body.append(other)
            group.add(other, { layoutKey: 0 })
            held.push(other)
        }
        // idle: no frame follows the key change
        group.set(element, { layoutKey: changeKey ? 1 : 0 })
        if (scenario === 'dispose') group.dispose()
        else remove()
        element.remove()
        return new WeakRef(element)
    }

    const retained = async (
        scenario: Scenario,
        changeKey: boolean
    ): Promise<number> => {
        const refs: WeakRef<object>[] = []
        for (let i = 0; i < RUNS; i++) refs.push(once(scenario, changeKey))
        await collect()
        return refs.filter((ref) => ref.deref() !== undefined).length
    }

    const result: Record<string, number> = {}
    for (const scenario of ['departure', 'last', 'dispose'] as const) {
        for (const changeKey of [false, true]) {
            result[`${scenario}/${changeKey ? 'key changed' : 'control'}`] =
                await retained(scenario, changeKey)
        }
    }
    assert.ok(held.length > 0)
    assert.deepEqual(result, {
        'departure/control': 0,
        'departure/key changed': 0,
        'last/control': 0,
        'last/key changed': 0,
        'dispose/control': 0,
        'dispose/key changed': 0,
    })
})
