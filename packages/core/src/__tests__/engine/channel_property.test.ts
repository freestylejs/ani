import { describe, expect, it } from 'vitest'
import { type ChannelMotion, channel } from '~/engine'
import { physics } from '~/physics'
import {
    announceSeeds,
    expectShare,
    mulberry32,
    propertyRuns,
    type Rng,
} from '../property/helpers'

/**
 * The Channel property campaign (ARCHITECTURE C-4, Done #1): a channel built
 * from a generated command sequence is compared, at every sample, with an
 * independent reference. The reference is written from the contract, not from
 * `channel.ts`:
 *
 * - a leg is evaluated with the textbook closed form `c₁e^(r₁t)+c₂e^(r₂t)` (the
 *   oracle of `property/physics.test.ts`, no shared solver) until the exact
 *   settle time that `physics.spring(...).settleTime` gives, then it rests on
 *   its target; a tween is the quintic smootherstep written as a polynomial;
 * - a command replaces the legs planned at or after its start with one leg that
 *   begins at the state the plan has there (C-4.3); a delayed launch carries on
 *   from the given state toward the previous heading until its delay and then
 *   turns (C-4.4, J-002).
 *
 * Bounce is drawn positive, zero and negative; commands are seeded (launch),
 * delayed, tween and jump; the samples include the turns (just before, at and
 * just after a leg's start) and rest. Value and velocity agree at 1e-9
 * (scaled by max(1, |value|)); a rest is exact.
 */

const CASES = propertyRuns(150)
const BASE_SEED = 0xc4a001
announceSeeds('channel_property', BASE_SEED, CASES)

interface Tolerance {
    readonly position: number
    readonly speed: number
}

interface RefLeg {
    readonly start: number
    readonly from: number
    readonly velocity: number
    readonly to: number
    /** `null`: a tween or a jump. */
    readonly spring: { duration: number; bounce: number } | null
    readonly tween: number
    readonly end: number
}

function textbook(
    D: number,
    b: number,
    x0: number,
    v0: number,
    t: number
): { d: number; v: number } {
    const w = (2 * Math.PI) / D
    const z = b >= 0 ? 1 - b : 1 / (1 + b)
    if (z === 1) {
        const e = Math.exp(-w * t)
        const c = v0 + w * x0
        return { d: (x0 + c * t) * e, v: (c - w * (x0 + c * t)) * e }
    }
    if (z < 1) {
        const wd = w * Math.sqrt(1 - z * z)
        const e = Math.exp(-z * w * t)
        const B = (v0 + z * w * x0) / wd
        const d = e * (x0 * Math.cos(wd * t) + B * Math.sin(wd * t))
        const v =
            -z * w * d +
            e * (-x0 * wd * Math.sin(wd * t) + B * wd * Math.cos(wd * t))
        return { d, v }
    }
    const s = Math.sqrt(z * z - 1)
    const r1 = -w * (z - s)
    const r2 = -w * (z + s)
    const c1 = (v0 - r2 * x0) / (r1 - r2)
    const c2 = x0 - c1
    return {
        d: c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t),
        v: c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t),
    }
}

/** The smootherstep as the polynomial 6u⁵ − 15u⁴ + 10u³ and its slope 30u²(u−1)². */
const poly = (u: number): number => 6 * u ** 5 - 15 * u ** 4 + 10 * u ** 3
const polySlope = (u: number): number => 30 * u * u * (u - 1) * (u - 1)

class Reference {
    legs: RefLeg[] = []
    constructor(
        private resting: number,
        private readonly tolerance: Tolerance
    ) {}

    get target(): number {
        const last = this.legs[this.legs.length - 1]
        return last ? last.to : this.resting
    }

    get settlesAt(): number {
        const last = this.legs[this.legs.length - 1]
        return last ? last.end : Number.NEGATIVE_INFINITY
    }

    private leg(
        start: number,
        from: number,
        velocity: number,
        to: number,
        motion: ChannelMotion | 'hold'
    ): RefLeg {
        if (motion !== 'hold' && motion.kind === 'spring') {
            const options = motion.spring as {
                duration: number
                bounce?: number
            }
            const spring = {
                duration: options.duration,
                bounce: options.bounce ?? 0,
            }
            const settle = physics
                .spring(spring)
                .settleTime(from - to, velocity, this.tolerance)
            return {
                start,
                from,
                velocity,
                to,
                spring,
                tween: 0,
                end: start + settle,
            }
        }
        if (motion !== 'hold' && motion.kind === 'tween' && motion.duration > 0)
            return {
                start,
                from,
                velocity: 0,
                to,
                spring: null,
                tween: motion.duration,
                end: start + motion.duration,
            }
        // a jump, a zero tween, or a held value
        const lands = motion === 'hold' ? from : to
        return {
            start,
            from: lands,
            velocity: 0,
            to: lands,
            spring: null,
            tween: 0,
            end: start,
        }
    }

    state(t: number): { x: number; v: number } {
        let found: RefLeg | undefined
        for (const leg of this.legs) {
            if (leg.start > t) break
            found = leg
        }
        if (found === undefined)
            return { x: this.legs[0] ? this.legs[0].from : this.resting, v: 0 }
        if (t >= found.end) return { x: found.to, v: 0 }
        const dt = t - found.start
        if (found.spring !== null) {
            const { d, v } = textbook(
                found.spring.duration,
                found.spring.bounce,
                found.from - found.to,
                found.velocity,
                dt
            )
            return { x: found.to + d, v }
        }
        if (dt <= 0) return { x: found.from, v: 0 }
        const u = dt / found.tween
        return {
            x: found.from + (found.to - found.from) * poly(u),
            v: ((found.to - found.from) * polySlope(u)) / found.tween,
        }
    }

    private replace(start: number, leg: RefLeg): void {
        this.legs = this.legs.filter((l) => l.start < start)
        this.legs.push(leg)
    }

    retarget(to: number, at: number, motion: ChannelMotion): void {
        const start = at + (motion.kind === 'jump' ? 0 : (motion.delay ?? 0))
        const { x, v } = this.state(start)
        this.replace(start, this.leg(start, x, v, to, motion))
    }

    launch(
        to: number,
        at: number,
        motion: ChannelMotion,
        from: { value: number; velocity: number }
    ): void {
        const delay = motion.kind === 'jump' ? 0 : (motion.delay ?? 0)
        if (delay === 0) {
            this.replace(
                at,
                this.leg(at, from.value, from.velocity, to, motion)
            )
            return
        }
        const heading = this.target
        // carry on toward the previous heading on the new spring; a tween or a jump holds the value
        this.legs = this.legs.filter((l) => l.start < at)
        this.legs.push(
            motion.kind === 'spring'
                ? this.leg(at, from.value, from.velocity, heading, {
                      kind: 'spring',
                      spring: motion.spring,
                  })
                : this.leg(at, from.value, 0, from.value, 'hold')
        )
        const start = at + delay
        const { x, v } = this.state(start)
        this.replace(start, this.leg(start, x, v, to, motion))
    }
}

interface Command {
    readonly op: 'retarget' | 'launch'
    readonly to: number
    readonly at: number
    readonly motion: ChannelMotion
    readonly from?: { value: number; velocity: number }
}

interface Plan {
    readonly initial: number
    readonly tolerance: Tolerance
    readonly commands: readonly Command[]
}

function bounceOf(rng: Rng): number {
    const kind = rng.int(0, 5)
    if (kind === 0) return 0
    if (kind <= 2) return Number(rng.range(0.05, 0.95).toFixed(4))
    return Number(rng.range(-0.95, -0.05).toFixed(4))
}

function motionOf(rng: Rng): ChannelMotion {
    const delay = rng.chance(0.4)
        ? Number(rng.range(0.02, 0.5).toFixed(4))
        : undefined
    const kind = rng.int(0, 9)
    if (kind === 9) return { kind: 'jump' }
    if (kind >= 7)
        return {
            kind: 'tween',
            duration: Number(rng.range(0.05, 0.9).toFixed(4)),
            ...(delay !== undefined && { delay }),
        }
    return {
        kind: 'spring',
        spring: {
            duration: Number(rng.range(0.15, 1.2).toFixed(4)),
            bounce: bounceOf(rng),
        },
        ...(delay !== undefined && { delay }),
    }
}

function planOf(rng: Rng): Plan {
    const commands: Command[] = []
    let at = 0
    const count = rng.int(1, 6)
    for (let i = 0; i < count; i++) {
        at += rng.chance(0.2) ? 0 : Number(rng.range(0.01, 0.9).toFixed(4))
        const to = Number(rng.range(-400, 400).toFixed(3))
        const motion = motionOf(rng)
        commands.push(
            rng.chance(0.4)
                ? {
                      op: 'launch',
                      to,
                      at,
                      motion,
                      from: {
                          value: Number(rng.range(-300, 300).toFixed(3)),
                          velocity: Number(rng.range(-2500, 2500).toFixed(2)),
                      },
                  }
                : { op: 'retarget', to, at, motion }
        )
    }
    return {
        initial: Number(rng.range(-200, 200).toFixed(3)),
        tolerance: rng.chance(0.5)
            ? { position: 0.01, speed: 0.5 }
            : { position: 1e-3, speed: 1e-3 },
        commands,
    }
}

function apply(
    target: { retarget: Function; launch: Function },
    command: Command
): void {
    if (command.op === 'retarget')
        target.retarget(command.to, command.at, command.motion)
    else target.launch(command.to, command.at, command.motion, command.from)
}

const close = (a: number, b: number, scale = 1) =>
    Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)) * scale

describe('a channel is its reference plan at every sample (C-4.1 to C-4.5)', () => {
    const seen = {
        positive: 0,
        zero: 0,
        negative: 0,
        seeded: 0,
        delayed: 0,
        tween: 0,
        jump: 0,
        rest: 0,
        turn: 0,
    }
    let total = 0

    it('value and velocity agree with the textbook oracle at 1e-9, turns and rests included', () => {
        for (let i = 0; i < CASES; i++) {
            const seed = BASE_SEED + i
            const rng = mulberry32(seed)
            const plan = planOf(rng)
            const c = channel(plan.initial, plan.tolerance)
            const ref = new Reference(plan.initial, plan.tolerance)
            total++
            const label = (t: number) => `seed 0x${seed.toString(16)} t=${t}`
            for (let k = 0; k < plan.commands.length; k++) {
                const command = plan.commands[k]!
                apply(c, command)
                apply(ref, command)
                if (command.op === 'launch') seen.seeded++
                if (
                    command.motion.kind !== 'jump' &&
                    (command.motion.delay ?? 0) > 0
                )
                    seen.delayed++
                if (command.motion.kind === 'tween') seen.tween++
                if (command.motion.kind === 'jump') seen.jump++
                if (command.motion.kind === 'spring') {
                    const b =
                        (command.motion.spring as { bounce?: number }).bounce ??
                        0
                    if (b > 0) seen.positive++
                    else if (b < 0) seen.negative++
                    else seen.zero++
                }
                // the readings until the next command: from this command's `at` on
                const until =
                    k + 1 < plan.commands.length
                        ? plan.commands[k + 1]!.at
                        : command.at + 4
                const times = new Set<number>()
                // not the settle instant itself: the value jumps there by at most the tolerance, and an ulp of
                // difference in the settle time would put one side of it before the jump
                for (const leg of ref.legs) {
                    for (const t of [
                        leg.start - 1e-6,
                        leg.start,
                        leg.start + 1e-6,
                        leg.end - 1e-6,
                        leg.end + 1e-6,
                    ])
                        if (t >= command.at && t <= until) times.add(t)
                }
                for (let s = 0; s <= 24; s++)
                    times.add(command.at + ((until - command.at) * s) / 24)
                for (const t of times) {
                    const want = ref.state(t)
                    expect(
                        close(c.valueAt(t), want.x),
                        `${label(t)} value ${c.valueAt(t)} vs ${want.x}`
                    ).toBe(true)
                    expect(
                        close(
                            c.velocityAt(t),
                            want.v,
                            1 + Math.abs(want.v) / 1e3
                        ),
                        `${label(t)} velocity ${c.velocityAt(t)} vs ${want.v}`
                    ).toBe(true)
                }
                expect(c.target, label(0)).toBe(ref.target)
                // the reference's start state comes from the textbook form, so the settle time agrees to rounding
                expect(
                    Math.abs(c.settlesAt - ref.settlesAt) <= 1e-9 ||
                        c.settlesAt === ref.settlesAt,
                    `${label(0)} settlesAt ${c.settlesAt} vs ${ref.settlesAt}`
                ).toBe(true)
            }
            // rest: after the last settle a channel reads its target exactly, at rest
            const rest = ref.settlesAt + 1
            if (Number.isFinite(rest) && rest < 1e4) {
                expect(c.valueAt(rest), label(rest)).toBe(ref.target)
                expect(c.velocityAt(rest), label(rest)).toBe(0)
                expect(c.settledAt(rest)).toBe(true)
                seen.rest++
            }
        }
        expectShare(seen.positive, total, 0.3, 'positive bounce')
        expectShare(seen.negative, total, 0.3, 'negative bounce')
        expectShare(seen.zero, total, 0.1, 'zero bounce')
        expectShare(seen.seeded, total, 0.3, 'seeded launches')
        expectShare(seen.delayed, total, 0.3, 'delayed commands')
        expectShare(seen.tween, total, 0.2, 'tweens')
        expectShare(seen.rest, total, 0.8, 'rest samples')
    })

    it('a retarget is continuous in value and velocity at its turn (C-4.3)', () => {
        let turns = 0
        for (let i = 0; i < CASES; i++) {
            const rng = mulberry32(BASE_SEED + 0x1000 + i)
            const c = channel(Number(rng.range(-100, 100).toFixed(2)))
            c.launch(
                Number(rng.range(-300, 300).toFixed(2)),
                0,
                {
                    kind: 'spring',
                    spring: { duration: 0.6, bounce: bounceOf(rng) },
                },
                {
                    value: 0,
                    velocity: Number(rng.range(-1500, 1500).toFixed(1)),
                }
            )
            const at = Number(rng.range(0.02, 0.6).toFixed(4))
            const delay = rng.chance(0.5)
                ? Number(rng.range(0.03, 0.3).toFixed(4))
                : 0
            const before = {
                v: c.valueAt(at + delay),
                s: c.velocityAt(at + delay),
            }
            c.retarget(Number(rng.range(-300, 300).toFixed(2)), at, {
                kind: 'spring',
                spring: { duration: 0.3, bounce: bounceOf(rng) },
                delay,
            })
            const turn = at + delay
            expect(close(c.valueAt(turn), before.v), `turn ${turn}`).toBe(true)
            expect(
                close(
                    c.velocityAt(turn),
                    before.s,
                    1 + Math.abs(before.s) / 1e3
                ),
                `turn ${turn}`
            ).toBe(true)
            turns++
        }
        expect(turns).toBe(CASES)
    })

    it('readings are bit-for-bit the same in any query order (exact replay)', () => {
        for (let i = 0; i < CASES; i++) {
            const seed = BASE_SEED + 0x2000 + i
            const rng = mulberry32(seed)
            const plan = planOf(rng)
            const build = () => {
                const c = channel(plan.initial, plan.tolerance)
                for (const command of plan.commands) apply(c, command)
                return c
            }
            const last = plan.commands[plan.commands.length - 1]!.at
            const times = Array.from(
                { length: 40 },
                () => last + rng.range(0, 3)
            )
            // every time on a fresh channel, then all of them on one channel in shuffled and in descending order
            const fresh = times.map(
                (t) => [build().valueAt(t), build().velocityAt(t)] as const
            )
            const shuffled = times.map((_, k) => k)
            for (let k = shuffled.length - 1; k > 0; k--) {
                const j = rng.int(0, k)
                ;[shuffled[k], shuffled[j]] = [shuffled[j]!, shuffled[k]!]
            }
            const one = build()
            for (const k of shuffled) {
                expect(
                    Object.is(one.valueAt(times[k]!), fresh[k]![0]),
                    `seed 0x${seed.toString(16)} value at ${times[k]}`
                ).toBe(true)
                expect(
                    Object.is(one.velocityAt(times[k]!), fresh[k]![1]),
                    `seed 0x${seed.toString(16)} velocity at ${times[k]}`
                ).toBe(true)
            }
            const two = build()
            for (const k of [...times.keys()].sort(
                (a, b) => times[b]! - times[a]!
            )) {
                expect(Object.is(two.valueAt(times[k]!), fresh[k]![0])).toBe(
                    true
                )
                expect(Object.is(two.velocityAt(times[k]!), fresh[k]![1])).toBe(
                    true
                )
            }
        }
    })

    it('a reading is read-only: no field of the channel changes or appears (no cache, cursor or kept record)', () => {
        // the fingerprint of everything the channel holds: own keys, nested values, spring internals
        const fingerprint = (c: unknown): string =>
            JSON.stringify(c, (_key, value) =>
                typeof value === 'number' && !Number.isFinite(value)
                    ? String(value)
                    : value
            ) + JSON.stringify(Reflect.ownKeys(c as object).map(String))
        for (let i = 0; i < CASES; i++) {
            const seed = BASE_SEED + 0x3000 + i
            const rng = mulberry32(seed)
            const plan = planOf(rng)
            const c = channel(plan.initial, plan.tolerance)
            for (const command of plan.commands) apply(c, command)
            const before = fingerprint(c)
            const last = plan.commands[plan.commands.length - 1]!.at
            for (let k = 0; k < 30; k++) {
                const t = last + rng.range(0, 3)
                c.valueAt(t)
                c.velocityAt(t)
                c.settledAt(t)
            }
            expect(fingerprint(c), `seed 0x${seed.toString(16)}`).toBe(before)
        }
    })
})
