// The device-qualification record (production-grade task 4.C, decision O8):
// every row of NATIVE_QUALITY.md's device table is BLOCK and names the missing
// instrument, no row reads PASS, and the layout README's native-quality claims
// link to it. A claim without evidence is a drift finding; this is its guard.
//
//   node --test tests/release/native_quality.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('../../', import.meta.url)
const read = (path: string): string =>
    readFileSync(fileURLToPath(new URL(path, ROOT)), 'utf8')

export interface DeviceRow {
    row: string
    device: string
    status: string
    missing: string
}

/** The rows of the table under "Device qualification record". */
export function deviceRows(markdown: string): DeviceRow[] {
    const start = markdown.indexOf('## Device qualification record')
    if (start < 0) return []
    const end = markdown.indexOf('\n## ', start + 1)
    const section = markdown.slice(start, end < 0 ? undefined : end)
    const rows: DeviceRow[] = []
    for (const line of section.split('\n')) {
        const cells = line.split('|').map((cell) => cell.trim())
        if (cells.length < 7 || !/^DQ-\d+$/.test(cells[1] ?? '')) continue
        rows.push({
            row: cells[1] as string,
            device: cells[2] as string,
            status: cells[4] as string,
            missing: cells[5] as string,
        })
    }
    return rows
}

/** What the record must satisfy; empty when it does. */
export function recordProblems(markdown: string, readme: string): string[] {
    const problems: string[] = []
    const rows = deviceRows(markdown)
    const need: [string, RegExp][] = [
        ['iPhone ProMotion', /ProMotion/i],
        ['60 Hz iPhone', /60 Hz iPhone/i],
        ['240 fps camera', /240 fps/i],
    ]
    for (const [label, pattern] of need) {
        if (!rows.some((row) => pattern.test(row.device)))
            problems.push(`no device row for ${label}`)
    }
    for (const row of rows) {
        if (row.status !== 'BLOCK')
            problems.push(`${row.row} reads "${row.status}", not BLOCK`)
        if (row.missing.length < 12)
            problems.push(`${row.row} does not name the missing instrument`)
    }
    const start = markdown.indexOf('## Device qualification record')
    const end = markdown.indexOf('\n## ', start + 1)
    const section =
        start < 0 ? '' : markdown.slice(start, end < 0 ? undefined : end)
    if (/\|\s*PASS\s*\|/.test(section)) problems.push('a table cell reads PASS')
    if (!readme.includes('NATIVE_QUALITY.md#device-qualification-record')) {
        problems.push(
            'the layout README does not link to the device qualification record'
        )
    }
    return problems
}

const markdown = read('packages/layout/NATIVE_QUALITY.md')
const readme = read('packages/layout/README.md')

test('the device record has the three rows, every one BLOCK with its missing instrument, linked from the README', () => {
    assert.equal(deviceRows(markdown).length, 3)
    assert.deepEqual(recordProblems(markdown, readme), [])
})

test('negative control: a PASS row fails', () => {
    const passed = markdown.replace(
        /\| BLOCK \| A 60 Hz iPhone/,
        '| PASS | A 60 Hz iPhone'
    )
    assert.notEqual(passed, markdown)
    assert.match(recordProblems(passed, readme).join('\n'), /DQ-2 reads "PASS"/)
})

test('negative control: a row without a missing instrument, and a missing README link, fail', () => {
    const bare = markdown.replace(
        /\| BLOCK \| A 240 fps camera and a rig[^|]*\|/,
        '| BLOCK | n/a |'
    )
    assert.match(
        recordProblems(bare, readme).join('\n'),
        /DQ-3 does not name the missing instrument/
    )
    assert.match(
        recordProblems(
            markdown,
            readme.replace(
                'NATIVE_QUALITY.md#device-qualification-record',
                'NATIVE_QUALITY.md'
            )
        ).join('\n'),
        /does not link/
    )
})

test('negative control: a missing device row fails', () => {
    const fewer = markdown.replace(/\| DQ-3 \|[^\n]*\n/, '')
    assert.match(
        recordProblems(fewer, readme).join('\n'),
        /no device row for 240 fps camera/
    )
})
