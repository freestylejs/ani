/**
 * Deterministic subset of Web Animations for the jsdom docs runners.
 * The runner advances the timeline with tick(), after its frame callbacks.
 * A pending play holds time until tick resolves it. No CSS is rendered;
 * browser suites, not this fake, establish presentation and interpolation.
 */
interface FakeEffect {
    target: Element | null
    keyframes: readonly unknown[] | null
    options: KeyframeEffectOptions
}

export class FakeKeyframeEffect implements FakeEffect {
    constructor(
        readonly target: Element | null,
        readonly keyframes: readonly unknown[] | null,
        readonly options: KeyframeEffectOptions
    ) {}
}

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((yes, no) => {
        resolve = yes
        reject = no
    })
    // A native cancel rejects a promise even if nobody observes it.
    void promise.catch(() => undefined)
    return { promise, resolve, reject }
}

export class FakeAnimation {
    playState: AnimationPlayState = 'idle'
    playbackRate = 1
    #hold: number | null = null
    #start: number | null = null
    #pending = false
    #ready = deferred<FakeAnimation>()
    #finished = deferred<FakeAnimation>()

    constructor(
        readonly effect: FakeEffect,
        readonly timeline: { currentTime: number | null } | null
    ) {
        this.#ready.resolve(this)
    }

    get ready() {
        return this.#ready.promise
    }

    get finished() {
        return this.#finished.promise
    }

    get pending() {
        return this.#pending
    }

    get endTime(): number {
        const { duration, delay, iterations, endDelay } = this.effect.options
        return Math.max(
            0,
            Number(delay ?? 0) +
                Number(duration ?? 0) * (iterations ?? 1) +
                (endDelay ?? 0)
        )
    }

    get startTime() {
        return this.#start
    }

    set startTime(value: number | null) {
        const time = this.currentTime
        this.#start = value
        this.#hold = value === null ? time : null
        if (value !== null) {
            this.playState = 'running'
            this.#pending = false
            this.#ready.resolve(this)
        }
    }

    get currentTime(): number | null {
        const now = this.timeline?.currentTime
        // one that finished keeps its start, and stands at its end
        if (
            this.#start !== null &&
            now != null &&
            this.playState !== 'finished'
        )
            return (now - this.#start) * this.playbackRate
        return this.#hold
    }

    set currentTime(value: number | null) {
        const now = this.timeline?.currentTime
        if (
            this.#start !== null &&
            now != null &&
            value !== null &&
            this.playbackRate !== 0 &&
            this.playState !== 'finished'
        )
            this.#start = now - value / this.playbackRate
        else {
            this.#start = null
            this.#hold = value
        }
    }

    commitStyles(): void {
        // Legacy timeline examples use this operation; jsdom cannot paint.
    }

    play(): void {
        if (this.#pending || this.playState === 'running') return
        if (this.playState === 'finished') this.#finished = deferred()
        let hold = this.currentTime ?? 0
        if (this.playbackRate >= 0 && hold >= this.endTime) hold = 0
        if (this.playbackRate < 0 && hold <= 0) hold = this.endTime
        this.#hold = hold
        this.#start = null
        this.#ready = deferred()
        this.#pending = true
        this.playState = 'running'
    }

    pause(): void {
        this.#hold = this.currentTime ?? 0
        this.#start = null
        this.#pending = false
        this.#ready.resolve(this)
        this.playState = 'paused'
    }

    cancel(): void {
        if (this.playState === 'idle') return
        const reason = new DOMException('Animation canceled', 'AbortError')
        if (this.#pending) this.#ready.reject(reason)
        this.#ready = deferred()
        this.#ready.resolve(this)
        this.#finished.reject(reason)
        this.#finished = deferred()
        this.#pending = false
        this.#start = null
        this.#hold = null
        this.playState = 'idle'
    }

    finish(): void {
        this.#hold = this.playbackRate < 0 ? 0 : this.endTime
        const now = this.timeline?.currentTime
        if (now != null && this.playbackRate !== 0)
            this.#start ??= now - this.#hold / this.playbackRate
        this.#pending = false
        this.#ready.resolve(this)
        this.playState = 'finished'
        this.#finished.resolve(this)
    }

    tick(): void {
        if (this.playState !== 'running') return
        const now = this.timeline?.currentTime
        if (this.#pending && now != null && this.playbackRate !== 0)
            this.startTime = now - (this.#hold ?? 0) / this.playbackRate
        const time = this.currentTime
        if (
            !this.#pending &&
            time !== null &&
            (this.playbackRate > 0
                ? time >= this.endTime
                : this.playbackRate < 0 && time <= 0)
        )
            this.finish()
    }
}

/** Install per test, track the actual native effects, and restore all globals. */
export function installWaapiDomFake(win: Window, now: () => number) {
    const animations: FakeAnimation[] = []
    class InstalledAnimation extends FakeAnimation {
        constructor(
            effect: FakeEffect,
            timeline: { currentTime: number | null } | null
        ) {
            super(effect, timeline)
            animations.push(this)
        }
    }
    const restores: (() => void)[] = []
    const install = (target: object, name: string, value: unknown) => {
        const previous = Object.getOwnPropertyDescriptor(target, name)
        Object.defineProperty(target, name, {
            configurable: true,
            writable: true,
            value,
        })
        restores.push(() => {
            if (previous) Object.defineProperty(target, name, previous)
            else Reflect.deleteProperty(target, name)
        })
    }
    for (const target of new Set([globalThis, win])) {
        install(target, 'KeyframeEffect', FakeKeyframeEffect)
        install(target, 'Animation', InstalledAnimation)
    }
    // `ani.browser` asks an element for it
    install(
        (win as Window & typeof globalThis).Element.prototype,
        'animate',
        function (
            this: Element,
            ...given: [Keyframe[], KeyframeAnimationOptions?]
        ) {
            const animation = new Animation(new KeyframeEffect(this, ...given))
            animation.play()
            return animation
        }
    )
    install(win.document, 'timeline', {
        get currentTime() {
            return now()
        },
    })
    return {
        animations,
        live: () =>
            animations.filter((animation) => animation.playState !== 'idle'),
        tick() {
            for (const animation of animations) animation.tick()
        },
        restore() {
            for (const animation of animations) animation.cancel()
            for (const undo of restores.reverse()) undo()
        },
    }
}
