// Node side of the layout performance bench: one fresh page per measurement,
// the page module bundled from source with production (or development)
// defines through tests/browser `bundleForBrowser`, and, in Chromium, the CPU
// thread time (`tdur`) of the commit task and of each engine frame read from a
// CDP trace. Thread time is what a preempted process does not inflate, so it is
// the deciding quantity on a loaded host; wall-clock numbers are reported and
// advisory (decision G4).
import { arch, loadavg, platform } from 'node:os'
import { fileURLToPath } from 'node:url'
import {
    type Browser,
    type BrowserContext,
    type CDPSession,
    chromium,
    type Page,
    webkit,
} from 'playwright'
import {
    type BrowserBuildMode,
    bundleForBrowser,
} from '../../tests/browser/bundle.ts'

export type EngineName = 'chromium' | 'webkit'

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PAGE_ENTRY = fileURLToPath(new URL('./page.ts', import.meta.url))

const PAGE_URL = 'http://localhost/'

/** Times every frame callback while `on`; installed before the page module. */
const FRAME_RECORDER = `(() => {
  const raf = window.requestAnimationFrame.bind(window)
  const recorder = { on: false, frames: [], calls: 0 }
  window.__frames = recorder
  window.__rafRaw = raf
  window.requestAnimationFrame = (callback) => {
    let id = 0
    id = raf((timestamp) => {
      recorder.calls++
      if (!recorder.on) return callback(timestamp)
      const started = performance.now()
      try { callback(timestamp) } finally {
        recorder.frames.push({ id, ms: performance.now() - started })
      }
    })
    return id
  }
})()`

export interface TraceEvent {
    readonly name: string
    readonly ph: string
    readonly dur?: number
    readonly tdur?: number
    readonly args?: { readonly data?: Record<string, unknown> }
}

export interface BundleSource {
    /** Repository root whose `packages/*\/src` the page is built from. */
    readonly root?: string
    readonly mode: BrowserBuildMode
}

const bundles = new Map<string, Promise<string>>()

/** The page module, built once per (root, mode). */
export function pageBundle(
    source: BundleSource,
    entry: string = PAGE_ENTRY
): Promise<string> {
    const key = `${entry}\0${source.root ?? REPO_ROOT}\0${source.mode}`
    let code = bundles.get(key)
    if (!code) {
        code = bundleForBrowser(entry, {
            mode: source.mode,
            ...(source.root && { root: source.root }),
        })
        bundles.set(key, code)
    }
    return code
}

export async function launch(engine: EngineName): Promise<Browser> {
    return engine === 'chromium'
        ? chromium.launch({
              args: [
                  '--disable-background-timer-throttling',
                  '--disable-backgrounding-occluded-windows',
                  '--disable-renderer-backgrounding',
              ],
          })
        : webkit.launch()
}

export interface PerfPageHandle {
    readonly page: Page
    readonly context: BrowserContext
    readonly cdp: CDPSession | null
    close(): Promise<void>
}

/** A fresh context and page with the recorder and the page module loaded. */
export async function openPage(
    browser: Browser,
    engine: EngineName,
    code: string,
    viewport: { width: number; height: number },
    /** The global the page module defines once it has loaded. */
    ready: '__perf' | '__ab' = '__perf'
): Promise<PerfPageHandle> {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    // cross-origin isolated (COOP + COEP on a trustworthy origin), so
    // performance.now() is fine-grained where the engine allows it; nothing
    // listens on the port, the route serves the document from memory
    await page.route(PAGE_URL, (route) =>
        route.fulfill({
            status: 200,
            contentType: 'text/html',
            headers: {
                'Cross-Origin-Opener-Policy': 'same-origin',
                'Cross-Origin-Embedder-Policy': 'require-corp',
            },
            body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>',
        })
    )
    await page.goto(PAGE_URL)
    await page.addScriptTag({ content: FRAME_RECORDER })
    await page.addScriptTag({ type: 'module', content: code })
    await page
        .waitForFunction((name) => name in window, ready, { timeout: 60_000 })
        .catch((error: unknown) => {
            throw new Error(
                `page module did not load${errors.length > 0 ? `: ${errors.join('; ')}` : ''} (${String(error)})`
            )
        })
    if (errors.length > 0) throw new Error(`page error: ${errors.join('; ')}`)
    const cdp = engine === 'chromium' ? await context.newCDPSession(page) : null
    return {
        page,
        context,
        cdp,
        close: () => context.close(),
    }
}

/** Runs `work` inside a CDP trace (Chromium); the events it recorded. */
export async function traced<T>(
    cdp: CDPSession,
    work: () => Promise<T>
): Promise<{ result: T; events: TraceEvent[] }> {
    const events: TraceEvent[] = []
    const collect = (e: { value: object[] }) =>
        events.push(...(e.value as TraceEvent[]))
    cdp.on('Tracing.dataCollected', collect)
    const complete = new Promise((resolve) =>
        cdp.once('Tracing.tracingComplete', resolve)
    )
    await cdp.send('Tracing.start', {
        traceConfig: { includedCategories: ['devtools.timeline'] },
        transferMode: 'ReportEvents',
    })
    let result: T
    try {
        result = await work()
    } finally {
        await cdp.send('Tracing.end')
        await complete
        cdp.off('Tracing.dataCollected', collect)
    }
    return { result, events }
}

/** CPU thread time, ms, of the `TimerFire` of `timerId`. */
export function timerThreadMs(
    events: readonly TraceEvent[],
    timerId: number
): number | null {
    for (const event of events) {
        if (
            event.name === 'TimerFire' &&
            event.ph === 'X' &&
            event.args?.data?.timerId === timerId &&
            typeof event.tdur === 'number'
        ) {
            return event.tdur / 1000
        }
    }
    return null
}

/** CPU thread time, ms, of each `FireAnimationFrame` whose callback id is in `ids`. */
export function frameThreadMs(
    events: readonly TraceEvent[],
    ids: ReadonlySet<number>
): number[] {
    const out: number[] = []
    for (const event of events) {
        const id = event.args?.data?.id
        if (
            event.name === 'FireAnimationFrame' &&
            event.ph === 'X' &&
            typeof id === 'number' &&
            ids.has(id) &&
            typeof event.tdur === 'number'
        ) {
            out.push(event.tdur / 1000)
        }
    }
    return out
}

export function percentile(values: readonly number[], p: number): number {
    if (values.length === 0) return Number.NaN
    const sorted = [...values].sort((a, b) => a - b)
    const rank = Math.min(
        sorted.length - 1,
        Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
    )
    return sorted[rank] ?? Number.NaN
}

export function median(values: readonly number[]): number {
    if (values.length === 0) return Number.NaN
    const sorted = [...values].sort((a, b) => a - b)
    const mid = sorted.length >> 1
    return sorted.length % 2
        ? (sorted[mid] ?? Number.NaN)
        : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

export function environment(browser: Browser, engine: EngineName) {
    return {
        browser: `${engine} ${browser.version()}`,
        os: `${platform()} ${arch()}`,
        load1: loadavg()[0] ?? null,
    }
}
