import { defaultTraceDir, handleLabTrace } from '@/lib/lab_trace_store'

/**
 * Device-trace upload of the iOS lab. It answers 404 unless the server runs
 * with `ANI_LAB_RECORD=1` (read per request), so a default build records
 * nothing and exposes nothing.
 */
export const dynamic = 'force-dynamic'

const handle = (request: Request) =>
    handleLabTrace(request, {
        env: process.env,
        baseDir: defaultTraceDir(process.env, process.cwd()),
        now: () => new Date(),
    })

export const GET = handle
export const POST = handle
