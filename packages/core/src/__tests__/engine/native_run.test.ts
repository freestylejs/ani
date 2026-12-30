import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    type ChannelMotion,
    channel,
    FrameEngine,
    NATIVE_HORIZON,
    type Sheet,
} from '~/engine'
import { SAMPLE_RATE } from '~/engine/native_run'
import { isAniError } from '~/error'
import { type Clock, createClock } from '~/loop'
import { createManualClock } from '~/testing'
import { fakeElement, flush, WaapiFake } from '../support/waapi_fake'

/**
 * The native backend of a sheet-based FrameEngine (ARCHITECTURE C-5.7,
 * C-5.8): one sheet, drawn inline frame by frame or baked into Web
 * Animations on the document timeline, composited and main-thread
 * declarations in separate animations, discrete ones as exact steps.
 */

const SPRING: ChannelMotion = {
    kind: 'spring',
    spring: { duration: 0.5, bounce: 0 },
}

class Card extends FrameEngine {
    readonly x = channel(0)
    readonly card = fakeElement()
    readonly label = fakeElement()
    /**
     * A fault a run refuses: a sheet that drops an element, or a declaration,
     * past x = 50, or leaves `visibility` absent up to there. `none` draws the card untransformed below x = 30 (a change
     * of shape a run places exactly).
     */
    fault: 'elements' | 'declarations' | 'absence' | 'none' | null = null
    constructor(clock: Clock) {
        super(clock)
    }
    moveTo(to: number, motion: ChannelMotion = SPRING) {
        const time = this.now
        this.x.launch(to, time, motion, {
            value: this.x.valueAt(time),
            velocity: this.x.velocityAt(time),
        })
        return this.playNative(this.x.settlesAt)
    }
    hold() {
        this.holdNative()
    }
    get playing() {
        return this.nativePlaying
    }
    get time() {
        return this.now
    }
    protected step() {
        // nothing to report: the test reads the drawn sheet
    }
    protected moving(time: number) {
        return !this.x.settledAt(time)
    }
    protected draw(time: number) {
        this.drawSheet(time)
    }
    protected override sheet(time: number): Sheet {
        const x = this.x.valueAt(time)
        const card: Record<string, string> = {
            transform:
                this.fault === 'none' && x < 30 ? 'none' : `translateX(${x}px)`,
            borderRadius: `${12 + x / 10}px`,
            visibility:
                x > 50 ? 'visible' : this.fault === 'absence' ? '' : 'hidden',
            color: 'red',
        }
        if (this.fault === 'declarations' && x > 50) delete card.borderRadius
        const entries = [
            { element: this.card.element, style: card },
            {
                element: this.label.element,
                style: { opacity: (x / 100).toFixed(3) },
            },
        ]
        return this.fault === 'elements' && x > 50
            ? entries.slice(0, 1)
            : entries
    }
}

const xOf = (transform: unknown) =>
    Number(/translateX\((.*)px\)/.exec(String(transform))![1])

let env: WaapiFake

beforeEach(() => {
    env = new WaapiFake()
    env.install()
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

function documentClock(): Clock {
    return createClock({ reducedMotion: false })
}

describe('a native run (C-5.8)', () => {
    it('bakes composited and main-thread declarations into separate animations, discrete ones as steps, constants inline', () => {
        const card = new Card(documentClock())
        expect(card.moveTo(100)).toBe(true)
        const animations = env.elements()
        const of = (target: unknown) =>
            animations.filter((a) => a.effect.target === target)
        const onCard = of(card.card.element)
        // transform | borderRadius | visibility
        expect(onCard).toHaveLength(3)
        const names = onCard.map((a) =>
            Object.keys(a.keyframes[0]!).filter((k) => k !== 'offset')
        )
        expect(names).toEqual([['transform'], ['borderRadius'], ['visibility']])
        expect(of(card.label.element)).toHaveLength(1)
        // what never changes is written once, inline
        expect(card.card.style.color).toBe('red')
        expect(card.card.style.transform).toBeUndefined()
        // every animation shows the run's start until its first frame
        for (const a of env.live()) expect(a.playState).toBe('paused')
        expect(env.clocks()).toHaveLength(1)
        card.dispose()
    })

    it('places a discrete switch where the sheet switches, to well under a frame', () => {
        const card = new Card(documentClock())
        card.moveTo(100)
        const visibility = env
            .elements()
            .find((a) => 'visibility' in a.keyframes[0]!)!
        const frames = visibility.keyframes
        expect(frames[0]).toMatchObject({ offset: 0, visibility: 'hidden' })
        expect(frames.at(-1)).toMatchObject({
            offset: 1,
            visibility: 'visible',
        })
        const switches = frames.filter(
            (f, i) => i > 0 && f.offset === frames[i - 1]!.offset
        )
        expect(switches).toHaveLength(1)
        const at = switches[0]!.offset! * card.x.settlesAt
        // the spring crosses 50 there
        expect(card.x.valueAt(at)).toBeCloseTo(50, 3)
        card.dispose()
    })

    it('needs no frame of the clock while it plays; the engine time is the run time; it lands inline', async () => {
        const clock = documentClock()
        const card = new Card(clock)
        card.moveTo(100)
        expect(clock.size).toBe(0)
        env.frame(env.now)
        env.resolvePending(env.now)
        for (const a of env.live()) expect(a.playState).toBe('running')
        env.advance(200)
        expect(card.time).toBeCloseTo(0.2, 6)
        expect(clock.size).toBe(0)
        // nothing is written inline mid-run
        expect(card.card.style.transform).toBeUndefined()
        env.advance(card.x.settlesAt * 1000)
        await flush()
        expect(card.playing).toBe(false)
        expect(xOf(card.card.style.transform)).toBe(100)
        expect(card.card.style.visibility).toBe('visible')
        expect(card.label.style.opacity).toBe('1.000')
        expect(env.live()).toHaveLength(0)
        card.dispose()
    })

    it('its keyframes are the sheet sampled on the shared grid', () => {
        const card = new Card(documentClock())
        card.moveTo(100)
        const transform = env
            .elements()
            .find((a) => 'transform' in a.keyframes[0]!)!
        const until = card.x.settlesAt
        for (const frame of transform.keyframes) {
            const t = frame.offset! * until
            expect(xOf(frame.transform)).toBeCloseTo(card.x.valueAt(t), 6)
        }
        expect(transform.keyframes[1]!.offset! * until).toBeCloseTo(
            SAMPLE_RATE,
            9
        )
        card.dispose()
    })

    it('a command mid-run replaces the run from where it is drawn: the new animations cover before the old go', () => {
        const card = new Card(documentClock())
        card.moveTo(100)
        env.frame(env.now)
        env.resolvePending(env.now)
        env.advance(150)
        const old = env.live()
        const at = card.time
        const drawnThen = card.x.valueAt(at)
        card.moveTo(0)
        for (const a of old) expect(a.playState).toBe('idle')
        const transform = env
            .elements()
            .find((a) => 'transform' in a.keyframes[0]!)!
        expect(xOf(transform.keyframes[0]!.transform)).toBeCloseTo(drawnThen, 3)
        card.dispose()
    })

    it('a hold writes the sheet at the run time inline and ends the run (a finger catches it)', () => {
        const card = new Card(documentClock())
        card.moveTo(100)
        env.frame(env.now)
        env.resolvePending(env.now)
        env.advance(120)
        card.hold()
        expect(card.playing).toBe(false)
        expect(xOf(card.card.style.transform)).toBeCloseTo(
            card.x.valueAt(0.12),
            6
        )
        expect(env.live()).toHaveLength(0)
        card.dispose()
    })

    it('a motion past the horizon plays as consecutive runs', async () => {
        const card = new Card(documentClock())
        card.moveTo(100, { kind: 'tween', duration: NATIVE_HORIZON + 2 })
        expect(env.clocks()[0]!.duration).toBe(NATIVE_HORIZON * 1000)
        env.frame(env.now)
        env.resolvePending(env.now)
        env.advance(NATIVE_HORIZON * 1000)
        await flush()
        expect(card.playing).toBe(true)
        expect(env.clocks()[0]!.duration).toBeCloseTo(2000, 6)
        // one time base: a late first frame shows all the time since the
        // first run ended, not one frame of it
        env.stall(50)
        env.frame(env.now)
        expect(env.clocks()[0]!.currentTime).toBeCloseTo(50, 6)
        card.dispose()
    })

    for (const fault of ['elements', 'declarations', 'absence'] as const) {
        it(`refuses a sheet whose ${fault} change, holds the playing run and draws on frame by frame`, () => {
            const clock = documentClock()
            const card = new Card(clock)
            card.moveTo(40)
            const playing = env.live()
            card.fault = fault
            let caught: unknown
            try {
                card.moveTo(100)
            } catch (error) {
                caught = error
            }
            expect(isAniError(caught) && caught.code).toBe('ANI_INVALID_CONFIG')
            // the playing run is held where it is drawn
            for (const a of playing) expect(a.playState).toBe('idle')
            expect(card.playing).toBe(false)
            // the motion goes on inline: nothing freezes
            expect(clock.size).toBe(1)
            card.dispose()
            clock.dispose()
        })
    }

    it('interpolates each side of a change of shape and switches exactly between them', () => {
        const card = new Card(documentClock())
        card.fault = 'none'
        card.moveTo(100)
        const transform = env
            .elements()
            .find((a) => 'transform' in a.keyframes[0]!)!
        const frames = transform.keyframes
        const pairs = frames.filter(
            (f, i) => i > 0 && f.offset === frames[i - 1]!.offset
        )
        expect(pairs).toHaveLength(1)
        const at = pairs[0]!.offset! * card.x.settlesAt
        expect(card.x.valueAt(at)).toBeCloseTo(30, 3)
        const switchAt = frames.indexOf(pairs[0]!)
        expect(frames[switchAt - 1]!.transform).toBe('none')
        expect(xOf(frames[switchAt]!.transform)).toBeCloseTo(30, 2)
        // past the switch the transform interpolates sample to sample
        expect(
            frames.slice(switchAt).every((f) => f.transform !== 'none')
        ).toBe(true)
        card.dispose()
    })

    it('a command with nothing to move draws at once and wakes for one frame', () => {
        const clock = documentClock()
        const card = new Card(clock)
        expect(card.moveTo(0)).toBe(true)
        expect(env.animations).toHaveLength(0)
        expect(xOf(card.card.style.transform)).toBe(0)
        expect(clock.size).toBe(1)
        card.dispose()
        clock.dispose()
    })

    it('dispose leaves the elements where the run drew them', () => {
        const card = new Card(documentClock())
        card.moveTo(100)
        env.frame(env.now)
        env.resolvePending(env.now)
        env.advance(100)
        card.dispose()
        expect(xOf(card.card.style.transform)).toBeCloseTo(
            card.x.valueAt(0.1),
            6
        )
        expect(env.live()).toHaveLength(0)
    })
})

describe('off the document timeline, the same sheet is drawn frame by frame (C-5.8)', () => {
    it('a manual clock draws inline and makes no animation', () => {
        const m = createManualClock()
        const card = new Card(m.clock)
        expect(card.moveTo(100)).toBe(false)
        expect(env.animations).toHaveLength(0)
        m.frame(16)
        m.frames(80, 16)
        expect(xOf(card.card.style.transform)).toBe(100)
        expect(card.card.style.visibility).toBe('visible')
        expect(m.clock.size).toBe(0)
        card.dispose()
    })

    it('a clock with a time scale is off the document timeline', () => {
        const clock = createClock({ reducedMotion: false })
        expect(clock.onDocumentTimeline).toBe(true)
        clock.timeScale = 0.5
        expect(clock.onDocumentTimeline).toBe(false)
        const card = new Card(clock)
        expect(card.moveTo(100)).toBe(false)
        expect(env.animations).toHaveLength(0)
        card.dispose()
        clock.timeScale = 1
        clock.pause()
        expect(clock.onDocumentTimeline).toBe(false)
        clock.dispose()
    })
})
