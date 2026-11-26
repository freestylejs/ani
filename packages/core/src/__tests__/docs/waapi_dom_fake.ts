/**
 * A minimal Web Animations API for the jsdom docs runners: examples that bind
 * a native animation (`waapiTimeline`, layout's `'waapi'` engine,
 * `waapiFollow`) run without a browser. Nothing advances on its own: an
 * animation stays where the example left it until it is finished or
 * cancelled. Timing is proven by the browser suites, not here.
 */

interface FakeEffect {
    target: Element | null
    keyframes: readonly unknown[] | null
    options: KeyframeEffectOptions
}

export class FakeKeyframeEffect implements FakeEffect {
    public constructor(
        public readonly target: Element | null,
        public readonly keyframes: readonly unknown[] | null,
        public readonly options: KeyframeEffectOptions
    ) {}
}

export class FakeAnimation {
    public currentTime: number | null = null
    public startTime: number | null = null
    public playState: AnimationPlayState = 'idle'
    public playbackRate = 1
    public readonly ready: Promise<FakeAnimation>
    readonly #finished: Promise<void>
    #resolveFinished!: () => void
    #rejectFinished!: (reason: unknown) => void

    public constructor(
        public readonly effect: FakeEffect,
        public readonly timeline: { currentTime: number | null } | null
    ) {
        this.ready = Promise.resolve(this)
        this.#finished = new Promise<void>((resolve, reject) => {
            this.#resolveFinished = resolve
            this.#rejectFinished = reject
        })
        this.#finished.catch(() => undefined)
    }

    public get finished(): Promise<void> {
        return this.#finished
    }

    public commitStyles(): void {
        /* noop */
    }

    public play(): void {
        this.playState = 'running'
        this.startTime =
            (this.timeline?.currentTime ?? 0) - (this.currentTime ?? 0)
    }

    public pause(): void {
        this.playState = 'paused'
        this.startTime = null
        this.currentTime ??= 0
    }

    public cancel(): void {
        this.playState = 'idle'
        this.startTime = null
        this.currentTime = null
        this.#rejectFinished(new Error('animation canceled'))
    }

    public finish(): void {
        this.playState = 'finished'
        this.#resolveFinished()
    }
}

/**
 * Installs the fake on `window` and `globalThis`, and a `document.timeline`
 * whose `currentTime` reads `now()` (jsdom has none).
 */
export function installWaapiDomFake(win: Window, now: () => number): void {
    for (const target of [
        globalThis as unknown as Record<string, unknown>,
        win as unknown as Record<string, unknown>,
    ]) {
        target.KeyframeEffect = FakeKeyframeEffect
        target.Animation = FakeAnimation
    }
    Object.defineProperty(win.document, 'timeline', {
        configurable: true,
        value: {
            get currentTime() {
                return now()
            },
        },
    })
}
