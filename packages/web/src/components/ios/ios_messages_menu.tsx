'use client'

import {
    ani,
    defaultClock,
    type Follower,
    physics,
    timing,
} from '@freestylejs/ani-core'
import { useFollow } from '@freestylejs/ani-react'
import {
    type CancelReason,
    type GestureEvent,
    useLongPress,
    useTap,
} from '@freestylejs/ani-react/gesture'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import {
    type CSSProperties,
    type KeyboardEvent as ReactKeyboardEvent,
    type MouseEvent as ReactMouseEvent,
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
} from 'react'
import { Glyph, type GlyphName, IosDevice } from './device'
import { type MenuKey, menuPlacement, menuStep } from './interaction_math'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

export interface IosMessage {
    readonly id: string
    readonly from: 'me' | 'them'
    readonly text: string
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
    { id: 'm1', from: 'them', text: 'Are we still on for Friday?' },
    { id: 'm2', from: 'me', text: 'Yes! Lilia at 7:30.' },
    {
        id: 'm3',
        from: 'them',
        text: 'Perfect. I will bring the photos from the trip so we can pick the best ones.',
    },
    { id: 'm4', from: 'them', text: 'Can you also bring the lens?' },
    { id: 'm5', from: 'me', text: 'Of course.' },
    {
        id: 'm6',
        from: 'me',
        text: 'Great. I booked the table by the window, they said it should be quiet.',
    },
    { id: 'm7', from: 'them', text: 'You are the best.' },
    { id: 'm8', from: 'me', text: 'See you there.' },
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
/**
 * The press response (G-3.2 `onPress`): the pressed bubble shrinks toward this
 * scale on a critically damped spring of about 0.35 s, so the shrink is
 * visible well before the 0.5 s hold (LongPress's default, D-G30) completes.
 */
const PRESS_SCALE = 0.95
const PRESS_SPRING = { duration: 0.35, bounce: 0 }
type PressFollower = Follower<{ scale: number }>
/**
 * Cancel reasons after which an open menu stays: the browser took the touch
 * (a native recognizer) or the capture was lost, but the menu is not the
 * touch. Every other reason dismisses it.
 */
const KEEPS_MENU: ReadonlySet<CancelReason> = new Set([
    'browser',
    'lost-capture',
])
/** What the conversation says to try. */
const CAPTION =
    'Touch and hold a message, then slide to a reaction or action and lift.'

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
/**
 * The bar and the menu grow out of the bubble on a spring (a small overshoot)
 * and shrink back on a critically damped one, in real time (core C-7.1). A
 * segment's duration is only the cap: the spring's settle for a unit move.
 */
const POP_IN = physics.spring({ duration: 0.32, bounce: 0.18 })
const POP_OUT = physics.spring({ duration: 0.2, bounce: 0 })
const POP_SETTLE = { position: 1e-3, speed: 1e-3 }
const POP = {
    initial: { opacity: 0, scaleX: 0.86, scaleY: 0.86 },
    present: { opacity: 1, scaleX: 1, scaleY: 1 },
    enter: ani({
        to: { opacity: 1, scaleX: 1, scaleY: 1 },
        duration: POP_IN.settleTime(1, 0, POP_SETTLE),
        timing: timing.spring(POP_IN),
    }),
    exit: ani({
        to: { opacity: 0, scaleX: 0.9, scaleY: 0.9 },
        duration: POP_OUT.settleTime(1, 0, POP_SETTLE),
        timing: timing.spring(POP_OUT),
    }),
}

const HEADER_H = 118
const COMPOSE_H = 34 + 54
/** iMessage's tail: the corner it sits on, hooking out past the bubble's edge. */
const TAIL =
    'M0 0H14V8C14 14 16 18 20 20C15 20.5 10 19.5 7 17C5 18.5 2.5 19.6 0 20Z'
function Tail() {
    return (
        <svg
            className="ani-msg-tail"
            viewBox="0 0 20 20"
            aria-hidden="true"
            focusable="false"
        >
            <path d={TAIL} fill="currentColor" />
        </svg>
    )
}

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-messages{position:absolute;inset:0;background:#fff;color:#000;font-size:16px;overflow:hidden}
.ani-msg-header{position:absolute;z-index:3;top:0;left:0;right:0;height:${HEADER_H}px;padding:50px 12px 0;display:grid;grid-template-columns:1fr auto 1fr;align-items:start;background:#f9f9f9eb;backdrop-filter:blur(20px) saturate(1.8);-webkit-backdrop-filter:blur(20px) saturate(1.8);border-bottom:.5px solid #0000002e}
.ani-msg-back{display:flex;align-items:center;gap:2px;padding-top:12px;color:#0a84ff;font-size:17px}
.ani-msg-contact{display:flex;flex-direction:column;align-items:center;gap:3px}
.ani-msg-avatar{display:grid;place-items:center;width:46px;height:46px;border-radius:50%;background:linear-gradient(#a3a9b5,#858b97);color:#fff;font-size:19px;font-weight:600;letter-spacing:.3px}
.ani-msg-name{display:flex;align-items:center;gap:1px;font-size:11px;line-height:13px;color:#000}
.ani-msg-name svg{color:#8e8e93}
.ani-msg-list{position:absolute;inset:${HEADER_H}px 0 ${COMPOSE_H}px;padding:10px 16px 8px;display:flex;flex-direction:column;justify-content:flex-end;touch-action:none;overflow:hidden}
.ani-msg-caption{flex:none;margin:0 0 12px;padding:0 24px;text-align:center;font-size:12px;line-height:16px;color:#8e8e93}
.ani-msg-time{flex:none;margin:0 0 4px;text-align:center;font-size:11px;line-height:14px;color:#8e8e93}
.ani-msg-time b{font-weight:600}
.ani-msg-row{position:relative;display:flex;flex:none;margin-top:10px}
.ani-msg-row[data-continues]{margin-top:2px}
.ani-msg-row[data-from="me"]{justify-content:flex-end}
.ani-msg-press{max-width:76%}
.ani-msg-press[data-pressing]>.ani-msg-bubble{filter:brightness(.93)}
.ani-msg-bubble{position:relative;display:block;max-width:76%;padding:7px 13px 8px;border-radius:18px;line-height:21px;font-size:17px;letter-spacing:-.2px;cursor:pointer;outline:none}
.ani-msg-tail{position:absolute;bottom:0;width:20px;height:20px;pointer-events:none}
.ani-msg-bubble[data-from="me"] .ani-msg-tail{right:-6px;color:#0a84ff}
.ani-msg-bubble[data-from="them"] .ani-msg-tail{left:-6px;color:#e9e9eb;transform:scaleX(-1)}
.ani-msg-press>.ani-msg-bubble{max-width:none}
.ani-ios-messages[data-input="keyboard"] .ani-msg-bubble:focus-visible{outline:3px solid #2388ff;outline-offset:2px}
.ani-msg-bubble[data-from="them"]{background:#e9e9eb;color:#000}
.ani-msg-bubble[data-from="me"]{background:#0a84ff;color:#fff}
.ani-msg-sheet{position:absolute;inset:0;z-index:20;outline:none;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.ani-msg-sheet[data-exiting]{pointer-events:none}
.ani-msg-backdrop{position:absolute;inset:0;touch-action:none;background:#00000033;backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4)}
.ani-msg-compose{position:absolute;left:0;right:0;bottom:34px;height:${COMPOSE_H - 34}px;display:flex;align-items:center;gap:10px;padding:0 12px}
.ani-msg-plus{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:50%;background:#e9e9eb;color:#6c6c70}
.ani-msg-field{display:flex;align-items:center;justify-content:space-between;flex:1;height:36px;padding:0 6px 0 14px;border:.5px solid #c7c7cc;border-radius:18px;color:#8e8e93;font-size:17px}
.ani-msg-field svg{color:#8e8e93}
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
    tail,
    clock,
    onKeyDown,
    register,
}: {
    message: IosMessage
    /** The last bubble of its sender's run carries the tail. */
    tail: boolean
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>, id: string) => void
    register: (id: string, follower: PressFollower) => () => void
} & IosMotionProps) {
    const hold = usePresence(HOLD, { clock })
    const ref = useLayout<HTMLDivElement>({
        layoutId: `bubble-${message.id}`,
        radius: true,
        ref: hold.ref,
    })
    // The press scale lives on a wrapper that is not a layout participant:
    // layout owns the bubble's own transform, which is never written here.
    const press = useFollow(
        { scale: 1 },
        {
            clock,
            spring: PRESS_SPRING,
            tolerance: { position: 0.001, speed: 0.001 },
            // `none` at rest: no transform, no containing block, nothing for
            // layout's ancestor check to see
            resolver: {
                scale: (value) => ({
                    key: 'transform',
                    value: value === 1 ? 'none' : `scale(${value})`,
                }),
            },
        }
    )
    useEffect(
        () => register(message.id, press.follower),
        [register, message.id, press.follower]
    )
    return (
        <div
            ref={press.ref}
            style={press.style}
            className="ani-msg-press"
            data-message-press={message.id}
        >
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
                {tail && <Tail />}
            </div>
        </div>
    )
}

interface Open {
    readonly id: string
    readonly via: 'pointer' | 'keyboard'
    /** The row's height when it lifted: the row keeps it while the bubble is away. */
    readonly slot: number
    readonly tail: boolean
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
    // the bed's clock, explicitly: a bed nested in another group keeps it (§9.6)
    const options = { clock }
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
    // A tap on the backdrop dismisses on the lift: a press that only goes down,
    // or a drag that starts there, dismisses nothing.
    const outside = useTap({ onRecognize: onDismiss })
    const backdropRef = backdrop.ref
    const setBackdrop = useCallback(
        (element: HTMLDivElement | null) => {
            backdropRef(element)
            outside.attach(element)
        },
        [backdropRef, outside]
    )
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
            {/* The material fades itself: no opacity on an ancestor of its backdrop-filter. */}
            <div
                ref={setBackdrop}
                style={backdrop.style}
                className="ani-msg-backdrop"
            />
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
                {open.tail && <Tail />}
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
 * Messages context menu. Touch and hold a bubble (the library's 500 ms): it
 * shrinks a little as it is pressed, then lifts (a layout handoff to a focused
 * copy, not a tween) above a dimmed, blurred backdrop, with a reaction bar and
 * an action menu. Without lifting the finger, slide across the items to
 * highlight one and lift on it to choose it. Lifting anywhere else, in place or
 * outside every item, KEEPS the menu open (as iOS does): tap an item, tap the
 * backdrop (it dismisses on the lift) or press Escape. Keyboard: the
 * context-menu key, Shift+F10, Enter or Space on a bubble opens it with focus
 * moved to the first item; arrows, Home and End move, Enter chooses, Escape
 * returns focus to the bubble. A mouse right-click opens it too.
 *
 * Pointer ownership is the list's, through a tracking LongPress: the gesture
 * outlives the bubble that began it, which the handoff replaces.
 *
 * Press response: a critically damped spring (about 0.35 s) toward scale 0.95
 * on a wrapper that is not a layout participant; a lift before the hold, a
 * slop, a cancel or an unmount spring it back. Under reduced motion nothing
 * scales: `data-pressing` and a slight tint are the whole response.
 *
 * Second finger: the first finger owns the press. LongPress follows its first
 * pointer and ignores a second one (it neither fails nor restarts the hold, and
 * it moves nothing), so a second finger during the hold changes nothing: the
 * menu still opens at 500 ms for the first finger's bubble, and the second
 * finger's bubble is never pressed. While the first finger is still down on the
 * open menu, a second finger's tap on the backdrop does not dismiss it.
 *
 * Cancel table (LongPress reasons): `browser` (a native recognizer took the
 * touch) and `lost-capture` keep the menu open and clear the press and the
 * highlight; `blur`, `input`, `handler`, `owner`, `arbitration` and `unmount`
 * dismiss it.
 *
 * Native policy: the default `'suppress'`. During a touch or pen hold the
 * library writes `user-select`/`-webkit-touch-callout` on the list and cancels
 * `contextmenu` and `selectstart`; the bed styles none of that on the list.
 * The sheet (outside the list's lease) carries its own `user-select:none`.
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
        /** The non-participant wrapper that carries the press scale. */
        wrapper: HTMLElement | null
    } | null>(null)
    const followers = useRef(new Map<string, PressFollower>())
    const register = useCallback((id: string, follower: PressFollower) => {
        followers.current.set(id, follower)
        return () => {
            if (followers.current.get(id) === follower)
                followers.current.delete(id)
        }
    }, [])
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
        const row = element.closest<HTMLElement>('[data-message-row]')
        const x = box.left - area.left
        const inside = (left: number, width: number) =>
            Math.min(Math.max(left, 8), Math.max(8, area.width - width - 8))
        const side = (width: number) =>
            message?.from === 'me' ? x + box.width - width : x
        setHighlight(-1)
        setOpen({
            id,
            via,
            slot: row?.offsetHeight ?? box.height,
            tail: element.querySelector('.ani-msg-tail') !== null,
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
    /**
     * A tap on the backdrop dismisses, unless the finger that opened the menu
     * is still down: that finger owns the press (LongPress follows its first
     * pointer and ignores the others, G-4.3), so a second finger's tap must
     * not end its slide.
     */
    const dismissFromBackdrop = () => {
        if (press.current) return
        dismiss()
    }
    const choose = (item: MenuItem) => {
        const at = openRef.current
        if (!at) return
        onChoose?.({ kind: item.kind, id: item.id, messageId: at.id })
        dismiss(`${item.label} chosen`)
    }
    /**
     * The README recipe's hit test: the item under the finger is whatever
     * `elementFromPoint` finds there (the capture on the list does not change
     * it). Only after the menu opened, never during the hold. jsdom has no
     * `elementFromPoint`, so its tests stub it.
     */
    const highlightAt = (x: number, y: number) => {
        const hit = stage.current?.ownerDocument
            .elementFromPoint(x, y)
            ?.closest<HTMLElement>('[data-menu-item]')
        setHighlight(hit ? items.current.indexOf(hit) : -1)
    }
    /** The press: a tint, and (unless the user asked for less motion) a shrink. */
    const showPress = () => {
        const live = press.current
        if (!live) return
        live.wrapper?.setAttribute('data-pressing', '')
        // reduced motion: no scale change at all, the tint is the response
        if ((clock ?? defaultClock).reducedMotion) return
        const follower = followers.current.get(live.id)
        if (follower && !follower.disposed)
            void follower.set({ scale: PRESS_SCALE })
    }
    /** Back to rest: sprung, or at once (the menu measures the bubble next). */
    const releasePress = (immediately = false) => {
        const live = press.current
        if (!live) return
        live.wrapper?.removeAttribute('data-pressing')
        const follower = followers.current.get(live.id)
        if (!follower || follower.disposed) return
        if (follower.value.scale === 1 && follower.target.scale === 1) return
        if (immediately) follower.jump({ scale: 1 })
        else void follower.set({ scale: 1 })
    }

    /** After the hold, the finger slides across the menu (drag-to-select). */
    const track = ({ point }: GestureEvent) => {
        if (!press.current || !openRef.current) return
        highlightAt(point.x, point.y)
    }
    const longPress = useLongPress({
        // the hold is LongPress's default (0.5 s): the bed has no policy of its own
        track: true,
        // a press off every bubble, or with a menu already open, is not ours
        shouldReceive: (target) =>
            !openRef.current &&
            target.closest('[data-message-bubble]') !== null,
        onPress({ target }) {
            const element = target.closest<HTMLElement>('[data-message-bubble]')
            const id = element?.dataset.messageBubble
            press.current =
                element && id
                    ? {
                          id,
                          element,
                          wrapper: element.closest<HTMLElement>(
                              '[data-message-press]'
                          ),
                      }
                    : null
            showPress()
        },
        onBegin() {
            const live = press.current
            // the lifted copy starts from the bubble's rest size
            releasePress(true)
            if (live) openMenu(live.id, live.element, 'pointer')
        },
        onChange: track,
        onEnd(event) {
            track(event)
            releasePress()
            press.current = null
            if (!openRef.current) return
            const index = highlightRef.current
            // lifted on an item: chosen. Lifted anywhere else (in place, or
            // outside every item): the menu stays, as iOS keeps its menu.
            if (index >= 0) choose(ITEMS[index] as MenuItem)
        },
        onCancel(_event, reason) {
            releasePress()
            press.current = null
            setHighlight(-1)
            // the browser took the touch, or the capture was lost: the menu is
            // not the touch, it stays. Blur, input, handler, owner, unmount (and
            // any reason added later) dismiss it.
            if (!KEEPS_MENU.has(reason)) dismiss('Cancelled')
        },
        onFail() {
            // lifted or moved before the hold: not a long press
            releasePress()
            press.current = null
        },
    })
    /**
     * The mouse's right-click opens the menu. A touch or pen hold's
     * `contextmenu` was already cancelled by the LongPress (its native
     * policy), so it is not a second request.
     */
    const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
        const wasCancelled = event.defaultPrevented
        event.preventDefault()
        if (wasCancelled) return
        const element = (event.target as Element).closest<HTMLElement>(
            '[data-message-bubble]'
        )
        const id = element?.dataset.messageBubble
        if (element && id) openMenu(id, element, 'pointer')
    }
    const bubbleKeys = (event: ReactKeyboardEvent<HTMLElement>, id: string) => {
        const key =
            event.key === 'ContextMenu' ||
            (event.key === 'F10' && event.shiftKey) ||
            // the bubble is a button: Enter and Space activate it
            ((event.key === 'Enter' || event.key === ' ') &&
                event.target === event.currentTarget)
        if (!key) return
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
                    // The last input decides whether focus is drawn: a ring
                    // after keys, none after a touch or a click (iOS draws
                    // none). Written on the element, not rendered.
                    onPointerDownCapture={(event) => {
                        event.currentTarget.dataset.input = 'pointer'
                    }}
                    onKeyDownCapture={(event) => {
                        event.currentTarget.dataset.input = 'keyboard'
                    }}
                >
                    <header className="ani-msg-header">
                        <span className="ani-msg-back" aria-hidden="true">
                            <Glyph name="chevron-left" size={22} />
                        </span>
                        <span className="ani-msg-contact">
                            <span className="ani-msg-avatar" aria-hidden="true">
                                M
                            </span>
                            <span className="ani-msg-name">
                                Maya
                                <Glyph name="chevron-right" size={10} />
                            </span>
                        </span>
                    </header>
                    <div
                        ref={longPress.attach}
                        className="ani-msg-list"
                        aria-label="Conversation"
                        onContextMenu={onContextMenu}
                    >
                        <p className="ani-msg-time" aria-hidden="true">
                            <b>iMessage</b> Today 9:41 AM
                        </p>
                        <p className="ani-msg-caption" data-messages-caption="">
                            {CAPTION}
                        </p>
                        {messages.map((message, index) => (
                            <div
                                key={message.id}
                                className="ani-msg-row"
                                data-message-row={message.id}
                                data-from={message.from}
                                data-continues={
                                    messages[index - 1]?.from === message.from
                                        ? ''
                                        : undefined
                                }
                                // a lifted bubble leaves its place empty, not closed up
                                style={
                                    open?.id === message.id
                                        ? { height: open.slot }
                                        : undefined
                                }
                            >
                                <AnimatePresence
                                    initial={false}
                                    mode="popLayout"
                                >
                                    {open?.id !== message.id && (
                                        <Bubble
                                            key={message.id}
                                            message={message}
                                            tail={
                                                messages[index + 1]?.from !==
                                                message.from
                                            }
                                            clock={clock}
                                            onKeyDown={bubbleKeys}
                                            register={register}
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
                                onDismiss={dismissFromBackdrop}
                                onKeyDown={sheetKeys}
                            />
                        )}
                    </AnimatePresence>
                    <div className="ani-msg-compose" aria-hidden="true">
                        <span className="ani-msg-plus">
                            <Glyph name="plus" size={18} />
                        </span>
                        <span className="ani-msg-field">
                            iMessage
                            <Glyph name="mic" size={18} />
                        </span>
                    </div>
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
