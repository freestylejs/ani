'use client'

import { ani, defaultClock, timing } from '@freestylejs/ani-core'
import type { LayoutMotion, PresenceMotion } from '@freestylejs/ani-layout'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import {
    type MutableRefObject,
    type ReactNode,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react'
import { Glyph, type GlyphName, IosDevice } from './device'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

/**
 * Every shape the island can take. `music-expanded` and `call` are the two
 * expanded cards; `split` is the timer pill plus a separate music bubble.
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

type SceneName = 'timer' | 'music' | 'music-expanded' | 'call' | 'call-active'

/** The scene an activity draws inside the main shape. `split` keeps the timer scene. */
function sceneOf(activity: IosDynamicIslandActivity): SceneName | null {
    switch (activity) {
        case 'idle':
            return null
        case 'split':
            return 'timer'
        default:
            return activity
    }
}
const hasTimer = (activity: IosDynamicIslandActivity) =>
    activity === 'timer' || activity === 'split'

/** The control-panel row that owns an activity. */
function controlOf(activity: IosDynamicIslandActivity): string {
    switch (activity) {
        case 'music-expanded':
            return 'music'
        case 'call-active':
            return 'call'
        default:
            return activity
    }
}

/* ───────────────────────────── motion ───────────────────────────── */

/** The shape. A bouncy physical spring: the island overshoots a little, like iOS. */
const SHAPE: LayoutMotion = { type: 'spring', duration: 0.5, bounce: 0.3 }
/** Content glides calmer than the shape that clips it. */
const GLIDE: LayoutMotion = { type: 'spring', duration: 0.45, bounce: 0.12 }

type SwapShape = {
    opacity: number
    scale: number
    translateX: number
    blur: number
}
const REST: SwapShape = {
    opacity: 1,
    scale: 1,
    translateX: 0,
    blur: 0,
}
const GONE: SwapShape = {
    opacity: 0,
    scale: 0.84,
    translateX: 0,
    blur: 7,
}
/** Content swap: fade, a touch of scale and blur. It lives on an inner non-participant layer. */
const SWAP: PresenceMotion<SwapShape> = {
    initial: GONE,
    present: REST,
    enter: ani({ to: REST, duration: 0.28, timing: timing.easeOut() }),
    exit: ani({ to: GONE, duration: 0.16, timing: timing.easeIn() }),
}
const TUCKED: SwapShape = {
    opacity: 0,
    scale: 0.4,
    translateX: -46,
    blur: 0,
}
/** The bubble slides out from under the main pill and tucks back into it. */
const EMERGE: PresenceMotion<SwapShape> = {
    initial: TUCKED,
    present: REST,
    enter: ani({ to: REST, duration: 0.42, timing: timing.easeOut() }),
    exit: ani({ to: TUCKED, duration: 0.3, timing: timing.easeIn() }),
}

const LONG_PRESS_MS = 450
const TICK_MS = 1000
const START_POSITION = 72
const TIMER_SECONDS = 299
const TRACKS = [
    {
        title: 'Golden Hour',
        artist: 'Maya Rowe',
        length: 214,
        art: 'linear-gradient(135deg,#ff5f6d,#ffc371)',
    },
    {
        title: 'Low Tide',
        artist: 'The Paper Sails',
        length: 187,
        art: 'linear-gradient(135deg,#4facfe,#7b5cff)',
    },
    {
        title: 'Night Bus',
        artist: 'Oriel',
        length: 241,
        art: 'linear-gradient(135deg,#43e97b,#1b7f79)',
    },
] as const

/* ───────────────────────────── style ───────────────────────────── */

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-island{position:absolute;inset:0;color:#fff;font-size:15px;user-select:none;-webkit-user-select:none;background:radial-gradient(120% 70% at 15% 0%,#7ea6ff 0%,#0000 62%),radial-gradient(100% 60% at 100% 42%,#c56bff 0%,#0000 60%),linear-gradient(180deg,#2c3a8f,#6b2f90 55%,#c4437b)}
.ani-island-home{position:absolute;inset:0;padding:116px 22px 0;display:grid;grid-template-columns:repeat(4,60px);justify-content:space-between;align-content:start;row-gap:20px;pointer-events:none}
.ani-island-app{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:11px;font-weight:500;text-shadow:0 1px 2px #0004}
.ani-island-app i{display:grid;place-items:center;width:60px;height:60px;border-radius:14px;box-shadow:inset 0 0 0 .5px #ffffff30,0 4px 10px -4px #0006}
.ani-island-panel{position:absolute;z-index:20;left:16px;right:16px;bottom:34px}
.ani-island-panel h2{margin:0 0 6px 14px;font-size:12px;line-height:16px;font-weight:600;letter-spacing:.4px;text-transform:uppercase;color:#ffffffcc}
.ani-island-list{overflow:hidden;border-radius:14px;background:#1c1c1e9e;backdrop-filter:blur(30px) saturate(1.6);-webkit-backdrop-filter:blur(30px) saturate(1.6)}
.ani-island-row{display:flex;align-items:center;gap:12px;width:100%;height:46px;padding:0 14px;border:0;background:transparent;color:#fff;font-size:17px;letter-spacing:-.3px;text-align:left;cursor:pointer;transition:background-color .15s}
.ani-island-row+.ani-island-row{border-top:.5px solid #ffffff2a}
.ani-island-row:active{background:#ffffff1f}
.ani-island-row:focus-visible{outline-offset:-3px!important}
.ani-island-row b{display:grid;place-items:center;width:28px;height:28px;border-radius:7px;color:#fff}
.ani-island-row span{flex:1}
.ani-island-row u{width:8px;height:8px;border-radius:50%;background:#0a84ff;opacity:0;transition:opacity .2s}
.ani-island-row[aria-pressed="true"] u{opacity:1}
.ani-island-scrim{position:absolute;inset:0;z-index:38}
.ani-island-stage{position:absolute;z-index:41;top:11px;left:0;right:0;display:flex;justify-content:center;align-items:flex-start;gap:8px;container-type:inline-size;pointer-events:none}
.ani-island-pill{position:relative;z-index:2;flex:none;overflow:hidden;width:126px;height:37px;border-radius:18.5px;background:#000;pointer-events:auto}
.ani-island-pill[data-shape="timer"],.ani-island-pill[data-shape="music"]{width:216px}
.ani-island-pill[data-shape="split"]{width:160px}
.ani-island-pill[data-shape="call-active"]{width:196px}
.ani-island-pill[data-shape="music-expanded"]{width:min(360px,calc(100cqw - 16px));height:190px;border-radius:44px}
.ani-island-pill[data-shape="call"]{width:min(360px,calc(100cqw - 16px));height:96px;border-radius:44px}
.ani-island-bubble{position:relative;z-index:1;flex:none;width:37px;height:37px;pointer-events:auto}
.ani-island-bubble .ani-island-inner{display:grid;place-items:center;width:37px;height:37px;border-radius:50%;background:#000}
.ani-island-layer{position:absolute;inset:0}
.ani-island-scene{position:absolute;top:0;left:0;right:0;height:37px;display:flex;align-items:center;justify-content:space-between;padding:0 14px 0 13px}
.ani-island-scene[data-card]{left:0;right:0;margin:0 auto;width:min(360px,calc(100cqw - 16px));flex-direction:column;align-items:stretch;justify-content:space-between;padding:18px 22px 16px}
.ani-island-scene[data-scene="music-expanded"]{height:190px}
.ani-island-scene[data-scene="call"]{height:96px;flex-direction:row;align-items:center;justify-content:flex-start;gap:12px;padding:0 20px 0 22px}
.ani-island-piece{flex:none;display:block}
.ani-island-piece[data-exiting]{pointer-events:none}
.ani-island-press{transition:transform .2s cubic-bezier(.2,.8,.2,1)}
.ani-island-hit{position:absolute;inset:0;z-index:3;width:100%;height:100%;padding:0;border:0;margin:0;border-radius:inherit;background:transparent;cursor:pointer;outline-offset:-4px!important}
.ani-island-hit:active~.ani-island-layer .ani-island-press{transform:scale(.95)}
.ani-island-time{font-size:15px;line-height:20px;font-weight:600;letter-spacing:-.2px;font-variant-numeric:tabular-nums;white-space:nowrap}
.ani-island-time[data-tone="timer"]{color:#ff9f0a}
.ani-island-time[data-tone="call"]{color:#30d158}
.ani-island-art{display:block;width:24px;height:24px;border-radius:6px}
.ani-island-eq{display:flex;align-items:center;gap:2px;height:16px}
.ani-island-eq i{display:block;width:3px;height:16px;border-radius:2px;background:linear-gradient(#ff7b95,#ff375f);animation:ani-island-eq .9s ease-in-out infinite}
.ani-island-eq i:nth-child(2){animation-duration:.66s;animation-delay:-.32s}
.ani-island-eq i:nth-child(3){animation-duration:1.1s;animation-delay:-.6s}
.ani-island-eq i:nth-child(4){animation-duration:.78s;animation-delay:-.15s}
.ani-ios-island[data-playing="false"] .ani-island-eq i{animation-play-state:paused}
@keyframes ani-island-eq{0%,100%{transform:scaleY(.28)}50%{transform:scaleY(1)}}
.ani-island-head{display:flex;align-items:center;gap:12px}
.ani-island-head .ani-island-art{width:56px;height:56px;border-radius:12px;flex:none}
.ani-island-meta{flex:1;min-width:0;line-height:1.25}
.ani-island-meta strong{display:block;font-size:17px;font-weight:600;letter-spacing:-.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ani-island-meta span{display:block;font-size:14px;color:#ffffff99;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ani-island-bar{height:5px;border-radius:3px;background:#ffffff33;overflow:hidden}
.ani-island-fill{height:100%;border-radius:3px;background:#ffffffe6;transform-origin:0 50%;transform:scaleX(0);transition:transform 1s linear}
.ani-island-times{display:flex;justify-content:space-between;margin-top:6px;font-size:11px;font-weight:500;color:#ffffff99;font-variant-numeric:tabular-nums}
.ani-island-controls{display:flex;justify-content:center;align-items:center;gap:34px}
.ani-island-ctl{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:#fff;cursor:pointer;transition:transform .15s cubic-bezier(.2,.8,.2,1),background-color .15s}
.ani-island-ctl:active{transform:scale(.88);background:#ffffff1f}
.ani-island-ctl:focus-visible{outline-offset:-2px!important}
.ani-island-avatar{display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:linear-gradient(160deg,#9aa4b8,#5b6478);font-size:20px;font-weight:600;letter-spacing:.5px}
.ani-island-caller{flex:1;min-width:0;line-height:1.25}
.ani-island-caller strong{display:block;font-size:18px;font-weight:600;letter-spacing:-.3px;white-space:nowrap}
.ani-island-caller span{display:block;font-size:14px;color:#ffffff99}
.ani-island-actions{display:flex;gap:12px}
.ani-island-round{display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:50%;color:#fff;cursor:pointer;transition:transform .15s cubic-bezier(.2,.8,.2,1)}
.ani-island-round:active{transform:scale(.9)}
.ani-island-round:focus-visible{outline-offset:-2px!important}
.ani-island-round[data-kind="decline"]{background:#ff3b30}
.ani-island-round[data-kind="accept"]{background:#30d158}
@media (prefers-reduced-motion:reduce){
 .ani-island-eq i{animation:none;transform:scaleY(.6)}
 .ani-island-inner{filter:none}
 .ani-island-fill,.ani-island-press{transition:none}
}
`

/* ───────────────────────────── shared pieces ───────────────────────────── */

interface SceneApi {
    readonly clock: IosMotionProps['clock']
    readonly act: (next: IosDynamicIslandActivity) => void
    readonly playing: boolean
    readonly playingRef: MutableRefObject<boolean>
    readonly togglePlaying: () => void
    readonly track: number
    readonly step: (delta: number) => void
    /** When the shown timer and call started, in the bed clock's `now()` domain. */
    readonly timerAnchor: MutableRefObject<number | null>
    readonly callAnchor: MutableRefObject<number | null>
    readonly musicPos: MutableRefObject<number>
    /** Set by a user action that expands the island: focus follows into the card. */
    readonly focusInto: MutableRefObject<boolean>
}

/** `blur` is a filter: the same mapping for the first frame and every write. */
const SWAP_RESOLVER = {
    blur: (value: number) => ({ key: 'filter', value: `blur(${value}px)` }),
}
const clockOptions = (clock: IosMotionProps['clock']) =>
    clock ? { clock, resolver: SWAP_RESOLVER } : { resolver: SWAP_RESOLVER }

/**
 * One participant of the island. The outer element is a `layout: 'position'`
 * participant (counter-scaled: its content never stretches while the shape
 * morphs). Press and presence effects live on inner layers that contain no
 * participant, so no transform ever sits on or above a participant.
 */
function Piece({
    clock,
    className = '',
    innerClassName = '',
    children,
    ...rest
}: {
    clock: IosMotionProps['clock']
    className?: string
    innerClassName?: string
    children?: ReactNode
} & Record<`data-${string}`, string | undefined>) {
    const presence = usePresence<SwapShape, HTMLDivElement>(
        SWAP,
        clockOptions(clock)
    )
    const ref = useLayout<HTMLDivElement>({
        layout: 'position',
        motion: GLIDE,
    })
    return (
        <div
            ref={ref}
            className={`ani-island-piece ${className}`}
            inert={!presence.isPresent}
            data-exiting={presence.isPresent ? undefined : ''}
            {...rest}
        >
            <div className="ani-island-press">
                <div
                    ref={presence.ref}
                    style={presence.style}
                    className={`ani-island-inner ${innerClassName}`}
                >
                    {children}
                </div>
            </div>
        </div>
    )
}

function formatTime(seconds: number) {
    const whole = Math.max(0, Math.floor(seconds))
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** The time of the bed's clock: the injected one, else the default clock. */
const clockNow = (clock: IosMotionProps['clock']): number =>
    (clock ?? defaultClock).now()

/**
 * A leaf that owns its own 1 s tick: the island never re-renders per second.
 * The shown time is read from the bed's clock, so an injected (manual) clock
 * makes it deterministic; the interval only schedules the reads.
 */
function Countdown({
    anchor,
    clock,
    mode,
    tone,
}: {
    anchor: MutableRefObject<number | null>
    clock: IosMotionProps['clock']
    mode: 'down' | 'up'
    tone: 'timer' | 'call'
}) {
    const [elapsed, setElapsed] = useState(0)
    useCommitEffect(() => {
        const read = () =>
            setElapsed(
                Math.max(
                    0,
                    Math.floor(
                        (clockNow(clock) -
                            (anchor.current ?? clockNow(clock))) /
                            TICK_MS
                    )
                )
            )
        read()
        const id = setInterval(read, TICK_MS)
        return () => clearInterval(id)
    }, [anchor, clock])
    const shown = mode === 'down' ? TIMER_SECONDS - elapsed : elapsed
    return (
        <span className="ani-island-time" data-tone={tone}>
            {formatTime(shown)}
        </span>
    )
}

/** CSS keyframes on non-participant leaves. */
function Equalizer() {
    return (
        <span className="ani-island-eq" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
        </span>
    )
}

/* ───────────────────────────── scenes ───────────────────────────── */

function TimerScene({ api }: { api: SceneApi }) {
    return (
        <div className="ani-island-scene" data-scene="timer">
            <Piece clock={api.clock}>
                <Glyph
                    name="timer"
                    size={20}
                    strokeWidth={2.2}
                    style={{ color: '#ff9f0a', display: 'block' }}
                />
            </Piece>
            <Piece clock={api.clock}>
                <Countdown
                    anchor={api.timerAnchor}
                    clock={api.clock}
                    mode="down"
                    tone="timer"
                />
            </Piece>
        </div>
    )
}

function MusicScene({ api }: { api: SceneApi }) {
    const art = TRACKS[api.track]!.art
    return (
        <div className="ani-island-scene" data-scene="music">
            <Piece clock={api.clock}>
                <span className="ani-island-art" style={{ background: art }} />
            </Piece>
            <Piece clock={api.clock}>
                <Equalizer />
            </Piece>
        </div>
    )
}

function Progress({ api }: { api: SceneApi }) {
    const length = TRACKS[api.track]!.length
    const [position, setPosition] = useState(api.musicPos.current)
    useCommitEffect(() => {
        setPosition(api.musicPos.current)
        // whole seconds of the bed's clock since the last one accounted for:
        // the interval only schedules the reads (a manual clock is exact)
        let accounted = clockNow(api.clock)
        const id = setInterval(() => {
            const seconds = Math.floor(
                (clockNow(api.clock) - accounted) / TICK_MS
            )
            if (seconds <= 0) return
            accounted += seconds * TICK_MS
            if (api.playingRef.current)
                api.musicPos.current = Math.min(
                    length,
                    api.musicPos.current + seconds
                )
            setPosition(api.musicPos.current)
        }, TICK_MS)
        return () => clearInterval(id)
    }, [api.musicPos, api.playingRef, api.clock, length, api.track])
    return (
        <div
            role="progressbar"
            aria-label="Playback position"
            aria-valuemin={0}
            aria-valuemax={length}
            aria-valuenow={position}
            aria-valuetext={`${formatTime(position)} of ${formatTime(length)}`}
        >
            <div className="ani-island-bar">
                <div
                    className="ani-island-fill"
                    style={{ transform: `scaleX(${position / length})` }}
                />
            </div>
            <div className="ani-island-times" aria-hidden="true">
                <span>{formatTime(position)}</span>
                <span>-{formatTime(length - position)}</span>
            </div>
        </div>
    )
}

function MusicCard({ api }: { api: SceneApi }) {
    const track = TRACKS[api.track]!
    const play = useRef<HTMLButtonElement | null>(null)
    // Focus enters the card in the commit that opens it: the tapped compact
    // island is the departing element and would otherwise strand focus.
    useCommitEffect(() => {
        if (!api.focusInto.current) return
        api.focusInto.current = false
        play.current?.focus({ preventScroll: true })
    }, [api.focusInto])
    return (
        <div
            className="ani-island-scene"
            data-card=""
            data-scene="music-expanded"
            role="group"
            aria-label="Now Playing"
        >
            <Piece clock={api.clock}>
                <div className="ani-island-head">
                    <span
                        className="ani-island-art"
                        style={{ background: track.art }}
                    />
                    <div className="ani-island-meta">
                        <strong>{track.title}</strong>
                        <span>{track.artist}</span>
                    </div>
                    <Equalizer />
                </div>
            </Piece>
            <Piece clock={api.clock}>
                <Progress api={api} />
            </Piece>
            <Piece clock={api.clock}>
                <div className="ani-island-controls">
                    <button
                        type="button"
                        className="ani-island-ctl"
                        aria-label="Previous track"
                        data-island-prev=""
                        onClick={() => api.step(-1)}
                    >
                        <Glyph name="backward" size={26} />
                    </button>
                    <button
                        ref={play}
                        type="button"
                        className="ani-island-ctl"
                        aria-label={api.playing ? 'Pause' : 'Play'}
                        data-island-play=""
                        onClick={api.togglePlaying}
                    >
                        <Glyph
                            name={api.playing ? 'pause' : 'play'}
                            size={30}
                            strokeWidth={3.6}
                        />
                    </button>
                    <button
                        type="button"
                        className="ani-island-ctl"
                        aria-label="Next track"
                        data-island-next=""
                        onClick={() => api.step(1)}
                    >
                        <Glyph name="forward" size={26} />
                    </button>
                </div>
            </Piece>
        </div>
    )
}

function CallCard({ api }: { api: SceneApi }) {
    return (
        <div
            className="ani-island-scene"
            data-card=""
            data-scene="call"
            role="group"
            aria-label="Incoming call"
        >
            <Piece clock={api.clock}>
                <span className="ani-island-avatar" aria-hidden="true">
                    MC
                </span>
            </Piece>
            <Piece clock={api.clock} className="ani-island-caller">
                <strong>Maya Chen</strong>
                <span>mobile</span>
            </Piece>
            <Piece clock={api.clock}>
                <div className="ani-island-actions">
                    <button
                        type="button"
                        className="ani-island-round"
                        data-kind="decline"
                        data-island-decline=""
                        aria-label="Decline"
                        onClick={() => api.act('idle')}
                    >
                        <Glyph
                            name="phone"
                            size={24}
                            style={{ transform: 'rotate(135deg)' }}
                            filled={true}
                        />
                    </button>
                    <button
                        type="button"
                        className="ani-island-round"
                        data-kind="accept"
                        data-island-accept=""
                        aria-label="Accept"
                        onClick={() => api.act('call-active')}
                    >
                        <Glyph name="phone" size={24} filled={true} />
                    </button>
                </div>
            </Piece>
        </div>
    )
}

function CallActiveScene({ api }: { api: SceneApi }) {
    return (
        <div className="ani-island-scene" data-scene="call-active">
            <Piece clock={api.clock}>
                <Glyph
                    name="phone"
                    size={19}
                    filled={true}
                    style={{ color: '#30d158', display: 'block' }}
                />
            </Piece>
            <Piece clock={api.clock}>
                <Countdown
                    anchor={api.callAnchor}
                    clock={api.clock}
                    mode="up"
                    tone="call"
                />
            </Piece>
        </div>
    )
}

function Scene({ name, api }: { name: SceneName; api: SceneApi }) {
    switch (name) {
        case 'timer':
            return <TimerScene api={api} />
        case 'music':
            return <MusicScene api={api} />
        case 'music-expanded':
            return <MusicCard api={api} />
        case 'call':
            return <CallCard api={api} />
        default:
            return <CallActiveScene api={api} />
    }
}

/** Keeps the bubble's box in the flow until it has tucked back (popLayout reads this element). */
const POP: PresenceMotion<{ translateY: number }> = {
    present: { translateY: 0 },
    exit: ani({
        to: { translateY: 0 },
        duration: 0.01,
        timing: timing.linear(),
    }),
}

/**
 * The second activity: its own participant, emerging from under the main
 * pill's edge. The participant is held by `POP` (so the exiting bubble leaves
 * the flow and the pill re-centres at once); the slide/scale lives on the
 * inner disc, which contains no participant.
 */
function Bubble({ api }: { api: SceneApi }) {
    const options = clockOptions(api.clock)
    const pop = usePresence<{ translateY: number }, HTMLDivElement>(
        POP,
        options
    )
    const disc = usePresence<SwapShape, HTMLDivElement>(EMERGE, options)
    const ref = useLayout<HTMLDivElement>({
        layout: 'position',
        motion: GLIDE,
        ref: pop.ref,
    })
    return (
        <div
            ref={ref}
            style={pop.style}
            className="ani-island-bubble"
            data-island-bubble=""
            role="img"
            aria-label="Music playing"
            inert={!pop.isPresent}
        >
            <div className="ani-island-press">
                <div
                    ref={disc.ref}
                    style={disc.style}
                    className="ani-island-inner"
                >
                    <Equalizer />
                </div>
            </div>
        </div>
    )
}

/* ───────────────────────────── the island ───────────────────────────── */

const LABELS = {
    idle: 'Idle',
    timer: 'Timer',
    music: 'Now Playing',
    call: 'Incoming Call',
    split: 'Timer + Music',
} as const
const ROWS: readonly {
    id: keyof typeof LABELS
    glyph: GlyphName
    tint: string
}[] = [
    { id: 'idle', glyph: 'bell', tint: '#8e8e93' },
    { id: 'timer', glyph: 'timer', tint: '#ff9f0a' },
    { id: 'music', glyph: 'play', tint: '#ff375f' },
    { id: 'call', glyph: 'phone', tint: '#30d158' },
    { id: 'split', glyph: 'plus', tint: '#0a84ff' },
]
const APPS: readonly [string, string, GlyphName | null][] = [
    ['Messages', 'linear-gradient(#6af07a,#14b83a)', 'reply'],
    ['Calendar', 'linear-gradient(#fff,#e9e9ee)', null],
    ['Photos', 'linear-gradient(135deg,#ffd75a,#ff6a88 50%,#7a5cff)', null],
    ['Camera', 'linear-gradient(#9a9aa0,#4a4a50)', 'location'],
    ['Mail', 'linear-gradient(#4aa8ff,#1569e8)', 'envelope'],
    ['Clock', 'linear-gradient(#2a2a2e,#000)', 'timer'],
    ['Maps', 'linear-gradient(#7fe0a0,#3a9dff)', 'location'],
    ['Weather', 'linear-gradient(#4ab0ff,#1f5fd8)', null],
    ['Notes', 'linear-gradient(#ffe66b,#f5b800)', 'copy'],
    ['Reminders', 'linear-gradient(#fff,#ececf0)', 'flag'],
    ['Music', 'linear-gradient(#ff6a88,#ff2d55)', 'play'],
    ['Wallet', 'linear-gradient(#2a2a2e,#000)', 'archive'],
]

/**
 * A Dynamic Island study. The shape is one persistent element whose real CSS
 * size and radius change per activity; `useLayout` animates it on a bouncy
 * spring. Content never stretches (every text/icon is a `layout: 'position'`
 * participant) and swaps through presence on inner layers. Rapid switching
 * retargets from the drawn shape with velocity.
 */
export function IosDynamicIsland({
    clock,
    className = '',
    activity,
    defaultActivity = 'idle',
    onActivityChange,
}: IosDynamicIslandProps) {
    const instance = useId()
    const [uncontrolled, setUncontrolled] = useState(defaultActivity)
    const requested = activity ?? uncontrolled
    const current: IosDynamicIslandActivity = ACTIVITIES.includes(requested)
        ? requested
        : 'idle'
    const [playing, setPlaying] = useState(true)
    const [track, setTrack] = useState(0)
    const root = useRef<HTMLDivElement | null>(null)
    const stage = useRef<HTMLDivElement | null>(null)
    const hit = useRef<HTMLButtonElement | null>(null)
    const press = useRef<ReturnType<typeof setTimeout> | null>(null)
    const focusInto = useRef(false)
    const playingRef = useRef(playing)
    playingRef.current = playing
    const musicPos = useRef(START_POSITION)
    const timerAnchor = useRef<number | null>(null)
    const callAnchor = useRef<number | null>(null)
    const seen = useRef(current)
    timerAnchor.current ??= clockNow(clock)
    callAnchor.current ??= clockNow(clock)
    // A timer or call that appears starts counting from now; one that only
    // changes shape (timer -> split) keeps its count.
    if (seen.current !== current) {
        if (!hasTimer(seen.current) && hasTimer(current))
            timerAnchor.current = clockNow(clock)
        if (current === 'call-active') callAnchor.current = clockNow(clock)
        seen.current = current
    }
    const latest = useRef({ current, activity, onActivityChange })
    latest.current = { current, activity, onActivityChange }

    const act = (next: IosDynamicIslandActivity) => {
        const state = latest.current
        if (next === state.current) return
        if (state.activity === undefined) setUncontrolled(next)
        state.onActivityChange?.(next)
    }
    const cancelPress = () => {
        if (press.current === null) return
        clearTimeout(press.current)
        press.current = null
    }
    const expand = () => {
        cancelPress()
        focusInto.current = true
        act('music-expanded')
    }
    const api: SceneApi = {
        clock,
        act,
        playing,
        playingRef,
        togglePlaying: () => setPlaying((value) => !value),
        track,
        step(delta) {
            musicPos.current = 0
            setTrack((value) => (value + delta + TRACKS.length) % TRACKS.length)
        },
        timerAnchor,
        callAnchor,
        musicPos,
        focusInto,
    }

    // Escape (or an outside tap on the scrim) dismisses an expanded island.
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

    // A press that outlives the island (or the compact music state) must not fire.
    useEffect(() => cancelPress, [])
    useEffect(() => {
        if (current !== 'music') cancelPress()
    }, [current])

    // Focus stranded in a departing scene moves to its successor in the same commit.
    const committed = useRef(current)
    useCommitEffect(() => {
        const was = committed.current
        committed.current = current
        focusInto.current = false
        if (was === current) return
        const active = document.activeElement
        if (
            !(active instanceof HTMLElement) ||
            !stage.current?.contains(active)
        )
            return
        const owner = active.closest('[data-scene]')?.getAttribute('data-scene')
        if (owner === undefined || owner === sceneOf(current)) return
        const target =
            hit.current ??
            root.current?.querySelector<HTMLElement>(
                `[data-island-control="${controlOf(current)}"]`
            )
        target?.focus({ preventScroll: true })
    }, [current])

    const scene = sceneOf(current)
    const compactMusic = current === 'music'
    const track0 = TRACKS[track]!
    return (
        <LayoutGroup id={`ios-island-${instance}`} clock={clock} motion={SHAPE}>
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
                    data-ios-island=""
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
                    <div ref={stage} className="ani-island-stage">
                        <IslandPill
                            shape={current}
                            scene={scene}
                            api={api}
                            hit={
                                compactMusic ? (
                                    <button
                                        ref={hit}
                                        type="button"
                                        className="ani-island-hit"
                                        data-island-expand=""
                                        aria-label={`Now Playing, ${track0.title} by ${track0.artist}. Expand`}
                                        onClick={expand}
                                        onPointerDown={() => {
                                            cancelPress()
                                            press.current = setTimeout(
                                                expand,
                                                LONG_PRESS_MS
                                            )
                                        }}
                                        onPointerUp={cancelPress}
                                        onPointerLeave={cancelPress}
                                        onPointerCancel={cancelPress}
                                    />
                                ) : null
                            }
                        />
                        <AnimatePresence initial={false} mode="popLayout">
                            {current === 'split' && (
                                <Bubble key="bubble" api={api} />
                            )}
                        </AnimatePresence>
                    </div>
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
                                    onClick={() => act(row.id)}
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
                    {current === 'music-expanded' && (
                        <div
                            className="ani-island-scrim"
                            data-island-scrim=""
                            aria-hidden="true"
                            onPointerDown={() => act('music')}
                        />
                    )}
                </div>
            </IosDevice>
        </LayoutGroup>
    )
}

/** The persistent shape: one element, real CSS size/radius per activity. */
function IslandPill({
    shape,
    scene,
    api,
    hit,
}: {
    shape: IosDynamicIslandActivity
    scene: SceneName | null
    api: SceneApi
    hit: ReactNode
}) {
    const ref = useLayout<HTMLDivElement>({ layout: true, radius: true })
    return (
        <div
            ref={ref}
            className="ani-island-pill"
            data-island-pill=""
            data-shape={shape}
        >
            {hit}
            <div className="ani-island-layer">
                <AnimatePresence initial={false}>
                    {scene && <Scene key={scene} name={scene} api={api} />}
                </AnimatePresence>
            </div>
        </div>
    )
}
