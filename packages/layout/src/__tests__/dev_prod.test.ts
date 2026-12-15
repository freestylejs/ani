// @vitest-environment jsdom

// Acceptance 3 of 1.C (ARCHITECTURE §7.5, decision O2): with `__ANI_DEV__`
// false the scope never constructs its development checks, so it observes no
// subtree for them and reads nothing for them. The same scope run in
// development constructs them once (the control).
import { afterEach, describe, expect, it, vi } from 'vitest'

const observed: MutationObserverInit[] = []
const constructed = vi.fn()

afterEach(() => {
    vi.doUnmock('../dev')
    vi.unstubAllGlobals()
    vi.resetModules()
    vi.restoreAllMocks()
    observed.length = 0
    constructed.mockClear()
})

/** Runs a scope through add, capture, an uncovered change, flush and dispose. */
async function runScope(dev: boolean): Promise<void> {
    vi.resetModules()
    vi.stubGlobal('__ANI_DEV__', dev)
    const Real = globalThis.MutationObserver
    vi.stubGlobal(
        'MutationObserver',
        class extends Real {
            override observe(target: Node, options?: MutationObserverInit) {
                observed.push(options ?? {})
                super.observe(target, options)
            }
        }
    )
    vi.doMock('../dev', async (original) => {
        const actual = await original<typeof import('../dev')>()
        return {
            ...actual,
            createLayoutDevChecks: (
                ...args: Parameters<typeof actual.createLayoutDevChecks>
            ) => {
                constructed()
                return actual.createLayoutDevChecks(...args)
            },
        }
    })
    const { createManualClock } = await import(
        '../../../core/src/testing/index'
    )
    // the flag this package's own checks read (core's adapter no longer
    // exports one: each package folds its development text with its own)
    expect((await import('../env')).DEV).toBe(dev)
    const { createLayoutGroup } = await import('../index')
    const mc = createManualClock()
    const group = createLayoutGroup({ clock: mc.clock })
    const list = document.createElement('ul')
    const items = ['a', 'b'].map(() => document.createElement('li'))
    list.append(...items)
    document.body.append(list)
    try {
        for (const item of items) group.add(item)
        await group.update(() => undefined)
        items[0]!.className = 'wide'
        items[0]!.append('text')
        await Promise.resolve()
        group.capture()
        await group.flush()
    } finally {
        group.dispose()
        list.remove()
    }
}

describe('the development checks in a production build (§7.5, O2)', () => {
    it('__ANI_DEV__ = false: the checks are never constructed and observe nothing', async () => {
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        await runScope(false)
        expect(constructed).not.toHaveBeenCalled()
        expect(observed.filter((options) => options.characterData)).toEqual([])
        expect(warn).not.toHaveBeenCalled()
    })

    it('control: the same scope in development constructs them once and observes the parents', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        await runScope(true)
        expect(constructed).toHaveBeenCalledTimes(1)
        expect(
            observed.filter((options) => options.characterData).length
        ).toBeGreaterThan(0)
    })
})
