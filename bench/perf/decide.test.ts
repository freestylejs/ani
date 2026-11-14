// node --test bench/perf/decide.test.ts — the Tier-1 decision rule (decide.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    type Attempt,
    coefficientOfVariation,
    decide,
    median,
    needsRetry,
    type Pair,
    RULE,
    seeded,
    verdict,
} from './decide.ts'

const pairs = (ratios: readonly number[], base = 1): Pair[] =>
    ratios.map((r) => ({ a: base, b: base * r }))

test('median and coefficient of variation', () => {
    assert.equal(median([3, 1, 2]), 2)
    assert.equal(median([4, 1, 3, 2]), 2.5)
    assert.ok(Number.isNaN(median([])))
    assert.equal(coefficientOfVariation([5, 5, 5]), 0)
    assert.equal(coefficientOfVariation([1]), 0)
    // population SD 1 over mean 10
    assert.ok(Math.abs(coefficientOfVariation([9, 11]) - 0.1) < 1e-12)
})

test('the generator is seeded: a decision replays exactly', () => {
    const a = seeded(7)
    const b = seeded(7)
    for (let i = 0; i < 5; i++) assert.equal(a(), b())
    const ratios = pairs([1.2, 1.25, 1.18, 1.3, 1.22])
    assert.deepEqual(decide(ratios, 3), decide(ratios, 3))
})

test('the statistic is the median of paired ratios, not a ratio of medians', () => {
    // load spikes in pairs 3 and 4 inflate both sides of the pair alike; the
    // medians of the sides come from different pairs (ratio of medians 1.01)
    const spiky: Pair[] = [
        { a: 1, b: 1.01 },
        { a: 1, b: 0.99 },
        { a: 5, b: 5.05 },
        { a: 5, b: 4.95 },
        { a: 1, b: 1.0 },
    ]
    assert.equal(decide(spiky).ratio, 1)
})

test('an unchanged head passes', () => {
    const d = decide(pairs([1.02, 0.97, 1.01, 0.99, 1.04]))
    assert.equal(d.fail, false)
    assert.ok(d.lower <= 1 && d.upper >= 1)
})

test('a synthetic 1.3× slowdown fails', () => {
    const d = decide(pairs([1.31, 1.28, 1.33, 1.27, 1.3]))
    assert.equal(d.ratio, 1.3)
    assert.ok(d.lower > RULE.failLower)
    assert.equal(d.fail, true)
})

test('fail needs both: ratio > 1.15 and lower bound > 1.05', () => {
    // large but noisy: two pairs at parity keep the lower bound at 1
    const noisy = decide(pairs([1.0, 1.0, 1.3, 1.35, 1.4]))
    assert.ok(noisy.ratio > RULE.failRatio)
    assert.ok(noisy.lower <= RULE.failLower)
    assert.equal(noisy.fail, false)
    // clear but small: consistently 1.10
    const small = decide(pairs([1.1, 1.1, 1.1, 1.1, 1.1]))
    assert.equal(small.lower, 1.1)
    assert.equal(small.fail, false)
    // exactly at the edge does not fail (strict >)
    assert.equal(decide(pairs([1.15, 1.15, 1.15, 1.15, 1.15])).fail, false)
    assert.equal(decide(pairs([1.16, 1.16, 1.16, 1.16, 1.16])).fail, true)
})

test('non-finite ratios are an error, not a verdict', () => {
    assert.throws(() => decide([{ a: 0, b: 1 }]))
    assert.throws(() => decide([]))
})

const calm = [20, 20.4, 19.8, 20.1, 20.2, 19.9]
const loaded = [20, 31, 18, 27, 22, 40]
const failing = decide(pairs([1.31, 1.28, 1.33, 1.27, 1.3]))
const passing = decide(pairs([1, 1.01, 0.99, 1, 1.02]))

test('a calm attempt decides; a loaded one is advisory and retried up to three times', () => {
    assert.ok(coefficientOfVariation(calm) <= RULE.calibrationCv)
    assert.ok(coefficientOfVariation(loaded) > RULE.calibrationCv)
    const fail: Attempt = { calibration: calm, decisions: [passing, failing] }
    const pass: Attempt = { calibration: calm, decisions: [passing] }
    const noisy: Attempt = { calibration: loaded, decisions: [failing] }
    assert.deepEqual(verdict([fail]), { verdict: 'fail', attempt: 0 })
    assert.deepEqual(verdict([pass]), { verdict: 'pass', attempt: 0 })
    // a loaded attempt's failure never counts
    assert.deepEqual(verdict([noisy, pass]), { verdict: 'pass', attempt: 1 })
    assert.deepEqual(verdict([noisy, noisy, noisy, noisy]), {
        verdict: 'advisory',
        attempt: null,
    })
    assert.equal(needsRetry([noisy]), true)
    assert.equal(needsRetry([noisy, noisy, noisy]), true)
    assert.equal(needsRetry([noisy, noisy, noisy, noisy]), false)
    assert.equal(needsRetry([pass]), false)
})
