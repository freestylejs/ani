import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
    MAX_TRACE_BYTES,
    parseDeviceTrace,
    sanitizeSegment,
} from '../components/ios/lab_instruments/trace_format'

/** The route exists only while this environment variable is `'1'`. */
export const LAB_RECORD_ENV = 'ANI_LAB_RECORD'

/** Optional override of the directory traces are written to. */
export const LAB_TRACE_DIR_ENV = 'ANI_LAB_TRACE_DIR'

/** Whether device-trace recording is enabled in `env`. */
export function labRecordEnabled(
    env: Readonly<Record<string, string | undefined>>
): boolean {
    return env[LAB_RECORD_ENV] === '1'
}

/**
 * Where traces go by default: `<repo>/.trace/ani_native_gesture/device`,
 * resolved from the web package directory (the server's working directory),
 * unless `ANI_LAB_TRACE_DIR` names another one.
 */
export function defaultTraceDir(
    env: Readonly<Record<string, string | undefined>>,
    cwd: string
): string {
    return (
        env[LAB_TRACE_DIR_ENV] ??
        path.resolve(cwd, '..', '..', '.trace', 'ani_native_gesture', 'device')
    )
}

export interface LabTraceDeps {
    readonly env: Readonly<Record<string, string | undefined>>
    /** The directory to write into (created when missing). */
    readonly baseDir: string
    readonly now: () => Date
}

const json = (status: number, body: Record<string, unknown>): Response =>
    Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Reads at most `max` bytes of the body; `null` when it is larger. */
async function readCapped(
    request: Request,
    max: number
): Promise<string | null> {
    const declared = Number(request.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > max) return null
    const body = request.body
    if (!body) return ''
    const reader = body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > max) {
            await reader.cancel()
            return null
        }
        chunks.push(value)
    }
    return Buffer.concat(chunks).toString('utf8')
}

/** `<ISO time>-<bed>.json` with no character a path or a shell would treat specially. */
export function traceFileName(now: Date, bed: string, attempt: number): string {
    const stamp = now.toISOString().replace(/:/g, '-')
    const suffix = attempt === 0 ? '' : `-${attempt + 1}`
    return `${stamp}-${sanitizeSegment(bed)}${suffix}.json`
}

/**
 * Writes `contents` as a new file in `dir`, never overwriting: an existing
 * name gets `-2`, `-3`, ... Returns the name used.
 */
async function writeNew(
    dir: string,
    now: Date,
    bed: string,
    contents: string
): Promise<string> {
    await mkdir(dir, { recursive: true })
    for (let attempt = 0; attempt < 100; attempt += 1) {
        const name = traceFileName(now, bed, attempt)
        try {
            await writeFile(path.join(dir, name), contents, { flag: 'wx' })
            return name
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        }
    }
    throw new Error('no free trace file name')
}

/**
 * The `/api/lab-trace` handler, with its environment, directory and clock
 * injected. 404 for every method unless recording is enabled; then POST of a
 * valid `ani-device-trace@1` or `@2` (at most {@link MAX_TRACE_BYTES}) writes
 * one new file, in the format it came in, and answers `201 { file }`; a body
 * that is not one answers `400 { error, code }`.
 */
export async function handleLabTrace(
    request: Request,
    deps: LabTraceDeps
): Promise<Response> {
    if (!labRecordEnabled(deps.env)) return json(404, { error: 'not found' })
    if (request.method !== 'POST')
        return Response.json(
            { error: 'method not allowed' },
            { status: 405, headers: { Allow: 'POST' } }
        )
    const raw = await readCapped(request, MAX_TRACE_BYTES)
    if (raw === null)
        return json(413, { error: `body exceeds ${MAX_TRACE_BYTES} bytes` })
    let value: unknown
    try {
        value = JSON.parse(raw)
    } catch {
        return json(400, { error: 'body is not JSON', code: 'invalid-trace' })
    }
    const parsed = parseDeviceTrace(value)
    if (!parsed.ok) return json(400, { error: parsed.error, code: parsed.code })
    try {
        const file = await writeNew(
            deps.baseDir,
            deps.now(),
            parsed.trace.bed,
            JSON.stringify(parsed.trace)
        )
        return json(201, { file })
    } catch {
        return json(500, { error: 'could not write the trace' })
    }
}
