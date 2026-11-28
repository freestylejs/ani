// The device-qualification record (production-grade task 4.C, decision O8):
// every row of NATIVE_QUALITY.md's device table is BLOCK and names the missing
// instrument, no row reads PASS, and the layout README's native-quality claims
// link to it. A claim without evidence is a drift finding; this is its guard.
// The macOS Tauri host record (Track B, B2) names its host and instrument and
// every row reads a measured status or names what was not measured.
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

// ---- the macOS Tauri host record (Track B, B2) ------------------------------

export interface HostRow {
    row: string
    scene: string
    status: string
}

/** The section under "Tauri host record (macOS)", up to the next heading. */
function hostSection(markdown: string): string {
    const start = markdown.indexOf('## Tauri host record (macOS)')
    if (start < 0) return ''
    const end = markdown.indexOf('\n## ', start + 1)
    return markdown.slice(start, end < 0 ? undefined : end)
}

/** The rows of one table in the host record, keyed by `prefix-N` ids. */
function tableRows(markdown: string, prefix: 'TQ' | 'TB'): HostRow[] {
    const id = new RegExp(`^${prefix}-\\d+$`)
    const rows: HostRow[] = []
    for (const line of hostSection(markdown).split('\n')) {
        const cells = line.split('|').map((cell) => cell.trim())
        if (cells.length < 8 || !id.test(cells[1] ?? '')) continue
        rows.push({
            row: cells[1] as string,
            scene: cells[3] as string,
            status: cells[cells.length - 2] as string,
        })
    }
    return rows
}

/** The cadence rows (TQ). */
export function hostRows(markdown: string): HostRow[] {
    return tableRows(markdown, 'TQ')
}

/** The through-a-block rows (TB). */
export function blockRows(markdown: string): HostRow[] {
    return tableRows(markdown, 'TB')
}

/** Each expected id exactly once, and no other. */
function idProblems(rows: HostRow[], prefix: string, count: number): string[] {
    const problems: string[] = []
    const expected = Array.from(
        { length: count },
        (_, i) => `${prefix}-${i + 1}`
    )
    for (const id of expected) {
        const n = rows.filter((row) => row.row === id).length
        if (n === 0) problems.push(`missing ${id}`)
        if (n > 1) problems.push(`duplicate ${id}`)
    }
    for (const row of rows) {
        if (!expected.includes(row.row)) problems.push(`unknown ${row.row}`)
    }
    return problems
}

/** The record's rows: TQ-1..TQ-18 (cadence) and TB-1..TB-10 (through a block). */
const HOST_ROWS = 18
const BLOCK_ROWS = 10

/** What the host record must satisfy; empty when it does. */
export function hostProblems(markdown: string, readme: string): string[] {
    const section = hostSection(markdown)
    if (!section) return ['no Tauri host record']
    const problems: string[] = []
    const identity: [string, RegExp][] = [
        ['device model', /Mac\d+,\d+/],
        ['macOS build', /macOS \d+(\.\d+)* \(\w+\)/],
        ['WebKit build', /WebKit\s+\d+(\.\d+)+/],
        ['refresh mode', /120 fps|ProMotion/],
        ['DPR', /DPR \d/],
        ['Low Power Mode', /Low\s+Power Mode (off|on)/],
        ['thermal state', /thermal/],
        ['revision', /`[0-9a-f]{8}`/],
        ['instrument', /ScreenCaptureKit/],
        ['calibration', /120 Hz\s+display-link control at [\d.]+/],
    ]
    for (const [label, pattern] of identity) {
        if (!pattern.test(section))
            problems.push(`the record does not name its ${label}`)
    }
    const rows = hostRows(markdown)
    problems.push(...idProblems(rows, 'TQ', HOST_ROWS))
    for (const row of rows) {
        if (!/^(120 Hz|60 Hz|BELOW RULE|NOT MEASURED\b.*)$/.test(row.status))
            problems.push(`${row.row} reads "${row.status}"`)
        if (
            /^(120 Hz|60 Hz|BELOW RULE)$/.test(row.status) &&
            !/`[a-z0-9_]+`/.test(row.scene)
        )
            problems.push(`${row.row} names no scene`)
    }
    const blocks = blockRows(markdown)
    problems.push(...idProblems(blocks, 'TB', BLOCK_ROWS))
    for (const row of blocks) {
        if (!/^(through|holds|start latency)$/.test(row.status))
            problems.push(`${row.row} reads "${row.status}"`)
        if (!/`[a-z0-9_]+`/.test(row.scene))
            problems.push(`${row.row} names no scene`)
    }
    if (/\|\s*PASS\s*\|/.test(section)) problems.push('a host row reads PASS')
    if (!readme.includes('NATIVE_QUALITY.md#tauri-host-record-macos'))
        problems.push(
            'the layout README does not link to the Tauri host record'
        )
    return problems
}

test('the macOS Tauri host record names its host and instrument, and every row is measured or names what is not', () => {
    assert.equal(hostRows(markdown).length, 18)
    assert.equal(blockRows(markdown).length, 10)
    assert.deepEqual(hostProblems(markdown, readme), [])
})

test('negative control: missing and duplicated Tauri qualification rows fail', () => {
    const line = markdown.match(/\| TQ-9 \|[^\n]*\n/)![0]
    assert.match(
        hostProblems(markdown.replace(line, ''), readme).join('\n'),
        /missing TQ-9/
    )
    assert.match(
        hostProblems(markdown.replace(line, line + line), readme).join('\n'),
        /duplicate TQ-9/
    )
    const block = markdown.match(/\| TB-7 \|[^\n]*\n/)![0]
    assert.match(
        hostProblems(markdown.replace(block, ''), readme).join('\n'),
        /missing TB-7/
    )
})

test('negative control: a host row without a measured status, a missing identity field, or a missing README link fails', () => {
    // anchored on the row id, not on a session's numbers
    const vague = markdown.replace(
        /(\| TQ-11 \|[^\n]*\| )120 Hz \|/,
        '$1smooth |'
    )
    assert.notEqual(vague, markdown)
    assert.match(hostProblems(vague, readme).join('\n'), /TQ-11 reads "smooth"/)
    const unjudged = markdown.replace(
        /(\| TB-1 \|[^\n]*\| )through \|/,
        '$1fine |'
    )
    assert.notEqual(unjudged, markdown)
    assert.match(hostProblems(unjudged, readme).join('\n'), /TB-1 reads "fine"/)
    const anonymous = markdown.replace('Mac14,9', 'a MacBook')
    assert.match(hostProblems(anonymous, readme).join('\n'), /device model/)
    assert.match(
        hostProblems(
            markdown,
            readme.replace(
                'NATIVE_QUALITY.md#tauri-host-record-macos',
                'NATIVE_QUALITY.md'
            )
        ).join('\n'),
        /does not link to the Tauri host record/
    )
})
