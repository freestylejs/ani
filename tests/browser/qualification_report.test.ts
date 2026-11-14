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

function output(
    options: {
        rate?: 'native' | number
        samples?: number
        artifact?: string
        frame?: string
        status?: string
        beds?: number
        drive?: boolean
    } = {}
): string {
    const rate = options.rate ?? 'native'
    const lines = [
        `qualification provenance; revision=abc123; artifact=${options.artifact ?? 'packed tarballs installed in /tmp/consumer'}; mode=production; frame_rate=${options.frame ?? (rate === 'native' ? 'native browser rAF' : `simulated ${rate} Hz (timer-driven rAF replacement, not display presentation)`)}; browser=chromium 140; os=darwin arm64; load1=1`,
    ]
    for (let i = 0; i < (options.beds ?? 9); i++) {
        // the last bed is the layout-drive drag, the release metric's source
        const drive = i === (options.beds ?? 9) - 1 && options.drive !== false
        const data = {
            bed: drive ? 'drag-reorder' : `bed${i}`,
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
            `${options.status ?? 'PASS'} qualification:BED_${i} (100 ms)`,
            `    bed=bed${i}; tier=x; json=${JSON.stringify(data)}`
        )
    }
    lines.push(
        `${options.beds ?? 9} passed, 0 failed, 0 known failures, 0 skipped (1.0 s)`
    )
    return lines.join('\n')
}

test('a report of nine beds with 30 samples, packed, with the layout-drive release metric, passes', () => {
    const run = parseRun(output(), 'chromium', 'native')
    assert.equal(run.cases.length, 9)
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
        /4 beds measured, need 9/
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
    assert.match(markdown, /\| bed0 \| event_to_first_dom_write_ms \| 30 \|/)
})
