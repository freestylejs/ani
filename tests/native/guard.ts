/**
 * The no-pop-up guard's decision, separate from the probe that samples the
 * window server (`frame_probe focus-watch`) so every rule is unit-tested.
 *
 * The probe prints one raw check every 100 ms: the screen lock, the frontmost
 * app, the screen's visible frame and every on-screen window that is one of
 * ours or overlaps one of ours, front to back. `WindowGuard.evaluate` turns
 * one check into problems; the orchestrator stops the session on the first.
 *
 * What a check proves, and what it does not: the window server's list says
 * which windows overlap ours and in which order, at 100 ms intervals. A
 * window that came and went between two checks is not seen. The Dock's
 * screen-wide layer-20 window is in every list; it draws only outside the
 * visible frame, so it is ignored over a window of ours that lies inside it,
 * and nowhere else.
 */

/** AppKit points, bottom-left origin of the main screen: [x, y, w, h]. */
export type Frame = readonly [number, number, number, number]

export interface GuardWindow {
    readonly index: number
    readonly number: number
    readonly owner: string
    readonly pid: number
    readonly layer: number
    readonly alpha: number
    readonly frame: Frame
}

export interface GuardCheck {
    readonly check: number
    /** Epoch ms. */
    readonly t: number
    readonly locked: boolean
    readonly frontmost: string
    readonly visibleFrame: Frame
    readonly windows: readonly GuardWindow[]
}

export type GuardProblemKind =
    | 'malformed'
    | 'gap'
    | 'locked'
    | 'missing'
    | 'level'
    | 'moved'
    | 'outside'
    | 'covered'
    | 'above'
    | 'activated'

export interface GuardProblem {
    readonly kind: GuardProblemKind
    readonly detail: string
    /** Epoch ms of the check (or of the moment the gap was noticed). */
    readonly t: number
}

/** Placement tolerance, points (the window server rounds frames). */
const SLACK = 1

function intersects(a: Frame, b: Frame): boolean {
    return (
        a[0] < b[0] + b[2] &&
        b[0] < a[0] + a[2] &&
        a[1] < b[1] + b[3] &&
        b[1] < a[1] + a[3]
    )
}

function inside(inner: Frame, outer: Frame): boolean {
    return (
        inner[0] >= outer[0] - SLACK &&
        inner[1] >= outer[1] - SLACK &&
        inner[0] + inner[2] <= outer[0] + outer[2] + SLACK &&
        inner[1] + inner[3] <= outer[1] + outer[3] + SLACK
    )
}

function same(a: Frame, b: Frame): boolean {
    return a.every((v, i) => Math.abs(v - b[i]!) <= SLACK)
}

function isFrame(value: unknown): value is Frame {
    return (
        Array.isArray(value) &&
        value.length === 4 &&
        value.every((v) => typeof v === 'number' && Number.isFinite(v))
    )
}

function isWindow(value: unknown): value is GuardWindow {
    const w = value as Partial<GuardWindow> | null
    return (
        typeof w === 'object' &&
        w !== null &&
        Number.isInteger(w.index) &&
        typeof w.number === 'number' &&
        typeof w.owner === 'string' &&
        typeof w.pid === 'number' &&
        typeof w.layer === 'number' &&
        typeof w.alpha === 'number' &&
        isFrame(w.frame)
    )
}

/** A raw line as a check, or undefined when any field is missing or ill-typed. */
export function parseCheck(value: unknown): GuardCheck | undefined {
    const c = value as Partial<GuardCheck> | null
    if (
        typeof c !== 'object' ||
        c === null ||
        !Number.isInteger(c.check) ||
        typeof c.t !== 'number' ||
        !Number.isFinite(c.t) ||
        typeof c.locked !== 'boolean' ||
        typeof c.frontmost !== 'string' ||
        !isFrame(c.visibleFrame) ||
        !Array.isArray(c.windows) ||
        !c.windows.every(isWindow)
    )
        return undefined
    return c as GuardCheck
}

/**
 * Decides, check by check, whether our windows stay where they were placed,
 * uncovered and covering nothing, at the normal level, inside the visible
 * frame, on an unlocked screen, with no check missing.
 */
export class WindowGuard {
    readonly #owners: ReadonlySet<string>
    readonly #spot: Frame
    readonly #gapMs: number
    readonly #appearMs: number
    /** Owners whose window must be present: since when expected, and whether seen. */
    readonly #expected = new Map<string, { since: number; seen: boolean }>()
    #last: { check: number; t: number } | undefined
    /** First instant at which a window can appear, even before check 1. */
    #watchSince: number | undefined

    /**
     * @param owners - process names whose windows are ours
     * @param spot - where each of our windows must sit, AppKit points
     * @param gapMs - the longest allowed time between two checks
     * @param appearMs - how long an expected window may take to first appear
     */
    constructor(
        owners: Iterable<string>,
        spot: Frame,
        gapMs = 500,
        appearMs = 15_000
    ) {
        this.#owners = new Set(owners)
        this.#spot = spot
        this.#gapMs = gapMs
        this.#appearMs = appearMs
    }

    /** From now until `release`, a window of `owner` must be in every check once it has appeared. */
    expect(owner: string, nowMs: number): void {
        this.#watchSince ??= nowMs
        this.#expected.set(owner, { since: nowMs, seen: false })
    }

    /** `owner`'s window is about to go on purpose. */
    release(owner: string): void {
        this.#expected.delete(owner)
    }

    /** The time of the last check, epoch ms. */
    get lastMs(): number | undefined {
        return this.#last?.t
    }

    /**
     * Problems between checks: no check for longer than the gap, or an
     * expected window that never appeared. Call it on a timer, with how long
     * the timer itself was held since its previous tick: a held timer means
     * the caller was held, not the probe, so the checks printed meanwhile are
     * still unread and nothing is judged until they are (`evaluate` then
     * judges their own counter and timestamps).
     */
    idle(nowMs: number, sinceTickMs = 0): GuardProblem[] {
        if (sinceTickMs > this.#gapMs) return []
        const problems: GuardProblem[] = []
        const since = this.#last?.t ?? this.#watchSince
        if (since !== undefined && nowMs - since > this.#gapMs)
            problems.push({
                kind: 'gap',
                detail: `no guard check for ${(nowMs - since).toFixed(0)} ms`,
                t: nowMs,
            })
        for (const [owner, e] of this.#expected)
            if (!e.seen && nowMs - e.since > this.#appearMs)
                problems.push({
                    kind: 'missing',
                    detail: `${owner}'s window never appeared`,
                    t: nowMs,
                })
        return problems
    }

    /** Problems in one raw check (an unparsable check is itself a problem). */
    evaluate(raw: unknown): GuardProblem[] {
        const check = parseCheck(raw)
        if (!check)
            return [
                {
                    kind: 'malformed',
                    detail: `unreadable guard check ${JSON.stringify(raw)?.slice(0, 120)}`,
                    t: Date.now(),
                },
            ]
        const problems: GuardProblem[] = []
        const problem = (kind: GuardProblemKind, detail: string) =>
            problems.push({ kind, detail, t: check.t })
        const last = this.#last
        if (last) {
            if (check.check !== last.check + 1)
                problem(
                    'gap',
                    `check ${check.check} follows check ${last.check}`
                )
            if (check.t <= last.t || check.t - last.t > this.#gapMs)
                problem(
                    'gap',
                    `${(check.t - last.t).toFixed(0)} ms between checks`
                )
        } else {
            if (check.check !== 1)
                problem('gap', `first guard check is ${check.check}, not 1`)
            if (
                this.#watchSince !== undefined &&
                check.t - this.#watchSince > this.#gapMs
            )
                problem('gap', 'first guard check arrived late')
        }
        this.#last = { check: check.check, t: check.t }
        if (check.locked) problem('locked', 'the screen is locked')

        const ours = check.windows.filter((w) => this.#owners.has(w.owner))
        for (const [owner, e] of this.#expected) {
            const present = ours.some((w) => w.owner === owner)
            if (present) e.seen = true
            else if (e.seen) problem('missing', `${owner}'s window is gone`)
        }
        for (const w of ours) {
            const id = `${w.owner}#${w.pid} (window ${w.number})`
            if (w.layer !== 0) problem('level', `${id} is at layer ${w.layer}`)
            if (!same(w.frame, this.#spot))
                problem(
                    'moved',
                    `${id} is at ${w.frame.join(',')}, not ${this.#spot.join(',')}`
                )
            const within = inside(w.frame, check.visibleFrame)
            if (!within)
                problem(
                    'outside',
                    `${id} is outside the visible frame ${check.visibleFrame.join(',')}`
                )
            for (const other of check.windows) {
                if (
                    this.#owners.has(other.owner) ||
                    !intersects(other.frame, w.frame)
                )
                    continue
                const otherId = `${other.owner}#${other.pid} (window ${other.number}, layer ${other.layer})`
                if (other.index < w.index) {
                    // the Dock's screen-wide window draws only outside the visible frame
                    const dock =
                        other.owner === 'Dock' && other.layer === 20 && within
                    if (!dock) problem('covered', `${otherId} is above ${id}`)
                } else if (other.layer === 0) {
                    problem('above', `${id} is above ${otherId}`)
                }
            }
        }
        return problems
    }
}

/** Whether an activation event names one of our processes (by name or pid). */
export function isOurActivation(
    activated: string,
    owners: Iterable<string>,
    pids: Iterable<number>
): boolean {
    const name = activated.replace(/#\d+$/, '')
    const pid = Number(activated.match(/#(\d+)$/)?.[1])
    return [...owners].includes(name) || [...pids].includes(pid)
}
