// The proxy report's own checks (production-grade task 4.C): what a report must
// satisfy to count as evidence, with negative controls on parsed runner output.
//
//   node --test tests/browser/qualification_report.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import {
    type Metric,
    parseRun,
    renderMarkdown,
    validate,
} from './qualification_report_lib.ts'

const metric = (samples: number): Metric => ({
    unit: 'ms',
    samples,
    p50: 1,
    p95: 2,
    max: 3,
})

/**
 * The real shape of a run: nine cases over eight distinct beds, because the
 * switch bed has two cases (`RAF_CADENCE_PROXY` and `EVENT_DOM_RESPONSE_PROXY`).
 * `beds` is the number of distinct beds, `duplicates` the extra cases of the
 * switch bed (cases = beds + duplicates). The gate counts beds, never cases.
 */
const BEDS = [
    'switch',
    'drag-reorder',
    'folder',
    'card',
    'ios-app-folder',
    'swipe-actions',
    'app-store',
    'messages-menu',
] as const

function output(
    options: {
        rate?: 'native' | number
        samples?: number
        artifact?: string
        frame?: string
        status?: string
        beds?: number
        duplicates?: number
        drive?: boolean
    } = {}
): string {
    const rate = options.rate ?? 'native'
    const beds = options.beds ?? BEDS.length
    const ids = [
        ...BEDS.slice(0, beds),
        ...Array.from({ length: options.duplicates ?? 1 }, () => BEDS[0]),
    ]
    const lines = [
        `qualification provenance; revision=abc123; artifact=${options.artifact ?? 'packed tarballs installed in /tmp/consumer'}; mode=production; frame_rate=${options.frame ?? (rate === 'native' ? 'native browser rAF' : `simulated ${rate} Hz (timer-driven rAF replacement, not display presentation)`)}; browser=chromium 140; os=darwin arm64; load1=1`,
    ]
    ids.forEach((id, i) => {
        // `drag-reorder` is the layout-drive drag, the release metric's source
        const drive = id === 'drag-reorder' && options.drive !== false
        const data = {
            bed: id === 'drag-reorder' && !drive ? 'drag-reorder-x' : id,
            scene: 's',
            tier: 'production-proxy',
            refresh: rate === 'native' ? 'native' : `simulated-${rate}`,
            metrics: {
                event_to_first_dom_write_ms: metric(options.samples ?? 30),
                ...(drive
                    ? { release_to_first_moving_frame_ms: metric(30) }
                    : {}),
                frame_interval_ms: metric(390),
            },
        }
        lines.push(
            `${options.status ?? 'PASS'} qualification:CASE_${i} (100 ms)`,
            `    bed=${data.bed}; tier=x; json=${JSON.stringify(data)}`
        )
    })
    lines.push(
        `${ids.length} passed, 0 failed, 0 known failures, 0 skipped (1.0 s)`
    )
    return lines.join('\n')
}

test('a report of nine cases over eight beds, 30 samples, packed, with the layout-drive release metric, passes', () => {
    const run = parseRun(output(), 'chromium', 'native')
    assert.equal(run.cases.length, 9)
    assert.equal(new Set(run.cases.map((c) => c.data?.bed)).size, 8)
    assert.deepEqual(validate(run), [])
    assert.deepEqual(
        validate(parseRun(output({ rate: 120 }), 'chromium', 120)),
        []
    )
})

test('negative control: 29 samples fail', () => {
    const problems = validate(
        parseRun(output({ samples: 29 }), 'chromium', 'native')
    )
    assert.match(problems.join('\n'), /has 29 samples, need 30/)
})

test('negative control: a simulated run that does not say simulated fails, in the provenance and in a case', () => {
    const noLabel = validate(
        parseRun(
            output({ rate: 120, frame: 'native browser rAF' }),
            'chromium',
            120
        )
    )
    assert.match(noLabel.join('\n'), /does not say simulated/)
    const mislabelled = parseRun(output({ rate: 120 }), 'chromium', 'native')
    assert.match(
        validate(mislabelled).join('\n'),
        /reports refresh "simulated-120", expected "native"/
    )
})

test('negative control: a source-bundle run, a failed case and too few beds fail', () => {
    assert.match(
        validate(
            parseRun(
                output({ artifact: 'tests/browser source bundle' }),
                'chromium',
                'native'
            )
        ).join('\n'),
        /not run against the packed artifact/
    )
    assert.match(
        validate(
            parseRun(output({ status: 'FAIL' }), 'chromium', 'native')
        ).join('\n'),
        /is FAIL/
    )
    assert.match(
        validate(parseRun(output({ beds: 4 }), 'chromium', 'native')).join(
            '\n'
        ),
        /4 beds measured, need 8/
    )
})

test('negative control: seven distinct beds fail, even when nine cases ran (cases are not beds)', () => {
    const seven = validate(parseRun(output({ beds: 7 }), 'chromium', 'native'))
    assert.match(seven.join('\n'), /7 beds measured, need 8/)
    const nineCases = parseRun(
        output({ beds: 7, duplicates: 2 }),
        'chromium',
        'native'
    )
    assert.equal(nineCases.cases.length, 9)
    assert.match(
        validate(nineCases).join('\n'),
        /7 beds measured, need 8 \(switch, drag-reorder, folder, card, ios-app-folder, swipe-actions, app-store\)/
    )
})

test('negative control: no release metric from the layout-drive bed fails', () => {
    const problems = validate(
        parseRun(output({ drive: false }), 'chromium', 'native')
    )
    assert.match(
        problems.join('\n'),
        /no release_to_first_moving_frame_ms from the layout-drive bed/
    )
})

test('the markdown names the tier, the simulated refresh and the device BLOCK', () => {
    const runs = [
        parseRun(output(), 'chromium', 'native'),
        parseRun(output({ rate: 120 }), 'chromium', 120),
    ]
    const markdown = renderMarkdown({ command: 'cmd', generated: 'now', runs })
    assert.match(markdown, /Tier: production proxy/)
    assert.match(markdown, /simulated 120 Hz/)
    assert.match(markdown, /Device qualification is BLOCK/)
    assert.match(markdown, /an upper bound, at most one frame late/)
    assert.match(markdown, /swipe-actions` is a core `follow` row/)
    assert.match(markdown, /\| switch \| event_to_first_dom_write_ms \| 30 \|/)
})
