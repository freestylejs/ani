'use client'

import { defaultClock } from '@freestylejs/ani-core'
import type {
    LayoutDriveHandle,
    LayoutDriveResult,
    LayoutMotion,
} from '@freestylejs/ani-layout'
import { useFollow, useWaapiFollow } from '@freestylejs/ani-react'
import {
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutGroup,
} from '@freestylejs/ani-react/layout'
import {
    type CSSProperties,
    type KeyboardEvent as ReactKeyboardEvent,
    type ReactNode,
    useCallback,
    useId,
    useRef,
    useState,
} from 'react'
import { Glyph, type GlyphName, IosDevice } from './device'
import {
    DetentSheetAxis,
    NATIVE_SCROLLER_CLASS,
    NATIVE_SCROLLER_CSS,
    SheetListBinding,
    type SheetPress,
} from './scroll_binding'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

export type MapsDetent = 'collapsed' | 'medium' | 'large'
type PlaceDetent = 'hidden' | 'medium' | 'large'

export interface MapsPlace {
    readonly id: string
    readonly name: string
    readonly kind: string
    readonly distance: string
    readonly glyph: GlyphName
    readonly color: string
    readonly rating: string
    readonly hours: string
    readonly address: string
}
export interface IosMapsSheetProps extends IosMotionProps {
    readonly places?: readonly MapsPlace[] | undefined
    readonly defaultDetent?: MapsDetent | undefined
    readonly onDetentChange?: ((detent: MapsDetent) => void) | undefined
}

export const MAPS_PLACES: readonly MapsPlace[] = [
    {
        id: 'ferry',
        name: 'Ferry Building',
        kind: 'Marketplace',
        distance: '0.4 mi',
        glyph: 'star',
        color: '#ff9f0a',
        rating: '4.7',
        hours: 'Open · Closes 7 PM',
        address: '1 Ferry Building, San Francisco',
    },
    {
        id: 'coffee',
        name: 'Blue Bottle Coffee',
        kind: 'Coffee Shop',
        distance: '0.6 mi',
        glyph: 'heart',
        color: '#8e5b3e',
        rating: '4.5',
        hours: 'Open · Closes 6 PM',
        address: '66 Mint St, San Francisco',
    },
    {
        id: 'park',
        name: 'Golden Gate Park',
        kind: 'Park',
        distance: '3.1 mi',
        glyph: 'location',
        color: '#34c759',
        rating: '4.8',
        hours: 'Open 24 hours',
        address: 'San Francisco, CA',
    },
    {
        id: 'moma',
        name: 'SFMOMA',
        kind: 'Art Museum',
        distance: '0.9 mi',
        glyph: 'info',
        color: '#ff375f',
        rating: '4.6',
        hours: 'Open · Closes 5 PM',
        address: '151 3rd St, San Francisco',
    },
    {
        id: 'pier',
        name: 'Pier 39',
        kind: 'Landmark',
        distance: '1.8 mi',
        glyph: 'flag',
        color: '#0a84ff',
        rating: '4.4',
        hours: 'Open · Closes 10 PM',
        address: 'Beach St & The Embarcadero',
    },
    {
        id: 'tartine',
        name: 'Tartine Bakery',
        kind: 'Bakery',
        distance: '2.2 mi',
        glyph: 'heart',
        color: '#bf5af2',
        rating: '4.5',
        hours: 'Opens 8 AM',
        address: '600 Guerrero St, San Francisco',
    },
    {
        id: 'lands',
        name: 'Lands End Trail',
        kind: 'Hiking Area',
        distance: '5.6 mi',
        glyph: 'walk',
        color: '#30b0c7',
        rating: '4.9',
        hours: 'Open 24 hours',
        address: 'San Francisco, CA',
    },
    {
        id: 'coit',
        name: 'Coit Tower',
        kind: 'Landmark',
        distance: '1.2 mi',
        glyph: 'flag',
        color: '#ff9f0a',
        rating: '4.5',
        hours: 'Open · Closes 6 PM',
        address: '1 Telegraph Hill Blvd',
    },
    {
        id: 'library',
        name: 'Main Library',
        kind: 'Library',
        distance: '0.8 mi',
        glyph: 'info',
        color: '#5e5ce6',
        rating: '4.3',
        hours: 'Open · Closes 8 PM',
        address: '100 Larkin St, San Francisco',
    },
    {
        id: 'dolores',
        name: 'Dolores Park',
        kind: 'Park',
        distance: '2.0 mi',
        glyph: 'location',
        color: '#34c759',
        rating: '4.7',
        hours: 'Open · Closes 10 PM',
        address: 'Dolores St & 19th St',
    },
    {
        id: 'chinatown',
        name: 'Dragon Gate',
        kind: 'Landmark',
        distance: '0.7 mi',
        glyph: 'star',
        color: '#ff453a',
        rating: '4.4',
        hours: 'Open 24 hours',
        address: 'Grant Ave & Bush St',
    },
    {
        id: 'station',
        name: 'Caltrain Station',
        kind: 'Train Station',
        distance: '1.5 mi',
        glyph: 'car',
        color: '#8e8e93',
        rating: '4.0',
        hours: 'Open · Closes 1 AM',
        address: '700 4th St, San Francisco',
    },
    {
        id: 'palace',
        name: 'Palace of Fine Arts',
        kind: 'Landmark',
        distance: '3.4 mi',
        glyph: 'pin',
        color: '#bf5af2',
        rating: '4.8',
        hours: 'Open 24 hours',
        address: '3601 Lyon St, San Francisco',
    },
    {
        id: 'crissy',
        name: 'Crissy Field',
        kind: 'Beach',
        distance: '4.1 mi',
        glyph: 'walk',
        color: '#64d2ff',
        rating: '4.7',
        hours: 'Open 24 hours',
        address: '1199 E Beach, San Francisco',
    },
]

/** Sheet spring: critically damped like the native sheet, ~0.5 s perceptual. */
const SHEET_DURATION = 0.5
const SHEET: LayoutMotion = {
    type: 'spring',
    duration: SHEET_DURATION,
    bounce: 0,
}
const SHADE_SPRING = { duration: SHEET_DURATION, bounce: 0 }
const SHADE_TOLERANCE = { position: 0.05, speed: 0.05 }

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-maps{position:absolute;inset:0;overflow:hidden;background:#f2efe9;color:#000;container-type:size;--top-large:56px;--top-medium:calc(100cqh * .5);--top-collapsed:calc(100cqh - 118px)}
.ani-ios-maps-map{position:absolute;inset:0;display:block;width:100%;height:100%}
.ani-ios-maps-shade{position:absolute;inset:0;background:#000;opacity:0;pointer-events:none}
.ani-ios-maps-fab{position:absolute;right:10px;top:58px;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;background:#ffffffeb;box-shadow:0 2px 10px #0002;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
.ani-ios-maps-fab span{display:grid;place-items:center;width:44px;height:44px;color:#0a84ff}
.ani-ios-maps-fab span+span{border-top:.5px solid #0002}
.ani-ios-maps-user{position:absolute;left:46%;top:38%;width:20px;height:20px;margin:-10px;border-radius:50%;background:#0a84ff;border:3px solid #fff;box-shadow:0 1px 6px #0004}
.ani-ios-maps-user::after{content:"";position:absolute;inset:-14px;border-radius:50%;background:#0a84ff33;animation:ani-ios-maps-pulse 2.4s ease-out infinite}
@keyframes ani-ios-maps-pulse{from{transform:scale(.4);opacity:1}to{transform:scale(1.4);opacity:0}}
.ani-ios-maps-pin{position:absolute;width:30px;height:30px;margin:-30px 0 0 -15px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--pin);box-shadow:0 2px 6px #0004;border:2px solid #fff;pointer-events:none}
${NATIVE_SCROLLER_CSS}
.ani-ios-sheet{position:absolute;left:0;right:0;height:calc(100cqh - var(--top-large));border-radius:14px 14px 0 0;background:#f9f9f9f2;backdrop-filter:blur(30px) saturate(1.6);-webkit-backdrop-filter:blur(30px) saturate(1.6);box-shadow:0 -1px 0 #0000000d,0 -8px 30px #0000001f;display:flex;flex-direction:column}
.ani-ios-sheet[data-detent="large"]{top:var(--top-large)}
.ani-ios-sheet[data-detent="medium"]{top:var(--top-medium)}
.ani-ios-sheet[data-detent="collapsed"]{top:var(--top-collapsed)}
.ani-ios-sheet[data-detent="hidden"]{top:100cqh}
.ani-ios-sheet[data-native-ready]{top:var(--top-large)}
.ani-ios-sheet-place{z-index:3;background:#fffffff7}
.ani-ios-sheet-head{flex:none;padding:6px 16px 10px;cursor:grab;user-select:none}
.ani-ios-sheet-head:active{cursor:grabbing}
.ani-ios-sheet-grabber{display:block;width:36px;height:5px;margin:0 auto 10px;border:0;padding:0;border-radius:3px;background:#3c3c4352;cursor:pointer}
.ani-ios-sheet-grabber:focus-visible{outline-offset:3px}
.ani-ios-sheet-search{display:flex;align-items:center;gap:6px;height:38px;padding:0 10px;border-radius:10px;background:#7676801f;color:#3c3c4399;font-size:17px}
.ani-ios-sheet-search input{flex:1;min-width:0;height:100%;padding:0;border:0;background:none;color:#000;font:inherit;outline:none;-webkit-appearance:none;appearance:none}
.ani-ios-sheet-search input::placeholder{color:#3c3c4399}
.ani-ios-sheet-search:focus-within{box-shadow:0 0 0 2px #0a84ff80}
.ani-ios-sheet-avatar{width:30px;height:30px;border-radius:50%;background:linear-gradient(135deg,#ff9f0a,#ff375f);color:#fff;display:grid;place-items:center;font-size:12px;font-weight:700}
.ani-ios-sheet-body{flex:1;min-height:0;scrollbar-width:none}
.ani-ios-sheet-content{padding:0 16px 40px}
.ani-ios-sheet-section{margin:8px 0 6px;font-size:20px;font-weight:700;letter-spacing:-.3px;display:flex;justify-content:space-between;align-items:baseline}
.ani-ios-sheet-section small{font-size:15px;font-weight:400;color:#0a84ff}
.ani-ios-sheet-favs{display:flex;gap:14px;padding:6px 2px 14px}
.ani-ios-sheet-fav{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:12px;color:#3c3c43cc}
.ani-ios-sheet-fav i{display:grid;place-items:center;width:58px;height:58px;border-radius:50%;background:#7676801f;color:var(--c)}
.ani-ios-sheet-list{margin:0;padding:0;list-style:none;border-radius:12px;background:#fff;overflow:hidden}
.ani-ios-sheet-row{display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px;border:0;background:none;text-align:left;cursor:pointer;color:inherit}
.ani-ios-sheet-row+.ani-ios-sheet-row{border-top:.5px solid #3c3c432e}
.ani-ios-sheet-row i{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--c);color:#fff}
.ani-ios-sheet-row strong{display:block;font-size:16px;font-weight:600}
.ani-ios-sheet-row span{display:block;font-size:13px;color:#3c3c4399}
.ani-ios-sheet-row:focus-visible{outline-offset:-3px!important}
.ani-ios-place-title{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.ani-ios-place-title h3{margin:0;font-size:26px;line-height:30px;font-weight:700;letter-spacing:-.4px}
.ani-ios-place-title p{margin:2px 0 0;color:#3c3c4399;font-size:15px}
.ani-ios-place-close{flex:none;display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:50%;background:#7676801f;color:#3c3c4399;cursor:pointer}
.ani-ios-place-actions{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0}
.ani-ios-place-actions span{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 0;border-radius:12px;background:#7676801f;color:#0a84ff;font-size:12px;font-weight:600}
.ani-ios-place-actions span:first-child{background:#0a84ff;color:#fff}
.ani-ios-place-card{padding:12px;border-radius:12px;background:#fff;font-size:15px;line-height:1.45;color:#3c3c43d9}
.ani-ios-place-card+.ani-ios-place-card{margin-top:10px}
.ani-ios-place-card b{display:block;color:#000;font-size:13px;text-transform:uppercase;letter-spacing:.3px;margin-bottom:2px;color:#3c3c4399}
`

/** A stylized light-mode city map; decoration only. */
function MapArt() {
    return (
        <svg
            className="ani-ios-maps-map"
            viewBox="0 0 400 860"
            preserveAspectRatio="xMidYMid slice"
            aria-hidden="true"
        >
            <rect width="400" height="860" fill="#f2efe9" />
            <path
                d="M-20 600 C80 560 140 640 260 610 S420 560 440 590 L440 900 L-20 900Z"
                fill="#aad3f7"
            />
            <path d="M250 -10 C300 60 360 80 420 70 L420 -10Z" fill="#aad3f7" />
            <rect
                x="30"
                y="120"
                width="120"
                height="150"
                rx="14"
                fill="#cde9b8"
            />
            <rect
                x="240"
                y="330"
                width="130"
                height="90"
                rx="12"
                fill="#cde9b8"
            />
            <circle cx="300" cy="200" r="34" fill="#cde9b8" />
            <g stroke="#fff" strokeLinecap="round" fill="none">
                <path d="M-10 300 L410 260" strokeWidth="14" />
                <path d="M120 -10 L180 870" strokeWidth="12" />
                <path d="M-10 450 L410 470" strokeWidth="9" />
                <path d="M290 -10 L230 600" strokeWidth="9" />
                <path d="M-10 90 L410 130" strokeWidth="7" />
                <path d="M40 -10 L70 600" strokeWidth="6" />
                <path d="M360 120 L330 560" strokeWidth="6" />
                <path d="M-10 380 L210 360 L410 400" strokeWidth="5" />
                <path d="M-10 530 L410 520" strokeWidth="5" />
            </g>
            <path
                d="M-10 300 L410 260"
                stroke="#ffd56a"
                strokeWidth="6"
                strokeLinecap="round"
            />
            <g
                fill="#8e8e93"
                fontSize="9"
                fontFamily="-apple-system,sans-serif"
                fontWeight="600"
            >
                <text x="50" y="200">
                    Union Park
                </text>
                <text x="255" y="380">
                    Civic Center
                </text>
                <text x="190" y="252" transform="rotate(-5 190 252)">
                    MARKET ST
                </text>
                <text x="140" y="700" fill="#4a8fc9">
                    San Francisco Bay
                </text>
            </g>
        </svg>
    )
}

/** What a press on a sheet reads of its latest props. */
interface SheetLive {
    readonly drive: ReturnType<typeof useLayoutDrive>
    readonly detents: readonly (MapsDetent | 'hidden')[]
    readonly onDetent: (detent: MapsDetent | 'hidden', velocity: number) => void
    readonly onDismiss?: (() => void) | undefined
    readonly onLanding?:
        | ((
              detent: MapsDetent | 'hidden',
              landing: Promise<LayoutDriveResult>
          ) => void)
        | undefined
    readonly shade?: { jump(top: number): void } | undefined
}

const DETENT_ORDER = ['large', 'medium', 'collapsed', 'hidden'] as const

/**
 * A press on a sheet (one layout read): the layout drive holds it where it
 * is drawn, and its detents become offsets below the top one. A refused take
 * (for example under an unsupported ancestor) returns `null`: the binding
 * declines the press, so the touch moves nothing (D-G42).
 */
function pressSheet(sheet: HTMLElement, live: SheetLive): SheetPress | null {
    const stage = sheet.parentElement
    if (!stage) return null
    let handle: LayoutDriveHandle
    try {
        handle = live.drive.take(sheet)
    } catch {
        return null
    }
    const tops = detentTops(stage.clientHeight)
    const names = DETENT_ORDER.filter(
        (d) => live.detents.includes(d) && (d !== 'hidden' || live.onDismiss)
    )
    const top =
        sheet.getBoundingClientRect().top - stage.getBoundingClientRect().top
    const start = top - tops.large
    return {
        offset: start,
        detents: names.map((name) => tops[name] - tops.large),
        hold: {
            move(offset) {
                handle.move({ x: 0, y: offset - start })
                live.shade?.jump(tops.large + offset)
            },
            land(index, velocity, from) {
                let name: MapsDetent | 'hidden' = names[index]!
                // a flick down past the lowest detent dismisses a sheet that
                // can be dismissed; a slow one stops at medium
                if (
                    name === 'hidden' &&
                    !(
                        velocity > DISMISS_FLICK ||
                        tops.large + from > tops.medium + DISMISS_REACH
                    )
                )
                    name = 'medium'
                live.onDetent(name, velocity)
                // the flush inside onDetent already moved the sheet; the
                // release lands there with the finger's velocity. It is
                // released whether or not anyone observes the landing: an
                // optional call would skip its argument and keep the hold
                const landing = handle.release({ x: 0, y: velocity })
                live.onLanding?.(name, landing)
                return tops[name] - tops.large
            },
            cancel: () => handle.cancel(),
        },
    }
}

/** A dismissible sheet flicked down faster than this (px/s) is dismissed. */
const DISMISS_FLICK = 400
/** A dismissible sheet dragged this far (px) below medium is dismissed. */
const DISMISS_REACH = 80

type NativeMotion = ReturnType<typeof useWaapiFollow<{ translateY: number }>>

/** Native search sheet: the one transform owner is the follower, not layout. */
function pressNativeSheet(
    sheet: HTMLElement,
    live: SheetLive,
    follower: NativeMotion['follower'],
    held: { current: boolean },
    resting: { current: PlaceDetent | MapsDetent },
    active: { current: boolean }
): SheetPress | null {
    const stage = sheet.parentElement
    if (!stage) return null
    const tops = detentTops(stage.clientHeight)
    const names = DETENT_ORDER.filter((name) => live.detents.includes(name))
    // The scheduled state is the handoff, not the last inline or RAF sample.
    const start = follower.value.translateY
    follower.jump({ translateY: start })
    live.shade?.jump(tops.large + start)
    held.current = true
    const land = (name: PlaceDetent | MapsDetent, velocity: number) => {
        held.current = false
        const current = detentTops(stage.clientHeight)
        const offset = current[name] - current.large
        void follower.set(
            { translateY: offset },
            { velocity: { translateY: velocity } }
        )
        // Set the native target before publishing the detent: the commit
        // effect must not replace the velocity-seeded flight.
        live.onDetent(name, velocity)
        return offset
    }
    return {
        offset: start,
        detents: names.map((name) => tops[name] - tops.large),
        hold: {
            move(offset) {
                follower.jump({ translateY: offset })
                live.shade?.jump(tops.large + offset)
            },
            land(index, velocity) {
                return land(names[index]!, velocity)
            },
            cancel() {
                held.current = false
                if (active.current) land(resting.current, 0)
            },
        },
    }
}

/** How a native follower meets reduced motion (`waapiFollow`'s option). */
type FollowReducedMotion = 'jump' | 'ignore'

type SheetProps = Omit<SheetLive, 'drive'> & {
    /** A native sheet's reduced-motion policy; the layout sheet asks the clock. */
    reducedMotion?: FollowReducedMotion | undefined
    detent: PlaceDetent | MapsDetent
    label: string
    className?: string
    children: ReactNode
    head: ReactNode
    sheetRef?: ((element: HTMLElement | null) => void) | undefined
}

function NativeSheet(props: SheetProps) {
    const native = useWaapiFollow(
        { translateY: 0 },
        {
            spring: SHADE_SPRING,
            tolerance: SHADE_TOLERANCE,
            reducedMotion: props.reducedMotion,
        }
    )
    return <Sheet {...props} native={native} />
}

/**
 * One detented sheet over a real native scroller (G-7.5). Its top is real
 * CSS (`data-detent`) on the RAF path, where the sheet is a position-only
 * layout participant and a detent change is one layout flush. The native
 * search sheet instead keeps a fixed layout top and binds only the follower.
 * One axis-free Pan on the sheet hands
 * the finger to the sheet and its list in the G-7.2 order
 * (`SheetListBinding`); the layout drive holds the sheet's share, and the
 * lift lands it on the detent projected with the scroll deceleration
 * (D-G50), with the finger's velocity entering the layout spring.
 */
function Sheet({
    detent,
    detents,
    onDetent,
    onDismiss,
    onLanding,
    shade,
    label,
    className = '',
    children,
    head,
    sheetRef,
    native,
}: SheetProps & { native?: NativeMotion }) {
    const drive = useLayoutDrive()
    const element = useRef<HTMLElement | null>(null)
    const scroller = useRef<HTMLDivElement | null>(null)
    const content = useRef<HTMLDivElement | null>(null)
    const merged = useCallback(
        (node: HTMLElement | null) => {
            element.current = node
            sheetRef?.(node)
        },
        [sheetRef]
    )
    const ref = useLayout<HTMLElement>({ layout: 'position', ref: merged })
    const nativeRef = native?.ref
    const bindNative = useCallback(
        (node: HTMLElement | null) => {
            merged(node)
            nativeRef?.(node)
        },
        [merged, nativeRef]
    )
    const follower = native?.follower
    const held = useRef(false)
    const active = useRef(false)
    const resting = useRef(detent)
    resting.current = detent
    // Before mount (including SSR), the detent is ordinary CSS. Once
    // measured, the native sheet has a fixed large-detent base and one
    // translateY channel in pixels. No layout participant is bound to it.
    useCommitEffect(() => {
        const sheet = element.current
        const stage = sheet?.parentElement
        if (!follower || !sheet || !stage) return
        let height = stage.clientHeight
        const offset = () => {
            const tops = detentTops(height)
            return tops[resting.current] - tops.large
        }
        follower.jump({ translateY: offset() })
        sheet.setAttribute('data-native-ready', '')
        const observer = new ResizeObserver(() => {
            const next = stage.clientHeight
            if (next === height) return
            height = next
            if (held.current) return
            if (follower.status === 'PLAYING')
                void follower.set({ translateY: offset() })
            else follower.jump({ translateY: offset() })
        })
        observer.observe(stage)
        return () => {
            observer.disconnect()
            sheet.removeAttribute('data-native-ready')
        }
    }, [follower])
    useCommitEffect(() => {
        const stage = element.current?.parentElement
        if (!follower || !stage || held.current) return
        const tops = detentTops(stage.clientHeight)
        const offset = tops[detent] - tops.large
        if (follower.target.translateY !== offset)
            void follower.set({ translateY: offset })
    }, [detent, follower])
    // the binding outlives renders: a press reads the latest props
    const live = useRef<SheetLive>({
        drive,
        detents,
        onDetent,
        onDismiss,
        onLanding,
        shade,
    })
    live.current = { drive, detents, onDetent, onDismiss, onLanding, shade }
    useCommitEffect(() => {
        const sheet = element.current
        if (!sheet || !scroller.current || !content.current) return
        active.current = true
        const binding = new SheetListBinding({
            sheet,
            scroller: scroller.current,
            content: content.current,
            // text entry keeps its own pointer (caret, selection, loupe)
            shouldReceive: (target) => !target.closest('input,textarea'),
            sheetAxis: ({ size, createModel }) =>
                new DetentSheetAxis({
                    size,
                    createModel,
                    press: () =>
                        follower
                            ? pressNativeSheet(
                                  sheet,
                                  live.current,
                                  follower,
                                  held,
                                  resting,
                                  active
                              )
                            : pressSheet(sheet, live.current),
                }),
        })
        binding.attach()
        return () => {
            active.current = false
            binding.detach()
        }
    }, [follower])
    const step = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
        const order = detents.filter((d) => d !== 'hidden')
        const at = order.indexOf(detent as MapsDetent)
        if (event.key === 'ArrowUp' && at < order.length - 1) {
            event.preventDefault()
            onDetent(order[at + 1]!, 0)
        } else if (event.key === 'ArrowDown' && at > 0) {
            event.preventDefault()
            onDetent(order[at - 1]!, 0)
        }
    }
    return (
        <section
            ref={native ? bindNative : ref}
            className={`ani-ios-sheet ${className}`}
            data-detent={detent}
            aria-label={label}
        >
            <div className="ani-ios-sheet-head">
                <button
                    type="button"
                    className="ani-ios-sheet-grabber"
                    aria-label={`${label}: ${detent}. Arrow keys resize.`}
                    data-sheet-grabber=""
                    onKeyDown={step}
                    onClick={() => {
                        const order = detents.filter((d) => d !== 'hidden')
                        const at = order.indexOf(detent as MapsDetent)
                        onDetent(order[(at + 1) % order.length]!, 0)
                    }}
                />
                {head}
            </div>
            <div
                ref={scroller}
                className={`ani-ios-sheet-body ${NATIVE_SCROLLER_CLASS}`}
                data-sheet-body=""
            >
                <div ref={content} className="ani-ios-sheet-content">
                    {children}
                </div>
            </div>
        </section>
    )
}

/** Resting tops for a screen height; mirrors the `--top-*` CSS above. */
function detentTops(height: number) {
    return {
        large: 56,
        medium: height * 0.5,
        collapsed: height - 118,
        hidden: height,
    }
}

/**
 * The detent tops of the stage, without a layout read per frame: the height
 * is read once, then kept by a `ResizeObserver` (the shade's resolver runs on
 * every frame of the sheet).
 */
function useStageGeometry(root: { current: HTMLDivElement | null }) {
    const height = useRef<number | null>(null)
    useCommitEffect(() => {
        const element = root.current
        const Observer = element?.ownerDocument.defaultView?.ResizeObserver
        if (!element || !Observer) return
        const observer = new Observer(([entry]) => {
            if (entry) height.current = entry.contentRect.height
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [root])
    return () => {
        if (height.current === null)
            height.current = root.current?.clientHeight ?? null
        return detentTops(height.current ?? 758)
    }
}

function shadeOf(top: number, medium: number, large: number): number {
    const t = (medium - top) / (medium - large)
    return Math.max(0, Math.min(1, t)) * 0.28
}

/**
 * The map shade's opacity from a sheet top: the same spring as the sheet, so
 * it moves with the highest sheet.
 */
function shadeResolver(geometry: () => { medium: number; large: number }) {
    return {
        top: (v: number) => {
            const g = geometry()
            return {
                key: 'opacity',
                value: String(shadeOf(v, g.medium, g.large)),
            }
        },
    }
}

/**
 * Apple Maps: a detented search sheet over the map and a place card above it
 * that can be flicked away; the release velocity enters the sheet's spring.
 * The search sheet and the map shade are Web Animations on the document
 * timeline whenever the clock is on it (C-5.8): one composited animation
 * each, on the same spring, started by the same release, so the shade
 * darkens in step with the sheet. Any other clock (manual, scaled, paused),
 * and reduced motion, which the clock decides, draw both in the clock's
 * frames: the search sheet as a layout participant the drive holds under the
 * finger, the shade as a core follower on the very same spring. The place
 * card is a layout participant on either. The clock is read when the
 * component renders: a clock paused or switched to reduced motion later is
 * followed from the next render, which keeps the detent and the place card.
 */
export function IosMapsSheet(props: IosMapsSheetProps) {
    const clock = props.clock ?? defaultClock
    const native = clock.onDocumentTimeline && !clock.reducedMotion
    // the detent and the place outlive a change of backend (a clock paused,
    // reduced motion turned on): only the scene is mounted again
    const [detent, setDetent] = useState<MapsDetent>(
        props.defaultDetent ?? 'medium'
    )
    const [place, setPlace] = useState<MapsPlace | null>(null)
    const [placeDetent, setPlaceDetent] = useState<PlaceDetent>('hidden')
    const state: MapsState = {
        detent,
        setDetent,
        place,
        setPlace,
        placeDetent,
        setPlaceDetent,
    }
    return native ? (
        <NativeMaps {...props} state={state} />
    ) : (
        <InlineMaps {...props} state={state} />
    )
}

/** What a change of backend keeps. */
interface MapsState {
    detent: MapsDetent
    setDetent: (detent: MapsDetent) => void
    place: MapsPlace | null
    setPlace: (place: MapsPlace | null) => void
    placeDetent: PlaceDetent
    setPlaceDetent: (detent: PlaceDetent) => void
}

type BackendProps = IosMapsSheetProps & { state: MapsState }

function NativeMaps(props: BackendProps) {
    const root = useRef<HTMLDivElement | null>(null)
    const geometry = useStageGeometry(root)
    // the clock chose this backend without reduced motion; the default
    // policy reads the default clock, so it only stands in for that one
    const reducedMotion =
        (props.clock ?? defaultClock) === defaultClock ? 'jump' : 'ignore'
    const shade = useWaapiFollow(
        { top: 1e4 },
        {
            spring: SHADE_SPRING,
            tolerance: SHADE_TOLERANCE,
            reducedMotion,
            resolver: shadeResolver(geometry),
        }
    )
    return (
        <Maps
            {...props}
            root={root}
            geometry={geometry}
            shade={shade}
            native={reducedMotion}
        />
    )
}

function InlineMaps(props: BackendProps) {
    const root = useRef<HTMLDivElement | null>(null)
    const geometry = useStageGeometry(root)
    const shade = useFollow(
        { top: 1e4 },
        {
            clock: props.clock,
            spring: SHADE_SPRING,
            tolerance: SHADE_TOLERANCE,
            resolver: shadeResolver(geometry),
        }
    )
    return (
        <Maps
            {...props}
            root={root}
            geometry={geometry}
            shade={shade}
            native={false}
        />
    )
}

/** What the scene needs of the shade, on either backend. */
interface Shade {
    readonly ref: (element: HTMLElement | null) => void
    readonly style: CSSProperties | undefined
    readonly follower: {
        jump(value: { top: number }): void
        set(
            value: { top: number },
            options?: { velocity?: { top: number } }
        ): unknown
    }
}

type StageGeometry = ReturnType<typeof useStageGeometry>

function Maps({
    clock,
    className = '',
    places = MAPS_PLACES,
    onDetentChange,
    state: { detent, setDetent, place, setPlace, placeDetent, setPlaceDetent },
    root,
    geometry,
    shade,
    native,
}: BackendProps & {
    root: { current: HTMLDivElement | null }
    geometry: StageGeometry
    shade: Shade
    /** The native backend's reduced-motion policy, or `false` for inline. */
    native: FollowReducedMotion | false
}) {
    const instance = useId()
    return (
        <LayoutGroup id={`ios-maps-${instance}`} clock={clock} motion={SHEET}>
            <style>{CSS}</style>
            <IosDevice label="Maps" className={className}>
                <MapsScene
                    root={root}
                    detent={detent}
                    place={place}
                    placeDetent={placeDetent}
                    places={places}
                    shade={shade}
                    geometry={geometry}
                    native={native}
                    onDetent={(next) => {
                        setDetent(next)
                        // a landing on the detent it rests at is no change
                        if (next !== detent) onDetentChange?.(next)
                    }}
                    onPlace={setPlace}
                    onPlaceDetent={setPlaceDetent}
                />
            </IosDevice>
        </LayoutGroup>
    )
}

function MapsScene({
    root,
    detent,
    place,
    placeDetent,
    places,
    shade,
    geometry,
    onDetent,
    onPlace,
    onPlaceDetent,
    native,
}: {
    root: { current: HTMLDivElement | null }
    detent: MapsDetent
    place: MapsPlace | null
    placeDetent: PlaceDetent
    places: readonly MapsPlace[]
    shade: Shade
    geometry: () => {
        large: number
        medium: number
        collapsed: number
        hidden: number
    }
    onDetent: (detent: MapsDetent) => void
    onPlace: (place: MapsPlace | null) => void
    onPlaceDetent: (detent: PlaceDetent) => void
    native: FollowReducedMotion | false
}) {
    const group = useLayoutGroup()
    const opener = useRef<HTMLElement | null>(null)
    const placeClose = useRef<HTMLButtonElement | null>(null)
    /** The shade follows whichever sheet is highest, on the layout spring. */
    const aim = (top: number, velocity: number) => {
        void shade.follower.set({ top }, { velocity: { top: velocity } })
    }
    const g = geometry
    // the resting pose goes onto the current follower: a Suspense reveal
    // re-creates it, so the effect keys on it
    useCommitEffect(() => {
        shade.follower.jump({ top: g()[place ? placeDetent : detent] })
    }, [shade.follower])
    const mainDetent = (next: MapsDetent | 'hidden', velocity: number) => {
        if (next === 'hidden') return
        void group.update(() => onDetent(next))
        if (!place) aim(g()[next], velocity)
    }
    /** The search sheet's detent before a place card pushed it down. */
    const restore = useRef<MapsDetent>(detent)
    const placeDetentTo = (next: MapsDetent | 'hidden', velocity: number) => {
        const target = next === 'collapsed' ? 'medium' : next
        if (target !== 'hidden') {
            void group.update(() => onPlaceDetent(target))
            aim(g()[target], velocity)
            return
        }
        // the card falls away and the search sheet comes back up in one flush
        const back = restore.current
        const report = group.update(() => {
            onPlaceDetent('hidden')
            onDetent(back)
        })
        aim(g()[back], velocity)
        return report
    }
    const closePlace = () => {
        onPlace(null)
        opener.current?.focus({ preventScroll: true })
    }
    /**
     * A dismissal without a drag ends with the flush that moved the card; a
     * reopen mid-fall interrupts it, so the card stays.
     */
    const dismissPlace = () => {
        void placeDetentTo('hidden', 0)?.then((report) => {
            if (report.status === 'interrupted' || report.status === 'disposed')
                return
            closePlace()
        })
    }
    /**
     * A dragged dismissal ends with its hold: the release promise resolves
     * 'ended' once the card landed off screen, 'interrupted' when a reopen
     * retargeted it (the card stays).
     */
    const placeLanding = (
        next: MapsDetent | 'hidden',
        landing: Promise<LayoutDriveResult>
    ) => {
        if (next !== 'hidden') return
        void landing.then((result) => {
            if (result === 'ended') closePlace()
        })
    }
    const openPlace = (next: MapsPlace, from: HTMLElement) => {
        opener.current = from
        if (!place) restore.current = detent
        // mounted at the hidden detent (no motion), then raised in its own
        // flush while the search sheet slides down behind it
        onPlace(next)
        onPlaceDetent('hidden')
        queueMicrotask(() => {
            void group.update(() => {
                onPlaceDetent('medium')
                onDetent('collapsed')
            })
            aim(g().medium, 0)
            placeClose.current?.focus({ preventScroll: true })
        })
    }
    const SearchSheet = native ? NativeSheet : Sheet
    return (
        <div
            ref={root}
            className="ani ani-ios ani-ios-maps"
            data-ios-maps=""
            onKeyDown={(event) => {
                if (
                    event.key === 'Escape' &&
                    place &&
                    placeDetent !== 'hidden'
                ) {
                    event.preventDefault()
                    dismissPlace()
                }
            }}
        >
            <MapArt />
            <span className="ani-ios-maps-user" aria-hidden="true" />
            {places.slice(0, 4).map((p, i) => (
                <span
                    key={p.id}
                    className="ani-ios-maps-pin"
                    style={
                        {
                            left: `${[24, 70, 34, 78][i]}%`,
                            top: `${[20, 33, 44, 52][i]}%`,
                            '--pin': p.color,
                        } as CSSProperties
                    }
                />
            ))}
            <div className="ani-ios-maps-fab" aria-hidden="true">
                <span>
                    <Glyph name="location" size={20} />
                </span>
                <span>
                    <Glyph name="info" size={20} />
                </span>
            </div>
            <div
                ref={shade.ref}
                style={shade.style}
                className="ani-ios-maps-shade"
            />
            <SearchSheet
                reducedMotion={native || undefined}
                detent={detent}
                detents={['collapsed', 'medium', 'large']}
                onDetent={mainDetent}
                shade={{
                    jump: (top) => !place && shade.follower.jump({ top }),
                }}
                label="Search sheet"
                head={
                    // a real search field: the sheet's Pan refuses it, and
                    // focusing it raises the sheet, as in Apple Maps
                    <label className="ani-ios-sheet-search">
                        <Glyph name="search" size={18} />
                        <input
                            type="search"
                            placeholder="Search Maps"
                            aria-label="Search Maps"
                            data-sheet-search=""
                            onFocus={() => mainDetent('large', 0)}
                        />
                        <Glyph name="mic" size={18} />
                        <i className="ani-ios-sheet-avatar">JA</i>
                    </label>
                }
            >
                <div className="ani-ios-sheet-section">
                    Favorites <small>More</small>
                </div>
                <div className="ani-ios-sheet-favs">
                    <span
                        className="ani-ios-sheet-fav"
                        style={{ '--c': '#0a84ff' } as CSSProperties}
                    >
                        <i>
                            <Glyph name="location" />
                        </i>
                        Home
                    </span>
                    <span
                        className="ani-ios-sheet-fav"
                        style={{ '--c': '#8e5b3e' } as CSSProperties}
                    >
                        <i>
                            <Glyph name="star" />
                        </i>
                        Work
                    </span>
                    <span
                        className="ani-ios-sheet-fav"
                        style={{ '--c': '#34c759' } as CSSProperties}
                    >
                        <i>
                            <Glyph name="car" />
                        </i>
                        Garage
                    </span>
                    <span
                        className="ani-ios-sheet-fav"
                        style={{ '--c': '#0a84ff' } as CSSProperties}
                    >
                        <i>
                            <Glyph name="plus" />
                        </i>
                        Add
                    </span>
                </div>
                <div className="ani-ios-sheet-section">
                    Recents <small>See All</small>
                </div>
                <ul className="ani-ios-sheet-list">
                    {places.map((p) => (
                        <li key={p.id}>
                            <button
                                type="button"
                                className="ani-ios-sheet-row"
                                data-place={p.id}
                                style={{ '--c': p.color } as CSSProperties}
                                onClick={(event) =>
                                    openPlace(p, event.currentTarget)
                                }
                            >
                                <i>
                                    <Glyph name={p.glyph} size={18} />
                                </i>
                                <span style={{ flex: 1 }}>
                                    <strong>{p.name}</strong>
                                    <span>
                                        {p.kind} · {p.distance}
                                    </span>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            </SearchSheet>
            {place && (
                <Sheet
                    key={place.id}
                    detent={placeDetent}
                    detents={['hidden', 'medium', 'large']}
                    onDetent={placeDetentTo}
                    onDismiss={dismissPlace}
                    onLanding={placeLanding}
                    shade={{ jump: (top) => shade.follower.jump({ top }) }}
                    label={place.name}
                    className="ani-ios-sheet-place"
                    head={
                        <div className="ani-ios-place-title">
                            <div>
                                <h3>{place.name}</h3>
                                <p>
                                    {place.kind} · {place.distance}
                                </p>
                            </div>
                            <button
                                ref={placeClose}
                                type="button"
                                className="ani-ios-place-close"
                                aria-label="Close"
                                data-place-close=""
                                onClick={dismissPlace}
                            >
                                <Glyph
                                    name="xmark"
                                    size={14}
                                    strokeWidth={2.6}
                                />
                            </button>
                        </div>
                    }
                >
                    <div className="ani-ios-place-actions" aria-hidden="true">
                        <span>
                            <Glyph name="car" size={20} />
                            12 min
                        </span>
                        <span>
                            <Glyph name="phone" size={20} />
                            Call
                        </span>
                        <span>
                            <Glyph name="share" size={20} />
                            Website
                        </span>
                        <span>
                            <Glyph name="ellipsis" size={20} strokeWidth={3} />
                            More
                        </span>
                    </div>
                    <div className="ani-ios-place-card">
                        <b>Hours</b>
                        {place.hours}
                    </div>
                    <div className="ani-ios-place-card">
                        <b>Ratings</b>★ {place.rating} on Apple Maps
                    </div>
                    <div className="ani-ios-place-card">
                        <b>Address</b>
                        {place.address}
                    </div>
                    <div className="ani-ios-place-card">
                        <b>About</b>A local favourite with plenty to see. Drag
                        this card down to dismiss it, or up for more.
                    </div>
                </Sheet>
            )}
        </div>
    )
}
