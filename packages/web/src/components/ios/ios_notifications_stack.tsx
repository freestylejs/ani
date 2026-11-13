'use client'

import { ani, delay, physics, sequence, timing } from '@freestylejs/ani-core'
import type { LayoutMotion } from '@freestylejs/ani-layout'
import { useFollow } from '@freestylejs/ani-react'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import {
    type CSSProperties,
    type ReactNode,
    useCallback,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react'
import { Glyph, IosDevice } from './device'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

export interface IosNotification {
    readonly id: string
    /** Custom card content. When given it replaces the structured app/title/body layout. */
    readonly content?: ReactNode
    readonly label?: string | undefined
    /** App name shown in the card header (for example "Messages"). */
    readonly app?: string | undefined
    /** Glyph drawn inside the 20 px rounded app icon. */
    readonly appIcon?: ReactNode
    /** Any CSS background for the app icon square. */
    readonly appColor?: string | undefined
    readonly title?: string | undefined
    readonly body?: string | undefined
    /** Relative time, for example "now" or "12m ago". */
    readonly time?: string | undefined
}
export interface IosNotificationsStackProps extends IosMotionProps {
    readonly items?: readonly IosNotification[] | undefined
    readonly expanded?: boolean | undefined
    readonly defaultExpanded?: boolean | undefined
    readonly onExpandedChange?: ((expanded: boolean) => void) | undefined
    readonly onSelect?: ((item: IosNotification) => void) | undefined
    /** Heading of the expanded list (also the list's accessible name). */
    readonly title?: string | undefined
    /** Lock Screen clock text. */
    readonly time?: string | undefined
    /** Lock Screen date line. */
    readonly date?: string | undefined
}

const ICON_STROKE = {
    fill: 'none',
    stroke: '#fff',
    strokeLinecap: 'round',
} as const
const MessagesIcon = (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
        <path
            d="M12 3C6.5 3 2 6.6 2 11c0 2.4 1.3 4.5 3.4 6-.2 1.3-.9 2.6-1.9 3.6 2.2-.1 4.1-1 5.4-2.1.9.3 2 .5 3.1.5 5.5 0 10-3.6 10-8s-4.500-8-10-8Z"
            fill="#fff"
        />
    </svg>
)
const CalendarIcon = (
    <span className="ani-ios-notif-cal">
        <i>FRI</i>
        <b>13</b>
    </span>
)
const MailIcon = <Glyph name="envelope" size={12} strokeWidth={2.4} />
const FitnessIcon = (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <circle
            cx="12"
            cy="12"
            r="9.5"
            {...ICON_STROKE}
            stroke="#fa114f"
            strokeWidth="3"
        />
        <circle
            cx="12"
            cy="12"
            r="5.6"
            {...ICON_STROKE}
            stroke="#a6ff00"
            strokeWidth="3"
        />
        <circle
            cx="12"
            cy="12"
            r="1.9"
            {...ICON_STROKE}
            stroke="#00e0ff"
            strokeWidth="3"
        />
    </svg>
)
const WeatherIcon = (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="9" r="4.2" fill="#ffd60a" />
        <path
            d="M7 20h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.700-.6A3.800 3.800 0 0 0 7 20Z"
            fill="#fff"
        />
    </svg>
)

const DEFAULT_ITEMS: readonly IosNotification[] = [
    {
        id: 'messages',
        app: 'Messages',
        appIcon: MessagesIcon,
        appColor: 'linear-gradient(#67f07f,#13b82f)',
        title: 'Maya Chen',
        body: 'Are we still on for dinner tonight? I can get us a table at 7:30.',
        time: 'now',
    },
    {
        id: 'calendar',
        app: 'Calendar',
        appIcon: CalendarIcon,
        appColor: '#fff',
        title: 'Design review in 15 minutes',
        body: 'Studio B, 10:00 AM. Bring the updated prototype.',
        time: '5m ago',
    },
    {
        id: 'mail',
        app: 'Mail',
        appIcon: MailIcon,
        appColor: 'linear-gradient(#3da2ff,#0a60ff)',
        title: 'Daniel Okafor',
        body: 'Re: Q4 roadmap. Thanks for the update, I left a few comments in the doc before we meet.',
        time: '12m ago',
    },
    {
        id: 'fitness',
        app: 'Fitness',
        appIcon: FitnessIcon,
        appColor: '#000',
        title: 'Close your Move ring',
        body: 'You are 62 calories away. A 10 minute walk will do it.',
        time: '34m ago',
    },
    {
        id: 'weather',
        app: 'Weather',
        appIcon: WeatherIcon,
        appColor: 'linear-gradient(#4cb0ff,#1d63d6)',
        title: 'Rain starting in 20 minutes',
        body: 'Light rain expected around 10:00 and continuing for about an hour.',
        time: '1h ago',
    },
]

/** Perceptual 0.45 s with a hint of bounce: layout boxes and the dimming followers share it. */
const STACK_MOTION: LayoutMotion = {
    type: 'spring',
    duration: 0.45,
    bounce: 0.15,
}
const DIM_SPRING = {
    ...physics.springConstants({ duration: 0.45, bounce: 0.15 }),
    tolerance: 0.001,
}

const HEADER_PRESENCE = {
    initial: { opacity: 0, translateY: -6 },
    present: { opacity: 1, translateY: 0 },
    enter: ani({
        to: { opacity: 1, translateY: 0 },
        duration: 0.26,
        timing: timing.easeOut(),
    }),
    exit: ani({
        to: { opacity: 0, translateY: -6 },
        duration: 0.18,
        timing: timing.easeOut(),
    }),
}
const FADE_PRESENCE = {
    initial: { opacity: 0 },
    present: { opacity: 1 },
    enter: ani({ to: { opacity: 1 }, duration: 0.3, timing: timing.easeOut() }),
    exit: ani({ to: { opacity: 0 }, duration: 0.18, timing: timing.easeOut() }),
}
/** Enter drops in from above, exit flies off to the right; both staggered by position. */
function cardPresence(index: number) {
    const wait = Math.min(index, 6) * 0.05
    const lag = <N extends ReturnType<typeof ani>>(node: N) =>
        wait > 0 ? sequence([delay(wait), node]) : node
    return {
        initial: { opacity: 0, translateX: 0, translateY: -14 },
        present: { opacity: 1, translateX: 0, translateY: 0 },
        enter: lag(
            ani({
                to: { opacity: 1, translateX: 0, translateY: 0 },
                duration: 0.34,
                timing: timing.easeOut(),
            })
        ),
        exit: lag(
            ani({
                to: { opacity: 0, translateX: 72, translateY: 0 },
                duration: 0.3,
                timing: timing.easeIn(),
            })
        ),
    }
}

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-lock{position:absolute;inset:0;overflow:hidden;color:#fff;font-size:15px;user-select:none;-webkit-user-select:none;background:radial-gradient(120% 70% at 12% -5%,#6a4bff 0%,#6a4bff00 58%),radial-gradient(90% 60% at 100% 38%,#ff5d8f 0%,#ff5d8f00 62%),radial-gradient(110% 60% at 0% 78%,#2ea8ff 0%,#2ea8ff00 60%),linear-gradient(180deg,#1b1e4f 0%,#3b1d5e 52%,#120f24 100%)}
.ani-ios-lock-head{position:absolute;top:58px;left:0;right:0;text-align:center;pointer-events:none}
.ani-ios-lock-date{font-size:20px;line-height:24px;font-weight:600;letter-spacing:-.2px;color:#ffffffd0}
.ani-ios-lock-time{margin-top:-2px;font-size:86px;line-height:92px;font-weight:600;letter-spacing:-1.5px;font-variant-numeric:tabular-nums;color:#ffffffe6}
.ani-ios-lock-quick{position:absolute;bottom:42px;width:50px;height:50px;border-radius:25px;display:grid;place-items:center;background:#1c1c1e66;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);color:#fff;pointer-events:none}
.ani-ios-lock-quick[data-side="left"]{left:46px}
.ani-ios-lock-quick[data-side="right"]{right:46px}
.ani-ios-stack{position:absolute;left:0;right:0;top:190px;bottom:104px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;padding:0 8px 8px}
.ani-ios-stack::-webkit-scrollbar{display:none}
.ani-ios-stack-inner{position:relative}
.ani-ios-stack-header{display:flex;align-items:center;gap:8px;height:36px;margin:0 4px 8px;font-size:20px;font-weight:700;letter-spacing:-.3px}
.ani-ios-stack-header[data-exiting]{pointer-events:none}
.ani-ios-stack-header h2{margin:0;flex:1;min-width:0;font:inherit;white-space:nowrap}
.ani-ios-stack-pill,.ani-ios-stack-round{border:0;color:#fff;cursor:pointer;background:#ffffff2e;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
.ani-ios-stack-pill{height:30px;padding:0 13px;border-radius:15px;font-size:14px;font-weight:600}
.ani-ios-stack-round{display:grid;place-items:center;width:30px;height:30px;padding:0;border-radius:15px}
.ani-ios-stack-list{position:relative;display:grid;grid-template-columns:minmax(0,1fr)}
.ani-ios-notif{position:relative;height:96px;align-self:start;border-radius:23px;grid-area:1/1;margin:calc(var(--depth) * 10px) calc(var(--depth) * 12px) 0}
.ani-ios-stack[data-expanded="true"] .ani-ios-stack-list{row-gap:8px}
.ani-ios-stack[data-expanded="true"] .ani-ios-notif{grid-area:auto;margin:0}
.ani-ios-notif-glass{position:absolute;inset:0;border-radius:inherit;background:#ffffff33;backdrop-filter:blur(30px) saturate(1.5);-webkit-backdrop-filter:blur(30px) saturate(1.5);box-shadow:inset 0 0 0 .5px #ffffff38;pointer-events:none}
.ani-ios-notif-hit{position:relative;display:block;width:100%;height:100%;margin:0;padding:0;border:0;border-radius:inherit;background:none;color:inherit;text-align:left;cursor:pointer;overflow:hidden}
.ani-ios-notif-hit::after{content:"";position:absolute;inset:0;border-radius:inherit;background:#fff;opacity:0;transition:opacity .12s;pointer-events:none}
.ani-ios-notif-hit:active::after{opacity:.14}
.ani-ios-notif-hit:focus-visible{outline-offset:-3px}
.ani-ios-notif-content{display:block;padding:10px 14px 11px}
.ani-ios-notif-head{display:flex;align-items:center;gap:7px;height:20px;font-size:13px;line-height:20px;color:#ffffffa6}
.ani-ios-notif-icon{display:grid;place-items:center;flex:none;width:20px;height:20px;border-radius:5px;overflow:hidden}
.ani-ios-notif-app{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ani-ios-notif-time{flex:none;white-space:nowrap}
.ani-ios-notif-title{display:block;margin-top:3px;font-size:15px;line-height:18px;font-weight:600;letter-spacing:-.2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ani-ios-notif-body{font-size:15px;line-height:17px;letter-spacing:-.2px;color:#ffffffeb;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}
.ani-ios-notif-cal{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;height:100%;line-height:1}
.ani-ios-notif-cal i{font-style:normal;font-size:5px;font-weight:700;color:#ff3b30}
.ani-ios-notif-cal b{font-size:11px;font-weight:500;color:#000}
.ani-ios-stack-restore{display:block;margin:0 auto;border:0;height:34px;padding:0 16px;border-radius:17px;color:#fff;font-size:15px;font-weight:600;cursor:pointer;background:#ffffff2e;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
`

function NotificationBody({ item }: { item: IosNotification }) {
    if (item.content !== undefined) return <>{item.content}</>
    return (
        <>
            <span className="ani-ios-notif-head">
                <span
                    className="ani-ios-notif-icon"
                    style={
                        item.appColor
                            ? { background: item.appColor }
                            : undefined
                    }
                >
                    {item.appIcon}
                </span>
                <span className="ani-ios-notif-app">{item.app}</span>
                <span className="ani-ios-notif-time">{item.time}</span>
            </span>
            {item.title && (
                <span className="ani-ios-notif-title">{item.title}</span>
            )}
            {item.body && (
                <span className="ani-ios-notif-body">{item.body}</span>
            )}
        </>
    )
}

function describe(item: IosNotification, index: number): string {
    if (item.label) return item.label
    if (item.app || item.title) {
        return [item.app, item.title, item.body, item.time]
            .filter(Boolean)
            .join('. ')
    }
    return `Notification ${index + 1}`
}

function NotificationCard({
    item,
    index,
    count,
    expanded,
    canExpand,
    onActivate,
    clock,
}: {
    item: IosNotification
    index: number
    count: number
    expanded: boolean
    canExpand: boolean
    onActivate: () => void
} & IosMotionProps) {
    const depth = Math.min(index, 2)
    const front = index === 0
    const rear = !expanded && !front
    const follow = { ...(clock && { clock }), spring: DIM_SPRING }
    // Dimming lives on inner, non-participant layers: the card itself belongs to
    // presence (opacity) and layout (translate/scale), never to a second writer.
    const glassPose = {
        opacity: rear ? [1, 0.72, 0.45][depth]! * (index > 2 ? 0 : 1) : 1,
    }
    const contentPose = { opacity: rear ? 0 : 1 }
    const glass = useFollow(glassPose, follow)
    const content = useFollow(contentPose, follow)
    useCommitEffect(() => {
        void glass.follower.set(glassPose)
        void content.follower.set(contentPose)
    }, [
        glassPose.opacity,
        contentPose.opacity,
        glass.follower,
        content.follower,
    ])
    const motion = useMemo(() => cardPresence(index), [index])
    const presence = usePresence(motion, clock ? { clock } : {})
    const card = useLayout<HTMLDivElement>({ radius: true, ref: presence.ref })
    const contentLayout = useLayout<HTMLSpanElement>({
        layout: 'position',
        ref: content.ref,
    })
    const hidden = rear
    return (
        <div
            ref={card}
            style={
                {
                    ...presence.style,
                    '--depth': depth,
                    zIndex: count - index,
                } as CSSProperties
            }
            className="ani-ios-notif"
            role="listitem"
            data-notification={item.id}
            data-depth={depth}
            aria-hidden={hidden || undefined}
            inert={hidden || !presence.isPresent}
        >
            <span
                ref={glass.ref}
                style={glass.style}
                className="ani-ios-notif-glass"
                aria-hidden="true"
            />
            <button
                type="button"
                className="ani-ios-notif-hit"
                tabIndex={hidden ? -1 : 0}
                data-stack-expand={!expanded && front ? '' : undefined}
                aria-label={
                    !expanded && front && canExpand
                        ? 'Expand notifications'
                        : describe(item, index)
                }
                onClick={onActivate}
            >
                <span
                    ref={contentLayout}
                    style={content.style}
                    className="ani-ios-notif-content"
                >
                    <NotificationBody item={item} />
                </span>
            </button>
        </div>
    )
}

function StackHeader({
    title,
    clock,
    onCollapse,
    onClear,
}: {
    title: string
    onCollapse: () => void
    onClear: () => void
} & IosMotionProps) {
    const presence = usePresence(HEADER_PRESENCE, clock ? { clock } : {})
    return (
        <div
            ref={presence.ref}
            style={presence.style}
            className="ani-ios-stack-header"
            data-stack-header=""
            data-exiting={presence.isPresent ? undefined : ''}
            inert={!presence.isPresent}
        >
            <h2>{title}</h2>
            <button
                type="button"
                className="ani-ios-stack-pill"
                data-stack-collapse=""
                onClick={onCollapse}
            >
                Show less
            </button>
            <button
                type="button"
                className="ani-ios-stack-round"
                data-stack-clear=""
                aria-label="Clear all notifications"
                onClick={onClear}
            >
                <Glyph name="xmark" size={14} strokeWidth={2.6} />
            </button>
        </div>
    )
}

function RestoreButton({
    clock,
    onClick,
}: { onClick: () => void } & IosMotionProps) {
    const presence = usePresence(FADE_PRESENCE, clock ? { clock } : {})
    return (
        <button
            ref={presence.ref}
            style={presence.style}
            type="button"
            className="ani-ios-stack-restore"
            data-stack-restore=""
            inert={!presence.isPresent}
            onClick={onClick}
        >
            Restore notifications
        </button>
    )
}

/**
 * iOS Lock Screen notification stack. Collapsed, the cards are stacked in one
 * grid cell and the rear ones are narrower (real CSS width, so layout animates
 * the size). Expanded, they become a list with 8 px gaps. Every card is a
 * layout participant with a radius; its content is a `layout: 'position'`
 * participant so nothing stretches while the card resizes. The group owns the
 * expanded state, so a change is interruptible at any frame.
 */
export function IosNotificationsStack({
    clock,
    className = '',
    items = DEFAULT_ITEMS,
    expanded: controlled,
    defaultExpanded = false,
    onExpandedChange,
    onSelect,
    title = 'Notification Center',
    time = '9:41',
    date = 'Friday, November 13',
}: IosNotificationsStackProps) {
    if (new Set(items.map((item) => item.id)).size !== items.length)
        throw new TypeError('Notification ids must be unique.')
    const instance = useId()
    const [local, setLocal] = useState(defaultExpanded)
    const [cleared, setCleared] = useState(false)
    const root = useRef<HTMLDivElement | null>(null)
    const shown = cleared ? [] : items
    const canExpand = shown.length > 1
    const expanded = (controlled ?? local) && canExpand
    const change = (next: boolean) => {
        if (controlled === undefined) setLocal(next)
        onExpandedChange?.(next)
    }
    // Focus inside the closing header would be lost with it: move it to the
    // front card in the same commit.
    const wasExpanded = useRef(expanded)
    useCommitEffect(() => {
        if (wasExpanded.current && !expanded) {
            const active = document.activeElement
            const header = root.current?.querySelector('[data-stack-header]')
            if (header && active && header.contains(active))
                root.current
                    ?.querySelector<HTMLElement>('[data-notification] button')
                    ?.focus({ preventScroll: true })
        }
        wasExpanded.current = expanded
    }, [expanded])
    const collapse = useCallback(() => {
        if (controlled === undefined) setLocal(false)
        onExpandedChange?.(false)
    }, [controlled, onExpandedChange])
    return (
        <LayoutGroup
            id={`ios-stack-${instance}`}
            {...(clock && { clock })}
            motion={STACK_MOTION}
        >
            <style>{CSS}</style>
            <IosDevice
                appearance="dark"
                background="#120f24"
                label="Lock Screen"
                className={className}
            >
                <div
                    ref={root}
                    className="ani-ios ani-ios-lock"
                    data-ios-lock=""
                    onKeyDown={(event) => {
                        if (event.key === 'Escape' && expanded) {
                            event.stopPropagation()
                            collapse()
                        }
                    }}
                >
                    <div className="ani-ios-lock-head" aria-hidden="true">
                        <div className="ani-ios-lock-date">{date}</div>
                        <div className="ani-ios-lock-time">{time}</div>
                    </div>
                    <div
                        className="ani-ios-stack"
                        data-stack-root=""
                        data-expanded={expanded}
                    >
                        <div className="ani-ios-stack-inner">
                            <AnimatePresence initial={false} mode="popLayout">
                                {expanded && (
                                    <StackHeader
                                        key="header"
                                        title={title}
                                        clock={clock}
                                        onCollapse={collapse}
                                        onClear={() => {
                                            setCleared(true)
                                            collapse()
                                        }}
                                    />
                                )}
                            </AnimatePresence>
                            <div
                                className="ani-ios-stack-list"
                                role="list"
                                aria-label={title}
                            >
                                <AnimatePresence
                                    initial={false}
                                    mode="popLayout"
                                >
                                    {shown.map((item, index) => (
                                        <NotificationCard
                                            key={item.id}
                                            item={item}
                                            index={index}
                                            count={shown.length}
                                            clock={clock}
                                            expanded={expanded}
                                            canExpand={canExpand}
                                            onActivate={() => {
                                                if (expanded || !canExpand)
                                                    onSelect?.(item)
                                                else change(true)
                                            }}
                                        />
                                    ))}
                                </AnimatePresence>
                            </div>
                            <AnimatePresence initial={false} mode="popLayout">
                                {cleared && (
                                    <RestoreButton
                                        key="restore"
                                        clock={clock}
                                        onClick={() => setCleared(false)}
                                    />
                                )}
                            </AnimatePresence>
                        </div>
                    </div>
                    <span
                        className="ani-ios-lock-quick"
                        data-side="left"
                        aria-hidden="true"
                    >
                        <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M8 3h8l-1.500 5H9.500L8 3ZM9.500 8l-1 3v9a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-9l-1-3M12 12v3" />
                        </svg>
                    </span>
                    <span
                        className="ani-ios-lock-quick"
                        data-side="right"
                        aria-hidden="true"
                    >
                        <svg
                            width="22"
                            height="22"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M3.500 8.500h3l1.500-2.500h8l1.500 2.500h3v10h-17v-10Z" />
                            <circle cx="12" cy="13.200" r="3.600" />
                        </svg>
                    </span>
                </div>
            </IosDevice>
        </LayoutGroup>
    )
}
