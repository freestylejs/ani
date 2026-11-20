// Spec consistency check (production-grade task 2.C, logic W6).
//
//   node scripts/spec_check.ts
//
// packages/layout/ARCHITECTURE.md sections 4 to 10 are the top authority. Every
// normative unit of them (a bullet, a paragraph or a table row) carries a rule
// id in packages/layout/spec/rows.json, which names the test rows that pin it.
// A rule with no test is a finding in spec/findings.json, never a silent gap.
//
// Failures (one line each, led by the rule id):
//   1. a unit that contains a strong normative keyword (must, never, exactly,
//      always, throw(s), first, start(s)) is covered by no rule quote;
//   2. a rule quote is no longer in ARCHITECTURE.md, is ambiguous, or sits in
//      another section than the rule's id says;
//   3. a rule has no rows and is not listed in a finding;
//   4. a vitest file is missing, or the named title does not occur in it;
//   5. a browser module:CASE is not exported by tests/browser/cases/<module>.ts
//      (re-exports are followed);
//   6. ids are duplicated, malformed, or out of document order.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Row = { vitest: string; name: string } | { browser: string }

export interface Rule {
    id: string
    section: string
    quote: string
    rows: Row[]
    fit?: 'direct' | 'topic'
    oracle?: string
    /** `<log path>:<line>` of a recorded mutant, or several when one mutant cannot challenge every claim of the rule. */
    mutation?: string | string[]
    note?: string
}

export interface Finding {
    id: string
    kind:
        | 'missing-test'
        | 'contradiction'
        | 'looser-tolerance'
        | 'missing-implementation'
    detail: string
    owner: string
    rules?: string[]
    /** `open` (its owner's task is pending) or `resolved` (its rules are mapped). */
    status: 'open' | 'resolved'
    /** The director's dated ruling: `YYYY-MM-DD: …`. */
    ruling: string
}

export interface Inputs {
    architecture: string
    rules: Rule[]
    findings: Finding[]
    /** Text of a repo-relative file, or null when it does not exist. */
    read: (path: string) => string | null
}

const FINDING_KINDS = new Set([
    'missing-test',
    'contradiction',
    'looser-tolerance',
    'missing-implementation',
])
const STRONG = /\b(must|never|exactly|always|throws?|first|starts?)\b/i
const MIN_QUOTE = 40
const EXCERPT = 90

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim()

export interface Unit {
    section: string
    line: number
    text: string
}

/**
 * The normative units of sections 4 to 10: bullets, paragraphs and table rows
 * of the document, code fences skipped, each under its subsection number.
 */
export function units(architecture: string): Unit[] {
    const lines = architecture.split('\n')
    const start = lines.findIndex((line) => line.startsWith('## 4.'))
    const end = lines.findIndex((line) => line.startsWith('## 11.'))
    const out: Unit[] = []
    if (start < 0 || end < 0) return out
    let section = ''
    let fence = false
    let buffer: string[] = []
    let bufferStart = 0
    const flush = (): void => {
        if (buffer.length > 0) {
            out.push({
                section,
                line: bufferStart,
                text: normalize(buffer.join(' ')),
            })
        }
        buffer = []
        bufferStart = 0
    }
    for (let i = start; i < end; i++) {
        const line = lines[i] ?? ''
        if (line.startsWith('```')) {
            flush()
            fence = !fence
            continue
        }
        if (fence) continue
        const heading = /^(#{2,3}) (\d+(?:\.\d+)?)\b/.exec(line)
        if (heading) {
            flush()
            section = heading[2] ?? ''
            continue
        }
        if (line.trim() === '') {
            flush()
            continue
        }
        if (line.startsWith('|')) {
            flush()
            if (/^\|[-: |]+\|$/.test(line)) continue
            out.push({ section, line: i + 1, text: normalize(line) })
            continue
        }
        if (/^\s*([-*]|\d+\.)\s/.test(line) && buffer.length > 0) flush()
        if (buffer.length === 0) bufferStart = i + 1
        buffer.push(line.trim())
    }
    flush()
    return out
}

/** Names a browser case module exports, following its re-exports. */
export function browserExports(
    module: string,
    read: (path: string) => string | null,
    seen: Set<string> = new Set()
): Set<string> | null {
    if (seen.has(module)) return new Set()
    seen.add(module)
    const source = read(`tests/browser/cases/${module}.ts`)
    if (source === null) return null
    const names = new Set<string>()
    for (const m of source.matchAll(
        /^export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/gm
    )) {
        names.add(m[1] ?? '')
    }
    for (const m of source.matchAll(
        /^export\s*\{([^}]*)\}(?:\s*from\s*'([^']+)')?/gm
    )) {
        for (const part of (m[1] ?? '').split(',')) {
            const name = part
                .trim()
                .split(/\s+as\s+/)
                .pop()
                ?.trim()
            if (name) names.add(name)
        }
    }
    for (const m of source.matchAll(/^export\s*\*\s*from\s*'\.\/([^']+)'/gm)) {
        const inner = browserExports(m[1] ?? '', read, seen)
        if (inner) for (const name of inner) names.add(name)
    }
    return names
}

/** The title as it can be searched for: up to the first template hole. */
function searchable(name: string): string {
    const hole = name.indexOf('${')
    return hole >= 0 ? name.slice(0, hole) : name
}

/** Every failure of the spec check, one line each. */
export function checkSpec(input: Inputs): string[] {
    const failures: string[] = []
    const { architecture, rules, findings, read } = input
    const fail = (id: string, message: string): void => {
        failures.push(`${id}: ${message}`)
    }
    const flat = normalize(architecture)
    const parsed = units(architecture)

    // findings
    const findingIds = new Set<string>()
    const listed = new Map<string, string[]>()
    for (const finding of findings) {
        if (findingIds.has(finding.id)) fail(finding.id, 'duplicate finding id')
        findingIds.add(finding.id)
        if (!FINDING_KINDS.has(finding.kind)) {
            fail(finding.id, `unknown finding kind "${finding.kind}"`)
        }
        if (!finding.detail || !finding.owner) {
            fail(finding.id, 'a finding needs a detail and an owner')
        }
        if (finding.status !== 'open' && finding.status !== 'resolved') {
            fail(finding.id, 'a finding is open or resolved')
        }
        if (!/^\d{4}-\d{2}-\d{2}: \S/.test(finding.ruling ?? '')) {
            fail(finding.id, 'a finding needs a dated ruling ("YYYY-MM-DD: …")')
        }
        for (const id of finding.rules ?? []) {
            const into = listed.get(id) ?? []
            into.push(finding.id)
            listed.set(id, into)
        }
    }

    // ids: shape, uniqueness, document order
    const ids = new Set<string>()
    const next = new Map<string, number>()
    let previousOffset = -1
    for (const rule of rules) {
        const shape = /^§(\d+(?:\.\d+)?)-(\d{2,})$/.exec(rule.id)
        if (!shape) {
            fail(rule.id, 'id is not of the form §<section>-<nn>')
            continue
        }
        if (ids.has(rule.id)) fail(rule.id, 'duplicate rule id')
        ids.add(rule.id)
        if (shape[1] !== rule.section) {
            fail(rule.id, `id section differs from section "${rule.section}"`)
        }
        const n = Number(shape[2])
        const expected = (next.get(rule.section) ?? 0) + 1
        if (n !== expected) {
            fail(
                rule.id,
                `ids of §${rule.section} must be numbered 01.. in order (expected ${String(
                    expected
                ).padStart(2, '0')})`
            )
        }
        next.set(rule.section, Math.max(n, expected))
    }

    // quote: present, unique, long enough, in its own section, document order
    const covered = new Set<number>()
    for (const rule of rules) {
        const quote = normalize(rule.quote ?? '')
        if (quote.length < MIN_QUOTE) {
            fail(rule.id, `quote shorter than ${MIN_QUOTE} characters`)
            continue
        }
        const at = flat.indexOf(quote)
        if (at < 0) {
            fail(rule.id, `quote is no longer in ARCHITECTURE.md: "${quote}"`)
            continue
        }
        if (flat.indexOf(quote, at + 1) >= 0) {
            fail(rule.id, `quote occurs more than once: "${quote}"`)
        }
        if (at <= previousOffset) {
            fail(rule.id, 'rule is out of document order')
        }
        previousOffset = Math.max(previousOffset, at)
        // a unit shorter than a quote's minimum may run on into the next one
        const holder = parsed.findIndex(
            (unit) =>
                unit.text.includes(quote) ||
                (unit.text.length < MIN_QUOTE && quote.startsWith(unit.text))
        )
        if (holder < 0) {
            fail(rule.id, 'quote is not inside one normative unit of §4–§10')
            continue
        }
        covered.add(holder)
        const unit = parsed[holder]
        if (unit && unit.section !== rule.section) {
            fail(
                rule.id,
                `quote sits in §${unit.section}, not in §${rule.section}`
            )
        }
    }

    // 1. every strongly normative unit has a rule
    parsed.forEach((unit, index) => {
        const keyword = STRONG.exec(unit.text)
        if (keyword && !covered.has(index)) {
            failures.push(
                `§${unit.section}@L${unit.line}: normative unit has no rule ("${keyword[1]}"): ${unit.text.slice(0, EXCERPT)}`
            )
        }
    })

    // 3-5. rows
    const text = new Map<string, string | null>()
    const file = (path: string): string | null => {
        if (!text.has(path)) text.set(path, read(path))
        return text.get(path) ?? null
    }
    const exportsCache = new Map<string, Set<string> | null>()
    const resolved = new Set(
        findings.filter((f) => f.status === 'resolved').map((f) => f.id)
    )
    for (const rule of rules) {
        if (rule.rows === undefined || !Array.isArray(rule.rows)) {
            fail(rule.id, 'rule has no rows entry')
            continue
        }
        if (rule.rows.length === 0) {
            const by = listed.get(rule.id) ?? []
            for (const id of by) {
                if (resolved.has(id))
                    fail(
                        rule.id,
                        `finding ${id} is resolved but the rule has no rows`
                    )
            }
            if (by.length === 0) {
                fail(rule.id, 'no rows and no finding lists this rule')
            } else if (
                !by.every((id) => (rule.note ?? '').includes(`finding ${id}`))
            ) {
                fail(rule.id, `note must name "finding ${by.join(', ')}"`)
            }
        }
        for (const row of rule.rows) {
            const keys = Object.keys(row)
            if ('vitest' in row) {
                if (
                    keys.some((k) => k !== 'vitest' && k !== 'name') ||
                    typeof row.name !== 'string' ||
                    row.name.length === 0
                ) {
                    fail(rule.id, `malformed vitest row ${JSON.stringify(row)}`)
                    continue
                }
                const source = file(row.vitest)
                if (source === null) {
                    fail(rule.id, `vitest file is missing: ${row.vitest}`)
                } else if (!source.includes(searchable(row.name))) {
                    fail(
                        rule.id,
                        `title not found in ${row.vitest}: "${row.name}"`
                    )
                }
            } else if ('browser' in row) {
                const [module, name, ...rest] = String(row.browser).split(':')
                if (keys.length !== 1 || !module || !name || rest.length > 0) {
                    fail(
                        rule.id,
                        `malformed browser row ${JSON.stringify(row)}`
                    )
                    continue
                }
                if (!exportsCache.has(module)) {
                    exportsCache.set(module, browserExports(module, read))
                }
                const names = exportsCache.get(module)
                if (names === null || names === undefined) {
                    fail(
                        rule.id,
                        `browser module is missing: tests/browser/cases/${module}.ts`
                    )
                } else if (!names.has(name)) {
                    fail(
                        rule.id,
                        `browser case ${module}:${name} is not exported by tests/browser/cases/${module}.ts`
                    )
                }
            } else {
                fail(
                    rule.id,
                    `row is neither vitest nor browser: ${JSON.stringify(row)}`
                )
            }
        }
        for (const mutation of [rule.mutation ?? []].flat()) {
            const m = /^(.+):(\d+)$/.exec(mutation)
            if (m) {
                const log = file(m[1] ?? '')
                // Evidence logs live in .trace, which a checkout may not carry.
                if (log !== null) {
                    const line = log.split('\n')[Number(m[2]) - 1]
                    if (line === undefined || !/mutant/i.test(line)) {
                        fail(
                            rule.id,
                            `mutation line ${mutation} is not a recorded mutant`
                        )
                    }
                }
            } else {
                fail(rule.id, `mutation must be <log path>:<line>: ${mutation}`)
            }
        }
    }

    // findings reference real rules, and every finding is used
    for (const finding of findings) {
        if (!(finding.rules ?? []).length) {
            fail(finding.id, 'finding lists no rule')
        }
        for (const id of finding.rules ?? []) {
            if (!ids.has(id)) fail(finding.id, `lists unknown rule ${id}`)
        }
    }
    return failures
}

export function loadInputs(root: string): Inputs {
    const json = <T>(path: string): T =>
        JSON.parse(readFileSync(join(root, path), 'utf8')) as T
    return {
        architecture: readFileSync(
            join(root, 'packages/layout/ARCHITECTURE.md'),
            'utf8'
        ),
        rules: json<Rule[]>('packages/layout/spec/rows.json'),
        findings: json<Finding[]>('packages/layout/spec/findings.json'),
        read: (path) => {
            const full = join(root, path)
            return existsSync(full) ? readFileSync(full, 'utf8') : null
        },
    }
}

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const started = performance.now()
    const input = loadInputs(root)
    const failures = checkSpec(input)
    const ms = Math.round(performance.now() - started)
    for (const line of failures) process.stderr.write(`${line}\n`)
    const empty = input.rules.filter((rule) => rule.rows.length === 0).length
    const summary = `spec_check: ${input.rules.length} rules, ${
        input.rules.length - empty
    } mapped, ${empty} finding-only, ${input.findings.length} findings, ${ms} ms`
    if (failures.length > 0) {
        process.stderr.write(`${summary}; ${failures.length} failure(s)\n`)
        process.exit(1)
    }
    process.stdout.write(`${summary}\n`)
}
