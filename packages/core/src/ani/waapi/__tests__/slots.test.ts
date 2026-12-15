import { describe, expect, it } from 'vitest'
import {
    type Channel,
    type ChannelMotion,
    type ChannelState,
    channel,
} from '~/engine/channel'
import { isAniError } from '~/error'
import { type LegPlan, planLeg, planStep } from '../follow_leg'
import { TranslateFormat } from '../slot_format'
import {
    ComposePolicy,
    LegSet,
    MAX_SLOT_OFFSET,
    ReplacePolicy,
    resolveRetarget,
    SLOT_TRANSFORM,
    SLOT_TRANSLATE,
    type Slot,
    type StatefulLeg,
} from '../slots'

const TOLERANCE = { position: 1e-3, speed: 1e-3 }

/**
 * A leg of the pure model: its Channels on a virtual clock (ms) that starts
 * at the command instant, as a leg started by the browser at the command
 * does. The realization reads the same plan through a WAAPI clock.
 */
class ModelLeg<S extends Slot = Slot> implements StatefulLeg {
    readonly slot: S
    readonly target: readonly number[]
    readonly plan: LegPlan
    readonly start: number
    /** Per key, where it launched (a Channel launched at rest on its target cuts nothing). */
    readonly from: readonly number[]

    constructor(
        slot: S,
        plan: LegPlan,
        start: number,
        from: readonly number[]
    ) {
        this.slot = slot
        this.plan = plan
        this.start = start
        this.from = from
        this.target = plan.channels.map((c) => c.target)
    }

    get end(): number {
        return this.start + this.plan.sampled.horizon * 1000
    }

    settledAt(at: number): boolean {
        return at >= this.end
    }

    stateAt(at: number): ChannelState[] {
        const tau = Math.max(0, (at - this.start) / 1000)
        return this.plan.channels.map((c, i) =>
            tau >= this.plan.sampled.horizon
                ? { value: this.target[i]!, velocity: 0 }
                : { value: c.valueAt(tau), velocity: c.velocityAt(tau) }
        )
    }
}

/** A fixed leg for the policy table. */
function fixed<S extends Slot>(
    slot: S,
    settled: boolean,
    target = [0]
): StatefulLeg & { readonly slot: S } {
    return {
        slot,
        target,
        settledAt: () => settled,
        stateAt: () => target.map((value) => ({ value, velocity: 0 })),
    }
}

/** Deterministic PRNG (mulberry32). */
function prng(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

describe('C-11.16 / C-11.19: the slot policy', () => {
    const compose = new ComposePolicy()
    const step = { velocityGiven: false, delta: [5] }

    it('launches from idle and on a given velocity (C-4.4)', () => {
        expect(compose.place(null, 0, step).kind).toBe('launch')
        const legs = LegSet.launched(fixed(SLOT_TRANSFORM, false))
        expect(
            compose.place(legs, 0, { velocityGiven: true, delta: [5] }).kind
        ).toBe('launch')
        // a given velocity launches even when the target does not change
        expect(
            compose.place(legs, 0, { velocityGiven: true, delta: [0] }).kind
        ).toBe('launch')
    })

    it('keeps the composition when Δ is 0 for every key', () => {
        const legs = LegSet.launched(fixed(SLOT_TRANSFORM, false))
        expect(
            compose.place(legs, 0, { velocityGiven: false, delta: [0, 0] }).kind
        ).toBe('keep')
    })

    it('is total: every combination of slots and settled flags has one placement', () => {
        type Case = {
            transform: boolean
            translate: 'none' | 'flying' | 'settled'
            expected: string
        }
        const table: Case[] = [
            { transform: false, translate: 'none', expected: 'translate' },
            { transform: true, translate: 'none', expected: 'translate' },
            { transform: false, translate: 'settled', expected: 'translate' },
            { transform: true, translate: 'settled', expected: 'translate' },
            { transform: true, translate: 'flying', expected: 'transform' },
            { transform: false, translate: 'flying', expected: 'launch' },
        ]
        for (const c of table) {
            const t = fixed(SLOT_TRANSFORM, c.transform, [10])
            let legs = LegSet.launched(t)
            const r =
                c.translate === 'none'
                    ? null
                    : fixed(SLOT_TRANSLATE, c.translate === 'settled', [3])
            if (r !== null) legs = legs.with(r)
            const placement = compose.place(legs, 0, step)
            if (c.expected === 'launch') {
                expect(placement.kind).toBe('launch')
                continue
            }
            expect(placement.kind).toBe('step')
            if (placement.kind !== 'step') continue
            expect(placement.slot).toBe(c.expected)
            // the held value is the replaced settled leg's target, or 0 on a free translate
            if (c.expected === SLOT_TRANSFORM) {
                expect(placement.replaces).toBe(t)
                expect(placement.held).toEqual([10])
            } else {
                expect(placement.replaces).toBe(r)
                expect(placement.held).toEqual(r === null ? [0] : [3])
            }
            // a step never replaces a flying leg
            expect(placement.replaces?.settledAt(0) ?? true).toBe(true)
        }
    })

    it('re-launches a step that would offset the slots beyond MAX_SLOT_OFFSET (C-11.19)', () => {
        const M = MAX_SLOT_OFFSET
        // a fold onto a settled translate leg at −M toward −M − 10, beside a
        // transform leg flying to M + 10: both beyond M with opposite signs
        const settledTranslate = LegSet.launched(
            fixed(SLOT_TRANSFORM, false, [M + 10])
        ).with(fixed(SLOT_TRANSLATE, true, [-M]))
        expect(
            compose.place(settledTranslate, 0, {
                velocityGiven: false,
                delta: [-10],
            }).kind
        ).toBe('launch')
        // the same fold toward −M + 10 stays within the bound: a step
        expect(
            compose.place(settledTranslate, 0, {
                velocityGiven: false,
                delta: [20],
            }).kind
        ).toBe('step')
        // a fold onto a settled transform leg, the translate leg flying
        const settledTransform = LegSet.launched(
            fixed(SLOT_TRANSFORM, true, [M + 10])
        ).with(fixed(SLOT_TRANSLATE, false, [-M - 1]))
        expect(
            compose.place(settledTransform, 0, {
                velocityGiven: false,
                delta: [5],
            }).kind
        ).toBe('launch')
        // a large step of one sign, or a large target with a small offset,
        // offsets nothing: steps (the bound is on cancellation, not size)
        const large = LegSet.launched(fixed(SLOT_TRANSFORM, false, [5 * M]))
        expect(
            compose.place(large, 0, { velocityGiven: false, delta: [3 * M] })
                .kind
        ).toBe('step')
        expect(
            compose.place(large, 0, { velocityGiven: false, delta: [-100] })
                .kind
        ).toBe('step')
        // one key beyond the bound is enough
        const twoKeys = LegSet.launched(
            fixed(SLOT_TRANSFORM, false, [0, M + 1])
        )
        expect(
            compose.place(twoKeys, 0, {
                velocityGiven: false,
                delta: [1, -M - 1],
            }).kind
        ).toBe('launch')
    })

    it("'replace' always launches (C-11.4)", () => {
        const legs = LegSet.launched(fixed(SLOT_TRANSFORM, true))
        expect(new ReplacePolicy().place(legs, 0, step).kind).toBe('launch')
    })

    it('a leg set keeps transform, sums states and targets (C-11.18)', () => {
        const legs = LegSet.launched(
            fixed(SLOT_TRANSFORM, false, [10, 1])
        ).with(fixed(SLOT_TRANSLATE, false, [-4, 2]))
        expect(legs.target()).toEqual([6, 3])
        expect(legs.stateAt(0).map((s) => s.value)).toEqual([6, 3])
        expect(legs.all().map((l) => l.slot)).toEqual([
            SLOT_TRANSFORM,
            SLOT_TRANSLATE,
        ])
        // a launch leg plays on transform: its type says so (C-11.16)
        const typed = () =>
            // @ts-expect-error a translate leg cannot start a composition
            LegSet.launched(fixed(SLOT_TRANSLATE, false))
        expect(typed).toBeTypeOf('function')
    })
})

describe('C-11.1 / C-11.15: retarget validation', () => {
    function code(f: () => unknown): string | false {
        try {
            f()
        } catch (error) {
            return isAniError(error) && error.code
        }
        return false
    }

    it("accepts 'replace' (default) and 'compose' with translation keys", () => {
        expect(resolveRetarget(undefined, ['x'])).toBeInstanceOf(ReplacePolicy)
        expect(resolveRetarget('replace', ['x'])).toBeInstanceOf(ReplacePolicy)
        expect(
            resolveRetarget('compose', [
                'translate',
                'translateX',
                'translateY',
                'translateZ',
            ])
        ).toBeInstanceOf(ComposePolicy)
    })

    it('rejects any other value and non-translation keys under compose', () => {
        expect(code(() => resolveRetarget('add', ['translateX']))).toBe(
            'ANI_INVALID_OPTIONS'
        )
        expect(code(() => resolveRetarget(1, ['translateX']))).toBe(
            'ANI_INVALID_OPTIONS'
        )
        expect(
            code(() => resolveRetarget('compose', ['translateX', 'scale']))
        ).toBe('ANI_INVALID_OPTIONS')
        expect(code(() => resolveRetarget('compose', ['opacity']))).toBe(
            'ANI_INVALID_OPTIONS'
        )
    })
})

describe('C-11.16: the translate slot format', () => {
    it('maps translate and translateX to x, translateY to y', () => {
        const f = new TranslateFormat(['translate', 'translateX', 'translateY'])
        expect(
            f.sheet({ translate: 2, translateX: 3, translateY: -4 })
        ).toEqual({ translate: '5px -4px' })
        expect(
            new TranslateFormat(['translateY']).sheet({ translateY: 7 })
        ).toEqual({ translate: '0px 7px' })
    })

    it('emits z in every keyframe when the follower has translateZ', () => {
        const f = new TranslateFormat(['translateY', 'translateZ'])
        expect(f.sheet({ translateY: 1, translateZ: 0 })).toEqual({
            translate: '0px 1px 0px',
        })
    })
})

/**
 * The pure model of a `'compose'` follower: the policy and the planners the
 * follower uses, with legs on a virtual clock started at the command.
 */
class Model {
    legs: LegSet<ModelLeg> | null = null
    target: number[]
    readonly policy = new ComposePolicy()

    constructor(
        initial: number[],
        readonly motion: ChannelMotion
    ) {
        this.target = [...initial]
    }

    stateAt(at: number): ChannelState[] {
        return this.legs === null
            ? this.target.map((value) => ({ value, velocity: 0 }))
            : this.legs.stateAt(at)
    }

    /** Applies a `set` at `at`; returns what it did and the legs it created or ended. */
    set(
        at: number,
        next: number[],
        velocity: number[] | null
    ): {
        readonly kind: 'launch' | 'step' | 'keep'
        readonly slot?: Slot
        readonly fold: boolean
        readonly leg: ModelLeg | null
        readonly ended: readonly ModelLeg[]
    } {
        const state = this.stateAt(at)
        const delta = next.map((v, i) => v - this.target[i]!)
        const placement = this.policy.place(this.legs, at, {
            velocityGiven: velocity !== null,
            delta,
        })
        this.target = next
        if (placement.kind === 'keep')
            return { kind: 'keep', fold: false, leg: null, ended: [] }
        if (placement.kind === 'step') {
            const leg = new ModelLeg(
                placement.slot,
                planStep(placement.held, delta, this.motion, TOLERANCE),
                at,
                placement.held
            )
            this.legs = this.legs!.with(leg)
            return {
                kind: 'step',
                slot: placement.slot,
                fold: placement.replaces !== null,
                leg,
                ended: placement.replaces === null ? [] : [placement.replaces],
            }
        }
        const from =
            velocity === null
                ? state
                : state.map((s, i) => ({
                      value: s.value,
                      velocity: velocity[i]!,
                  }))
        const ended = this.legs?.all() ?? []
        const leg = new ModelLeg(
            SLOT_TRANSFORM,
            planLeg(from, next, this.motion, TOLERANCE),
            at,
            from.map((s) => s.value)
        )
        this.legs = LegSet.launched(leg)
        return { kind: 'launch', fold: false, leg, ended }
    }
}

/** Every landing time (ms) of a Channel that cuts a residual (C-4.1): one that does not launch at rest. */
function cutsOf(leg: ModelLeg, until: number): number[] {
    return leg.plan.channels
        .filter((c, i) => c.settlesAt > 0 || leg.from[i] !== c.target)
        .map((c) => leg.start + c.settlesAt * 1000)
        .filter((t) => t <= until)
}

/** A spring from every regime: bounce 0 (the default), overdamped and underdamped (C-3.2). */
function anySpring(random: () => number): { duration: number; bounce: number } {
    const duration = 0.15 + random() * 0.65
    const roll = random()
    const bounce = roll < 0.2 ? 0 : -0.5 + random() * 1.1
    return { duration, bounce }
}

describe('C-11.15: a composition draws the velocity-carrying retarget (property)', () => {
    const KEYS = 2
    const RUNS = 600
    /** Spacing of the samples on wall time, ms. */
    const PROBE = 4.7

    it('equals the Channel chain to 1e-9 until the first cut, within the cut residuals after, and is continuous at every command', () => {
        const random = prng(0x5eed)
        const exact = { single: 0, step: 0, fallback: 0, zeroKey: 0 }
        const seen = {
            step: 0,
            fallback: 0,
            keep: 0,
            foldTranslate: 0,
            foldTransform: 0,
            zeroHorizonStep: 0,
        }
        let after = 0
        let worst = 0
        let worstExact = 0
        let overCuts = 0
        for (let run = 0; run < RUNS; run++) {
            const spring = anySpring(random)
            const motion: ChannelMotion = { kind: 'spring', spring }
            const initial = Array.from({ length: KEYS }, () =>
                Math.round((random() - 0.5) * 400)
            )
            const model = new Model(initial, motion)
            const chain: Channel[] = initial.map((v) => channel(v, TOLERANCE))
            /** Landings (ms) of the chain that cut a residual, and of the model's live legs. */
            const chainCuts: number[] = []
            const legCuts: number[] = []
            /** Per key, whether the chain's current leg cuts a residual when it lands (not one at rest on its target). */
            const chainCutting = chain.map(() => false)
            const tags = new Set<keyof typeof exact>()
            let at = 0
            const commands = 1 + Math.floor(random() * 5)
            for (let k = 0; k < commands; k++) {
                const roll = random()
                const next =
                    k > 0 && roll < 0.1
                        ? [...model.target] // Δ = 0 for every key: keep
                        : k > 0 && roll < 0.16
                          ? // a sub-tolerance change: a step of horizon 0
                            model.target.map((v) => v + 1e-6)
                          : model.target.map((v, i) => {
                                if (i === 1 && random() < 0.15) {
                                    tags.add('zeroKey')
                                    return v
                                }
                                return v + (random() - 0.5) * 1200
                            })
                const before = model.stateAt(at)
                const done = model.set(at, next, null)
                const now = model.stateAt(at)
                // continuity in position and velocity at the command (C-11.15);
                // a step of horizon 0 lands at once, a cut within the tolerance
                const instant =
                    done.kind === 'step' && done.leg!.plan.sampled.horizon === 0
                for (let i = 0; i < KEYS; i++) {
                    expect(
                        Math.abs(now[i]!.value - before[i]!.value)
                    ).toBeLessThan(instant ? TOLERANCE.position : 1e-9)
                    expect(
                        Math.abs(now[i]!.velocity - before[i]!.velocity)
                    ).toBeLessThan(1e-9)
                }
                // a leg it ended stopped cutting at `at`; a folded leg had already landed
                for (const ended of done.ended)
                    legCuts.push(...cutsOf(ended, at))
                if (done.kind === 'keep') seen.keep++
                if (done.kind === 'step') {
                    seen.step++
                    tags.add('step')
                    if (done.fold && done.slot === SLOT_TRANSLATE)
                        seen.foldTranslate++
                    if (done.fold && done.slot === SLOT_TRANSFORM)
                        seen.foldTransform++
                    if (done.leg!.plan.sampled.horizon === 0)
                        seen.zeroHorizonStep++
                }
                if (done.kind === 'launch' && k > 0) {
                    seen.fallback++
                    tags.add('fallback')
                }
                for (let i = 0; i < KEYS; i++) {
                    const c = chain[i]!
                    if (chainCutting[i] && c.settlesAt * 1000 <= at)
                        chainCuts.push(c.settlesAt * 1000)
                    chainCutting[i] =
                        c.valueAt(at / 1000) !== next[i] ||
                        c.velocityAt(at / 1000) !== 0
                    if (k === 0)
                        c.launch(next[i]!, at / 1000, motion, before[i]!)
                    else c.retarget(next[i]!, at / 1000, motion)
                }
                // compare the composition as it stands until the next command
                // (a Channel keeps only the legs it still needs, so the chain is
                // read before its next retarget)
                const gap =
                    random() < 0.5 ? 5 + random() * 200 : 300 + random() * 1200
                const last = k === commands - 1
                const end = Math.min(
                    last ? Number.POSITIVE_INFINITY : at + gap,
                    Math.max(...model.legs!.all().map((l) => l.end)) + 100
                )
                const tag: keyof typeof exact = tags.has('fallback')
                    ? 'fallback'
                    : tags.has('step')
                      ? 'step'
                      : tags.has('zeroKey')
                        ? 'zeroKey'
                        : 'single'
                for (let t = at; t < end; t += PROBE) {
                    const state = model.stateAt(t)
                    const cuts =
                        chainCuts.length +
                        legCuts.length +
                        chain.filter(
                            (c, i) => chainCutting[i] && c.settlesAt * 1000 <= t
                        ).length +
                        model
                            .legs!.all()
                            .reduce((n, l) => n + cutsOf(l, t).length, 0)
                    for (let i = 0; i < KEYS; i++) {
                        const c = chain[i]!
                        const diff = Math.abs(
                            state[i]!.value - c.valueAt(t / 1000)
                        )
                        if (cuts === 0) {
                            const dv = Math.abs(
                                state[i]!.velocity - c.velocityAt(t / 1000)
                            )
                            worstExact = Math.max(worstExact, diff, dv)
                            exact[tag]++
                        } else {
                            // every cut residual is within the tolerance (C-11.15)
                            if (diff > cuts * TOLERANCE.position + 1e-9)
                                overCuts++
                            worst = Math.max(worst, diff)
                            after++
                        }
                    }
                }
                if (!last) at += gap
            }
            // lands on the target: Σ legs = target to rounding (C-11.16)
            const legs = model.legs!
            const last = Math.max(...legs.all().map((l) => l.end)) + 1
            legs.stateAt(last).forEach((s, i) => {
                expect(Math.abs(s.value - model.target[i]!)).toBeLessThan(1e-9)
                expect(s.velocity).toBe(0)
            })
        }
        for (const [name, count] of Object.entries(exact))
            expect(count, `exact comparisons, ${name}`).toBeGreaterThan(1000)
        for (const [name, count] of Object.entries(seen))
            expect(count, `occurrences, ${name}`).toBeGreaterThanOrEqual(20)
        expect(worstExact).toBeLessThan(1e-9)
        expect(overCuts).toBe(0)
        expect(after).toBeGreaterThan(10_000)
        expect(worst).toBeLessThan(TOLERANCE.position)
    })

    it('retargets that alternate at a rhythm that never lands keep each slot within MAX_SLOT_OFFSET of the target (C-11.19)', () => {
        const motion: ChannelMotion = {
            kind: 'spring',
            spring: { duration: 0.35, bounce: 0.3 },
        }
        const D = 1000
        const settle =
            planStep([0], [D], motion, TOLERANCE).sampled.horizon * 1000
        // between half and one settle time: each set finds the older leg
        // settled and the newer flying, so it folds and nothing lands
        const every = 0.7 * settle
        const model = new Model([0], motion)
        const kinds = { launch: 0, step: 0, keep: 0 }
        let worst = 0
        let at = 0
        for (let k = 0; k < 2000; k++) {
            const before = model.stateAt(at)
            const done = model.set(at, [k % 2 === 0 ? D : 0], null)
            kinds[done.kind]++
            for (const leg of model.legs!.all())
                worst = Math.max(
                    worst,
                    Math.abs(leg.target[0]!) - Math.abs(model.target[0]!)
                )
            // every set is continuous in the model, the re-launches included
            const now = model.stateAt(at)[0]!
            expect(Math.abs(now.value - before[0]!.value)).toBeLessThan(1e-6)
            expect(Math.abs(now.velocity - before[0]!.velocity)).toBeLessThan(
                1e-6
            )
            at += every
            // never landed: some leg still flies at the next set
            expect(
                model.legs!.all().some((l) => !l.settledAt(at)),
                `set ${k}`
            ).toBe(true)
        }
        // unbounded, a slot would be about 1000 · D from the target here
        expect(worst).toBeLessThanOrEqual(MAX_SLOT_OFFSET + D)
        expect(kinds.step).toBeGreaterThan(1900)
        // the bound re-launches about once per 2 · MAX_SLOT_OFFSET / D folds
        expect(kinds.launch).toBeGreaterThan(1)
        expect(kinds.launch).toBeLessThan(40)
    })

    it('each Channel lands by a step within the tolerance, and so does the drawn composition (C-11.16)', () => {
        const random = prng(0xface)
        let landings = 0
        for (let run = 0; run < RUNS; run++) {
            const model = new Model([0, 0], {
                kind: 'spring',
                spring: anySpring(random),
            })
            let at = 0
            /** The last command: the final legs are the drawn composition from here on. */
            let lastAt = 0
            for (let k = 0; k < 3; k++) {
                model.set(
                    at,
                    model.target.map(() => (random() - 0.5) * 1200),
                    k === 0 && random() < 0.3 ? [3000, -2000] : null
                )
                lastAt = at
                at +=
                    random() < 0.5 ? 10 + random() * 200 : 300 + random() * 1200
            }
            const legs = model.legs!
            for (const leg of legs.all()) {
                leg.plan.channels.forEach((c, i) => {
                    if (c.settlesAt === 0) return
                    // at its own settle time, not the leg's horizon
                    const s = c.settlesAt
                    expect(
                        Math.abs(c.valueAt(s - 1e-12) - leg.target[i]!)
                    ).toBeLessThanOrEqual(TOLERANCE.position + 1e-12)
                    expect(
                        Math.abs(c.velocityAt(s - 1e-12))
                    ).toBeLessThanOrEqual(TOLERANCE.speed + 1e-9)
                    // the drawn step at that instant, the other legs included
                    const t = leg.start + s * 1000
                    if (t <= lastAt + 1) return
                    const jump = Math.abs(
                        legs.stateAt(t + 1e-6)[i]!.value -
                            legs.stateAt(t - 1e-6)[i]!.value
                    )
                    expect(jump).toBeLessThanOrEqual(TOLERANCE.position + 1e-5)
                    landings++
                })
            }
        }
        expect(landings).toBeGreaterThan(1000)
    })
})
