'use client'

import { useTimeline } from '@freestylejs/ani-react'
import { type GestureEvent, usePan } from '@freestylejs/ani-react/gesture'
import {
    type KeyboardEvent,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react'
import { Glyph, type GlyphName } from './device'
import { clockOf } from './kit/clock_driven'
import {
    ActionIcon,
    type ActionIconName,
    BASE_CSS,
    type IosMotionProps,
    useCommitEffect,
} from './shared'
import { SwipeRowEngine } from './swipe/swipe_engine'
import { ACTION_WIDTH, type SwipeSide } from './swipe/swipe_geometry'
import { SwipeGroupContext } from './swipe/swipe_group'

export interface IosSwipeAction {
    readonly id: string
    readonly label: string
    /** A swipe-action icon, or any `Glyph` name (envelope, ellipsis, trash...). */
    readonly icon: ActionIconName | GlyphName
    readonly color: string
    /** The outermost action of a side: a full swipe performs it. */
    readonly primary?: boolean | undefined
    /** Performing it removes the row: the content leaves the row and stays off. */
    readonly destructive?: boolean | undefined
}
export interface IosSwipeActionsProps extends IosMotionProps {
    readonly children?: ReactNode
    /** The leading actions, left to right. */
    readonly leftActions?: readonly IosSwipeAction[] | undefined
    /** The trailing actions, left to right. */
    readonly rightActions?: readonly IosSwipeAction[] | undefined
    readonly onAction?: ((id: string) => void) | undefined
    readonly disabled?: boolean | undefined
    /** Accessible name of the row surface. */
    readonly label?: string | undefined
}
/** Mail's actions: swipe right for Unread, swipe left for More, Flag and Trash. */
const LEFT: readonly IosSwipeAction[] = [
    {
        id: 'read',
        label: 'Unread',
        icon: 'envelope',
        color: '#0a84ff',
        primary: true,
    },
]
const RIGHT: readonly IosSwipeAction[] = [
    { id: 'more', label: 'More', icon: 'ellipsis', color: '#8e8e93' },
    { id: 'flag', label: 'Flag', icon: 'flag', color: '#ff9f0a' },
    {
        id: 'trash',
        label: 'Trash',
        icon: 'trash',
        color: '#ff3b30',
        primary: true,
    },
]
const ACTION_ICONS: ReadonlySet<string> = new Set([
    'mail',
    'clock',
    'flag',
    'archive',
    'close',
    'back',
])
const isActionIcon = (name: string): name is ActionIconName =>
    ACTION_ICONS.has(name)
function SwipeIcon({ name }: { name: ActionIconName | GlyphName }) {
    return isActionIcon(name) ? (
        <ActionIcon name={name} />
    ) : (
        <Glyph name={name} size={22} strokeWidth={1.8} />
    )
}

export interface IosMailRowContentProps {
    readonly sender: string
    readonly time: string
    readonly subject: string
    readonly preview: string
    readonly unread?: boolean | undefined
    readonly flagged?: boolean | undefined
}
/** The text of an iOS Mail row: unread dot, sender, time, subject and a two-line preview. */
export function IosMailRowContent({
    sender,
    time,
    subject,
    preview,
    unread = false,
    flagged = false,
}: IosMailRowContentProps) {
    return (
        <span
            className="ani-ios-mailrow"
            data-unread={unread ? '' : undefined}
            data-flagged={flagged ? '' : undefined}
        >
            <span className="ani-ios-mailrow-dot" aria-hidden="true" />
            <span className="ani-ios-mailrow-top">
                <span className="ani-ios-mailrow-from">{sender}</span>
                <span className="ani-ios-mailrow-time">
                    {time}
                    <Glyph name="chevron-right" size={11} strokeWidth={2.6} />
                </span>
            </span>
            <span className="ani-ios-mailrow-subject">{subject}</span>
            <span className="ani-ios-mailrow-preview">{preview}</span>
            <span className="ani-ios-mailrow-flag" aria-hidden="true">
                <Glyph name="flag" size={14} strokeWidth={0} filled={true} />
            </span>
        </span>
    )
}
export const MAIL_ROW_CSS = `
.ani-ios-mailrow{position:relative;display:block;width:100%;height:100%;padding:8px 16px 8px 36px;text-align:left;font-size:15px;line-height:19px;letter-spacing:-.2px;cursor:inherit}
.ani-ios-mailrow::after{content:"";position:absolute;left:36px;right:0;bottom:0;height:.5px;background:var(--swipe-sep,#38383a)}
.ani-ios-mailrow-dot{position:absolute;left:13px;top:15px;width:10px;height:10px;border-radius:5px;background:var(--swipe-accent,#0a84ff);opacity:0;transform:scale(.4);transition:opacity .18s,transform .22s cubic-bezier(.3,1.5,.5,1)}
.ani-ios-mailrow[data-unread] .ani-ios-mailrow-dot{opacity:1;transform:none}
.ani-ios-mailrow-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.ani-ios-mailrow-from{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:17px;line-height:22px;font-weight:600;letter-spacing:-.4px;color:var(--swipe-ink,#fff)}
.ani-ios-mailrow-time{display:inline-flex;align-items:center;gap:3px;flex:none;font-size:15px;color:var(--swipe-dim,#8e8e93)}
.ani-ios-mailrow-time svg{opacity:.7}
.ani-ios-mailrow-subject{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--swipe-ink,#fff)}
.ani-ios-mailrow-preview{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;color:var(--swipe-dim,#8e8e93)}
.ani-ios-mailrow[data-flagged] .ani-ios-mailrow-subject{padding-right:22px}
.ani-ios-mailrow-flag{position:absolute;right:16px;top:33px;display:none;color:#ff9f0a}
.ani-ios-mailrow[data-flagged] .ani-ios-mailrow-flag{display:block}
`
const CSS = `${BASE_CSS}
.ani-ios-swipe{width:var(--swipe-w,min(384px,100%));height:var(--swipe-h,96px);position:relative;border-radius:var(--swipe-radius,0);overflow:hidden;background:var(--swipe-bg,#000);touch-action:pan-y;user-select:none;-webkit-user-select:none}
.ani-ios-swipe-actions{position:absolute;inset:0;clip-path:inset(0 100% 0 0)}
.ani-ios-swipe-actions[data-side="right"]{clip-path:inset(0 0 0 100%)}
.ani-ios-swipe-actions button{position:absolute;top:0;bottom:0;left:0;width:100%;border:0;padding:0;color:#fff;cursor:pointer;outline:none}
.ani-ios-swipe-actions button:active{filter:brightness(.88)}
.ani-ios-swipe-label{position:absolute;top:0;bottom:0;width:${ACTION_WIDTH}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;font-size:13px;font-weight:500;letter-spacing:-.1px;white-space:nowrap}
.ani-ios-swipe-actions[data-side="left"] .ani-ios-swipe-label{right:0}
.ani-ios-swipe-actions[data-side="right"] .ani-ios-swipe-label{left:0}
.ani-ios-swipe-label svg{width:22px;height:22px;flex:none}
.ani-ios-swipe-surface{position:absolute;inset:0;background:var(--swipe-bg,#000);color:var(--swipe-dim,#8e8e93);display:flex;align-items:center;justify-content:center;font-size:15px;outline:none;cursor:grab;will-change:transform}
.ani-ios-swipe-surface:active{cursor:grabbing}
.ani-ios-swipe-surface:focus-visible,.ani-ios-swipe-actions button:focus-visible{outline:2px solid #2388ff;outline-offset:-3px}
${MAIL_ROW_CSS}`

/** A side's actions from the content outward (the leading ones are drawn right to left). */
const outward = (box: HTMLElement | null, side: SwipeSide) => {
    const buttons = [...(box?.querySelectorAll<HTMLElement>('button') ?? [])]
    return side === 'leading' ? buttons.reverse() : buttons
}

/**
 * A UIKit swipe-actions row (`UIContextualAction` in a table) on Ani's clock.
 * The content follows the finger 1:1 wherever the touch lands on the row
 * (content or actions); the revealed width is shared by the side's actions,
 * which spread out from under it; past `FULL_SWIPE` of the width the
 * outermost primary action grows over the others, and a lift there performs
 * it. Otherwise the lift lands open or closed on the projected rest, with the
 * finger's velocity. `SwipeRowEngine` is the only writer of what moves; in a
 * `SwipeGroupContext`, one row at a time is open.
 */
export function IosSwipeActions({
    clock,
    className = '',
    children = (
        <IosMailRowContent
            sender="Maya Chen"
            time="9:41 AM"
            subject="Dinner on Friday?"
            preview="I booked a table at Lilia for 7:30. Let me know if that still works for you and I will ask them to move it."
            unread={true}
        />
    ),
    leftActions = LEFT,
    rightActions = RIGHT,
    onAction,
    disabled = false,
    label = 'Swipe actions',
}: IosSwipeActionsProps) {
    const group = useContext(SwipeGroupContext)
    const root = useRef<HTMLDivElement | null>(null)
    const content = useRef<HTMLDivElement | null>(null)
    const left = useRef<HTMLDivElement | null>(null)
    const right = useRef<HTMLDivElement | null>(null)
    const [message, setMessage] = useState('')
    const latest = useRef({ leftActions, rightActions, onAction, disabled })
    latest.current = { leftActions, rightActions, onAction, disabled }
    // owned: StrictMode's replayed effects get a fresh engine, never a disposed one
    const engine = useTimeline(
        () =>
            new SwipeRowEngine({
                clock: clockOf(clock),
                onShown: (side) => shown(side),
            }),
        [clock]
    )
    /** A focus an action holds goes to the row's surface (the actions are going). */
    const keepFocus = () => {
        const active = document.activeElement
        if (
            active &&
            (left.current?.contains(active) || right.current?.contains(active))
        )
            content.current?.focus({ preventScroll: true })
    }
    /** The side drawn open takes input; the other is hidden from it. */
    const shown = (side: SwipeSide | null) => {
        const off = latest.current.disabled
        for (const [name, box] of [
            ['leading', left.current],
            ['trailing', right.current],
        ] as const) {
            const hidden = name !== side
            if (hidden && box?.contains(document.activeElement))
                content.current?.focus({ preventScroll: true })
            box?.setAttribute('aria-hidden', String(hidden))
            for (const button of box?.querySelectorAll('button') ?? [])
                button.tabIndex = !hidden && !off ? 0 : -1
        }
        content.current?.setAttribute('aria-expanded', String(side !== null))
    }
    const outermost = (side: SwipeSide) => {
        const actions =
            side === 'leading'
                ? latest.current.leftActions
                : latest.current.rightActions
        return side === 'leading' ? actions[0] : actions[actions.length - 1]
    }
    const sideOptions = (side: SwipeSide) => {
        const actions = side === 'leading' ? leftActions : rightActions
        const outer = outermost(side)
        return {
            count: actions.length,
            fullSwipe: outer?.primary === true,
            destructive: outer?.primary === true && outer.destructive === true,
        }
    }
    const ids = `${leftActions.map((a) => a.id)}|${rightActions.map((a) => a.id)}`
    useCommitEffect(() => {
        engine.configure(sideOptions('leading'), sideOptions('trailing'))
        const el = root.current
        if (!el || !content.current || !left.current || !right.current) return
        engine.resize(el.clientWidth || 384)
        engine.attach({
            root: el,
            content: content.current,
            leading: left.current,
            trailing: right.current,
            leadingActions: outward(left.current, 'leading'),
            trailingActions: outward(right.current, 'trailing'),
        })
        shown(engine.target)
        return () => engine.detach()
    }, [engine, ids, disabled])
    useEffect(() => {
        const el = root.current
        if (!el || typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(() =>
            engine.resize(el.clientWidth || 384)
        )
        observer.observe(el)
        return () => observer.disconnect()
    }, [engine])
    useEffect(() => () => group?.leave(engine), [engine, group])
    const announce = (action: IosSwipeAction) =>
        setMessage(`${action.label} activated`)
    /** A full swipe (or a tap on a side's outermost primary action) performs it. */
    const performed = (side: SwipeSide) => {
        const action = outermost(side)
        if (!action) return
        announce(action)
        latest.current.onAction?.(action.id)
    }
    const activate = (action: IosSwipeAction, side: SwipeSide) => {
        if (latest.current.disabled) return
        // the row closes (or leaves): the focus moves with the change
        keepFocus()
        if (action === outermost(side) && action.primary) engine.perform(side)
        else engine.close()
        announce(action)
        latest.current.onAction?.(action.id)
    }
    const open = (side: SwipeSide) => {
        group?.claim(engine)
        engine.open(side)
    }
    const travel = ({ translation, startTranslation }: GestureEvent) =>
        translation.x - startTranslation.x
    const pan = usePan({
        enabled: !disabled,
        axis: 'x',
        onPress() {
            group?.claim(engine)
            engine.grab()
        },
        // the travel is from the recognizer's begin: the slop it consumed
        // never steps the row
        onBegin: (event) => engine.drag(travel(event)),
        onChange: (event) => engine.drag(travel(event)),
        onEnd(event) {
            // the lift may be the only sample past a threshold: release from
            // the reported position, not the last drawn move
            engine.drag(travel(event))
            const { velocity } = event
            const decision = engine.release(velocity.x)
            if (decision.kind === 'perform') performed(decision.side)
        },
        onCancel(_event, reason) {
            if (reason !== 'unmount') engine.cancelDrag()
        },
        onFail(reason) {
            // A lift inside the slop, or a vertical touch (the list's): the
            // caught content goes on to where it was resting or heading.
            if (reason === 'lifted' || reason === 'axis') engine.release(0)
            else if (reason !== 'unmount') engine.cancelDrag()
        },
    })
    const ref = useCallback(
        (next: HTMLDivElement | null) => {
            root.current = next
            pan.attach(next)
        },
        [pan]
    )
    // Disabled, the row closes, unless it is leaving after a destructive
    // action; enabled again (an undone delete), it comes back to rest.
    useEffect(() => {
        if (disabled !== engine.isPerforming) engine.close()
    }, [disabled, engine])
    const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (disabled) return
        if (
            ![
                'ArrowLeft',
                'ArrowRight',
                'Escape',
                'Home',
                'Enter',
                ' ',
            ].includes(event.key)
        )
            return
        event.preventDefault()
        pan.cancel()
        if (event.key === 'Escape' || event.key === 'Home') engine.close()
        else open(event.key === 'ArrowRight' ? 'leading' : 'trailing')
    }
    return (
        <>
            <style>{CSS}</style>
            <div
                className={`ani-ios ani-ios-swipe ${className}`}
                ref={ref}
                data-swipe-root=""
                data-open="none"
            >
                {(['left', 'right'] as const).map((side) => (
                    <div
                        key={side}
                        ref={side === 'left' ? left : right}
                        className="ani-ios-swipe-actions"
                        data-side={side}
                        aria-hidden="true"
                    >
                        {(side === 'left' ? leftActions : rightActions).map(
                            (action) => (
                                <button
                                    key={action.id}
                                    type="button"
                                    data-swipe-action={action.id}
                                    tabIndex={-1}
                                    disabled={disabled}
                                    style={{ background: action.color }}
                                    aria-label={action.label}
                                    onKeyDown={(event) => {
                                        if (event.key !== 'Escape') return
                                        event.preventDefault()
                                        keepFocus()
                                        engine.close()
                                    }}
                                    onClick={() =>
                                        activate(
                                            action,
                                            side === 'left'
                                                ? 'leading'
                                                : 'trailing'
                                        )
                                    }
                                >
                                    <span
                                        className="ani-ios-swipe-label"
                                        data-swipe-label=""
                                    >
                                        <SwipeIcon name={action.icon} />
                                        <span>{action.label}</span>
                                    </span>
                                </button>
                            )
                        )}
                    </div>
                ))}
                <div
                    ref={content}
                    className="ani-ios-swipe-surface"
                    data-swipe-surface=""
                    role="button"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={label}
                    aria-expanded="false"
                    aria-disabled={disabled}
                    onKeyDown={keyDown}
                    onClick={() => {
                        // a tap on an open row closes it (UIKit)
                        if (!disabled && engine.target !== null) engine.close()
                    }}
                >
                    {children}
                </div>
                <span className="ani-ios-sr" role="status">
                    {message}
                </span>
            </div>
        </>
    )
}
