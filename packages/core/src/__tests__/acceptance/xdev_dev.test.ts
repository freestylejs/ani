import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AniError } from '../../index'

afterEach(() => {
    vi.restoreAllMocks()
})

const coreRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const pkg = JSON.parse(readFileSync(join(coreRoot, 'package.json'), 'utf8'))

type Core = typeof import('../../index')
async function load(file: string): Promise<Core> {
    return (await import(pathToFileURL(join(coreRoot, file)).href)) as Core
}

describe('XDEV: production and development builds', () => {
    it('B1: the development condition points at existing files', () => {
        const root = pkg.exports['.']
        const dev = root.development
        expect(dev, 'exports["."].development').toBeDefined()
        const files =
            typeof dev === 'string'
                ? [dev]
                : Object.values(dev).flatMap((v) =>
                      typeof v === 'string' ? [v] : Object.values(v as object)
                  )
        for (const file of files as string[]) {
            expect(existsSync(join(coreRoot, file)), file).toBe(true)
        }
    })

    function devFile(): string {
        const dev = pkg.exports['.'].development
        if (typeof dev === 'string') return dev
        const esm = dev.import ?? dev.default
        return typeof esm === 'string' ? esm : esm.default
    }
    function prodFile(): string {
        const esm = pkg.exports['.'].import
        return typeof esm === 'string' ? esm : esm.default
    }

    function failure(core: Core) {
        try {
            core.ani.curve({ duration: -1 })
        } catch (error) {
            return error as AniError
        }
        throw new Error('expected a throw')
    }

    it('B2: production throws the same class and code with a short message', async () => {
        const prod = failure(await load(prodFile()))
        const dev = failure(await load(devFile()))
        for (const error of [prod, dev]) {
            expect(error).toBeInstanceOf(RangeError)
            expect(error.code).toBe('ANI_INVALID_NODE')
            expect(error.message.startsWith('[ANI_INVALID_NODE]')).toBe(true)
        }
        expect(prod.message).toContain(prod.docs)
        expect(prod.message).not.toMatch(/finite/)
        expect(dev.message).toMatch(/finite/)
    })

    it('B3: the production build never warns', async () => {
        const spy = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const { ani } = await load(prodFile())
        const value = ani.value({ x: 0 })
        value.bind({ style: {} }, ({ x }) => ({ translateY: x }))
        value.dispose()
        value.to({ x: 1 })
        expect(spy).not.toHaveBeenCalled()
    })
})
