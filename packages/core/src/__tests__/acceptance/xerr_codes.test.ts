import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { AniError, ani, createClock, isAniError } from '../../index'
import { createManualClock } from '../../testing'
import { BezierTimingFunction } from '../../timing'

type Kind = typeof TypeError | typeof RangeError
const NODE = 'ANI_INVALID_NODE'
const CONFIG = 'ANI_INVALID_CONFIG'
const OPTIONS = 'ANI_INVALID_OPTIONS'
const step = { x: 1 }
const value = () => ani.value({ x: 0 }, { clock: createManualClock().clock })
const cases: Array<[string, string, Kind, () => unknown]> = [
    ['duration', NODE, RangeError, () => ani.curve({ duration: -1 })],
    ['bounce', NODE, RangeError, () => ani.spring({ bounce: 1 })],
    ['loop count', NODE, RangeError, () => ani.loop(step, -1)],
    ['stagger offset', NODE, RangeError, () => ani.stagger([step], -1)],
    [
        'bezier points',
        NODE,
        RangeError,
        () =>
            new BezierTimingFunction({
                p2: { x: 2, y: 0 },
                p3: { x: 0, y: 0 },
            }),
    ],
    [
        'unreachable',
        'ANI_UNREACHABLE_NODE',
        RangeError,
        () => ani.sequence([ani.loop(step), step]),
    ],
    ['an unknown key', CONFIG, TypeError, () => value().to({ y: 0 } as never)],
    ['seek NaN', CONFIG, RangeError, () => value().to(step).seek(Number.NaN)],
    [
        'clock configure',
        OPTIONS,
        RangeError,
        () => createClock().configure({ maxDeltaTime: -1 }),
    ],
    [
        'createClock',
        OPTIONS,
        RangeError,
        () => createClock({ lagThreshold: -1 }),
    ],
    [
        'an item there is not',
        OPTIONS,
        RangeError,
        () => ani.list({ x: 0 }, { count: 1 }).at(1),
    ],
]

function caught(fn: () => unknown): unknown {
    try {
        fn()
    } catch (error) {
        return error
    }
    return undefined
}

describe('XERR: every thrown error carries a code', () => {
    it.each(cases)('E1 %s -> %s', (_name, code, kind, fn) => {
        const error = caught(fn) as Error & { code?: string; docs?: string }
        expect(error, 'should throw').toBeInstanceOf(kind)
        expect(error).toBeInstanceOf(AniError)
        expect(isAniError(error)).toBe(true)
        expect(error.code).toBe(code)
        expect(error.message.startsWith(`[${code}] `)).toBe(true)
        expect(error.docs).toBe(
            `https://ani.freestylejs.dev/docs/errors#${code.toLowerCase()}`
        )
    })

    it('E4: isAniError rejects plain errors and look-alikes', () => {
        const fake = Object.assign(new TypeError('x'), {
            code: 'ANI_NOT_A_CODE',
            docs: 'https://ani.freestylejs.dev/docs/errors#ani_not_a_code',
        })
        for (const value of [
            new Error('x'),
            new TypeError('x'),
            fake,
            null,
            undefined,
            'ANI_INVALID_NODE',
            { code: 'ANI_INVALID_NODE' },
        ]) {
            expect(isAniError(value)).toBe(false)
            expect(value instanceof AniError).toBe(false)
        }
    })
})

const root = fileURLToPath(new URL('../../../../../', import.meta.url))
const sources = [
    'packages/core/src',
    'packages/binding/src',
    'packages/react/src',
    'packages/vue/src',
    'packages/solid/src',
    'packages/svelte/src',
]

function walk(dir: string, out: string[]): string[] {
    for (const name of readdirSync(dir)) {
        if (name === '__tests__' || name === 'node_modules') continue
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path, out)
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name))
            out.push(path)
    }
    return out
}

describe('XERR: no uncoded throw is left', () => {
    it('E2: no `throw new TypeError|RangeError|Error(` outside the error module', () => {
        const hits: string[] = []
        for (const dir of sources) {
            for (const file of walk(join(root, dir), [])) {
                const rel = relative(root, file)
                if (rel.startsWith('packages/core/src/error/')) continue
                const lines = readFileSync(file, 'utf8').split('\n')
                lines.forEach((line, i) => {
                    if (/throw new (Type|Range)?Error\(/.test(line)) {
                        hits.push(`${rel}:${i + 1}`)
                    }
                })
            }
        }
        expect(hits).toEqual([])
    })

    it('E3: the errors page documents every code', () => {
        const page = readFileSync(
            join(root, 'packages/web/content/docs/errors.mdx'),
            'utf8'
        )
        const source = readFileSync(
            join(root, 'packages/core/src/error/ani_error.ts'),
            'utf8'
        )
        const codes = [...new Set(source.match(/'ANI_[A-Z_]+'/g) ?? [])].map(
            (code) => code.slice(1, -1)
        )
        for (const code of [
            'ANI_INVALID_NODE',
            'ANI_UNREACHABLE_NODE',
            'ANI_INVALID_CONFIG',
            'ANI_INVALID_OPTIONS',
            'ANI_CODEC_MISMATCH',
            'ANI_SUBSCRIBER_QUARANTINED',
        ]) {
            expect(codes, `AniErrorCode has ${code}`).toContain(code)
        }
        for (const code of codes) {
            expect(page, `section for ${code}`).toMatch(
                new RegExp(`^##+ .*${code}`, 'm')
            )
        }
    })
})
