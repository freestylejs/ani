// @vitest-environment jsdom

import { expect, it, vi } from 'vitest'

const construction = vi.hoisted(() => [] as string[])

vi.mock('../../feature', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../feature')>()
    return {
        ...actual,
        snapsReferenceBox(doc: Document) {
            construction.push('probe')
            return actual.snapsReferenceBox(doc)
        },
    }
})

vi.mock('../../runtime', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../runtime')>()
    return {
        ...actual,
        nextLayoutScopeId() {
            construction.push('scope-id')
            return actual.nextLayoutScopeId()
        },
        registerRuntimeScope(
            scope: Parameters<typeof actual.registerRuntimeScope>[0]
        ) {
            construction.push('runtime-register')
            return actual.registerRuntimeScope(scope)
        },
    }
})

vi.mock('../../realize/raf', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../realize/raf')>()
    return {
        ...actual,
        createRaf(
            clock: Parameters<typeof actual.createRaf>[0],
            driver: Parameters<typeof actual.createRaf>[1]
        ) {
            construction.push('raf')
            return actual.createRaf(clock, driver)
        },
    }
})

vi.mock('../../dev', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../dev')>()
    return {
        ...actual,
        createLayoutDevChecks(
            view: Parameters<typeof actual.createLayoutDevChecks>[0],
            io?: Parameters<typeof actual.createLayoutDevChecks>[1]
        ) {
            construction.push('dev')
            return actual.createLayoutDevChecks(view, io)
        },
    }
})

import { createManualClock } from '../../../../core/src/testing/index'
import { createLayoutGroup } from '../../scope'

it('validates before probing and preserves the base construction order', () => {
    construction.length = 0
    expect(() => createLayoutGroup({ unknown: true } as never)).toThrow()
    expect(construction).toEqual([])

    const group = createLayoutGroup({ clock: createManualClock().clock })
    expect(construction).toEqual([
        'probe',
        'scope-id',
        'runtime-register',
        'raf',
        'dev',
    ])

    group.dispose()
})
