import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
    defaultTraceDir,
    handleLabTrace,
    labRecordEnabled,
    traceFileName,
} from '../../../lib/lab_trace_store'
import {
    type DeviceTrace,
    EMPTY_OWNER,
    MAX_TRACE_BYTES,
    TRACE_FORMAT,
    TRACE_FORMAT_V1,
} from '../lab_instruments/trace_format'

let dir: string
beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ani-lab-trace-'))
})
afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
})

const ON = { ANI_LAB_RECORD: '1' }
const NOW = new Date('2026-11-16T10:11:12.345Z')

function trace(bed = 'maps', frames: number[] = [1, 2]): DeviceTrace {
    return {
        format: TRACE_FORMAT,
        bed,
        startedAt: NOW.toISOString(),
        durationMs: 1,
        truncated: false,
        identity: {
            userAgent: 'UA',
            devicePixelRatio: 2,
            screen: { width: 1, height: 1 },
            viewport: { width: 1, height: 1 },
            reducedMotion: false,
            pointerCoarse: true,
            maxTouchPoints: 5,
            language: 'en',
            timeOrigin: 0,
            revision: null,
        },
        owner: EMPTY_OWNER,
        hud: {
            hz: 120,
            histogram: [0, 0, 0, 0, 0],
            longFrames: 0,
            latency: { count: 0, median: null, p95: null },
        },
        frames,
        events: [],
    }
}

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
    new Request('http://lab.test/api/lab-trace', {
        method: 'POST',
        body,
        headers,
    })

const deps = (env: Record<string, string | undefined> = ON) => ({
    env,
    baseDir: path.join(dir, 'device'),
    now: () => NOW,
})

describe('/api/lab-trace', () => {
    it('is 404 for every method unless ANI_LAB_RECORD is exactly "1", and writes nothing', async () => {
        for (const env of [
            {},
            { ANI_LAB_RECORD: '0' },
            { ANI_LAB_RECORD: 'true' },
        ]) {
            expect(labRecordEnabled(env)).toBe(false)
            const response = await handleLabTrace(
                post(JSON.stringify(trace())),
                deps(env)
            )
            expect(response.status).toBe(404)
            const get = await handleLabTrace(
                new Request('http://lab.test/api/lab-trace'),
                deps(env)
            )
            expect(get.status).toBe(404)
        }
        await expect(readdir(dir)).resolves.toEqual([])
    })

    it('rejects other methods with 405 once enabled', async () => {
        const response = await handleLabTrace(
            new Request('http://lab.test/api/lab-trace'),
            deps()
        )
        expect(response.status).toBe(405)
        expect(response.headers.get('Allow')).toBe('POST')
    })

    it('writes a valid trace to <ISO>-<bed>.json, creating the directory, and returns the name', async () => {
        const response = await handleLabTrace(
            post(JSON.stringify(trace())),
            deps()
        )
        expect(response.status).toBe(201)
        const { file } = (await response.json()) as { file: string }
        expect(file).toBe('2026-11-16T10-11-12.345Z-maps.json')
        const written = JSON.parse(
            await readFile(path.join(dir, 'device', file), 'utf8')
        )
        expect(written).toEqual(trace())
    })

    it('never overwrites: the same instant gets -2, -3', async () => {
        const names: string[] = []
        for (let i = 0; i < 3; i += 1) {
            const response = await handleLabTrace(
                post(JSON.stringify(trace())),
                deps()
            )
            names.push(((await response.json()) as { file: string }).file)
        }
        expect(names).toEqual([
            '2026-11-16T10-11-12.345Z-maps.json',
            '2026-11-16T10-11-12.345Z-maps-2.json',
            '2026-11-16T10-11-12.345Z-maps-3.json',
        ])
        expect((await readdir(path.join(dir, 'device'))).sort()).toEqual(
            [...names].sort()
        )
    })

    it('sanitizes the bed name so it cannot leave the directory or name odd files', async () => {
        const response = await handleLabTrace(
            post(JSON.stringify(trace('../../etc/passwd'))),
            deps()
        )
        const { file } = (await response.json()) as { file: string }
        expect(file).toBe('2026-11-16T10-11-12.345Z-etc-passwd.json')
        expect(file).not.toMatch(/[\\/:]/)
        expect(traceFileName(NOW, '', 0)).toBe(
            '2026-11-16T10-11-12.345Z-unknown.json'
        )
        expect(await readdir(dir)).toEqual(['device'])
    })

    it('caps the body at 4 MB by declared length and by streamed bytes', async () => {
        expect(MAX_TRACE_BYTES).toBe(4 * 1024 * 1024)
        const declared = await handleLabTrace(
            post('{}', { 'content-length': String(MAX_TRACE_BYTES + 1) }),
            deps()
        )
        expect(declared.status).toBe(413)
        // no declared length: the reader stops at the cap
        const big = `{"pad":"${'x'.repeat(MAX_TRACE_BYTES)}"}`
        const streamed = await handleLabTrace(post(big), deps())
        expect(streamed.status).toBe(413)
        await expect(readdir(dir)).resolves.toEqual([])
    })

    it('accepts a body under the cap', async () => {
        const big = trace()
        const body = JSON.stringify({
            ...big,
            owner: { ...big.owner, notes: 'n'.repeat(1000) },
        })
        expect(body.length).toBeLessThan(MAX_TRACE_BYTES)
        const response = await handleLabTrace(post(body), deps())
        expect(response.status).toBe(201)
    })

    it('answers 400 for malformed JSON and for a body that is not a device trace', async () => {
        // CP-G0 J-002: every malformed body carries a code
        const malformed = await handleLabTrace(post('{nope'), deps())
        expect(malformed.status).toBe(400)
        expect(await malformed.json()).toEqual({
            error: 'body is not JSON',
            code: 'invalid-trace',
        })
        const wrong = await handleLabTrace(
            post(JSON.stringify({ ...trace(), format: 'x' })),
            deps()
        )
        expect(wrong.status).toBe(400)
        const body = (await wrong.json()) as { error: string; code: string }
        expect(body.error).toMatch(/format/)
        expect(body.code).toBe('invalid-trace')
        await expect(readdir(dir)).resolves.toEqual([])
    })

    it('writes a @2 trace with its v2 fields, and a @1 trace as @1', async () => {
        const v2 = {
            ...trace(),
            events: [
                {
                    type: 'pointermove',
                    pointerId: 1,
                    pointerType: 'touch',
                    isPrimary: true,
                    button: 0,
                    buttons: 1,
                    bed: 'maps',
                    x: 1,
                    y: 2,
                    t: 3,
                    pressure: 0.5,
                    width: 1,
                    height: 1,
                    received: 9,
                    hasPointerCapture: true,
                    scrollTops: [0, 12],
                    scrollLefts: [0, 3],
                    viewportScale: 1.25,
                    futureField: 'dropped',
                },
            ],
        }
        const read = async (body: unknown) => {
            const response = await handleLabTrace(
                post(JSON.stringify(body)),
                deps()
            )
            expect(response.status).toBe(201)
            const { file } = (await response.json()) as { file: string }
            return JSON.parse(
                await readFile(path.join(dir, 'device', file), 'utf8')
            )
        }
        const { futureField: _dropped, ...expected } = v2.events[0]!
        expect((await read(v2)).events).toEqual([expected])
        const v1 = { ...trace(), format: TRACE_FORMAT_V1 }
        expect((await read(v1)).format).toBe(TRACE_FORMAT_V1)
    })

    it('answers 400 with the unsupported-major code for an unknown major', async () => {
        const response = await handleLabTrace(
            post(JSON.stringify({ ...trace(), format: 'ani-device-trace@3' })),
            deps()
        )
        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({
            code: 'unsupported-major',
        })
        await expect(readdir(dir)).resolves.toEqual([])
    })

    it('answers 500 when the directory cannot be written', async () => {
        const blocker = path.join(dir, 'blocker')
        await writeFile(blocker, 'a file where a directory is needed')
        const response = await handleLabTrace(post(JSON.stringify(trace())), {
            ...deps(),
            baseDir: path.join(blocker, 'device'),
        })
        expect(response.status).toBe(500)
    })
})

describe('defaultTraceDir', () => {
    it('is <repo>/.trace/ani_native_gesture/device from the web package directory', () => {
        expect(defaultTraceDir({}, '/repo/packages/web')).toBe(
            '/repo/.trace/ani_native_gesture/device'
        )
    })
    it('can be overridden by ANI_LAB_TRACE_DIR', () => {
        expect(
            defaultTraceDir(
                { ANI_LAB_TRACE_DIR: '/tmp/x' },
                '/repo/packages/web'
            )
        ).toBe('/tmp/x')
    })
})
