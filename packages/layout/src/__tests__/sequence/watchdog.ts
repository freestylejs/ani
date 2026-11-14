/**
 * A hang watchdog for the generated tiers (finding F5): a synchronous engine
 * loop cannot be observed from the test's own thread, so a worker thread
 * watches a heartbeat the runner sets per case. A case that runs past the
 * limit prints its context and ops as a `[sequence] HANG` line and ends the
 * test process, so the run fails with the row instead of timing out mute.
 */
import { Worker } from 'node:worker_threads'

const LIMIT_MS = 20_000
const TEXT_BYTES = 16_384

interface Watchdog {
    begin(text: string): void
    end(): void
}

let instance: Watchdog | null = null

const WORKER = `
const { workerData } = require('node:worker_threads')
const { writeSync } = require('node:fs')
const state = new Int32Array(workerData.state)
const text = new Uint8Array(workerData.text)
let seen = -1
let since = Date.now()
setInterval(() => {
    const beat = Atomics.load(state, 0)
    if (beat !== seen || Atomics.load(state, 1) === 0) {
        seen = beat
        since = Date.now()
        return
    }
    if (Date.now() - since < ${LIMIT_MS}) return
    const length = Atomics.load(state, 2)
    const row = Buffer.from(text.slice(0, length)).toString('utf8')
    writeSync(2, '\\n[sequence] HANG (no return from the engine in ${LIMIT_MS / 1000} s): ' + row + '\\n')
    process.kill(process.pid, 'SIGKILL')
}, 1000)
`

/** The process's watchdog (one worker per test process). */
export function watchdog(): Watchdog {
    if (instance) return instance
    const state = new SharedArrayBuffer(12)
    const text = new SharedArrayBuffer(TEXT_BYTES)
    const view = new Int32Array(state)
    const bytes = new Uint8Array(text)
    const worker = new Worker(WORKER, {
        eval: true,
        workerData: { state, text },
    })
    worker.unref()
    const encoder = new TextEncoder()
    instance = {
        begin(row) {
            const encoded = encoder.encode(row).slice(0, TEXT_BYTES)
            bytes.set(encoded)
            Atomics.store(view, 2, encoded.length)
            Atomics.add(view, 0, 1)
            Atomics.store(view, 1, 1)
        },
        end() {
            Atomics.store(view, 1, 0)
        },
    }
    return instance
}
