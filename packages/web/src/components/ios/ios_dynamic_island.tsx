'use client'

import type { FailReason } from '@freestylejs/ani-gesture'
import { useTimeline } from '@freestylejs/ani-react'
import { useLongPress, useTap } from '@freestylejs/ani-react/gesture'
import {
    type CSSProperties,
    type ReactNode,
    useCallback,
    useEffect,
    useId,
    useReducer,
    useRef,
    useState,
} from 'react'
import { Glyph, type GlyphName, IosDevice } from './device'
import {
    formatTime,
    IslandNumber,
    IslandProgress,
    Playback,
    useSecond,
} from './island/island_content'
import { IslandEngine, type Lobe, measureLayer } from './island/island_engine'
import {
    type ContentMeasure,
    expandedBottomWidth,
    expandedWidth,
    type LayerKind,
    type Presentation,
    restShape,
} from './island/island_geometry'
import { ISLAND_MOTION, ISLAND_METRICS as M } from './island/island_tables'
import { clockOf } from './kit/clock_driven'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

/**
 * Every state the island can show. `music-expanded` and `call` are expanded;
 * `split` is the timer in the pill with Now Playing in the detached capsule.
 */
export type IosDynamicIslandActivity =
    | 'idle'
    | 'timer'
    | 'music'
    | 'music-expanded'
    | 'call'
    | 'call-active'
    | 'split'

export interface IosDynamicIslandProps extends IosMotionProps {
    /** Controlled activity. The owner decides whether a proposed change is accepted. */
    readonly activity?: IosDynamicIslandActivity | undefined
    readonly defaultActivity?: IosDynamicIslandActivity | undefined
    readonly onActivityChange?:
        | ((activity: IosDynamicIslandActivity) => void)
        | undefined
}

const ACTIVITIES: readonly IosDynamicIslandActivity[] = [
    'idle',
    'timer',
    'music',
    'music-expanded',
    'call',
    'call-active',
    'split',
]

const PRESENTATION: Record<IosDynamicIslandActivity, Presentation> = {
    idle: 'idle',
    timer: 'compact',
    music: 'compact',
    'call-active': 'compact',
    'music-expanded': 'expanded',
    call: 'expanded',
    split: 'minimal',
}

/** The activity on show: a change of it passes through the idle shape. */
const IDENTITY: Record<IosDynamicIslandActivity, string | null> = {
    idle: null,
    timer: 'timer',
    split: 'timer',
    music: 'music',
    'music-expanded': 'music',
    call: 'call',
    'call-active': 'call',
}

const LABELS: Record<IosDynamicIslandActivity, string> = {
    idle: 'Idle',
    timer: 'Timer',
    music: 'Now Playing',
    'music-expanded': 'Now Playing',
    call: 'Incoming Call',
    'call-active': 'Call',
    split: 'Timer + Music',
}

const ROWS: readonly {
    id: IosDynamicIslandActivity
    glyph: GlyphName
    tint: string
}[] = [
    { id: 'idle', glyph: 'xmark', tint: '#8e8e93' },
    { id: 'timer', glyph: 'timer', tint: '#ff9f0a' },
    { id: 'music', glyph: 'play', tint: '#ff375f' },
    { id: 'call', glyph: 'phone', tint: '#30d158' },
    { id: 'split', glyph: 'plus', tint: '#0a84ff' },
]

/** The panel row that owns an activity. */
function controlOf(
    activity: IosDynamicIslandActivity
): IosDynamicIslandActivity {
    if (activity === 'music-expanded') return 'music'
    if (activity === 'call-active') return 'call'
    return activity
}

const TRACKS = [
    {
        title: 'Golden Hour',
        artist: 'Maya Rowe',
        length: 214,
        art: 'linear-gradient(135deg,#ff5f6d,#ffc371)',
        tint: '#ffb37a',
    },
    {
        title: 'Low Tide',
        artist: 'The Paper Sails',
        length: 187,
        art: 'linear-gradient(135deg,#4facfe,#7b5cff)',
        tint: '#8fb4ff',
    },
    {
        title: 'Night Bus',
        artist: 'Oriel',
        length: 241,
        art: 'linear-gradient(135deg,#43e97b,#1b7f79)',
        tint: '#6fe3a6',
    },
] as const
const TIMER_SECONDS = 300
const START_POSITION = 72

const APPS: readonly (readonly [string, string, GlyphName | null])[] = [
    ['Messages', 'linear-gradient(#65e97e,#2fc94c)', 'reply'],
    ['Calendar', '#fff', null],
    [
        'Photos',
        'conic-gradient(from 90deg,#ffcf3d,#ff7a3d,#ff3d82,#a23dff,#3d7bff,#3dd9ff,#3dff8a,#ffcf3d)',
        null,
    ],
    ['Camera', 'linear-gradient(#8e9298,#5a5e64)', 'location'],
    ['Mail', 'linear-gradient(#5ab3ff,#1d7bf5)', 'envelope'],
    ['Clock', '#111', 'timer'],
    ['Maps', 'linear-gradient(135deg,#7fd8a5,#5fb3f0)', 'location'],
    ['Weather', 'linear-gradient(#5aa9ff,#2e74e8)', null],
    ['Notes', 'linear-gradient(#ffe066,#ffc533)', 'copy'],
    ['Reminders', '#fff', null],
    ['Music', 'linear-gradient(#ff6b82,#ff2d55)', 'play'],
    ['Wallet', 'linear-gradient(#2b2b2b,#000)', 'archive'],
]

/** One content layer: an activity laid out for one presentation. */
interface LayerSpec {
    readonly key: string
    readonly kind: LayerKind
    readonly render: () => ReactNode
}

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-island{position:absolute;inset:0;color:#fff;font-size:15px;user-select:none;-webkit-user-select:none;background:radial-gradient(120% 70% at 15% 0%,#7ea6ff 0%,#0000 62%),radial-gradient(100% 60% at 100% 42%,#c56bff 0%,#0000 60%),linear-gradient(180deg,#2c3a8f,#6b2f90 55%,#c4437b)}
.ani-island-home{position:absolute;inset:0;padding:116px 22px 0;display:grid;grid-template-columns:repeat(4,60px);justify-content:space-between;align-content:start;row-gap:20px;pointer-events:none}
.ani-island-app{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:11px;font-weight:500;text-shadow:0 1px 2px #0004}
.ani-island-app i{display:grid;place-items:center;width:60px;height:60px;border-radius:14px;box-shadow:inset 0 0 0 .5px #ffffff30,0 4px 10px -4px #0006}
.ani-island-panel{position:absolute;z-index:20;left:16px;right:16px;bottom:34px}
.ani-island-panel h2{margin:0 0 6px 14px;font-size:12px;line-height:16px;font-weight:600;letter-spacing:.4px;text-transform:uppercase;color:#ffffffcc}
.ani-island-list{overflow:hidden;border-radius:14px;background:#1c1c1e9e;backdrop-filter:blur(30px) saturate(1.6);-webkit-backdrop-filter:blur(30px) saturate(1.6)}
.ani-island-row{display:flex;align-items:center;gap:12px;width:100%;height:46px;padding:0 14px;border:0;background:transparent;color:#fff;font-size:17px;letter-spacing:-.3px;text-align:left;cursor:pointer}
.ani-island-row+.ani-island-row{border-top:.5px solid #ffffff2a}
.ani-island-row:active{background:#ffffff1f}
.ani-island-row:focus-visible{outline-offset:-3px!important}
.ani-island-row b{display:grid;place-items:center;width:28px;height:28px;border-radius:7px;color:#fff}
.ani-island-row span{flex:1}
.ani-island-row u{width:8px;height:8px;border-radius:50%;background:#0a84ff;opacity:0}
.ani-island-row[aria-pressed="true"] u{opacity:1}
.ani-island-scrim{position:absolute;inset:0;z-index:38}
.ani-island-root{position:absolute;z-index:41;top:0;left:0;right:0;height:240px;pointer-events:none}
.ani-island-shadow{position:absolute;left:0;top:0;height:100px;border-radius:48px;transform-origin:0 0;opacity:0;box-shadow:0 10.7px 30.76px #0000005a,0 23.43px 81px #00000008;will-change:transform,opacity}
.ani-island-svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible}
.ani-island-svg path{fill:#000}
.ani-island-content{position:absolute;inset:0}
.ani-island-layer{position:absolute;left:0;top:0;width:0;height:0;pointer-events:none}
.ani-island-slot{position:absolute;left:0;top:0;display:flex;align-items:center;opacity:0;transform-origin:50% 50%;will-change:transform,opacity;white-space:nowrap}
.ani-island-sensor{position:absolute;top:${M.top}px;left:50%;width:${M.idle.width}px;height:${M.idle.height}px;margin-left:${-M.idle.width / 2}px;border-radius:${M.idle.height / 2}px;background:#000}
.ani-island-hit{position:absolute;left:0;top:0;padding:0;border:0;margin:0;background:transparent;border-radius:999px;cursor:pointer;pointer-events:auto;touch-action:manipulation;outline-offset:2px!important}
.ani-island-hit[hidden]{display:none}
.ani-island-time{font-size:17px;line-height:22px;font-weight:600;letter-spacing:-.25px;font-variant-numeric:tabular-nums}
.ani-island-time[data-tone="timer"]{color:#ff9f0a}
.ani-island-time[data-tone="call"]{color:#30d158}
.ani-island-char{display:inline-block;position:relative}
.ani-island-char.is-turning [data-turn="old"]{position:absolute;left:0;top:0}
.ani-island-char [data-turn]{display:inline-block;transform-origin:50% 60%}
.ani-island-art{display:block;width:23px;height:23px;border-radius:6px;box-shadow:inset 0 0 0 .5px #ffffff26}
.ani-island-glyph{display:grid;place-items:center;width:23px;height:23px}
.ani-island-eq{display:flex;align-items:center;gap:2px;height:18px}
.ani-island-eq i{display:block;width:3px;height:18px;border-radius:2px;background:currentColor;transform:scaleY(.3);animation:ani-island-eq .9s ease-in-out infinite;animation-delay:var(--eq-phase,0s)}
.ani-island-eq i:nth-child(2){animation-duration:.66s}
.ani-island-eq i:nth-child(3){animation-duration:1.1s}
.ani-island-eq i:nth-child(4){animation-duration:.78s}
.ani-ios-island[data-playing="false"] .ani-island-eq i{animation-play-state:paused}
@keyframes ani-island-eq{0%,100%{transform:scaleY(.3)}50%{transform:scaleY(1)}}
.ani-island-wave{display:flex;align-items:center;gap:2px;height:16px;color:#30d158}
.ani-island-wave i{display:block;width:2.5px;border-radius:2px;background:currentColor}
.ani-island-big-art{display:block;flex:none;width:52px;height:52px;border-radius:12px;box-shadow:inset 0 0 0 .5px #ffffff26}
.ani-island-lead{display:flex;align-items:flex-end;gap:12px}
.ani-island-meta{display:flex;flex-direction:column;justify-content:flex-end;min-width:0;line-height:20px}
.ani-island-meta strong{font-size:15px;font-weight:600;letter-spacing:-.2px;overflow:hidden;text-overflow:ellipsis}
.ani-island-meta span{font-size:15px;color:#ffffff8c;overflow:hidden;text-overflow:ellipsis}
.ani-island-bottom{display:flex;flex-direction:column;align-items:stretch;gap:6px}
.ani-island-progress{display:flex;align-items:center;gap:8px;font-size:11px;font-weight:600;color:#ffffff8c;font-variant-numeric:tabular-nums}
.ani-island-progress time{width:34px}
.ani-island-progress time:last-child{text-align:right}
.ani-island-bar{position:relative;flex:1;height:6px;border-radius:3px;background:#ffffff38;overflow:hidden}
.ani-island-fill{position:absolute;inset:0;border-radius:3px;background:#fff;transform-origin:0 50%;transform:scaleX(0)}
.ani-island-controls{display:flex;justify-content:center;align-items:center;gap:40px;height:40px}
.ani-island-ctl{display:grid;place-items:center;width:40px;height:40px;padding:0;border:0;border-radius:50%;background:transparent;color:#fff;cursor:pointer}
.ani-island-ctl:active{background:#ffffff1f}
.ani-island-ctl:focus-visible{outline-offset:-2px!important}
.ani-island-avatar{display:grid;flex:none;place-items:center;width:52px;height:52px;border-radius:50%;background:linear-gradient(160deg,#a5adc0,#5b6478);font-size:20px;font-weight:600;letter-spacing:.5px}
.ani-island-actions{display:flex;gap:12px}
.ani-island-round{display:grid;place-items:center;width:46px;height:46px;padding:0;border:0;border-radius:50%;color:#fff;cursor:pointer}
.ani-island-round:focus-visible{outline-offset:-2px!important}
.ani-island-round[data-kind="decline"]{background:#ff3b30}
.ani-island-round[data-kind="accept"]{background:#30d158}
@media (prefers-reduced-motion:reduce){.ani-island-eq i{animation:none;transform:scaleY(.6)}}
`

/**
 * The equalizer keeps its phase across layers: each bar's animation starts at
 * the time played so far (one origin for every layer; a pause holds it, as
 * `animation-play-state` holds the bars already drawn). It is seeded once,
 * when the layer mounts: a later render never re-times a running animation.
 */
function Equalizer({ tint, playback }: { tint: string; playback: Playback }) {
    const [phase] = useState(() => playback.played())
    const style = {
        color: tint,
        '--eq-phase': `${-phase}s`,
    } as CSSProperties
    return (
        <span className="ani-island-eq" style={style} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
        </span>
    )
}

const WAVE = [6, 12, 16, 10, 14, 7]
function Waveform() {
    return (
        <span className="ani-island-wave" aria-hidden="true">
            {WAVE.map((h, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed ornament
                <i key={i} style={{ height: h }} />
            ))}
        </span>
    )
}

/**
 * A Dynamic Island study built on Ani's clock and physical springs: one
 * outline with continuous corners and per-property springs fitted to the phone
 * (`island/`), content that follows the shape and crossfades without an empty
 * frame, a swell from touch-down and a long press decided at 0.1 s that
 * expands at 0.216 s even if the finger lifts (a `LongPress` on the bed clock).
 */
export function IosDynamicIsland({
    clock: clockProp,
    className = '',
    activity,
    defaultActivity = 'idle',
    onActivityChange,
}: IosDynamicIslandProps) {
    const clock = clockOf(clockProp)
    const instance = useId()
    const [uncontrolled, setUncontrolled] = useState(defaultActivity)
    const requested = activity ?? uncontrolled
    const current: IosDynamicIslandActivity = ACTIVITIES.includes(requested)
        ? requested
        : 'idle'
    const [playing, setPlaying] = useState(true)
    const [track, setTrack] = useState(0)
    const [screenWidth, setScreenWidth] = useState(0)
    const latest = useRef({ current, activity, onActivityChange })
    latest.current = { current, activity, onActivityChange }

    const root = useRef<HTMLDivElement | null>(null)
    const hit = useRef<HTMLButtonElement | null>(null)
    const bubbleHit = useRef<HTMLButtonElement | null>(null)
    const surface = useRef<{
        svg: SVGSVGElement | null
        pill: SVGPathElement | null
        bubble: SVGPathElement | null
        neck: SVGPathElement | null
        content: HTMLDivElement | null
        shadow: HTMLDivElement | null
    }>({
        svg: null,
        pill: null,
        bubble: null,
        neck: null,
        content: null,
        shadow: null,
    })
    const focusInto = useRef(false)

    const playback = useRef<Playback | null>(null)
    playback.current ??= new Playback(clock, START_POSITION, true)
    const timerAnchor = useRef<number | null>(null)
    const callAnchor = useRef<number | null>(null)
    const seen = useRef<IosDynamicIslandActivity | null>(null)
    if (seen.current !== current) {
        const was = seen.current
        if (
            IDENTITY[current] === 'timer' &&
            (was === null || IDENTITY[was] !== 'timer')
        )
            timerAnchor.current = clock.now()
        if (current === 'call-active' && was !== 'call-active')
            callAnchor.current = clock.now()
        seen.current = current
    }

    const act = (next: IosDynamicIslandActivity) => {
        const state = latest.current
        if (next === state.current) return
        if (state.activity === undefined) setUncontrolled(next)
        state.onActivityChange?.(next)
    }
    const expandMusic = () => {
        focusInto.current = true
        act('music-expanded')
    }

    const [, layerGone] = useReducer((n: number) => n + 1, 0)
    const shownKeys = useRef(new Set<string>())
    // Leaving layers stay mounted until the engine reports them gone.
    const rendered = useRef(new Map<string, LayerSpec>())
    const engine = useTimeline(
        () =>
            new IslandEngine({
                clock,
                screenWidth: 0,
                onLayerGone: (key) => {
                    if (shownKeys.current.has(key)) return
                    rendered.current.delete(key)
                    layerGone()
                },
                onLongPress: () => {
                    const now = latest.current.current
                    if (now === 'music' || now === 'split') expandMusic()
                },
            }),
        [clock]
    )

    // The swell lives on the hit area; a press held at 0.1 s is a long press.
    const expandable = current === 'music'
    // One press per lobe: the pill, or the split's detached capsule. A lift
    // ends it: before the decision it is a tap (the LongPress fails with
    // 'lifted'), after it the expansion stands. A cancel or any other failure
    // (the browser took the pointer, the finger moved off) never acts.
    const pressOptions = (lobe: Lobe, canExpand: () => boolean) => ({
        duration: ISLAND_MOTION.press.decide * 1000,
        clock: engine.timerClock,
        onPress: () => engine.pressDown(canExpand(), lobe),
        onBegin: () => engine.pressDecided(),
        onEnd: () => engine.pressEnded(),
        onCancel: () => engine.pressCancelled(),
        onFail: (reason: FailReason) =>
            reason === 'lifted' ? engine.pressEnded() : engine.pressCancelled(),
    })
    const press = useLongPress(
        pressOptions('pill', () => latest.current.current === 'music')
    )
    const bubblePress = useLongPress(
        pressOptions('bubble', () => latest.current.current === 'split')
    )
    // A tap outside the expanded island collapses it (a primary press that
    // stays put and lifts; a drag or a cancelled press does not).
    const outside = useTap({ onRecognize: () => act('music') })
    const hitRef = useCallback(
        (element: HTMLButtonElement | null) => {
            hit.current = element
            press.attach(element)
        },
        [press]
    )
    const bubbleRef = useCallback(
        (element: HTMLButtonElement | null) => {
            bubbleHit.current = element
            bubblePress.attach(element)
        },
        [bubblePress]
    )

    const now = clock.now()
    const track0 = TRACKS[track]!
    const layers = layersFor(current, {
        track,
        playing,
        clock,
        timerAnchor: timerAnchor.current ?? now,
        callAnchor: callAnchor.current ?? now,
        playback: playback.current,
        screenWidth,
        togglePlaying: () => setPlaying((value) => !value),
        step: (delta) => {
            playback.current?.restart()
            setTrack((value) => (value + delta + TRACKS.length) % TRACKS.length)
        },
        decline: () => act('idle'),
        accept: () => act('call-active'),
    })
    shownKeys.current = new Set(layers.map((layer) => layer.key))
    for (const layer of layers) rendered.current.set(layer.key, layer)
    const elements = useRef(new Map<string, HTMLDivElement>())

    // The screen's width sets the expanded island's.
    useCommitEffect(() => {
        const element = root.current
        if (!element) return
        const measure = () => setScreenWidth(element.clientWidth || 353)
        measure()
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    useCommitEffect(() => {
        const s = surface.current
        if (
            !s.svg ||
            !s.pill ||
            !s.bubble ||
            !s.neck ||
            !s.content ||
            !s.shadow
        )
            return
        const status =
            root.current
                ?.closest('.ani-ios-device-screen')
                ?.querySelector<HTMLElement>('.ani-ios-statusbar') ?? null
        // the time, then each icon of the icon group
        const statusItems = status
            ? [...status.children].flatMap((child) =>
                  child.classList.contains('ani-ios-statusbar-icons')
                      ? [...child.children]
                      : [child]
              )
            : []
        engine.attach({
            svg: s.svg,
            pill: s.pill,
            bubble: s.bubble,
            neck: s.neck,
            content: s.content,
            shadow: s.shadow,
            status,
            statusItems: statusItems.filter(
                (item): item is HTMLElement | SVGElement =>
                    item instanceof HTMLElement || item instanceof SVGElement
            ),
            hit: hit.current,
            bubbleHit: bubbleHit.current,
        })
        return () => engine.attach(null)
    }, [engine])

    // Present the activity once its layers are in the DOM.
    const previous = useRef<IosDynamicIslandActivity | null>(null)
    useCommitEffect(() => {
        if (!screenWidth) return
        engine.setScreenWidth(screenWidth)
        const inputs = layers.flatMap((layer) => {
            const element = elements.current.get(layer.key)
            return element
                ? [{ key: layer.key, kind: layer.kind, element }]
                : []
        })
        const main = inputs.find((layer) => layer.kind !== 'bubble')
        const bubble = inputs.find((layer) => layer.kind === 'bubble')
        const measure: ContentMeasure = {
            main: main ? measureLayer(main.element).sizes : {},
            ...(bubble ? { bubble: measureLayer(bubble.element).sizes } : {}),
        }
        const presentation = PRESENTATION[current]
        const shape = restShape(presentation, measure, screenWidth)
        const was = previous.current
        engine.present(
            {
                presentation,
                shape,
                layers: inputs,
                swap: was !== null && IDENTITY[was] !== IDENTITY[current],
                alert: was === 'call',
            },
            { instant: was === null }
        )
        previous.current = current
    }, [current, track, screenWidth, engine])

    // Escape collapses an expanded island; on an incoming call it declines.
    const dismissible = current === 'music-expanded' || current === 'call'
    useEffect(() => {
        if (!dismissible) return
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            const target = event.target
            const mine =
                target === document ||
                target === document.body ||
                target === document.documentElement ||
                (target instanceof Node && !!root.current?.contains(target))
            if (!mine) return
            event.preventDefault()
            const state = latest.current
            if (state.current === 'music-expanded') act('music')
            else if (state.current === 'call') act('idle')
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [dismissible])

    // Focus follows an expansion into the island, and returns to the hit area
    // (or the panel row) when the content it was in goes away.
    useCommitEffect(() => {
        const into = focusInto.current
        focusInto.current = false
        const scope = root.current?.querySelector('[data-island-root]')
        if (!scope) return
        if (into) {
            const first = [...shownKeys.current][0]
            const layer = first
                ? scope.querySelector<HTMLElement>(`[data-layer="${first}"]`)
                : null
            layer
                ?.querySelector<HTMLElement>('button')
                ?.focus({ preventScroll: true })
            return
        }
        const active = document.activeElement
        if (!(active instanceof HTMLElement) || !scope.contains(active)) return
        const owner = active.closest('[data-layer]')?.getAttribute('data-layer')
        if (!owner || shownKeys.current.has(owner)) return
        const fallback =
            hit.current && !hit.current.hidden
                ? hit.current
                : root.current?.querySelector<HTMLElement>(
                      `[data-island-control="${controlOf(current)}"]`
                  )
        fallback?.focus({ preventScroll: true })
    }, [current])

    useEffect(() => {
        playback.current?.setPlaying(playing, track0.length)
    }, [playing, track0.length])

    const presentation = PRESENTATION[current]
    const pathRef =
        (key: 'pill' | 'bubble' | 'neck') =>
        (element: SVGPathElement | null) => {
            surface.current[key] = element
        }
    return (
        <>
            <style>{CSS}</style>
            <IosDevice
                appearance="dark"
                island={false}
                label="Dynamic Island"
                className={className}
            >
                <div
                    ref={root}
                    className="ani-ios ani-ios-island"
                    data-ios-island={instance}
                    data-activity={current}
                    data-playing={playing ? 'true' : 'false'}
                >
                    <div className="ani-island-home" aria-hidden="true">
                        {APPS.map(([name, background, glyph]) => (
                            <span className="ani-island-app" key={name}>
                                <i style={{ background }}>
                                    {glyph && (
                                        <Glyph
                                            name={glyph}
                                            size={28}
                                            style={{ color: '#fff' }}
                                        />
                                    )}
                                </i>
                                {name}
                            </span>
                        ))}
                    </div>
                    {current === 'music-expanded' && (
                        <div
                            className="ani-island-scrim"
                            data-island-scrim=""
                            aria-hidden="true"
                            ref={outside.attach}
                        />
                    )}
                    <section
                        className="ani-island-root"
                        aria-label="Dynamic Island"
                        data-island-root=""
                    >
                        <div
                            ref={(element) => {
                                surface.current.shadow = element
                            }}
                            className="ani-island-shadow"
                            style={{
                                width: screenWidth
                                    ? expandedWidth(screenWidth)
                                    : 0,
                            }}
                        />
                        <svg
                            ref={(element) => {
                                surface.current.svg = element
                            }}
                            className="ani-island-svg"
                            aria-hidden="true"
                            data-island-shape=""
                        >
                            <path ref={pathRef('pill')} data-island-pill="" />
                            <path
                                ref={pathRef('bubble')}
                                data-island-bubble=""
                            />
                            <path ref={pathRef('neck')} data-island-neck="" />
                        </svg>
                        <div
                            ref={(element) => {
                                surface.current.content = element
                            }}
                            className="ani-island-content"
                        >
                            {[...rendered.current.values()].map((layer) => {
                                const shown = shownKeys.current.has(layer.key)
                                return (
                                    <div
                                        key={layer.key}
                                        ref={(element) => {
                                            if (element)
                                                elements.current.set(
                                                    layer.key,
                                                    element
                                                )
                                            else
                                                elements.current.delete(
                                                    layer.key
                                                )
                                        }}
                                        className="ani-island-layer"
                                        data-layer={layer.key}
                                        aria-hidden={shown ? undefined : true}
                                        inert={shown ? undefined : true}
                                    >
                                        {layer.render()}
                                    </div>
                                )
                            })}
                        </div>
                        <div className="ani-island-sensor" aria-hidden="true" />
                        <button
                            ref={hitRef}
                            type="button"
                            className="ani-island-hit"
                            data-island-hit=""
                            hidden={presentation === 'expanded'}
                            aria-hidden={current === 'idle' ? true : undefined}
                            tabIndex={current === 'idle' ? -1 : undefined}
                            aria-expanded={expandable ? false : undefined}
                            aria-label={hitLabel(current, track0)}
                            onClick={() => {
                                if (latest.current.current === 'music')
                                    expandMusic()
                            }}
                        />
                        <button
                            ref={bubbleRef}
                            type="button"
                            className="ani-island-hit"
                            data-island-bubble-hit=""
                            hidden={current !== 'split'}
                            aria-expanded={false}
                            aria-label={`Now Playing, ${track0.title}. Expand`}
                            onClick={() => {
                                if (latest.current.current === 'split')
                                    expandMusic()
                            }}
                        />
                        <p className="ani-ios-sr" aria-live="polite">
                            {current === 'idle' ? '' : LABELS[current]}
                        </p>
                    </section>
                    <section
                        className="ani-island-panel"
                        aria-label="Live Activities"
                    >
                        <h2>Live Activities</h2>
                        <div className="ani-island-list">
                            {ROWS.map((row) => (
                                <button
                                    key={row.id}
                                    type="button"
                                    className="ani-island-row"
                                    data-island-control={row.id}
                                    aria-pressed={controlOf(current) === row.id}
                                    onClick={() => {
                                        // A selected row keeps its activity (an active call is not re-rung).
                                        if (
                                            controlOf(
                                                latest.current.current
                                            ) !== row.id
                                        )
                                            act(row.id)
                                    }}
                                >
                                    <b style={{ background: row.tint }}>
                                        <Glyph name={row.glyph} size={17} />
                                    </b>
                                    <span>{LABELS[row.id]}</span>
                                    <u />
                                </button>
                            ))}
                        </div>
                    </section>
                </div>
            </IosDevice>
        </>
    )
}

function hitLabel(
    activity: IosDynamicIslandActivity,
    track: (typeof TRACKS)[number]
): string {
    switch (activity) {
        case 'music':
            return `Now Playing, ${track.title} by ${track.artist}. Expand`
        case 'timer':
        case 'split':
            return 'Timer'
        case 'call-active':
            return 'Call in progress'
        default:
            return 'Dynamic Island'
    }
}

interface LayerContext {
    readonly track: number
    readonly playing: boolean
    readonly clock: ReturnType<typeof clockOf>
    readonly timerAnchor: number
    readonly callAnchor: number
    readonly playback: Playback
    readonly screenWidth: number
    readonly togglePlaying: () => void
    readonly step: (delta: number) => void
    readonly decline: () => void
    readonly accept: () => void
}

/** The layers an activity shows; a track change is a new music layer (a crossfade). */
function layersFor(
    activity: IosDynamicIslandActivity,
    ctx: LayerContext
): LayerSpec[] {
    const t = TRACKS[ctx.track]!
    const timerCompact = (kind: LayerKind): LayerSpec => ({
        key: `timer.${kind}`,
        kind,
        render: () => (
            <>
                <span
                    className="ani-island-slot ani-island-glyph"
                    data-slot="leading"
                    data-w="23"
                    data-h="23"
                    style={{ color: '#ff9f0a' }}
                >
                    <Glyph name="timer" size={21} />
                </span>
                <span
                    className="ani-island-slot"
                    data-slot="trailing"
                    data-w="42"
                    data-h="22"
                >
                    <TimerText anchor={ctx.timerAnchor} clock={ctx.clock} />
                </span>
            </>
        ),
    })
    const musicSmall = (kind: LayerKind): LayerSpec => ({
        key: `music.${kind}.${ctx.track}`,
        kind,
        render: () => (
            <>
                <span
                    className="ani-island-slot"
                    data-slot="leading"
                    data-w="23"
                    data-h="23"
                >
                    <span
                        className="ani-island-art"
                        style={{ background: t.art }}
                    />
                </span>
                <span
                    className="ani-island-slot"
                    data-slot="trailing"
                    data-w="18"
                    data-h="18"
                >
                    <Equalizer tint={t.tint} playback={ctx.playback} />
                </span>
            </>
        ),
    })
    switch (activity) {
        case 'idle':
            return []
        case 'timer':
            return [timerCompact('compact')]
        case 'music':
            return [musicSmall('compact')]
        case 'split':
            return [timerCompact('attached'), musicSmall('bubble')]
        case 'call-active':
            return [
                {
                    key: 'call.compact',
                    kind: 'compact',
                    render: () => (
                        <>
                            <span
                                className="ani-island-slot"
                                data-slot="leading"
                                data-w="68"
                                data-h="22"
                                style={{ gap: 6, color: '#30d158' }}
                            >
                                <Glyph name="phone" size={17} />
                                <CallText
                                    anchor={ctx.callAnchor}
                                    clock={ctx.clock}
                                />
                            </span>
                            <span
                                className="ani-island-slot"
                                data-slot="trailing"
                                data-w="27"
                                data-h="16"
                            >
                                <Waveform />
                            </span>
                        </>
                    ),
                },
            ]
        case 'call': {
            const leadWidth = Math.max(
                0,
                expandedWidth(ctx.screenWidth) -
                    M.expanded.padding.side -
                    M.expanded.padding.trailing -
                    104 -
                    M.expanded.regionGap
            )
            return [
                {
                    key: 'call.expanded',
                    kind: 'expanded',
                    render: () => (
                        <>
                            <span
                                className="ani-island-slot ani-island-lead"
                                data-slot="leading"
                                data-w={String(leadWidth)}
                                data-h="52"
                                style={{ width: leadWidth }}
                            >
                                <span className="ani-island-avatar">MC</span>
                                <span className="ani-island-meta">
                                    <span>mobile</span>
                                    <strong>Maya Chen</strong>
                                </span>
                            </span>
                            <span
                                className="ani-island-slot ani-island-actions"
                                data-slot="trailing"
                                data-w="104"
                                data-h="46"
                            >
                                <button
                                    type="button"
                                    className="ani-island-round"
                                    data-kind="decline"
                                    data-island-control="decline"
                                    aria-label="Decline"
                                    onClick={ctx.decline}
                                >
                                    <Glyph
                                        name="phone"
                                        size={20}
                                        style={{ transform: 'rotate(135deg)' }}
                                    />
                                </button>
                                <button
                                    type="button"
                                    className="ani-island-round"
                                    data-kind="accept"
                                    data-island-control="accept"
                                    aria-label="Accept"
                                    onClick={ctx.accept}
                                >
                                    <Glyph name="phone" size={20} />
                                </button>
                            </span>
                        </>
                    ),
                },
            ]
        }
        case 'music-expanded': {
            const width = Math.max(0, expandedBottomWidth(ctx.screenWidth))
            const leadWidth = Math.max(
                0,
                expandedWidth(ctx.screenWidth) -
                    M.expanded.padding.side -
                    M.expanded.padding.trailing -
                    26 -
                    M.expanded.regionGap
            )
            return [
                {
                    key: `music.expanded.${ctx.track}`,
                    kind: 'expanded',
                    render: () => (
                        <>
                            <span
                                className="ani-island-slot ani-island-lead"
                                data-slot="leading"
                                data-w={String(leadWidth)}
                                data-h="52"
                                style={{ width: leadWidth }}
                            >
                                <span
                                    className="ani-island-big-art"
                                    style={{ background: t.art }}
                                />
                                <span className="ani-island-meta">
                                    <strong>{t.title}</strong>
                                    <span>{t.artist}</span>
                                </span>
                            </span>
                            <span
                                className="ani-island-slot"
                                data-slot="trailing"
                                data-w="26"
                                data-h="52"
                                style={{
                                    width: 26,
                                    height: 52,
                                    justifyContent: 'center',
                                }}
                            >
                                <Equalizer
                                    tint={t.tint}
                                    playback={ctx.playback}
                                />
                            </span>
                            <span
                                className="ani-island-slot ani-island-bottom"
                                data-slot="bottom"
                                data-w={String(width)}
                                data-h="72"
                                style={{ width }}
                            >
                                <MusicProgress
                                    playback={ctx.playback}
                                    length={t.length}
                                    track={ctx.track}
                                    clock={ctx.clock}
                                />
                                <span className="ani-island-controls">
                                    <button
                                        type="button"
                                        className="ani-island-ctl"
                                        data-island-control="previous"
                                        aria-label="Previous track"
                                        onClick={() => ctx.step(-1)}
                                    >
                                        <Glyph name="backward" size={24} />
                                    </button>
                                    <button
                                        type="button"
                                        className="ani-island-ctl"
                                        data-island-control="play"
                                        aria-label={
                                            ctx.playing ? 'Pause' : 'Play'
                                        }
                                        onClick={ctx.togglePlaying}
                                    >
                                        <Glyph
                                            name={
                                                ctx.playing ? 'pause' : 'play'
                                            }
                                            size={26}
                                        />
                                    </button>
                                    <button
                                        type="button"
                                        className="ani-island-ctl"
                                        data-island-control="next"
                                        aria-label="Next track"
                                        onClick={() => ctx.step(1)}
                                    >
                                        <Glyph name="forward" size={24} />
                                    </button>
                                </span>
                            </span>
                        </>
                    ),
                },
            ]
        }
    }
}

function TimerText({
    anchor,
    clock,
}: {
    anchor: number
    clock: ReturnType<typeof clockOf>
}) {
    useSecond()
    const left = Math.max(
        0,
        TIMER_SECONDS - Math.floor((clock.now() - anchor) / 1000)
    )
    return (
        <span
            className="ani-island-time"
            data-tone="timer"
            role="timer"
            aria-label={`Timer, ${formatTime(left)} remaining`}
        >
            <IslandNumber value={formatTime(left)} clock={clock} />
        </span>
    )
}

function CallText({
    anchor,
    clock,
}: {
    anchor: number
    clock: ReturnType<typeof clockOf>
}) {
    useSecond()
    return (
        <span className="ani-island-time" data-tone="call">
            <IslandNumber
                value={formatTime((clock.now() - anchor) / 1000)}
                clock={clock}
            />
        </span>
    )
}

function MusicProgress({
    playback,
    length,
    track,
    clock,
}: {
    playback: Playback
    length: number
    track: number
    clock: ReturnType<typeof clockOf>
}) {
    useSecond()
    const position = playback.position(length)
    return (
        <span className="ani-island-progress">
            <time>{formatTime(position)}</time>
            <IslandProgress
                value={position / length}
                reset={track}
                clock={clock}
            />
            <time>-{formatTime(length - position)}</time>
        </span>
    )
}
