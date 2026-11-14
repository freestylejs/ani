// The production proxy report (production-grade task 4.C, perf W6): parsing
// what `tests/browser/run.ts --case 'qualification:*'` prints, checking that
// the evidence is what it claims to be, and rendering it. Every number is a
// wall-clock proxy (G4: advisory, never a gate); the tier and, where it ran,
// the simulated refresh are named in every table.

/** Every metric of a bed has at least this many samples. */
export const MIN_SAMPLES = 30

export interface Metric {
    unit: 'ms'
    samples: number
    p50: number
    p95: number
    max: number
}

export interface CaseData {
    bed: string
    scene: string
    tier: string
    refresh: string
    metrics: Record<string, Metric>
}

export interface CaseResult {
    id: string
    status: 'PASS' | 'FAIL' | 'KNOWN' | 'SKIP'
    ms: number
    detail: string
    data: CaseData | null
}

export interface Run {
    browser: string
    /** `native` or the simulated Hz the page was driven at. */
    rate: 'native' | number
    provenance: Record<string, string>
    cases: CaseResult[]
    summary: string
}

/** The `key=value; key=value` provenance line the runner prints. */
function parseProvenance(line: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const part of line.split('; ')) {
        const eq = part.indexOf('=')
        if (eq > 0) out[part.slice(0, eq)] = part.slice(eq + 1)
    }
    return out
}

export function parseRun(
    stdout: string,
    browser: string,
    rate: 'native' | number
): Run {
    const lines = stdout.split('\n')
    const provenanceLine = lines.find((line) =>
        line.startsWith('qualification provenance')
    )
    const provenance = provenanceLine
        ? parseProvenance(
              provenanceLine.replace('qualification provenance; ', '')
          )
        : {}
    const cases: CaseResult[] = []
    for (let i = 0; i < lines.length; i++) {
        const m =
            /^(PASS|FAIL|KNOWN|SKIP) (qualification:[A-Za-z0-9_]+)(?: \((\d+) ms\))?/.exec(
                lines[i] ?? ''
            )
        if (!m) continue
        let detail = ''
        for (
            let j = i + 1;
            j < lines.length && /^\s+\S/.test(lines[j] ?? '');
            j++
        ) {
            detail += `${(lines[j] ?? '').trim()}\n`
        }
        detail = detail.trim()
        const json = /; json=(\{.*\})\s*$/m.exec(detail)
        let data: CaseData | null = null
        if (json) {
            try {
                data = JSON.parse(json[1] as string) as CaseData
            } catch {
                data = null
            }
        }
        cases.push({
            id: m[2] as string,
            status: m[1] as CaseResult['status'],
            ms: Number(m[3] ?? 0),
            detail,
            data,
        })
    }
    const summary =
        lines.find((line) => /\d+ passed, \d+ failed/.test(line)) ?? ''
    return { browser, rate, provenance, cases, summary }
}

/** What a report must satisfy to count as evidence; empty when it does. */
export function validate(run: Run, minBeds = 6): string[] {
    const problems: string[] = []
    const where = `${run.browser} ${run.rate === 'native' ? 'native' : `simulated ${run.rate} Hz`}`
    if (run.cases.length === 0)
        problems.push(`${where}: no qualification case ran`)
    for (const c of run.cases) {
        if (c.status !== 'PASS')
            problems.push(
                `${where}: ${c.id} is ${c.status}: ${c.detail.slice(0, 160)}`
            )
    }
    const beds = new Set<string>()
    for (const c of run.cases) {
        if (!c.data) continue
        beds.add(c.data.bed)
        const label = c.data.refresh
        const wanted =
            run.rate === 'native' ? 'native' : `simulated-${run.rate}`
        if (label !== wanted)
            problems.push(
                `${where}: ${c.id} reports refresh "${label}", expected "${wanted}"`
            )
        if (c.data.tier !== 'production-proxy')
            problems.push(`${where}: ${c.id} has tier "${c.data.tier}"`)
        for (const [name, m] of Object.entries(c.data.metrics)) {
            if (m.samples < MIN_SAMPLES) {
                problems.push(
                    `${where}: ${c.id} ${name} has ${m.samples} samples, need ${MIN_SAMPLES}`
                )
            }
            if (!(m.p50 <= m.p95 && m.p95 <= m.max)) {
                problems.push(
                    `${where}: ${c.id} ${name} is not ordered (p50 ${m.p50}, p95 ${m.p95}, max ${m.max})`
                )
            }
        }
    }
    // the release metric's authoritative source is the layout drive (take/move/release)
    const driveRelease = run.cases.some(
        (c) =>
            c.data?.bed === 'drag-reorder' &&
            c.data.metrics.release_to_first_moving_frame_ms
    )
    if (!driveRelease) {
        problems.push(
            `${where}: no release_to_first_moving_frame_ms from the layout-drive bed (drag-reorder)`
        )
    }
    if (beds.size < minBeds)
        problems.push(
            `${where}: ${beds.size} beds measured, need ${minBeds} (${[...beds].join(', ')})`
        )
    const frame = run.provenance.frame_rate ?? ''
    if (run.rate !== 'native' && !frame.startsWith('simulated')) {
        problems.push(
            `${where}: the provenance line does not say simulated (${frame})`
        )
    }
    if (!(run.provenance.artifact ?? '').startsWith('packed tarballs')) {
        problems.push(
            `${where}: not run against the packed artifact (${run.provenance.artifact})`
        )
    }
    return problems
}

const f = (n: number): string => n.toFixed(2)

export interface Report {
    command: string
    generated: string
    runs: Run[]
}

export function renderMarkdown(report: Report): string {
    const out: string[] = []
    out.push('# Production proxy report (4.C)', '')
    out.push(`Generated ${report.generated}.`, '')
    out.push(`Command: \`${report.command}\``, '')
    out.push(
        '**Tier: production proxy.** Wall-clock numbers from the production build of the packed artifact (the installed tarballs, not `src`), in headless desktop Chromium and WebKit. They are advisory (G4) and are never a gate. They are not input-to-photon latency and not display presentation, and desktop Playwright WebKit is not Safari on an iPhone. Device qualification is BLOCK: see `packages/layout/NATIVE_QUALITY.md`, "Device qualification".',
        ''
    )
    out.push(
        "**How to read the metrics.** Input is scripted (`HTMLElement.click()`, Playwright's real mouse for drags). Event timestamps are the event's own `timeStamp` where the browser reports it in `performance.now()` time (Chromium) and the time the listener ran otherwise (WebKit, whose native event timestamps use another timebase; its timers are also 1 ms coarse), named per case as `input_timestamp`. `release_to_first_moving_frame_ms` is the first rAF frame whose box differs from the held box: an upper bound, at most one frame late; `release_to_first_dom_write_ms` beside it is the first write of any kind and is not motion. The authoritative source of the release metric is the layout-drive bed (`drag-reorder`: `take`, `move`, `release`); `swipe-actions` is a core `follow` row, labelled as such.",
        ''
    )
    out.push(
        '**Simulated refresh.** Runs labelled "simulated N Hz" replace `requestAnimationFrame` by a timer-driven pseudo-vsync (the runner\'s `--frame-rate`): they show cadence arithmetic and script cost at that rate, not what any 120 Hz screen or Safari delivers.',
        ''
    )
    for (const run of report.runs) {
        const refresh =
            run.rate === 'native'
                ? 'native browser rAF'
                : `**simulated ${run.rate} Hz**`
        out.push(`## ${run.provenance.browser ?? run.browser}, ${refresh}`, '')
        out.push(
            `revision \`${(run.provenance.revision ?? '').slice(0, 24)}\`; ${run.provenance.artifact ?? ''}; mode ${run.provenance.mode ?? ''}; ${run.provenance.os ?? ''}; load1 ${run.provenance.load1 ?? ''}`,
            ''
        )
        out.push(
            '| Bed | Metric | Samples | p50 ms | p95 ms | max ms |',
            '|---|---|---:|---:|---:|---:|'
        )
        for (const c of run.cases) {
            if (!c.data) continue
            for (const [name, m] of Object.entries(c.data.metrics)) {
                out.push(
                    `| ${c.data.bed} | ${name} | ${m.samples} | ${f(m.p50)} | ${f(m.p95)} | ${f(m.max)} |`
                )
            }
        }
        out.push('')
        const inputs = run.cases.filter(
            (c) =>
                c.data?.metrics.event_to_first_dom_write_ms &&
                c.data.metrics.frame_interval_ms
        )
        if (inputs.length > 0) {
            out.push(
                'Tentative target (informational): event to first DOM write p95 within two observed refresh intervals.',
                '',
                '| Bed | event p95 ms | 2 x median interval ms | within |',
                '|---|---:|---:|---|'
            )
            for (const c of inputs) {
                const e = (c.data as CaseData).metrics
                    .event_to_first_dom_write_ms as Metric
                const i = (c.data as CaseData).metrics
                    .frame_interval_ms as Metric
                out.push(
                    `| ${(c.data as CaseData).bed} | ${f(e.p95)} | ${f(2 * i.p50)} | ${e.p95 <= 2 * i.p50 ? 'yes' : 'no'} |`
                )
            }
            out.push('')
        }
        out.push(`${run.summary}`, '')
    }
    return `${out.join('\n')}\n`
}
