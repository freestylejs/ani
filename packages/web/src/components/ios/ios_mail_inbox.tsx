'use client'

import { ani, timing } from '@freestylejs/ani-core'
import type { LayoutMotion } from '@freestylejs/ani-layout'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import { useId, useRef, useState } from 'react'
import { Glyph, IosDevice } from './device'
import {
    IosMailRowContent,
    type IosSwipeAction,
    IosSwipeActions,
} from './ios_swipe_actions'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'
import { SwipeGroup, SwipeGroupContext } from './swipe/swipe_group'

export interface IosMailMessage {
    readonly id: string
    readonly sender: string
    readonly subject: string
    readonly preview: string
    readonly time: string
    readonly unread?: boolean | undefined
    readonly flagged?: boolean | undefined
}
export interface IosMailInboxProps extends IosMotionProps {
    /** Initial messages. The inbox owns them afterwards (read, flag, delete, undo). */
    readonly messages?: readonly IosMailMessage[] | undefined
}

export const MAIL_MESSAGES: readonly IosMailMessage[] = [
    {
        id: 'maya',
        sender: 'Maya Chen',
        subject: 'Dinner on Friday?',
        preview:
            'I booked a table at Lilia for 7:30. Let me know if that still works for you and I will ask them to move it.',
        time: '9:41 AM',
        unread: true,
    },
    {
        id: 'daniel',
        sender: 'Daniel Okafor',
        subject: 'Re: Q4 roadmap',
        preview:
            'Thanks for the update. I left a few comments in the doc, mostly around sequencing the migration before the holidays.',
        time: '9:12 AM',
        unread: true,
    },
    {
        id: 'northwind',
        sender: 'Northwind Airlines',
        subject: 'Your boarding pass for SFO to JFK',
        preview:
            'Check-in is now open. Your flight departs Friday at 6:25 PM from Gate B14. Boarding begins 45 minutes before departure.',
        time: '8:03 AM',
        unread: true,
    },
    {
        id: 'priya',
        sender: 'Priya Raman',
        subject: 'Photos from the weekend',
        preview:
            'Finally sorted through everything. The ones from the lake came out great, so I am sending a shared album now.',
        time: 'Yesterday',
        flagged: true,
    },
    {
        id: 'linden',
        sender: 'Linden Bank',
        subject: 'Your October statement is ready',
        preview:
            'Your statement is now available. Sign in to review your balance, recent payments and upcoming scheduled transfers.',
        time: 'Yesterday',
    },
    {
        id: 'tom',
        sender: 'Tom Alvarez',
        subject: 'Standup notes, Tuesday',
        preview:
            'Quick recap: the onboarding flow ships Thursday, QA found two small layout issues, and Jess is out Monday.',
        time: 'Tuesday',
    },
    {
        id: 'lumen',
        sender: 'Cafe Lumen',
        subject: 'Your loyalty card has a free drink',
        preview:
            'You have earned a free drink of your choice. Show this message at the counter before the end of the month.',
        time: 'Monday',
    },
    {
        id: 'sofia',
        sender: 'Sofia Marino',
        subject: 'Invitation: Team offsite in Lisbon',
        preview:
            'We are looking at the second week of March. Could you fill in the availability poll by Friday so we can lock flights?',
        time: 'Sunday',
    },
]

/** Neighbours close the gap with a calm, nearly critically damped list spring. */
const LIST_MOTION: LayoutMotion = {
    type: 'spring',
    duration: 0.42,
    bounce: 0.05,
}

/**
 * A row's presence is opacity only: a restored message appears in its place
 * (the list's layout spring opens the gap for it, as Mail does), and a
 * deleted one fades as its content leaves the row. Geometry is the layout
 * spring's and the swipe engine's alone.
 */
const ROW_PRESENCE = {
    initial: { opacity: 0 },
    present: { opacity: 1 },
    enter: ani({ to: { opacity: 1 }, duration: 0.3, timing: timing.easeOut() }),
    exit: ani({ to: { opacity: 0 }, duration: 0.26, timing: timing.easeOut() }),
}
const FADE_PRESENCE = {
    initial: { opacity: 0 },
    present: { opacity: 1 },
    enter: ani({
        to: { opacity: 1 },
        duration: 0.24,
        timing: timing.easeOut(),
    }),
    exit: ani({ to: { opacity: 0 }, duration: 0.16, timing: timing.easeOut() }),
}

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-mail{position:absolute;inset:0;background:#fff;color:#000;font-size:17px;overflow:hidden}
.ani-ios-mail-top{position:absolute;z-index:20;top:0;left:0;right:0;height:50px;background:#ffffffd9;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);pointer-events:none}
.ani-ios-mail-scroll{position:absolute;inset:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;padding:50px 0 96px}
.ani-ios-mail-scroll::-webkit-scrollbar{display:none}
.ani-ios-mail-nav{display:flex;align-items:center;justify-content:space-between;height:44px;padding:0 8px 0 6px;color:#007aff;font-size:17px;letter-spacing:-.4px}
.ani-ios-mail-nav span{display:inline-flex;align-items:center;gap:2px}
.ani-ios-mail-title{margin:0;padding:2px 16px 6px;font-size:34px;line-height:41px;font-weight:700;letter-spacing:.35px}
.ani-ios-mail-search{display:flex;align-items:center;gap:6px;height:36px;margin:4px 16px 10px;padding:0 8px;border-radius:10px;background:#7676801f;color:#8e8e93}
.ani-ios-mail-search:focus-within{box-shadow:0 0 0 2px #007aff66}
.ani-ios-mail-search input{flex:1;min-width:0;height:100%;border:0;outline:0;background:none;color:#000;font:inherit;font-size:17px;letter-spacing:-.4px}
.ani-ios-mail-search input::placeholder{color:#8e8e93}
.ani-ios-mail-list{position:relative;margin:0;padding:0;list-style:none;border-top:.5px solid #c6c6c8}
.ani-ios-mail-row{display:block;margin:0;padding:0}
.ani-ios-mail .ani-ios-swipe{--swipe-bg:#fff;--swipe-ink:#000;--swipe-dim:#8e8e93;--swipe-sep:#c6c6c8;--swipe-accent:#007aff;--swipe-w:100%;--swipe-h:96px}
.ani-ios-mail-row[data-exiting]{pointer-events:none}
.ani-ios-mail-empty{padding:48px 24px;text-align:center;color:#8e8e93;font-size:17px}
.ani-ios-mail-toolbar{position:absolute;z-index:20;left:0;right:0;bottom:0;height:84px;padding:10px 16px 0;display:grid;grid-template-columns:1fr auto 1fr;align-items:start;background:#f9f9f9e6;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);border-top:.5px solid #c6c6c8}
.ani-ios-mail-toolbar button{justify-self:start;height:30px;padding:0;border:0;background:none;color:#007aff;font-size:17px;letter-spacing:-.4px;cursor:pointer}
.ani-ios-mail-filter{justify-self:start;display:grid;place-items:center;height:30px;color:#007aff}
.ani-ios-mail-status{text-align:center;font-size:11px;line-height:14px;color:#000}
.ani-ios-mail-status span{display:block;color:#8e8e93}
.ani-ios-mail-compose{justify-self:end;color:#007aff;display:grid;place-items:center;height:30px}
`

type SwipeActions = readonly IosSwipeAction[]

interface DeletedMessage {
    readonly message: IosMailMessage
    readonly index: number
}
interface InboxState {
    readonly rows: readonly IosMailMessage[]
    readonly deleted: readonly DeletedMessage[]
}

function MailRow({
    message,
    clock,
    onRead,
    onFlag,
    onTrash,
}: {
    message: IosMailMessage
    onRead: () => void
    onFlag: () => void
    onTrash: () => void
} & IosMotionProps) {
    const presence = usePresence(ROW_PRESENCE, clock ? { clock } : {})
    // Rows only reorder vertically and keep their size: position-only layout.
    const ref = useLayout<HTMLLIElement>({
        layout: 'position',
        ref: presence.ref,
    })
    const unread = message.unread === true
    const flagged = message.flagged === true
    const left: SwipeActions = [
        {
            id: 'read',
            label: unread ? 'Read' : 'Unread',
            icon: 'envelope',
            color: '#007aff',
            primary: true,
        },
    ]
    const right: SwipeActions = [
        { id: 'more', label: 'More', icon: 'ellipsis', color: '#8e8e93' },
        {
            id: 'flag',
            label: flagged ? 'Unflag' : 'Flag',
            icon: 'flag',
            color: '#ff9500',
        },
        {
            id: 'trash',
            label: 'Trash',
            icon: 'trash',
            color: '#ff3b30',
            primary: true,
            destructive: true,
        },
    ]
    const leaving = !presence.isPresent
    return (
        <li
            ref={ref}
            style={presence.style}
            className="ani-ios-mail-row"
            data-mail-row={message.id}
            data-exiting={leaving ? '' : undefined}
            inert={leaving}
        >
            <IosSwipeActions
                {...(clock && { clock })}
                disabled={leaving}
                label={`${message.sender}, ${message.subject}, ${message.time}${unread ? ', unread' : ''}${flagged ? ', flagged' : ''}`}
                leftActions={left}
                rightActions={right}
                onAction={(id) => {
                    if (id === 'read') onRead()
                    else if (id === 'flag') onFlag()
                    else if (id === 'trash') onTrash()
                }}
            >
                <IosMailRowContent
                    sender={message.sender}
                    time={message.time}
                    subject={message.subject}
                    preview={message.preview}
                    unread={unread}
                    flagged={flagged}
                />
            </IosSwipeActions>
        </li>
    )
}

function EmptyState({ query, clock }: { query: string } & IosMotionProps) {
    const presence = usePresence(FADE_PRESENCE, clock ? { clock } : {})
    return (
        <li
            ref={presence.ref}
            style={presence.style}
            className="ani-ios-mail-empty"
            data-mail-empty=""
        >
            {query ? `No Results for “${query}”` : 'No Mail'}
        </li>
    )
}

const rowFocus = (id: string) => `[data-mail-row="${id}"] [data-swipe-surface]`
const SEARCH = 'input[type="search"]'

/**
 * iOS Mail inbox. The component owns the messages and the layout group: a
 * deleted row leaves through presence (`popLayout`, so it stops taking space at
 * once) while the rows below close the gap with a position-only layout
 * animation. Rows are `IosSwipeActions`, so every gesture is the shared one.
 * Each deletion is an independent exit; deleting again, or undoing, while an
 * earlier one is in flight retargets the layout motion without a jump.
 */
export function IosMailInbox({
    clock,
    className = '',
    messages = MAIL_MESSAGES,
}: IosMailInboxProps) {
    if (new Set(messages.map((message) => message.id)).size !== messages.length)
        throw new TypeError('Mail message ids must be unique.')
    const instance = useId()
    const [state, setState] = useState<InboxState>({
        rows: messages,
        deleted: [],
    })
    const [query, setQuery] = useState('')
    const [announcement, setAnnouncement] = useState('')
    const root = useRef<HTMLDivElement | null>(null)
    const [group] = useState(() => new SwipeGroup())
    /** Where a focus whose element goes moves: the first of these that can take it. */
    const focusAfter = useRef<readonly string[] | null>(null)
    const needle = query.trim().toLowerCase()
    const visible = needle
        ? state.rows.filter((message) =>
              `${message.sender} ${message.subject} ${message.preview}`
                  .toLowerCase()
                  .includes(needle)
          )
        : state.rows
    const unreadCount = state.rows.filter((message) => message.unread).length

    useCommitEffect(() => {
        const wanted = focusAfter.current
        if (wanted === null) return
        focusAfter.current = null
        for (const selector of wanted) {
            const target = root.current?.querySelector<HTMLElement>(selector)
            if (
                !target ||
                target.closest('[inert], [hidden], [aria-hidden="true"]')
            )
                continue
            target.focus({ preventScroll: true })
            return
        }
    })

    const patch = (id: string, change: Partial<IosMailMessage>) =>
        setState((previous) => ({
            ...previous,
            rows: previous.rows.map((message) =>
                message.id === id ? { ...message, ...change } : message
            ),
        }))
    const trash = (id: string) => {
        const row = root.current?.querySelector(`[data-mail-row="${id}"]`)
        const index = visible.findIndex((message) => message.id === id)
        const next = visible[index + 1] ?? visible[index - 1]
        // the next message, else the previous one, else Undo, else Search
        if (
            row &&
            document.activeElement &&
            row.contains(document.activeElement)
        )
            focusAfter.current = [
                ...(next ? [rowFocus(next.id)] : []),
                '[data-mail-undo]',
                SEARCH,
            ]
        setAnnouncement('Message deleted. Undo is available.')
        setState((previous) => {
            const at = previous.rows.findIndex((message) => message.id === id)
            const message = previous.rows[at]
            if (!message) return previous
            return {
                rows: previous.rows.filter((entry) => entry.id !== id),
                deleted: [...previous.deleted, { message, index: at }],
            }
        })
    }
    const undo = () => {
        const last = state.deleted[state.deleted.length - 1]
        if (!last) return
        // Undo leaves the toolbar when nothing is left to undo: its focus
        // goes to the restored message
        const undoButton = root.current?.querySelector('[data-mail-undo]')
        // (or Search, when the search filters it out)
        if (
            state.deleted.length === 1 &&
            undoButton &&
            document.activeElement === undoButton
        )
            focusAfter.current = [rowFocus(last.message.id), SEARCH]
        setAnnouncement('Message restored.')
        setState((previous) => {
            const entry = previous.deleted[previous.deleted.length - 1]
            if (!entry) return previous
            const rows = [...previous.rows]
            rows.splice(Math.min(entry.index, rows.length), 0, entry.message)
            return { rows, deleted: previous.deleted.slice(0, -1) }
        })
    }
    const canUndo = state.deleted.length > 0

    return (
        <LayoutGroup
            id={`ios-mail-${instance}`}
            {...(clock && { clock })}
            motion={LIST_MOTION}
        >
            <style>{CSS}</style>
            <IosDevice
                appearance="light"
                background="#fff"
                label="Mail"
                className={className}
            >
                <div
                    ref={root}
                    className="ani-ios ani-ios-mail"
                    data-ios-mail=""
                >
                    <div className="ani-ios-mail-top" aria-hidden="true" />
                    <div
                        className="ani-ios-mail-scroll"
                        // the list scrolling closes the open row (UIKit)
                        onScroll={() => group.closeAll()}
                    >
                        <div className="ani-ios-mail-nav">
                            <span>
                                <Glyph
                                    name="chevron-left"
                                    size={20}
                                    strokeWidth={2.6}
                                />
                                Mailboxes
                            </span>
                            <span>Edit</span>
                        </div>
                        <h1 className="ani-ios-mail-title">Inbox</h1>
                        <label className="ani-ios-mail-search">
                            <Glyph name="search" size={16} strokeWidth={2.2} />
                            <input
                                type="search"
                                placeholder="Search"
                                aria-label="Search mail"
                                value={query}
                                onChange={(event) =>
                                    setQuery(event.target.value)
                                }
                            />
                        </label>
                        <SwipeGroupContext.Provider value={group}>
                            <ul
                                className="ani-ios-mail-list"
                                aria-label="Inbox"
                            >
                                <AnimatePresence
                                    initial={false}
                                    mode="popLayout"
                                >
                                    {visible.map((message) => (
                                        <MailRow
                                            key={message.id}
                                            message={message}
                                            clock={clock}
                                            onRead={() =>
                                                patch(message.id, {
                                                    unread: !message.unread,
                                                })
                                            }
                                            onFlag={() =>
                                                patch(message.id, {
                                                    flagged: !message.flagged,
                                                })
                                            }
                                            onTrash={() => trash(message.id)}
                                        />
                                    ))}
                                    {visible.length === 0 && (
                                        <EmptyState
                                            key="empty"
                                            query={query}
                                            clock={clock}
                                        />
                                    )}
                                </AnimatePresence>
                            </ul>
                        </SwipeGroupContext.Provider>
                    </div>
                    <div className="ani-ios-mail-toolbar">
                        {canUndo ? (
                            <button
                                type="button"
                                data-mail-undo=""
                                onClick={undo}
                            >
                                Undo
                            </button>
                        ) : (
                            <span
                                className="ani-ios-mail-filter"
                                aria-hidden="true"
                            >
                                <Glyph name="filter" size={22} />
                            </span>
                        )}
                        <div className="ani-ios-mail-status">
                            Updated Just Now
                            <span>{unreadCount} Unread</span>
                        </div>
                        <span
                            className="ani-ios-mail-compose"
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
                                <path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M18.500 3.500a2 2 0 0 1 3 3L12 16l-4 1 1-4 9.500-9.500Z" />
                            </svg>
                        </span>
                    </div>
                    <span className="ani-ios-sr" role="status">
                        {announcement}
                    </span>
                </div>
            </IosDevice>
        </LayoutGroup>
    )
}
