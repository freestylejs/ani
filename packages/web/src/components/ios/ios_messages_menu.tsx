'use client'

import { ani, timing } from '@freestylejs/ani-core'
import { usePointerDrag } from '@freestylejs/ani-react/gesture'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import {
    type CSSProperties,
    type KeyboardEvent as ReactKeyboardEvent,
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react'
import { Glyph, type GlyphName, IosDevice } from './device'
import {
    LONG_PRESS,
    longPress,
    type MenuKey,
    menuItemAt,
    menuPlacement,
    menuStep,
} from './interaction_math'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

export interface IosMessage {
    readonly id: string
    readonly from: 'me' | 'them'
    readonly text: string
    /** Lines of text: rows have a fixed height so a lifted bubble leaves no hole. */
    readonly lines: 1 | 2
}

export interface IosMessageChoice {
    readonly kind: 'reaction' | 'action'
    readonly id: string
    readonly messageId: string
}

export interface IosMessagesMenuProps extends IosMotionProps {
    readonly messages?: readonly IosMessage[] | undefined
    readonly onChoose?: ((choice: IosMessageChoice) => void) | undefined
}

export const MESSAGES: readonly IosMessage[] = [
    { id: 'm1', from: 'them', text: 'Are we still on for Friday?', lines: 1 },
    { id: 'm2', from: 'me', text: 'Yes! Lilia at 7:30.', lines: 1 },
    {
        id: 'm3',
        from: 'them',
        text: 'Perfect. I will bring the photos from the trip so we can pick the best ones.',
        lines: 2,
    },
    { id: 'm4', from: 'me', text: 'Can you also bring the lens?', lines: 1 },
    { id: 'm5', from: 'them', text: 'Of course.', lines: 1 },
    {
        id: 'm6',
        from: 'me',
        text: 'Great. I booked the table by the window, they said it should be quiet.',
        lines: 2,
    },
    { id: 'm7', from: 'them', text: 'You are the best.', lines: 1 },
    { id: 'm8', from: 'me', text: 'See you there.', lines: 1 },
]

interface MenuItem {
    readonly kind: 'reaction' | 'action'
    readonly id: string
    readonly label: string
    readonly glyph: GlyphName
    readonly destructive?: boolean
}

/** The reaction bar, then the action menu: one list for hit tests and keys. */
const REACTIONS: readonly MenuItem[] = [
    { kind: 'reaction', id: 'love', label: 'Love', glyph: 'heart' },
    { kind: 'reaction', id: 'like', label: 'Like', glyph: 'star' },
    { kind: 'reaction', id: 'emphasize', label: 'Emphasize', glyph: 'flag' },
    { kind: 'reaction', id: 'question', label: 'Question', glyph: 'info' },
    { kind: 'reaction', id: 'pin', label: 'Pin', glyph: 'pin' },
]
const ACTIONS: readonly MenuItem[] = [
    { kind: 'action', id: 'reply', label: 'Reply', glyph: 'reply' },
    { kind: 'action', id: 'copy', label: 'Copy', glyph: 'copy' },
    { kind: 'action', id: 'forward', label: 'Forward', glyph: 'share' },
    {
        kind: 'action',
        id: 'delete',
        label: 'Delete',
        glyph: 'trash',
        destructive: true,
    },
]
const ITEMS: readonly MenuItem[] = [...REACTIONS, ...ACTIONS]

const BAR_H = 44
const BAR_W = 232
const MENU_H = 44 * ACTIONS.length
const MENU_W = 224
const LIFT_X = 12
const LIFT_Y = 6

/** The lifted bubble and the dim backdrop: layout's shared element and presence, no tween. */
const LIFT = { type: 'spring', duration: 0.38, bounce: 0.14 } as const
/** A shared node only needs to exist until the crossfade owns it. */
const HOLD = {
    present: { translateY: 0 },
    exit: ani({
        to: { translateY: 0 },
        duration: 0.01,
        timing: timing.linear(),
    }),
}
const FADE = {
    initial: { opacity: 0 },
    present: { opacity: 1 },
    enter: ani({
        to: { opacity: 1 },
        duration: 0.22,
        timing: timing.easeOut(),
    }),
    exit: ani({ to: { opacity: 0 }, duration: 0.2, timing: timing.easeOut() }),
}
const POP = {
    initial: { opacity: 0, scaleX: 0.86, scaleY: 0.86 },
    present: { opacity: 1, scaleX: 1, scaleY: 1 },
    enter: ani({
        to: { opacity: 1, scaleX: 1, scaleY: 1 },
        duration: 0.26,
        timing: timing.easeOut(),
    }),
    exit: ani({
        to: { opacity: 0, scaleX: 0.9, scaleY: 0.9 },
        duration: 0.16,
        timing: timing.easeOut(),
    }),
}

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-messages{position:absolute;inset:0;background:#fff;color:#000;font-size:16px;user-select:none;-webkit-user-select:none;overflow:hidden}
.ani-msg-header{position:absolute;z-index:3;top:0;left:0;right:0;height:92px;padding:52px 16px 0;text-align:center;font-weight:600;background:#fffffff2;border-bottom:1px solid #0000001a}
.ani-msg-list{position:absolute;inset:92px 0 34px;padding:14px 14px 0;touch-action:none;overflow:hidden}
.ani-msg-row{position:relative;display:flex}
.ani-msg-row[data-from="me"]{justify-content:flex-end}
.ani-msg-bubble{position:relative;display:block;max-width:76%;padding:8px 13px;border-radius:19px;line-height:20px;font-size:16px;cursor:pointer;outline:none;-webkit-touch-callout:none}
.ani-msg-bubble:focus-visible{outline:3px solid #2388ff;outline-offset:2px}
.ani-msg-bubble[data-from="them"]{background:#e9e9eb;color:#000}
.ani-msg-bubble[data-from="me"]{background:#0a84ff;color:#fff}
.ani-msg-sheet{position:absolute;inset:0;z-index:20;outline:none}
.ani-msg-sheet[data-exiting]{pointer-events:none}
.ani-msg-backdrop{position:absolute;inset:0}
.ani-msg-dim{position:absolute;inset:0;background:#0000004d;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.ani-msg-lifted{position:absolute;margin:0;box-shadow:0 12px 40px -8px #0006}
.ani-msg-bar{position:absolute;display:flex;align-items:center;justify-content:space-between;width:${BAR_W}px;height:${BAR_H}px;padding:0 6px;border-radius:${BAR_H / 2}px;background:#fafafae0;backdrop-filter:blur(30px);-webkit-backdrop-filter:blur(30px);box-shadow:0 8px 28px -6px #0004}
.ani-msg-menu{position:absolute;width:${MENU_W}px;border-radius:14px;overflow:hidden;background:#fafafae0;backdrop-filter:blur(30px);-webkit-backdrop-filter:blur(30px);box-shadow:0 8px 28px -6px #0004}
.ani-msg-item{display:flex;align-items:center;border:0;background:transparent;color:#000;cursor:pointer;outline:none;text-align:left}
.ani-msg-bar .ani-msg-item{justify-content:center;width:38px;height:38px;border-radius:19px}
.ani-msg-menu .ani-msg-item{justify-content:space-between;width:100%;height:44px;padding:0 16px;font-size:17px}
.ani-msg-menu .ani-msg-item+.ani-msg-item{border-top:1px solid #0000001a}
.ani-msg-item[data-highlighted],.ani-msg-item:focus-visible{background:#0000001f}
.ani-msg-item[data-destructive]{color:#ff3b30}
`

/** A bubble in the list: the shared element's resting end (it exits while its lifted copy enters). */
function Bubble({
    message,
    clock,
    onKeyDown,
}: {
    message: IosMessage
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>, id: string) => void
} & IosMotionProps) {
    const hold = usePresence(HOLD, clock ? { clock } : {})
    const ref = useLayout<HTMLDivElement>({
        layoutId: `bubble-${message.id}`,
        radius: true,
        ref: hold.ref,
    })
    return (
        <div
            ref={ref}
            style={hold.style}
            className="ani-msg-bubble"
            role="button"
            tabIndex={0}
            aria-haspopup="menu"
            aria-label={`${message.from === 'me' ? 'You' : 'Them'}: ${message.text}. Touch and hold, or open the context menu, for reactions and actions.`}
            data-message-bubble={message.id}
            data-from={message.from}
            onKeyDown={(event) => onKeyDown(event, message.id)}
        >
            {message.text}
        </div>
    )
}

interface Open {
    readonly id: string
    readonly via: 'pointer' | 'keyboard'
    /** Stage pixels: the lifted bubble's box and the attachments' tops. */
    readonly left: number
    readonly top: number
    readonly width: number
    readonly height: number
    readonly barTop: number
    readonly barLeft: number
    readonly menuTop: number
    readonly menuLeft: number
}

interface SheetProps extends IosMotionProps {
    readonly message: IosMessage
    readonly open: Open
    readonly highlighted: number
    readonly setItem: (index: number, element: HTMLElement | null) => void
    readonly onHighlight: (index: number) => void
    readonly onChoose: (item: MenuItem) => void
    readonly onDismiss: () => void
    readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
}

/**
 * The context menu: a dimmed, blurred backdrop, the bubble lifted to a focused
 * copy (same `layoutId` as the one in the list), a reaction bar and an action
 * menu. Presence opacity and scale live on layers that are not participants;
 * the lifted copy's presence writes no opacity (the pair's opacity is layout's).
 */
function Sheet({
    message,
    open,
    highlighted,
    setItem,
    onHighlight,
    onChoose,
    onDismiss,
    onKeyDown,
    clock,
}: SheetProps) {
    const options = clock ? { clock } : {}
    const hold = usePresence(HOLD, options)
    const backdrop = usePresence(FADE, options)
    const bar = usePresence(POP, options)
    const menu = usePresence(POP, options)
    const lifted = useLayout<HTMLDivElement>({
        layoutId: `bubble-${message.id}`,
        radius: true,
        ref: hold.ref,
    })
    const dialog = useRef<HTMLDivElement | null>(null)
    // The author moves focus, in the opening commit (layout never does, and a
    // focus left in the departing bubble would stop the lift from animating).
    useCommitEffect(() => {
        if (!hold.isPresent) return
        if (open.via === 'keyboard') {
            const first =
                dialog.current?.querySelector<HTMLElement>('[data-menu-item]')
            first?.focus({ preventScroll: true })
        } else {
            dialog.current?.focus({ preventScroll: true })
        }
    }, [hold.isPresent, open.via])
    const item = (entry: MenuItem, index: number) => (
        <button
            key={entry.id}
            ref={(element) => setItem(index, element)}
            type="button"
            className="ani-msg-item"
            role={entry.kind === 'action' ? 'menuitem' : undefined}
            tabIndex={-1}
            aria-label={entry.label}
            data-menu-item={`${entry.kind}:${entry.id}`}
            data-highlighted={highlighted === index ? '' : undefined}
            data-destructive={entry.destructive ? '' : undefined}
            onFocus={() => onHighlight(index)}
            onClick={() => onChoose(entry)}
        >
            {entry.kind === 'action' ? <span>{entry.label}</span> : null}
            <Glyph
                name={entry.glyph}
                size={entry.kind === 'action' ? 20 : 22}
            />
        </button>
    )
    return (
        <div
            ref={dialog}
            className="ani-msg-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Message options"
            tabIndex={-1}
            data-messages-sheet={message.id}
            data-exiting={hold.isPresent ? undefined : ''}
            onKeyDown={onKeyDown}
        >
            <div
                ref={backdrop.ref}
                style={backdrop.style}
                className="ani-msg-backdrop"
                onPointerDown={onDismiss}
            >
                <div className="ani-msg-dim" />
            </div>
            <div
                ref={lifted}
                style={
                    {
                        ...hold.style,
                        left: open.left,
                        top: open.top,
                        width: open.width,
                        height: open.height,
                    } as CSSProperties
                }
                className="ani-msg-bubble ani-msg-lifted"
                data-from={message.from}
                data-message-lifted={message.id}
            >
                {message.text}
            </div>
            <div
                ref={bar.ref}
                style={{
                    ...bar.style,
                    left: open.barLeft,
                    top: open.barTop,
                    transformOrigin:
                        message.from === 'me' ? '100% 100%' : '0% 100%',
                }}
                className="ani-msg-bar"
                role="toolbar"
                aria-label="Reactions"
            >
                {REACTIONS.map((entry, index) => item(entry, index))}
            </div>
            <div
                ref={menu.ref}
                style={{
                    ...menu.style,
                    left: open.menuLeft,
                    top: open.menuTop,
                    transformOrigin:
                        message.from === 'me' ? '100% 0%' : '0% 0%',
                }}
                className="ani-msg-menu"
                role="menu"
                aria-label="Actions"
            >
                {ACTIONS.map((entry, index) =>
                    item(entry, REACTIONS.length + index)
                )}
            </div>
        </div>
    )
}

/**
 * Messages context menu. Touch and hold a bubble: it lifts (a layout handoff
 * to a focused copy, not a tween) above a dimmed, blurred backdrop, with a
 * reaction bar and an action menu. Without lifting the finger, drag across the
 * items to highlight one and release on it to choose it; release elsewhere
 * after a drag, tap the backdrop or press Escape to dismiss. Releasing in
 * place keeps the menu open for a tap. Keyboard: the context-menu key or
 * Shift+F10 on a bubble opens it with focus moved to the first item; arrows,
 * Home and End move, Enter chooses, Escape returns focus to the bubble.
 *
 * Pointer ownership is the list's, through `usePointerDrag`: the gesture
 * outlives the bubble that began it, which the handoff replaces.
 */
export function IosMessagesMenu({
    clock,
    className = '',
    messages = MESSAGES,
    onChoose,
}: IosMessagesMenuProps) {
    if (
        messages.length === 0 ||
        new Set(messages.map((m) => m.id)).size !== messages.length
    ) {
        throw new TypeError(
            'Messages need distinct ids and at least one message.'
        )
    }
    const instance = useId()
    const [open, setOpenState] = useState<Open | null>(null)
    const [highlighted, setHighlightedState] = useState(-1)
    const [announcement, setAnnouncement] = useState('')
    const stage = useRef<HTMLDivElement | null>(null)
    const items = useRef<(HTMLElement | null)[]>([])
    const openRef = useRef<Open | null>(null)
    const highlightRef = useRef(-1)
    const press = useRef<{
        id: string
        element: HTMLElement
        distance: number
    } | null>(null)
    const target = useRef<HTMLElement | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const current = messages.find((m) => m.id === open?.id) ?? null

    const setOpen = (next: Open | null) => {
        openRef.current = next
        setOpenState(next)
    }
    const setHighlight = (index: number) => {
        if (highlightRef.current === index) return
        highlightRef.current = index
        setHighlightedState(index)
    }
    const clearTimer = () => {
        if (timer.current !== null) clearTimeout(timer.current)
        timer.current = null
    }
    useEffect(
        () => () => {
            // an unmount mid-press leaves no pending open
            clearTimer()
            press.current = null
        },
        []
    )

    const openMenu = (
        id: string,
        element: HTMLElement,
        via: 'pointer' | 'keyboard'
    ) => {
        const area = stage.current?.getBoundingClientRect()
        if (!area || openRef.current) return
        const box = element.getBoundingClientRect()
        // nothing measurable (a hidden stage or bubble): there is nowhere to lift it
        if (!(box.height > 0 && area.height > 0)) return
        const placed = menuPlacement(
            {
                x: box.left - area.left,
                y: box.top - area.top,
                w: box.width,
                h: box.height,
            },
            { w: area.width, h: area.height },
            BAR_H,
            MENU_H
        )
        const message = messages.find((m) => m.id === id)
        const x = box.left - area.left
        const inside = (left: number, width: number) =>
            Math.min(Math.max(left, 8), Math.max(8, area.width - width - 8))
        const side = (width: number) =>
            message?.from === 'me' ? x + box.width - width : x
        setHighlight(-1)
        setOpen({
            id,
            via,
            left: x - LIFT_X / 2,
            top: placed.top - LIFT_Y / 2,
            width: box.width + LIFT_X,
            height: box.height + LIFT_Y,
            barTop: placed.barTop,
            barLeft: inside(side(BAR_W), BAR_W),
            menuTop: placed.menuTop,
            menuLeft: inside(side(MENU_W), MENU_W),
        })
        setAnnouncement('Message options')
    }
    const dismiss = (why = 'Menu closed') => {
        if (!openRef.current) return
        setHighlight(-1)
        setOpen(null)
        setAnnouncement(why)
    }
    const choose = (item: MenuItem) => {
        const at = openRef.current
        if (!at) return
        onChoose?.({ kind: item.kind, id: item.id, messageId: at.id })
        dismiss(`${item.label} chosen`)
    }
    const highlightAt = (x: number, y: number) => {
        const rects = items.current.map((element) => {
            const r = element?.getBoundingClientRect()
            return r
                ? { x: r.left, y: r.top, w: r.width, h: r.height }
                : { x: 0, y: 0, w: 0, h: 0 }
        })
        setHighlight(menuItemAt(rects, x, y))
    }

    const gesture = usePointerDrag({
        onStart() {
            const element = target.current
            target.current = null
            // no bubble under the press, or a menu already open: not ours
            if (!element || openRef.current) return false
            const id = element.dataset.messageBubble
            if (!id) return false
            press.current = { id, element, distance: 0 }
            clearTimer()
            timer.current = setTimeout(() => {
                timer.current = null
                const live = press.current
                if (
                    live &&
                    longPress(LONG_PRESS.delayMs, live.distance) === 'ready'
                ) {
                    openMenu(live.id, live.element, 'pointer')
                }
            }, LONG_PRESS.delayMs)
            return undefined
        },
        onMove(frame) {
            const live = press.current
            if (!live) return
            live.distance = frame.distance
            if (openRef.current) {
                highlightAt(frame.x, frame.y)
            } else if (longPress(0, frame.distance) === 'cancelled') {
                // moved past the slop before the hold: not a long press
                clearTimer()
            }
        },
        onEnd(frame) {
            clearTimer()
            const live = press.current
            press.current = null
            if (!live || !openRef.current) return
            highlightAt(frame.x, frame.y)
            const index = highlightRef.current
            if (index >= 0) {
                choose(ITEMS[index] as MenuItem)
            } else if (longPress(0, frame.distance) === 'cancelled') {
                // dragged, and released outside every item
                dismiss()
            }
            // released in place: the menu stays for a tap
        },
        onCancel() {
            clearTimer()
            press.current = null
            if (openRef.current?.via === 'pointer') dismiss('Cancelled')
        },
    })

    const bubbleKeys = (event: ReactKeyboardEvent<HTMLElement>, id: string) => {
        const contextKey =
            event.key === 'ContextMenu' ||
            (event.key === 'F10' && event.shiftKey)
        if (!contextKey) return
        event.preventDefault()
        openMenu(id, event.currentTarget, 'keyboard')
    }
    const sheetKeys = (event: ReactKeyboardEvent<HTMLElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            dismiss()
            return
        }
        const keys: readonly MenuKey[] = [
            'ArrowDown',
            'ArrowUp',
            'ArrowRight',
            'ArrowLeft',
            'Home',
            'End',
        ]
        const key = keys.find((k) => k === event.key)
        if (key) {
            event.preventDefault()
            const next = menuStep(highlightRef.current, ITEMS.length, key)
            items.current[next]?.focus({ preventScroll: true })
            return
        }
        if (event.key === 'Tab') {
            // focus stays in the dialog: Tab walks the items
            event.preventDefault()
            const next = menuStep(
                highlightRef.current,
                ITEMS.length,
                event.shiftKey ? 'ArrowUp' : 'ArrowDown'
            )
            items.current[next]?.focus({ preventScroll: true })
        }
    }
    const setItem = useCallback(
        (index: number, element: HTMLElement | null) => {
            items.current[index] = element
        },
        []
    )

    return (
        <LayoutGroup
            id={`ios-messages-${instance}`}
            clock={clock}
            motion={LIFT}
        >
            <style>{CSS}</style>
            <IosDevice
                appearance="light"
                background="#fff"
                label="Messages"
                className={className}
            >
                <div
                    ref={stage}
                    className="ani-ios ani-ios-messages"
                    data-ios-messages=""
                >
                    <header className="ani-msg-header">Maya</header>
                    <div
                        className="ani-msg-list"
                        aria-label="Conversation"
                        onPointerDown={(event) => {
                            target.current = (
                                event.target as Element
                            ).closest<HTMLElement>('[data-message-bubble]')
                            gesture.onPointerDown(event)
                        }}
                        onPointerMove={gesture.onPointerMove}
                        onPointerUp={gesture.onPointerUp}
                        onPointerCancel={gesture.onPointerCancel}
                        onLostPointerCapture={gesture.onLostPointerCapture}
                        onContextMenu={(event) => event.preventDefault()}
                    >
                        {messages.map((message) => (
                            <div
                                key={message.id}
                                className="ani-msg-row"
                                data-from={message.from}
                                style={{
                                    height: message.lines * 20 + 16 + 6,
                                }}
                            >
                                <AnimatePresence
                                    initial={false}
                                    mode="popLayout"
                                >
                                    {open?.id !== message.id && (
                                        <Bubble
                                            key={message.id}
                                            message={message}
                                            clock={clock}
                                            onKeyDown={bubbleKeys}
                                        />
                                    )}
                                </AnimatePresence>
                            </div>
                        ))}
                    </div>
                    <AnimatePresence
                        initial={false}
                        onExitComplete={(key) => {
                            // focus returns to the bubble the menu came from
                            stage.current
                                ?.querySelector<HTMLElement>(
                                    `[data-message-bubble="${key}"]`
                                )
                                ?.focus({ preventScroll: true })
                        }}
                    >
                        {open && current && (
                            <Sheet
                                key={open.id}
                                message={current}
                                open={open}
                                highlighted={highlighted}
                                clock={clock}
                                setItem={setItem}
                                onHighlight={setHighlight}
                                onChoose={choose}
                                onDismiss={() => dismiss()}
                                onKeyDown={sheetKeys}
                            />
                        )}
                    </AnimatePresence>
                    <div
                        className="ani-ios-sr"
                        role="status"
                        aria-live="polite"
                    >
                        {announcement}
                    </div>
                </div>
            </IosDevice>
        </LayoutGroup>
    )
}
