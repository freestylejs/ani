/**
 * The page's side of a session: the HTTP server the host's web view loads
 * the scenes from and reports to. One protocol for every host (the macOS
 * Tauri window and an iPhone's Safari over the LAN); what a host does at
 * `armed` (start a capture) and with a result is its own, through the hooks.
 *
 *   GET  /?load=N           the page of load N (load 0 when absent)
 *   GET  /scenes.js?load=N  load N's side's scenes bundle, its text never served before
 *   GET  /bundle/<name>.js  a parse bundle of the current page's side, a fresh text each time
 *   POST /hello             the page's user agent, pixel ratio and visibility
 *   POST /next              the next job, `{ load }` when another page must serve it, or `{ done }`
 *   POST /armed             the scene is armed at rest; answered once the host is ready
 *   POST /result            the job's report
 *   POST /error             the page failed outside a job
 *
 * Every script text the server sends ends with a comment naming its load or
 * fetch, so no two are equal: WebKit cannot answer a cold page's parse from a
 * cache of an earlier, identical text.
 */
import {
    createServer,
    type IncomingMessage,
    type Server,
    type ServerResponse,
} from 'node:http'
import { type Job, jobId, PageLoads, type Side } from './schedule.ts'

/** The page's stage, as `scenes.ts` expects it. */
export interface Stage {
    readonly w: number
    readonly h: number
}

/** What the page posts to `/result`, with the job it answers. */
export type PageReport = Record<string, unknown> & {
    readonly scene: string
    readonly run: number
    readonly side: Side
    readonly cold: boolean
}

export interface PageServerHooks {
    /** The page said hello (once per page load). */
    hello(hello: Record<string, unknown>): void
    /** A job's scene is armed at rest; resolve once the host is ready for its motion. */
    armed(job: Job, body: Record<string, unknown>): Promise<void>
    /** A job's report. `armed` says whether `armed` ran for it (an unavailable scene reports without). */
    result(job: Job, report: PageReport, armed: boolean): Promise<void>
    /** The first problem the server saw; the session fails with it. */
    failure(message: string): void
}

export interface PageServerOptions {
    readonly jobs: readonly Job[]
    /** Each side's production bundle of `scenes.ts`. */
    readonly scripts: Readonly<Partial<Record<Side, string>>>
    /** Each side's parse bundles by name; an Error says why that side has none. */
    readonly bundles: Readonly<
        Partial<Record<Side, Readonly<Record<string, string | Error>>>>
    >
    readonly stage: Stage
    readonly hooks: PageServerHooks
}

export class PageServer {
    readonly #jobs: Job[]
    readonly #loads = new PageLoads()
    readonly #options: PageServerOptions
    readonly #server: Server
    readonly done: Promise<void>
    #finish!: () => void
    #current: Job | undefined
    #armedFor: Job | undefined
    #stopped = false
    #fetches = 0
    /** When the page last made a request (a stalled page makes none). */
    lastRequestMs = Date.now()

    constructor(options: PageServerOptions) {
        for (const job of options.jobs) {
            if (options.scripts[job.side] === undefined)
                throw new Error(`no scenes bundle for the ${job.side} side`)
        }
        if (options.scripts.head === undefined)
            throw new Error('no scenes bundle for the head side (load 0)')
        this.#options = options
        this.#jobs = [...options.jobs]
        this.done = new Promise((resolve) => (this.#finish = resolve))
        this.#server = createServer((req, res) => {
            void this.#handle(req, res)
        })
    }

    /** Jobs not handed out yet. */
    get remaining(): number {
        return this.#jobs.length
    }

    listen(port: number, host: string): Promise<void> {
        return new Promise((resolve, reject) => {
            this.#server.once('error', reject)
            this.#server.listen(port, host, () => resolve())
        })
    }

    /** The port the server listens on (useful with port 0). */
    get port(): number {
        const address = this.#server.address()
        return typeof address === 'object' && address ? address.port : 0
    }

    /** No further job is handed out; `done` resolves. */
    stop(): void {
        this.#stopped = true
        this.#finish()
    }

    close(): Promise<void> {
        return new Promise((resolve) => this.#server.close(() => resolve()))
    }

    /** The page of load `load`. */
    html(load: number): string {
        const { w, h } = this.#options.stage
        return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${w}"><style>html,body{margin:0;background:#fff;overflow:hidden}#stage{position:relative;width:${w}px;height:${h}px;background:#fff}</style></head><body><div id="stage"></div><script type="module" src="/scenes.js?load=${load}"></script></body></html>`
    }

    async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
        this.lastRequestMs = Date.now()
        const url = new URL(req.url ?? '/', 'http://page.invalid')
        const load = Number(url.searchParams.get('load') ?? '0')
        try {
            if (url.pathname === '/') {
                if (this.#loads.sideOf(load) === undefined)
                    return void res.writeHead(404).end()
                return send(res, this.html(load), 'text/html')
            }
            if (url.pathname === '/scenes.js') {
                const side = this.#loads.sideOf(load)
                if (side === undefined) return void res.writeHead(404).end()
                return send(
                    res,
                    `${this.#options.scripts[side]}\n// ani-native load ${load}\n`,
                    'text/javascript'
                )
            }
            const bundle = url.pathname.match(/^\/bundle\/([\w-]+)\.js$/)
            if (bundle) {
                const side = this.#loads.current.side
                const text = this.#options.bundles[side]?.[bundle[1]!]
                if (typeof text !== 'string') {
                    res.writeHead(404, { 'content-type': 'text/plain' })
                    return void res.end(
                        text instanceof Error
                            ? text.message
                            : `no ${bundle[1]} bundle for the ${side} side`
                    )
                }
                return send(
                    res,
                    `${text}\n// ani-native fetch ${++this.#fetches}\n`,
                    'text/javascript'
                )
            }
            if (url.pathname === '/hello') {
                this.#options.hooks.hello(await body(req))
                return send(res, {})
            }
            if (url.pathname === '/next') return this.#next(res)
            if (url.pathname === '/armed') {
                const armed = await body(req)
                const job = this.#answering(armed, 'armed')
                if (!job) return send(res, {})
                this.#armedFor = job
                await this.#options.hooks.armed(job, armed)
                return send(res, {})
            }
            if (url.pathname === '/result') {
                const report = (await body(req)) as PageReport
                const job = this.#answering(report, 'result')
                if (job) {
                    const armed = this.#armedFor === job
                    this.#current = undefined
                    await this.#options.hooks.result(job, report, armed)
                }
                return send(res, {})
            }
            if (url.pathname === '/error') {
                const { message } = await body(req)
                this.#options.hooks.failure(String(message))
                this.stop()
                return send(res, {})
            }
            res.writeHead(404).end()
        } catch (error) {
            this.#options.hooks.failure(String(error))
            res.writeHead(500).end()
            this.stop()
        }
    }

    #next(res: ServerResponse): void {
        const job = this.#stopped ? undefined : this.#jobs[0]
        if (!job) {
            send(res, { done: true })
            this.stop()
            return
        }
        const page = this.#loads.before(job)
        if (page) return send(res, { load: `/?load=${page.load}` })
        this.#jobs.shift()
        this.#loads.ran()
        this.#current = job
        this.#armedFor = undefined
        send(res, job)
    }

    /** The current job when `body` names it; otherwise a failure. */
    #answering(body: Record<string, unknown>, what: string): Job | undefined {
        const job = this.#current
        if (
            job &&
            body.scene === job.scene &&
            body.run === job.run &&
            body.side === job.side &&
            body.cold === job.cold
        )
            return job
        this.#options.hooks.failure(
            `${what} ${String(body.scene)} #${String(body.run)} (${String(body.side)}${body.cold ? ', cold' : ''}) does not answer ${job ? jobId(job) : 'any job'}`
        )
        this.stop()
        return undefined
    }
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    let text = ''
    for await (const chunk of req) text += chunk
    return text ? JSON.parse(text) : {}
}

function send(res: ServerResponse, value: unknown, type = 'application/json') {
    res.writeHead(200, {
        'content-type': type,
        'cache-control': 'no-store',
    })
    res.end(typeof value === 'string' ? value : JSON.stringify(value))
}
