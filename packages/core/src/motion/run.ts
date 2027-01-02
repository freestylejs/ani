/**
 * A timeline: one passage of a definition through a value, on a time of its
 * own that starts at 0.
 *
 *   The same time of a timeline is always the same picture.
 *   A key belongs to one timeline: the last that was played, sought or
 *   scrubbed. One that lost a key is cut; its other keys go on.
 *   It is over when its last written step is and every key has settled.
 *   One that starts, or starts again, starts from the state its keys have then.
 */
import type { Core } from './core'
import { fail } from './fault'
import type { How } from './how'

declare const __ANI_DEV__: boolean

/** How a playing ended. */
export type RunResult = 'ended' | 'interrupted' | 'disposed'
export type TimelineStatus = 'IDLE' | 'PLAYING' | 'PAUSED' | 'ENDED'

/** The speeds a motion leaves with: values by key, or a function of the item. */
export type Speeds =
    | Readonly<Record<string, unknown>>
    | ((index: number, count: number) => Readonly<Record<string, unknown>>)

/** An input that moves a timeline's time. */
export interface Drive {
    readonly progress: () => number
    /** Where it is next. */
    next: number
    /** Where it was a frame ago, and how long that frame took. */
    was: number
    took: number
}

/** One playing's promise, made only when someone asks for it. */
interface Waiting {
    readonly promise: Promise<RunResult>
    settle(result: RunResult): void
}

/** What functions of a definition gave. They are asked once, so the same time stays the same picture. */
export interface Answers {
    /** How many items they were asked for: with another number they are asked again. */
    readonly count: number
    readonly given: unknown[]
}

export class Run {
    readonly core: Core
    readonly motion: unknown
    /** The way of its steps that name none; `undefined`: the value's own. */
    readonly how: How | undefined
    readonly speeds: Speeds | undefined
    /** The one item it moves, or -1 for all of them. */
    readonly only: number

    /** Where it stands: `status`, but for one that was cut. */
    state: TimelineStatus = 'IDLE'
    /** Another timeline took a key of it. */
    cut = false
    /** Its time now. `Infinity`: at its end. */
    at = 0
    /** How much faster than written it passes (`reducedMotion: { maxDuration }`). */
    pace = 1
    /** The seconds its steps take as written. */
    written = 0
    /** How many of its lanes still move. */
    left = 0
    /** How many lanes it took when it started. */
    size = 0
    /** It is one step a key, with no wait. */
    pose = false
    /** `follow` made it and aims it anew: nobody else is handed it. */
    chased = false
    /** What moves its time in place of the clock. */
    drive: Drive | null = null
    /** Whether its value has it on the list of those on their way. */
    place = 0
    answers: Answers | null = null
    /** Its length, once worked out for this start. */
    private length: number | null = null
    private outcome: RunResult | null = null
    private waiting: Waiting | null = null

    constructor(
        core: Core,
        motion: unknown,
        how: How | undefined,
        speeds: Speeds | undefined,
        only: number
    ) {
        this.core = core
        this.motion = motion
        this.how = how
        this.speeds = speeds
        this.only = only
    }

    get status(): TimelineStatus {
        this.core.sync()
        return this.cut || this.core.disposed ? 'IDLE' : this.state
    }

    get time(): number {
        this.core.sync()
        if (this.cut || this.state === 'IDLE') return 0
        return this.at === Number.POSITIVE_INFINITY ? this.duration : this.at
    }

    get duration(): number {
        const { core } = this
        core.sync()
        if (this.cut || this.state === 'IDLE')
            return core.disposed ? 0 : core.measure(this)
        return this.full
    }

    /** Its length, once it has started. */
    get full(): number {
        this.length ??= this.core.lengthOf(this)
        return this.length
    }

    get finished(): Promise<RunResult> {
        if (this.outcome !== null) return Promise.resolve(this.outcome)
        if (this.waiting === null) {
            let settle!: (result: RunResult) => void
            const promise = new Promise<RunResult>((resolve) => {
                settle = resolve
            })
            this.waiting = { promise, settle }
            if (this.core.disposed) this.end('disposed')
            else {
                this.core.await(this)
                if (this.state === 'ENDED') this.endLater()
            }
        }
        return this.waiting?.promise ?? Promise.resolve('disposed')
    }

    /** Goes on from where it is held. New, ended or cut: starts from the state its keys have now. */
    play(): this {
        const { core } = this
        core.sync()
        if (core.disposed) this.end('disposed')
        else if (this.cut || this.state === 'IDLE' || this.state === 'ENDED')
            core.launch(this, true)
        else if (this.state === 'PAUSED' || this.drive !== null)
            core.move(this, this.at, 'PLAYING')
        return this
    }

    /** Holds the keys it moves; others go on. */
    pause(): this {
        const { core } = this
        core.sync()
        if (core.disposed || this.state !== 'PLAYING') return this
        if (this.cut) core.release(this)
        else core.move(this, this.at, 'PAUSED')
        return this
    }

    /** Shows a time. A playing one plays on from there. */
    seek(seconds: number): this {
        if (!Number.isFinite(seconds))
            fail(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__ ? 'seek() needs a finite time in seconds.' : '',
                RangeError
            )
        const { core } = this
        core.sync()
        const plays =
            this.state === 'PLAYING' && !this.cut && this.drive === null
        core.move(this, seconds, plays ? 'PLAYING' : 'PAUSED')
        return this
    }

    /** Its time follows a progress from 0 to 1 in place of the clock, until `pause()` or `play()`. */
    scrub(progress: () => number): this {
        const { core } = this
        if (core.stage !== null && core.chooser === null)
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? '`scrub` follows an input every frame: it needs the frames of the clock.'
                    : ''
            )
        if (this.duration === Number.POSITIVE_INFINITY)
            fail(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__ ? 'scrub(progress) needs a motion that ends.' : ''
            )
        core.steer(this, progress)
        return this
    }

    /** Is at its end, at once. */
    finish(): this {
        const { core } = this
        core.sync()
        if (this.state !== 'ENDED' || this.cut)
            core.move(this, Number.POSITIVE_INFINITY, 'ENDED')
        return this
    }

    /* ── the engine's side ── */

    /** Seconds of the clock until it is over, or all it still moves is. */
    get remains(): number {
        const end = this.cut ? this.core.lengthOf(this) : this.full
        return (end - this.at) / this.pace
    }

    /** It starts, or starts again: what `finished` said no longer holds. */
    begin(state: TimelineStatus): void {
        if (this.state === 'ENDED') this.end('ended')
        this.outcome = null
        this.cut = false
        this.drive = null
        this.state = state
    }

    /** Its lanes were aimed again on the way (`follow`): its length is worked out anew. */
    remeasure(): void {
        this.length = null
    }

    /** It starts from the state its keys have now, at 0. */
    restart(written: number, pace: number): void {
        this.begin('PLAYING')
        this.at = 0
        this.left = 0
        this.size = 0
        this.written = written
        this.pace = pace
        this.length = null
    }

    /** Tells whoever waits how this playing ended. */
    end(result: RunResult): void {
        if (this.outcome !== null) return
        // over, though nobody was told yet
        this.outcome = this.state === 'ENDED' ? 'ended' : result
        const { waiting } = this
        if (waiting === null) return
        this.waiting = null
        this.core.unawait(this)
        waiting.settle(this.outcome)
    }

    /**
     * It ended without taking any time. Whoever waits is told in a task of its
     * own, so a loop that awaits one motion after another never holds the page.
     */
    endLater(): void {
        if (this.waiting !== null)
            setTimeout(() => {
                if (this.state === 'ENDED') this.end('ended')
            })
    }

    /** Another timeline, `set` or `stop` takes a key of it. */
    lose(moving: boolean): void {
        if (moving) this.left--
        this.cut = true
        this.core.leaves(this)
        this.end('interrupted')
    }

    /** It is over, and at its end. */
    arrive(): void {
        this.state = 'ENDED'
        this.at = Number.POSITIVE_INFINITY
        this.drive = null
    }
}
