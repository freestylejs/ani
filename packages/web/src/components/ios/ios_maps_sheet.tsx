'use client'

import { physics } from '@freestylejs/ani-core'
import {
    DECELERATION_NORMAL,
    rubberBand,
    snapTarget,
} from '@freestylejs/ani-gesture'
import type {
    LayoutDriveHandle,
    LayoutDriveResult,
    LayoutMotion,
} from '@freestylejs/ani-layout'
import { useFollow } from '@freestylejs/ani-react'
import { type GestureEvent, usePan } from '@freestylejs/ani-react/gesture'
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
]

/** Sheet spring: critically damped like the native sheet, ~0.5 s perceptual. */
const SHEET_DURATION = 0.5
const SHEET: LayoutMotion = {
    type: 'spring',
    duration: SHEET_DURATION,
    bounce: 0,
}
const SHADE_SPRING = {
    ...physics.springConstants({ duration: SHEET_DURATION }),
    tolerance: 0.05,
}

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
.ani-ios-sheet{position:absolute;left:0;right:0;height:calc(100cqh - var(--top-large));border-radius:14px 14px 0 0;background:#f9f9f9f2;backdrop-filter:blur(30px) saturate(1.6);-webkit-backdrop-filter:blur(30px) saturate(1.6);box-shadow:0 -1px 0 #0000000d,0 -8px 30px #0000001f;display:flex;flex-direction:column;touch-action:none;overscroll-behavior:contain}
.ani-ios-sheet[data-detent="large"]{top:var(--top-large)}
.ani-ios-sheet[data-detent="medium"]{top:var(--top-medium)}
.ani-ios-sheet[data-detent="collapsed"]{top:var(--top-collapsed)}
.ani-ios-sheet[data-detent="hidden"]{top:100cqh}
.ani-ios-sheet-place{z-index:3;background:#fffffff7}
.ani-ios-sheet-head{flex:none;padding:6px 16px 10px;cursor:grab;user-select:none}
.ani-ios-sheet-head:active{cursor:grabbing}
.ani-ios-sheet-grabber{display:block;width:36px;height:5px;margin:0 auto 10px;border:0;padding:0;border-radius:3px;background:#3c3c4352;cursor:pointer}
.ani-ios-sheet-grabber:focus-visible{outline-offset:3px}
.ani-ios-sheet-search{display:flex;align-items:center;gap:6px;height:38px;padding:0 10px;border-radius:10px;background:#7676801f;color:#3c3c4399;font-size:17px}
.ani-ios-sheet-search span{flex:1}
.ani-ios-sheet-avatar{width:30px;height:30px;border-radius:50%;background:linear-gradient(135deg,#ff9f0a,#ff375f);color:#fff;display:grid;place-items:center;font-size:12px;font-weight:700}
.ani-ios-sheet-body{flex:1;min-height:0;overflow:hidden;padding:0 16px 40px}
.ani-ios-sheet[data-detent="large"] .ani-ios-sheet-body{overflow-y:auto;scrollbar-width:none}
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

interface SheetDrag {
    handle: LayoutDriveHandle
    startTop: number
}

/**
 * One detented sheet. Its top is real CSS (`data-detent`), so the sheet is a
 * position-only layout participant: a detent change is one layout flush. A
 * drag holds it through the drive; the release picks the detent from the
 * projected position and hands the finger's velocity to the layout spring.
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
}: {
    detent: PlaceDetent | MapsDetent
    detents: readonly (MapsDetent | 'hidden')[]
    onDetent: (detent: MapsDetent | 'hidden', velocity: number) => void
    onDismiss?: (() => void) | undefined
    /** A drag's release: how the held sheet's landing at `detent` ended. */
    onLanding?:
        | ((
              detent: MapsDetent | 'hidden',
              landing: Promise<LayoutDriveResult>
          ) => void)
        | undefined
    shade?: { jump(top: number): void } | undefined
    label: string
    className?: string
    children: ReactNode
    head: ReactNode
    sheetRef?: ((element: HTMLElement | null) => void) | undefined
}) {
    const drive = useLayoutDrive()
    const element = useRef<HTMLDivElement | null>(null)
    const merged = useCallback(
        (node: HTMLDivElement | null) => {
            element.current = node
            sheetRef?.(node)
        },
        [sheetRef]
    )
    const ref = useLayout<HTMLDivElement>({ layout: 'position', ref: merged })
    const drag = useRef<SheetDrag | null>(null)
    const tops = () => detentTops(element.current!.parentElement!.clientHeight)
    const resting = (name: MapsDetent | 'hidden' | PlaceDetent) => tops()[name]
    const settle = (state: SheetDrag, velocity: number, top: number) => {
        // iOS projects the release with the scroll deceleration rate, then
        // takes the nearest detent; a fast flick down past the lowest
        // detent dismisses a sheet that can be dismissed.
        const candidates = detents.filter((d) => d !== 'hidden' || onDismiss)
        const points = candidates.map(resting)
        let best =
            candidates[
                points.indexOf(
                    snapTarget(top, velocity, points, DECELERATION_NORMAL)
                )
            ]!
        if (
            best === 'hidden' &&
            !(velocity > 400 || top > resting('medium') + 80)
        ) {
            best = 'medium'
        }
        onDetent(best, velocity)
        // the flush inside onDetent already moved A; the release lands there
        onLanding?.(best, state.handle.release({ x: 0, y: velocity }))
    }
    const move = ({ translation }: GestureEvent) => {
        const state = drag.current
        if (!state) return
        const t = tops()
        const raw = state.startTop + translation.y
        const top =
            raw < t.large
                ? t.large - rubberBand(t.large - raw, 70)
                : !onDismiss && raw > t.collapsed
                  ? t.collapsed + rubberBand(raw - t.collapsed, 70)
                  : raw
        state.handle.move({ x: 0, y: top - state.startTop })
        shade?.jump(top)
    }
    /** The press never became a drag, or was taken away: the sheet stays. */
    const abandon = () => {
        const state = drag.current
        drag.current = null
        state?.handle.cancel()
    }
    const pan = usePan({
        axis: 'y',
        shouldReceive(target) {
            // text entry keeps its own pointer
            if (target.closest('input,textarea')) return false
            // a scrolled list keeps the finger (the scroll binding is G3)
            const body =
                element.current?.querySelector<HTMLElement>('[data-sheet-body]')
            return !(body && body.scrollTop > 0)
        },
        onPress() {
            const el = element.current
            if (!el) {
                pan.cancel()
                return
            }
            try {
                drag.current = {
                    handle: drive.take(el),
                    startTop:
                        el.getBoundingClientRect().top -
                        el.parentElement!.getBoundingClientRect().top,
                }
            } catch {
                // a refused take leaves the sheet where it is and declines
                // the gesture, so it holds no pointer in the arena ('owner')
                pan.cancel()
            }
        },
        onBegin: move,
        onChange: move,
        onEnd({ velocity }) {
            const state = drag.current
            drag.current = null
            if (!state) return
            const el = element.current!
            const top =
                el.getBoundingClientRect().top -
                el.parentElement!.getBoundingClientRect().top
            settle(state, velocity.y, top)
        },
        onCancel: abandon,
        onFail: abandon,
    })
    const sectionRef = useCallback(
        (node: HTMLDivElement | null) => {
            ref(node)
            pan.attach(node)
        },
        [ref, pan]
    )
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
            ref={sectionRef}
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
            <div className="ani-ios-sheet-body" data-sheet-body="">
                {children}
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

function shadeOf(top: number, medium: number, large: number): number {
    const t = (medium - top) / (medium - large)
    return Math.max(0, Math.min(1, t)) * 0.28
}

/**
 * Apple Maps: a detented search sheet over the map and a place card above it
 * that can be flicked away. Detents are real CSS tops; the drive holds the
 * sheet under the finger and the release velocity enters the layout spring.
 * The map shade is a core follower with the very same spring, so the two
 * engines move in lockstep without reading the DOM.
 */
export function IosMapsSheet({
    clock,
    className = '',
    places = MAPS_PLACES,
    defaultDetent = 'medium',
    onDetentChange,
}: IosMapsSheetProps) {
    const instance = useId()
    const [detent, setDetent] = useState<MapsDetent>(defaultDetent)
    const [place, setPlace] = useState<MapsPlace | null>(null)
    const [placeDetent, setPlaceDetent] = useState<PlaceDetent>('hidden')
    const root = useRef<HTMLDivElement | null>(null)
    const geometry = () => detentTops(root.current?.clientHeight ?? 758)
    const shade = useFollow(
        { top: 1e4 },
        {
            ...(clock && { clock }),
            spring: SHADE_SPRING,
            resolver: {
                top: (v: number) => {
                    const g = geometry()
                    return {
                        key: 'opacity',
                        value: String(shadeOf(v, g.medium, g.large)),
                    }
                },
            },
        }
    )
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
                    onDetent={(next) => {
                        setDetent(next)
                        onDetentChange?.(next)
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
}: {
    root: { current: HTMLDivElement | null }
    detent: MapsDetent
    place: MapsPlace | null
    placeDetent: PlaceDetent
    places: readonly MapsPlace[]
    shade: ReturnType<typeof useFollow<{ top: number }>>
    geometry: () => {
        large: number
        medium: number
        collapsed: number
        hidden: number
    }
    onDetent: (detent: MapsDetent) => void
    onPlace: (place: MapsPlace | null) => void
    onPlaceDetent: (detent: PlaceDetent) => void
}) {
    const group = useLayoutGroup()
    const opener = useRef<HTMLElement | null>(null)
    const placeClose = useRef<HTMLButtonElement | null>(null)
    /** The shade follows whichever sheet is highest, on the layout spring. */
    const aim = (top: number, velocity: number) => {
        void shade.follower.set({ top }, { velocity: { top: velocity } })
    }
    const g = geometry
    // StrictMode (development) replaces the follower once after mount: the
    // pose goes onto whichever follower is current, so the effect keys on it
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
            <Sheet
                detent={detent}
                detents={['collapsed', 'medium', 'large']}
                onDetent={mainDetent}
                shade={{
                    jump: (top) => !place && shade.follower.jump({ top }),
                }}
                label="Search sheet"
                head={
                    <div
                        className="ani-ios-sheet-search"
                        style={{ display: 'flex' }}
                    >
                        <Glyph name="search" size={18} />
                        <span>Search Maps</span>
                        <Glyph name="mic" size={18} />
                        <i className="ani-ios-sheet-avatar">JA</i>
                    </div>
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
            </Sheet>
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
