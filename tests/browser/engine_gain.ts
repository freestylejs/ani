// What it gains that a value which names no engine is given to the browser
// where it can be (packages/core/src/motion/auto.ts): the same motions by
// `ani.frames`, by the choice, and by `ani.browser`, interleaved, in fresh
// pages of a production build; and by Motion (the version the site uses),
// side by side, for reference.
//
// - start: what a call and its first frames cost the page, in ms (wall clock).
// - whole, loop, chase: CPU time of the main thread, from a Chromium trace.
// - busy: frames the compositor drew while the page was at work in tasks of
//   100 ms, from the same trace.
//
// Run: `pnpm bench:engine [--rounds 5] [--out file.json]`. Only `busy` can fail
// it: the browser draws on where the page cannot. The rest advises.
import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Browser, chromium, type Page, webkit } from 'playwright'
import { bundleForBrowser } from './bundle.ts'
import type { EngineName, Runs } from './engine_gain_page.ts'

const ENGINES: readonly EngineName[] = ['frames', 'auto', 'browser', 'motion']
const STARTS = [1, 10, 30, 60, 100, 1000]
const ROWS = [10, 30, 100]
const WHOLES = [1, 10, 30, 100]

interface TraceEvent {
    readonly name: string
    readonly ph?: string
    readonly ts: number
    readonly pid: number
    readonly tid: number
    readonly dur?: number
    readonly tdur?: number
}

const argument = (name: string): string | undefined => {
    const at = process.argv.indexOf(`--${name}`)
    return at < 0 ? undefined : process.argv[at + 1]
}
const rounds = Number(argument('rounds') ?? 5)
const out = resolve(argument('out') ?? 'bench/browser/results/engine-gain.json')

const code = await bundleForBrowser(
    fileURLToPath(new URL('./engine_gain_page.ts', import.meta.url)),
    { mode: 'production' }
)

const median = (list: readonly number[]): number => {
    const sorted = [...list].sort((a, b) => a - b)
    const at = (sorted.length - 1) / 2
    return (sorted[Math.floor(at)]! + sorted[Math.ceil(at)]!) / 2
}
const round = (x: number): number => Math.round(x * 100) / 100

/** Every sample, by row, engine and what was measured. */
const samples: Record<string, Record<string, Record<string, number[]>>> = {}
function keep(row: string, engine: EngineName, of: Record<string, number>) {
    for (const [name, x] of Object.entries(of))
        (((samples[row] ??= {})[engine] ??= {})[name] ??= []).push(x)
}

/** The engines in turn, another first with every round. */
const inTurn = (turn: number): EngineName[] =>
    ENGINES.map((_, i) => ENGINES[(i + turn) % ENGINES.length]!)

async function open(browser: Browser): Promise<Page> {
    const page = await browser.newPage({
        viewport: { width: 900, height: 600 },
    })
    page.on('pageerror', (error) => {
        throw error
    })
    await page.setContent('<!doctype html><body style="margin:0"></body>')
    await page.addScriptTag({ type: 'module', content: code })
    await page.waitForFunction(() => '__gain' in window)
    return page
}

const run = <K extends keyof Runs>(
    page: Page,
    name: K,
    ...args: Parameters<Runs[K]>
): Promise<Awaited<ReturnType<Runs[K]>>> =>
    page.evaluate(
        ([what, given]) =>
            (
                window as unknown as {
                    __gain: Record<string, (...args: unknown[]) => unknown>
                }
            ).__gain[what as string]!(...(given as unknown[])),
        [name, args] as const
    ) as Promise<Awaited<ReturnType<Runs[K]>>>

/** What the page's thread did, and what the compositor drew, between the two marks of `work`. */
async function traced(
    page: Page,
    work: () => Promise<unknown>
): Promise<{ cpu: number; drawn: number; gap: number }> {
    const client = await page.context().newCDPSession(page)
    const events: TraceEvent[] = []
    client.on('Tracing.dataCollected', ({ value }) => {
        events.push(...(value as unknown as TraceEvent[]))
    })
    const complete = new Promise((done) =>
        client.once('Tracing.tracingComplete', done)
    )
    await client.send('Tracing.start', {
        traceConfig: {
            includedCategories: [
                'toplevel',
                'blink.user_timing',
                'disabled-by-default-devtools.timeline.frame',
                'cc',
            ],
        },
        transferMode: 'ReportEvents',
    })
    await work()
    await client.send('Tracing.end')
    await complete
    await client.detach()
    const start = events.find(({ name }) => name === 'gain-start')
    const end = events.find(({ name }) => name === 'gain-end')
    if (!start || !end) throw Error('no marks in the trace')
    const inside = events.filter(({ ts }) => ts >= start.ts && ts <= end.ts)
    const tasks = inside.filter(
        ({ name, ph, pid, tid }) =>
            ph === 'X' &&
            pid === start.pid &&
            tid === start.tid &&
            name === 'ThreadControllerImpl::RunTask'
    )
    const cpu = tasks.reduce((sum, { tdur = 0 }) => sum + tdur, 0) / 1000
    const frames = inside
        .filter(({ name, pid }) => name === 'DrawFrame' && pid === start.pid)
        .map(({ ts }) => ts)
        .sort((a, b) => a - b)
    let gap = 0
    const stops = [start.ts, ...frames, end.ts]
    for (let i = 1; i < stops.length; i++)
        gap = Math.max(gap, stops[i]! - stops[i - 1]!)
    return { cpu, drawn: frames.length, gap: gap / 1000 }
}

async function measureStarts(browser: Browser, label: string): Promise<void> {
    for (let turn = 0; turn < rounds; turn++)
        for (const engine of inTurn(turn)) {
            const page = await open(browser)
            for (const [n, asRows] of [
                ...STARTS.map((n) => [n, false] as const),
                ...ROWS.map((n) => [n, true] as const),
            ]) {
                // the first is the page's own warming up
                for (let i = 0; i < (n === 1 ? 4 : 1); i++)
                    await run(page, 'start', engine, n, asRows)
                for (let i = 0; i < 3; i++) {
                    const now = await run(page, 'start', engine, n, asRows)
                    keep(`${label} ${asRows ? 'rows' : 'start'} ${n}`, engine, {
                        ...now,
                        total: now.call + now.first,
                    })
                }
            }
            await page.close()
        }
}

const chromiumBrowser = await chromium.launch()
const webkitBrowser = await webkit.launch()
const failures: string[] = []
// TEMPORARY: what the browser's side of a start costs, by the shape of what it is given
{
    const probeCode = await bundleForBrowser(
        fileURLToPath(new URL('./waapi_probe_page.ts', import.meta.url)),
        { mode: 'production' }
    )
    const WAYS = [
        'copy',
        'effect',
        'animate11',
        'animate11list',
        'lin2',
        'lin2effect',
        'lin2split',
        'shared',
        'script',
    ]
    for (const [label, browser] of [
        ['chromium', chromiumBrowser],
        ['webkit', webkitBrowser],
    ] as const) {
        const got: Record<
            string,
            { total: number[]; four: number[]; call: number[] }
        > = {}
        for (let turn = 0; turn < 5; turn++) {
            const page = await browser.newPage({
                viewport: { width: 900, height: 600 },
            })
            await page.setContent(
                '<!doctype html><body style="margin:0"></body>'
            )
            await page.addScriptTag({ type: 'module', content: probeCode })
            await page.waitForFunction(() => '__probe' in window)
            for (const n of [100, 1000])
                for (let k = 0; k < WAYS.length; k++) {
                    const way = WAYS[(k + turn) % WAYS.length]!
                    for (let rep = 0; rep < 3; rep++) {
                        const r = (await page.evaluate(
                            ([w, m]) => (window as any).__probe(w, m),
                            [way, n] as const
                        )) as { call: number; first: number; next: number }
                        if (rep === 0) continue
                        const key = `${n} ${way}`
                        got[key] ??= { total: [], four: [], call: [] }
                        got[key].total.push(r.call + r.first)
                        got[key].four.push(r.call + r.first + r.next)
                        got[key].call.push(r.call)
                    }
                }
            await page.close()
        }
        for (const [key, { total, four, call }] of Object.entries(got))
            console.log(
                `PROBE ${label} ${key} call ${round(median(call))} total ${round(median(total))} four ${round(median(four))}`
            )
    }
}
try {
    await measureStarts(chromiumBrowser, 'chromium')
    await measureStarts(webkitBrowser, 'webkit')
    for (let turn = 0; turn < rounds; turn++)
        for (const engine of inTurn(turn)) {
            const page = await open(chromiumBrowser)
            await run(page, 'whole', engine, 10)
            const measure = async (row: string, work: () => Promise<unknown>) =>
                keep(`chromium ${row}`, engine, await traced(page, work))
            for (const n of WHOLES)
                await measure(`whole ${n}`, () => run(page, 'whole', engine, n))
            await measure('loop 1', () => run(page, 'loop', engine, 1))
            await measure('loop 20', () => run(page, 'loop', engine, 20))
            await measure('chase 1', () => run(page, 'chase', engine, 1))
            await measure('chase 20', () => run(page, 'chase', engine, 20))
            await measure('follow 1', () =>
                run(page, 'chase', engine, 1, 'follow')
            )
            await measure('follow 20', () =>
                run(page, 'chase', engine, 20, 'follow')
            )
            await measure('busy 1', () => run(page, 'busy', engine, 1, 100))
            await measure('busy 20', () => run(page, 'busy', engine, 20, 100))
            await page.close()
        }
} finally {
    await chromiumBrowser.close()
    await webkitBrowser.close()
}

const rows = Object.entries(samples).map(([row, engines]) => ({
    row,
    ...Object.fromEntries(
        Object.entries(engines).map(([engine, of]) => [
            engine,
            Object.fromEntries(
                Object.entries(of).map(([name, list]) => [
                    name,
                    round(median(list)),
                ])
            ),
        ])
    ),
}))
for (const n of [1, 20]) {
    const { auto, frames } = samples[`chromium busy ${n}`]!
    const [by, without] = [median(auto!.drawn!), median(frames!.drawn!)]
    if (!(by > 2 * without))
        failures.push(
            `busy ${n}: ${by} frames drawn, ${without} by the clock alone`
        )
}
mkdirSync(dirname(out), { recursive: true })
writeFileSync(
    out,
    `${JSON.stringify({ cpu: cpus()[0]?.model, rounds, rows, samples }, null, 1)}\n`
)
for (const row of rows) console.log(JSON.stringify(row))
// how far the rounds are apart
for (const [row, engines] of Object.entries(samples))
    for (const [engine, { cpu }] of Object.entries(engines))
        if (cpu) console.log(`${row} ${engine} cpu ${cpu.map(round).join(' ')}`)
console.log(`wrote ${out}`)
if (failures.length > 0) {
    console.error(`the browser did not draw on: ${failures.join('; ')}`)
    process.exitCode = 1
}
