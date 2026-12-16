'use client'

import { useFollow, useTimeline } from '@freestylejs/ani-react'
import { usePan } from '@freestylejs/ani-react/gesture'
import {
    type ReactNode,
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react'
import { Glyph, IosDevice } from './device'
import { type CardElements, StackEngine } from './notifications/stack_engine'
import {
    BASE_CSS,
    clockOf,
    type IosMotionProps,
    useCommitEffect,
} from './shared'

export interface IosNotification {
    readonly id: string
    /** Custom card content. When given it replaces the structured app/title/body layout. */
    readonly content?: ReactNode
    readonly label?: string | undefined
    /** App name (for example "Messages"). */
    readonly app?: string | undefined
    /** Glyph drawn inside the app icon. */
    readonly appIcon?: ReactNode
    /** Any CSS background for the app icon. */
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
    /** A notification cleared by a swipe, its Clear action, Delete or Clear All. */
    readonly onClear?: ((ids: readonly string[]) => void) | undefined
    /** Heading of the expanded list (also the list's accessible name). */
    readonly title?: string | undefined
    /** Lock Screen clock text. */
    readonly time?: string | undefined
    /** Lock Screen date line. */
    readonly date?: string | undefined
}

const MessagesIcon = (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path
            d="M12 3C6.5 3 2 6.6 2 11c0 2.4 1.3 4.5 3.4 6-.2 1.3-.9 2.6-1.9 3.6 2.2-.1 4.1-1 5.4-2.1.9.3 2 .5 3.1.5 5.5 0 10-3.6 10-8s-4.5-8-10-8Z"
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
const MailIcon = (
    <Glyph
        name="envelope"
        size={22}
        strokeWidth={2}
        style={{ color: '#fff' }}
    />
)
const FitnessIcon = (
    <svg
        width="26"
        height="26"
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill="none"
        strokeLinecap="round"
    >
        <circle cx="12" cy="12" r="9.5" stroke="#fa114f" strokeWidth="2.6" />
        <circle cx="12" cy="12" r="6" stroke="#a6ff00" strokeWidth="2.6" />
        <circle cx="12" cy="12" r="2.5" stroke="#00e0ff" strokeWidth="2.6" />
    </svg>
)
const WeatherIcon = (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="9" r="4.2" fill="#ffd60a" />
        <path
            d="M7 20h10.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.7-.6A3.8 3.8 0 0 0 7 20Z"
            fill="#fff"
        />
    </svg>
)
const PhotosIcon = (
    <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
        {[
            '#ffcc00',
            '#ff9500',
            '#ff3b30',
            '#af52de',
            '#5856d6',
            '#007aff',
            '#34c759',
            '#a2d729',
        ].map((color, i) => (
            <ellipse
                key={color}
                cx="12"
                cy="7"
                rx="2.6"
                ry="5"
                fill={color}
                opacity=".9"
                transform={`rotate(${i * 45} 12 12)`}
            />
        ))}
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

/** What "New notification" brings in, in turn. */
const ARRIVALS: readonly Omit<IosNotification, 'id'>[] = [
    {
        app: 'Messages',
        appIcon: MessagesIcon,
        appColor: 'linear-gradient(#67f07f,#13b82f)',
        title: 'Priya Raman',
        body: 'Just landed! Grabbing a coffee and heading over.',
        time: 'now',
    },
    {
        app: 'Photos',
        appIcon: PhotosIcon,
        appColor: '#fff',
        title: 'New Memory',
        body: 'Weekend at the lake. Tap to watch your memory movie.',
        time: 'now',
    },
    {
        app: 'Mail',
        appIcon: MailIcon,
        appColor: 'linear-gradient(#3da2ff,#0a60ff)',
        title: 'Northwind Airlines',
        body: 'Check-in is now open for your flight to JFK. Gate B14.',
        time: 'now',
    },
]

/** The Restore button's fade (a follower on the bed clock). */
const RESTORE_SPRING = { duration: 0.3, bounce: 0 }
const RESTORE_TOLERANCE = { position: 0.001, speed: 0.001 }

const CSS = `${BASE_CSS}
@property --ani-stack-fade{syntax:"<number>";inherits:true;initial-value:0}
@property --ani-stack-reveal{syntax:"<number>";inherits:true;initial-value:0}
.ani-ios.ani-ios-lock{position:absolute;inset:0;overflow:hidden;color:#fff;font-size:15px;user-select:none;-webkit-user-select:none;background:radial-gradient(120% 70% at 12% -5%,#6a4bff 0%,#6a4bff00 58%),radial-gradient(90% 60% at 100% 38%,#ff5d8f 0%,#ff5d8f00 62%),radial-gradient(110% 60% at 0% 78%,#2ea8ff 0%,#2ea8ff00 60%),linear-gradient(180deg,#1b1e4f 0%,#3b1d5e 52%,#120f24 100%)}
.ani-ios-lock-head{position:absolute;top:58px;left:0;right:0;text-align:center;pointer-events:none}
.ani-ios-lock-date{font-size:20px;line-height:24px;font-weight:600;letter-spacing:-.2px;color:#ffffffd0}
.ani-ios-lock-time{margin-top:-2px;font-size:86px;line-height:92px;font-weight:600;letter-spacing:-1.5px;font-variant-numeric:tabular-nums;color:#ffffffe6}
.ani-ios-lock-quick{position:absolute;bottom:42px;width:50px;height:50px;border-radius:25px;display:grid;place-items:center;background:#1c1c1e66;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);color:#fff;pointer-events:none}
.ani-ios-lock-quick[data-side="left"]{left:46px}
.ani-ios-lock-quick[data-side="right"]{right:46px}
.ani-ios-lock-new{position:absolute;left:50%;bottom:54px;transform:translateX(-50%);height:30px;padding:0 14px;border:0;border-radius:15px;font-size:13px;font-weight:600;color:#fff;background:#ffffff26;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);cursor:pointer;white-space:nowrap}
.ani-ios-lock-new:active{background:#ffffff40}
.ani-ios-stack{position:absolute;left:0;right:0;top:190px;bottom:100px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.ani-ios-stack::-webkit-scrollbar{display:none}
.ani-ios-stack-space{position:relative;margin:0 8px 16px}
.ani-ios-stack-space:focus{outline:none}
.ani-ios-stack-header{position:absolute;left:4px;right:0;top:0;z-index:1000;display:flex;align-items:center;gap:8px;height:36px;font-size:20px;font-weight:700;letter-spacing:-.3px;will-change:transform}
.ani-ios-stack-header>*{opacity:var(--ani-stack-fade)}
.ani-ios-stack-header h2{margin:0;flex:1;min-width:0;font:inherit;white-space:nowrap}
.ani-ios-stack-pill,.ani-ios-stack-round{border:0;color:#fff;cursor:pointer;background:#ffffff2e;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
.ani-ios-stack-pill{height:30px;padding:0 13px;border-radius:15px;font-size:14px;font-weight:600}
.ani-ios-stack-round{display:grid;place-items:center;width:30px;height:30px;padding:0;border-radius:15px}
.ani-ios-notif{position:absolute;left:0;right:0;top:0;border-radius:24px;transform-origin:50% 0;will-change:transform;touch-action:pan-y}
.ani-ios-notif-glass{position:absolute;inset:0;border-radius:inherit;background:#ffffff38;backdrop-filter:blur(28px) saturate(1.7);-webkit-backdrop-filter:blur(28px) saturate(1.7);box-shadow:inset 0 0 0 .5px #ffffff30;pointer-events:none;opacity:0}
.ani-ios-notif-tint{position:absolute;inset:0;border-radius:inherit;background:#0b0820;pointer-events:none;opacity:0}
.ani-ios-notif-hit{position:relative;display:block;width:100%;margin:0;padding:0;border:0;border-radius:inherit;background:none;color:inherit;text-align:left;cursor:pointer}
.ani-ios-notif-hit:focus-visible{outline-offset:-3px}
.ani-ios-notif-content{display:grid;grid-template-columns:38px minmax(0,1fr) auto;column-gap:10px;align-items:start;padding:12px 14px 13px 12px;opacity:0}
.ani-ios-notif-icon{display:grid;place-items:center;width:38px;height:38px;border-radius:9px;overflow:hidden;margin-top:1px}
.ani-ios-notif-text{min-width:0}
.ani-ios-notif-title{display:block;font-size:15px;line-height:20px;font-weight:600;letter-spacing:-.24px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ani-ios-notif-body{font-size:15px;line-height:20px;letter-spacing:-.24px;color:#ffffffeb;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}
.ani-ios-notif-time{font-size:13px;line-height:20px;color:#ffffff99;white-space:nowrap}
.ani-ios-notif-cal{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;height:100%;line-height:1}
.ani-ios-notif-cal i{font-style:normal;font-size:8px;font-weight:700;color:#ff3b30}
.ani-ios-notif-cal b{font-size:19px;font-weight:400;color:#000}
.ani-ios-notif-actions{position:absolute;left:0;right:0;top:0;display:flex;justify-content:flex-end;align-items:stretch;gap:8px;padding:0 2px;transform-origin:50% 0;pointer-events:none}
.ani-ios-notif-actions button{flex:none;width:74px;border:0;border-radius:22px;color:#fff;font-size:15px;font-weight:600;cursor:pointer;background:#ffffff38;backdrop-filter:blur(28px) saturate(1.6);-webkit-backdrop-filter:blur(28px) saturate(1.6);opacity:var(--ani-stack-fade);transform:scale(calc(.7 + .3 * var(--ani-stack-reveal)))}
.ani-ios-notif-actions[data-open="true"]{pointer-events:auto}
.ani-ios-stack-restore{position:absolute;left:50%;top:8px;transform:translateX(-50%);border:0;height:34px;padding:0 16px;border-radius:17px;color:#fff;font-size:15px;font-weight:600;cursor:pointer;background:#ffffff2e;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);white-space:nowrap}
`

function NotificationBody({ item }: { item: IosNotification }) {
    if (item.content !== undefined) return <>{item.content}</>
    return (
        <>
            <span
                className="ani-ios-notif-icon"
                style={
                    item.appColor ? { background: item.appColor } : undefined
                }
            >
                {item.appIcon}
            </span>
            <span className="ani-ios-notif-text">
                {item.title && (
                    <span className="ani-ios-notif-title">{item.title}</span>
                )}
                {item.body && (
                    <span className="ani-ios-notif-body">{item.body}</span>
                )}
            </span>
            <span className="ani-ios-notif-time">{item.time}</span>
        </>
    )
}

function describe(item: IosNotification, index: number): string {
    if (item.label) return item.label
    if (item.app || item.title)
        return [item.app, item.title, item.body, item.time]
            .filter(Boolean)
            .join('. ')
    return `Notification ${index + 1}`
}

function NotificationCard({
    item,
    index,
    engine,
    stacked,
    canExpand,
    open,
    onActivate,
    onOptions,
    onOpenChange,
}: {
    item: IosNotification
    index: number
    engine: StackEngine
    stacked: boolean
    canExpand: boolean
    open: boolean
    onActivate: () => void
    onOptions: () => void
    onOpenChange: () => void
}) {
    const parts = useRef<
        Partial<Record<keyof CardElements, HTMLElement | null>>
    >({})
    const set = (key: keyof CardElements) => (element: HTMLElement | null) => {
        parts.current[key] = element
    }
    const id = item.id
    // One Pan per card, horizontal: a vertical drag stays the list's native scroll.
    const pan = usePan({
        axis: 'x',
        onBegin: () => engine.grab(id),
        // `event.travel` is from the recognizer's begin (the slop never steps
        // the card); a lift that moved the pointer arrives through onChange
        // before onEnd, so the release decides from the lift (G-3.2)
        onChange: (event) => engine.drag(id, event.travel.x),
        onEnd: (event) => {
            engine.release(id, event.velocity.x)
            onOpenChange()
        },
        onCancel: () => {
            engine.cancelDrag(id)
            onOpenChange()
        },
    })
    const cardRef = useCallback(
        (element: HTMLDivElement | null) => {
            parts.current.card = element
            pan.attach(element)
        },
        [pan]
    )
    useCommitEffect(() => {
        const p = parts.current
        if (!p.card || !p.glass || !p.tint || !p.content || !p.actions) return
        engine.register(id, {
            card: p.card,
            glass: p.glass,
            tint: p.tint,
            content: p.content,
            actions: p.actions,
        })
    }, [engine, id])
    return (
        <>
            <div
                ref={set('actions')}
                className="ani-ios-notif-actions"
                data-notification-actions={id}
                data-open={open}
                aria-hidden={open ? undefined : true}
            >
                <button
                    type="button"
                    tabIndex={open ? 0 : -1}
                    data-notification-options={id}
                    onClick={onOptions}
                >
                    Options
                </button>
                <button
                    type="button"
                    tabIndex={open ? 0 : -1}
                    data-notification-clear={id}
                    onClick={() => {
                        engine.clear(id)
                        onOpenChange()
                    }}
                >
                    Clear
                </button>
            </div>
            <div
                ref={cardRef}
                className="ani-ios-notif"
                role="listitem"
                data-notification={id}
                data-index={index}
            >
                <span
                    ref={set('glass')}
                    className="ani-ios-notif-glass"
                    aria-hidden="true"
                />
                <span
                    ref={set('tint')}
                    className="ani-ios-notif-tint"
                    aria-hidden="true"
                />
                <button
                    type="button"
                    className="ani-ios-notif-hit"
                    data-stack-expand={stacked && index === 0 ? '' : undefined}
                    aria-label={
                        stacked && index === 0 && canExpand
                            ? 'Expand notifications'
                            : describe(item, index)
                    }
                    aria-describedby="ani-ios-notif-hint"
                    onClick={onActivate}
                    onKeyDown={(event) => {
                        if (
                            event.key === 'Delete' ||
                            event.key === 'Backspace'
                        ) {
                            event.preventDefault()
                            engine.clear(id)
                            onOpenChange()
                        } else if (event.key === 'ArrowLeft') {
                            event.preventDefault()
                            engine.reveal(id)
                            onOpenChange()
                        } else if (event.key === 'ArrowRight' && open) {
                            event.preventDefault()
                            engine.close(id)
                            onOpenChange()
                        }
                    }}
                >
                    <span
                        ref={set('content')}
                        className="ani-ios-notif-content"
                    >
                        <NotificationBody item={item} />
                    </span>
                </button>
            </div>
        </>
    )
}

/**
 * The iOS Lock Screen notification stack. Collapsed, the newest card is in
 * front and two more show below it, smaller and dimmer; a tap fans the stack
 * out into a list (a short cascade) under a Notification Center header.
 * Swipe a card left: it follows the finger 1:1 and reveals Options and Clear;
 * release past half the actions to keep them open, flick or swipe far to clear
 * it (it flies off with the release velocity and the cards below close up).
 * A collapsed stack swipes as one. New notifications drop in from above.
 * Geometry is written by a spring-channel engine on the bed clock
 * (`notifications/`), never as a timing curve.
 */
export function IosNotificationsStack({
    clock: clockProp,
    className = '',
    items: itemsProp = DEFAULT_ITEMS,
    expanded: controlled,
    defaultExpanded = false,
    onExpandedChange,
    onSelect,
    onClear,
    title = 'Notification Center',
    time = '9:41',
    date = 'Friday, November 13',
}: IosNotificationsStackProps) {
    if (new Set(itemsProp.map((item) => item.id)).size !== itemsProp.length)
        throw new TypeError('Notification ids must be unique.')
    const clock = clockOf(clockProp)
    const instance = useId()
    const [items, setItems] = useState(itemsProp)
    const [local, setLocal] = useState(defaultExpanded)
    const [openIds, setOpenIds] = useState<readonly string[]>([])
    const arrivals = useRef(0)
    const arriving = useRef<string[]>([])
    const root = useRef<HTMLDivElement | null>(null)
    const scroller = useRef<HTMLDivElement | null>(null)
    const space = useRef<HTMLDivElement | null>(null)
    /**
     * The bed's focused element, kept while the focus falls to the page as it
     * is hidden (the rescue starts from it); dropped when the focus leaves on
     * purpose.
     */
    const focused = useRef<HTMLElement | null>(null)
    const header = useRef<HTMLDivElement | null>(null)
    const latest = useRef({ onClear })
    latest.current = { onClear }
    const canExpand = items.length > 1
    const expanded = (controlled ?? local) && canExpand
    const change = useCallback(
        (next: boolean) => {
            if (controlled === undefined) setLocal(next)
            onExpandedChange?.(next)
        },
        [controlled, onExpandedChange]
    )

    const engine = useTimeline(
        () =>
            new StackEngine({
                clock,
                onCleared: (ids) => {
                    setItems((current) =>
                        current.filter((item) => !ids.includes(item.id))
                    )
                    latest.current.onClear?.(ids)
                },
                onReachable: () => rescueFocus(),
            }),
        [clock]
    )
    /**
     * Every open and close of the actions passes here. A focus in actions
     * that are closing goes to their card at once (the actions stop taking
     * input as they go); a focus anywhere else, another stack's included,
     * is never taken.
     */
    const syncOpen = () => {
        const active = document.activeElement
        const owner =
            active instanceof HTMLElement && root.current?.contains(active)
                ? active.closest<HTMLElement>('[data-notification-actions]')
                      ?.dataset.notificationActions
                : undefined
        if (owner && !engine.isOpen(owner))
            root.current
                ?.querySelector<HTMLElement>(
                    `[data-notification="${owner}"] .ani-ios-notif-hit`
                )
                ?.focus({ preventScroll: true })
        setOpenIds(
            items
                .filter((item) => engine.isOpen(item.id))
                .map((item) => item.id)
        )
    }

    useCommitEffect(() => {
        const s = scroller.current
        const c = space.current
        const hd = header.current
        if (!s || !c || !hd) return
        engine.attach({ scroller: s, space: c, header: hd })
        return () => engine.attach(null)
    }, [engine])

    const first = useRef(true)
    const order = items.map((item) => item.id).join('|')
    useCommitEffect(() => {
        engine.arrange(
            items.map((item) => item.id),
            expanded,
            { instant: first.current, arriving: arriving.current }
        )
        first.current = false
        arriving.current = []
        syncOpen()
    }, [engine, order, expanded])

    /**
     * A focus inside what just stopped taking input (a cleared card or its
     * actions, a rear card the stack collapsed over, the hidden header) moves
     * to the nearest card still reachable: the next one, else the one before;
     * with none left, to Restore, or to the list itself until Restore shows
     * (and from Restore, once it restored them, to the front card). A focus
     * anywhere else is never taken.
     */
    function rescueFocus() {
        const lock = root.current
        const list = space.current
        if (!lock || !list) return
        // An engine may drop the focus itself as it hides the focused element
        // (Chromium's focus fixup at the next style update): the rescue then
        // starts from the element of the bed that had it.
        const current = document.activeElement
        const fell = current === null || current === document.body
        const active = fell ? focused.current : current
        if (!(active instanceof HTMLElement)) return
        const gone =
            !active.isConnected || !!active.closest('[inert], [hidden]')
        if (!fell && !lock.contains(active)) return
        if (active !== list && !gone) return
        const owner =
            active.closest<HTMLElement>('[data-notification]')?.dataset
                .notification ??
            active.closest<HTMLElement>('[data-notification-actions]')?.dataset
                .notificationActions
        const cards = [
            ...list.querySelectorAll<HTMLElement>('[data-notification]'),
        ]
        const at = cards.findIndex(
            (card) => card.dataset.notification === owner
        )
        const reachable = (card: HTMLElement) => !card.hasAttribute('inert')
        const next =
            cards.slice(at + 1).find(reachable) ??
            cards.slice(0, Math.max(0, at)).reverse().find(reachable)
        const target =
            next?.querySelector<HTMLElement>('.ani-ios-notif-hit') ??
            list.querySelector<HTMLElement>(
                '[data-stack-restore]:not([hidden])'
            ) ??
            list
        if (target !== document.activeElement)
            target.focus({ preventScroll: true })
    }

    const restore = useFollow(
        { opacity: items.length ? 0 : 1 },
        { clock, spring: RESTORE_SPRING, tolerance: RESTORE_TOLERANCE }
    )
    useEffect(() => {
        void restore.follower.set({ opacity: items.length ? 0 : 1 })
    }, [items.length, restore.follower])

    const bringNew = () => {
        const n = arrivals.current++
        const next = { ...ARRIVALS[n % ARRIVALS.length]!, id: `arrival-${n}` }
        arriving.current = [next.id]
        setItems((current) => [next, ...current])
    }

    return (
        <>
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
                    data-ios-lock={instance}
                    onFocus={(event) => {
                        focused.current = event.target
                    }}
                    onBlur={(event) => {
                        const left = event.target
                        const to = event.relatedTarget
                        if (to instanceof Node && root.current?.contains(to))
                            return
                        if (
                            left.isConnected &&
                            !left.closest('[inert], [hidden]')
                        )
                            focused.current = null
                    }}
                    onKeyDown={(event) => {
                        if (event.key !== 'Escape') return
                        const open = items.find((item) =>
                            engine.isOpen(item.id)
                        )
                        if (open) {
                            event.stopPropagation()
                            engine.close(open.id)
                            syncOpen()
                        } else if (expanded) {
                            event.stopPropagation()
                            change(false)
                        }
                    }}
                >
                    <div className="ani-ios-lock-head" aria-hidden="true">
                        <div className="ani-ios-lock-date">{date}</div>
                        <div className="ani-ios-lock-time">{time}</div>
                    </div>
                    <div
                        ref={scroller}
                        className="ani-ios-stack"
                        data-stack-root=""
                        data-expanded={expanded}
                    >
                        <div
                            ref={space}
                            className="ani-ios-stack-space"
                            role="list"
                            aria-label={title}
                            tabIndex={-1}
                        >
                            <div
                                ref={header}
                                className="ani-ios-stack-header"
                                data-stack-header=""
                            >
                                <h2>{title}</h2>
                                <button
                                    type="button"
                                    className="ani-ios-stack-pill"
                                    data-stack-collapse=""
                                    onClick={() => change(false)}
                                >
                                    Show less
                                </button>
                                <button
                                    type="button"
                                    className="ani-ios-stack-round"
                                    data-stack-clear=""
                                    aria-label="Clear all notifications"
                                    onClick={() => engine.clearAll()}
                                >
                                    <Glyph
                                        name="xmark"
                                        size={14}
                                        strokeWidth={2.6}
                                    />
                                </button>
                            </div>
                            {items.map((item, index) => (
                                <NotificationCard
                                    key={item.id}
                                    item={item}
                                    index={index}
                                    engine={engine}
                                    stacked={!expanded}
                                    canExpand={canExpand}
                                    open={openIds.includes(item.id)}
                                    onOpenChange={syncOpen}
                                    onOptions={() => onSelect?.(item)}
                                    onActivate={() => {
                                        if (engine.isOpen(item.id)) {
                                            engine.close(item.id)
                                            syncOpen()
                                        } else if (!expanded && canExpand)
                                            change(true)
                                        else onSelect?.(item)
                                    }}
                                />
                            ))}
                            <button
                                ref={restore.ref}
                                style={restore.style}
                                type="button"
                                className="ani-ios-stack-restore"
                                data-stack-restore=""
                                hidden={items.length > 0}
                                onClick={() => setItems(itemsProp)}
                            >
                                Restore notifications
                            </button>
                        </div>
                    </div>
                    <p id="ani-ios-notif-hint" className="ani-ios-sr">
                        Swipe left for Options and Clear, or press Delete to
                        clear.
                    </p>
                    <button
                        type="button"
                        className="ani-ios-lock-new"
                        data-stack-new=""
                        onClick={bringNew}
                    >
                        New notification
                    </button>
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
                            <path d="M8 3h8l-1.5 5h-5L8 3ZM9.5 8l-1 3v9a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-9l-1-3M12 12v3" />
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
                            <path d="M3.5 8.5h3L8 6h8l1.5 2.5h3v10h-17v-10Z" />
                            <circle cx="12" cy="13.2" r="3.6" />
                        </svg>
                    </span>
                </div>
            </IosDevice>
        </>
    )
}
