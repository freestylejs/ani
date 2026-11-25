import { afterEach, describe, expect, it, vi } from 'vitest'

import { warnDisposed } from '../guards'

const docs = 'https://ani.freestylejs.dev/docs/errors#ani_dev_disposed_use'

describe('warnDisposed', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it.each([
        {
            kind: 'Timeline' as const,
            noun: 'timeline',
            method: 'play',
        },
        {
            kind: 'Group' as const,
            noun: 'group',
            method: 'bindAt',
        },
    ])('reports the exact $kind $method text once per owner and method', ({
        kind,
        noun,
        method,
    }) => {
        const owner = {}
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)

        warnDisposed(owner, kind, method)
        warnDisposed(owner, kind, method)

        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn).toHaveBeenCalledWith(
            `[ANI_DEV_DISPOSED_USE] [${kind}] \`${method}()\` on a disposed ${noun} is a no-op. ${docs}`
        )
    })

    it('keeps different methods as different once-per-owner keys', () => {
        const owner = {}
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)

        warnDisposed(owner, 'Timeline', 'play')
        warnDisposed(owner, 'Timeline', 'seek')

        expect(warn).toHaveBeenCalledTimes(2)
    })
})
