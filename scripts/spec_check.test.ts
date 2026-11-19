// Negative controls of the spec consistency check (production-grade task 2.C):
// each test damages an in-memory copy of the real inputs the way a careless
// change would, and the check must name the damaged rule. The first test is the
// positive control: the checked-in rules, findings and tests are consistent.
//
//   node --test scripts/spec_check.test.ts
import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
    browserExports,
    checkSpec,
    type Finding,
    type Inputs,
    loadInputs,
    type Rule,
    units,
} from './spec_check.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const real = loadInputs(root)

/** A deep copy of the inputs, so a test can damage it freely. */
function copy(): Inputs {
    return {
        architecture: real.architecture,
        rules: structuredClone(real.rules) as Rule[],
        findings: structuredClone(real.findings) as Finding[],
        read: real.read,
    }
}

function failuresFor(failures: string[], id: string): string[] {
    return failures.filter((line) => line.startsWith(`${id}:`))
}

/** A rule with at least one vitest row, to damage. */
function ruleWith(kind: 'vitest' | 'browser', input: Inputs): Rule {
    const rule = input.rules.find((candidate) =>
        candidate.rows.some((row) => kind in row)
    )
    assert.ok(rule, `no rule with a ${kind} row`)
    return rule
}

test('positive control: the checked-in spec is consistent', () => {
    assert.deepEqual(checkSpec(real), [])
})

test('the inventory is not trivial', () => {
    assert.ok(real.rules.length >= 200)
    assert.ok(real.findings.length >= 1)
    assert.ok(units(real.architecture).length >= 300)
})

test('a deleted mapping fails, naming the rule', () => {
    const input = copy()
    const rule = ruleWith('vitest', input)
    rule.rows = []
    const failures = checkSpec(input)
    assert.equal(failuresFor(failures, rule.id).length, 1, failures.join('\n'))
    assert.match(failures.join('\n'), /no rows and no finding/)
})

test('a missing rows entry fails', () => {
    const input = copy()
    const rule = ruleWith('vitest', input)
    delete (rule as Partial<Rule>).rows
    const failures = checkSpec(input)
    assert.equal(failuresFor(failures, rule.id).length, 1, failures.join('\n'))
})

test('a deleted rule leaves its normative unit uncovered', () => {
    const input = copy()
    const strong = input.rules.findIndex((rule) =>
        /\b(must|never|exactly)\b/i.test(rule.quote)
    )
    assert.ok(strong >= 0)
    const [removed] = input.rules.splice(strong, 1)
    assert.ok(removed)
    const failures = checkSpec(input)
    assert.ok(
        failures.some((line) => /normative unit has no rule/.test(line)),
        failures.join('\n')
    )
})

test('a drifted quote fails, naming the rule', () => {
    const input = copy()
    const rule = ruleWith('vitest', input)
    const head = rule.quote.slice(0, rule.quote.indexOf(' ', 20))
    input.architecture = input.architecture.replace(head, `${head} (reworded)`)
    const failures = checkSpec(input)
    assert.ok(
        failuresFor(failures, rule.id).some((line) =>
            /quote is no longer in ARCHITECTURE\.md/.test(line)
        ),
        failures.join('\n')
    )
})

test('a renamed test title fails, naming the rule', () => {
    const input = copy()
    const rule = ruleWith('vitest', input)
    const row = rule.rows.find((candidate) => 'vitest' in candidate)
    assert.ok(row && 'vitest' in row)
    const title = row.name.split('${')[0] ?? ''
    const file = row.vitest
    input.read = (path) => {
        const text = real.read(path)
        return path === file && text !== null
            ? text.split(title).join(`${title.slice(0, 8)}~renamed~`)
            : text
    }
    const failures = checkSpec(input)
    assert.ok(
        failuresFor(failures, rule.id).some((line) =>
            /title not found/.test(line)
        ),
        failures.join('\n')
    )
})

test('a missing vitest file fails, naming the rule', () => {
    const input = copy()
    const rule = ruleWith('vitest', input)
    const row = rule.rows.find((candidate) => 'vitest' in candidate)
    assert.ok(row && 'vitest' in row)
    const file = row.vitest
    input.read = (path) => (path === file ? null : real.read(path))
    const failures = checkSpec(input)
    assert.ok(
        failuresFor(failures, rule.id).some((line) =>
            /vitest file is missing/.test(line)
        ),
        failures.join('\n')
    )
})

test('a missing browser case fails, naming the rule', () => {
    const input = copy()
    const rule = ruleWith('browser', input)
    const row = rule.rows.find((candidate) => 'browser' in candidate)
    assert.ok(row && 'browser' in row)
    const [module, name] = row.browser.split(':')
    assert.ok(module && name)
    input.read = (path) => {
        const text = real.read(path)
        return path === `tests/browser/cases/${module}.ts` && text !== null
            ? text.replace(
                  new RegExp(`export (async )?function ${name}\\b`),
                  'function removed'
              )
            : text
    }
    const failures = checkSpec(input)
    assert.ok(
        failuresFor(failures, rule.id).some((line) =>
            /is not exported/.test(line)
        ),
        failures.join('\n')
    )
})

test('a browser case that never existed fails', () => {
    const input = copy()
    const rule = ruleWith('browser', input)
    rule.rows.push({ browser: 'layout_ops:NO_SUCH_CASE' })
    const failures = checkSpec(input)
    assert.ok(
        failuresFor(failures, rule.id).some((line) =>
            /NO_SUCH_CASE/.test(line)
        ),
        failures.join('\n')
    )
})

test('a re-exported browser case is found through the re-export', () => {
    const names = browserExports('layout_ops', real.read)
    assert.ok(names?.has('L_OPS_ZERO_SYNC'), 're-export of layout_contracts')
    assert.ok(names?.has('L_OPS_1'), 'own export')
})

test('duplicate and out-of-order ids fail', () => {
    const duplicate = copy()
    const [first, second] = duplicate.rules
    assert.ok(first && second)
    second.id = first.id
    assert.ok(
        checkSpec(duplicate).some((line) => /duplicate rule id/.test(line))
    )

    const swapped = copy()
    const a = swapped.rules[5]
    const b = swapped.rules[6]
    assert.ok(a && b)
    swapped.rules[5] = b
    swapped.rules[6] = a
    const failures = checkSpec(swapped)
    assert.ok(
        failures.some((line) =>
            /out of document order|must be numbered/.test(line)
        ),
        failures.join('\n')
    )
})

/**
 * A copy whose first finding's first rule is emptied: the controls build the
 * empty rule they need instead of relying on one in the checked-in spec.
 */
function withEmptyListedRule(): {
    input: Inputs
    finding: Finding
    rule: Rule
} {
    const input = copy()
    const finding = input.findings.find((f) => (f.rules ?? []).length > 0)
    assert.ok(finding)
    const rule = input.rules.find((r) => r.id === finding.rules![0])
    assert.ok(rule)
    rule.rows = []
    rule.note = `finding ${finding.id}`
    finding.status = 'open'
    return { input, finding, rule }
}

test('an empty rule is allowed only when a finding lists it', () => {
    const { input, rule } = withEmptyListedRule()
    // listed by an open finding: excused
    assert.deepEqual(failuresFor(checkSpec(input), rule.id), [])
    // the finding stops listing the rule: the empty rule is no longer excused
    for (const each of input.findings) {
        each.rules = (each.rules ?? []).filter((id) => id !== rule.id)
    }
    const failures = checkSpec(input)
    assert.ok(
        failuresFor(failures, rule.id).some((line) =>
            /no finding lists this rule/.test(line)
        ),
        failures.join('\n')
    )
})

test('a quote shorter than 40 characters fails', () => {
    const input = copy()
    const rule = ruleWith('vitest', input)
    rule.quote = rule.quote.slice(0, 30)
    const failures = checkSpec(input)
    assert.ok(
        failuresFor(failures, rule.id).some((line) =>
            /shorter than 40/.test(line)
        ),
        failures.join('\n')
    )
})

test('a finding without a dated ruling fails', () => {
    const input = copy()
    input.findings[0] = { ...input.findings[0]!, ruling: 'later' }
    const failures = failuresFor(checkSpec(input), input.findings[0]!.id)
    assert.ok(
        failures.some((line) => line.includes('dated ruling')),
        failures.join('\n')
    )
})

test('a resolved finding whose rule has no rows fails', () => {
    const { input, finding, rule } = withEmptyListedRule()
    finding.status = 'resolved'
    const failures = failuresFor(checkSpec(input), rule.id)
    assert.ok(
        failures.some((line) => line.includes('is resolved but')),
        failures.join('\n')
    )
})

test('a rule may cite several recorded mutants; each citation must name a mutant line', (t) => {
    const log = '.trace/ani_production_grade/p3f_terminal_mutants.log'
    if (real.read(log) === null) {
        t.skip('the evidence logs are not in this checkout')
        return
    }
    const input = copy()
    const rule = ruleWith('vitest', input)
    rule.mutation = [`${log}:8`, `${log}:8`]
    assert.deepEqual(failuresFor(checkSpec(input), rule.id), [])
    // line 9 of the log is a failing row, not a mutant
    rule.mutation = [`${log}:8`, `${log}:9`]
    const failures = failuresFor(checkSpec(input), rule.id)
    assert.equal(failures.length, 1, failures.join('\n'))
    assert.match(failures[0] ?? '', /is not a recorded mutant/)
    rule.mutation = [`${log}:8`, 'no-line']
    assert.match(
        failuresFor(checkSpec(input), rule.id).join('\n'),
        /mutation must be <log path>:<line>/
    )
})
