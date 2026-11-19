'use client'

import { ani, defaultClock, timing } from '@freestylejs/ani-core'
import type { LayoutDriveHandle, LayoutMotion } from '@freestylejs/ani-layout'
import { useFollow } from '@freestylejs/ani-react'
import { usePan, usePinch, useTap } from '@freestylejs/ani-react/gesture'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutGroup,
    usePresence,
} from '@freestylejs/ani-react/layout'
import {
    type CSSProperties,
    type KeyboardEvent as ReactKeyboardEvent,
    useCallback,
    useId,
    useRef,
    useState,
} from 'react'
import { Glyph, IosDevice } from './device'
import {
    DISMISS,
    type DismissBox,
    type DismissHold,
    IDENTITY,
    ViewerGesture,
    ZOOM_SETTLE_SECONDS,
    type ZoomValues,
    zoomValues,
} from './photo_gesture'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

export interface IosPhoto {
    readonly id: string
    readonly src: string
    /** Intrinsic pixel size. Both boxes reserve this aspect before decode. */
    readonly width: number
    readonly height: number
    readonly alt: string
    readonly date: string
    readonly place?: string | undefined
}
export interface IosPhotosProps extends IosMotionProps {
    readonly photos?: readonly IosPhoto[] | undefined
    readonly onOpenChange?: ((id: string | null) => void) | undefined
}

const UNSPLASH = 'https://images.unsplash.com/photo-'
/** Same URL in grid and viewer: the zoom is one decoded bitmap, never a swap. */
function photo(
    id: string,
    unsplash: string,
    w: number,
    h: number,
    alt: string,
    date: string,
    place?: string
): IosPhoto {
    return {
        id,
        src: `${UNSPLASH}${unsplash}?w=${w}&h=${h}&fit=crop&auto=format&q=72`,
        width: w,
        height: h,
        alt,
        date,
        place,
    }
}
/** Public Unsplash photographs (Unsplash License), cropped to fixed sizes. */
export const PHOTOS: readonly IosPhoto[] = [
    photo(
        'lake',
        '1501785888041-af3ef285b470',
        720,
        960,
        'Mountain lake at dawn',
        'Today 07:12',
        'Lago di Braies'
    ),
    photo(
        'peaks',
        '1506905925346-21bda4d32df4',
        960,
        640,
        'Peaks above the clouds',
        'Today 06:48',
        'Dolomites'
    ),
    photo(
        'valley',
        '1469474968028-56623f02e42e',
        720,
        1080,
        'Sunlit valley',
        'Yesterday',
        'Yosemite'
    ),
    photo(
        'fog',
        '1470071459604-3b5ec3a7fe05',
        960,
        720,
        'Fog over the hills',
        'Yesterday',
        'Black Forest'
    ),
    photo(
        'forest',
        '1441974231531-c6227db76b6e',
        720,
        960,
        'Light through the forest',
        'Monday',
        'Olympic Peninsula'
    ),
    photo(
        'path',
        '1447752875215-b2761acb3c5d',
        720,
        1280,
        'Forest path',
        'Monday'
    ),
    photo(
        'road',
        '1500530855697-b586d89ba3ee',
        960,
        640,
        'Desert road',
        'Sunday',
        'Monument Valley'
    ),
    photo(
        'mirror',
        '1493246507139-91e8fad9978e',
        960,
        960,
        'Mirror lake',
        'Sunday',
        'Banff'
    ),
    photo(
        'stars',
        '1519681393784-d120267933ba',
        720,
        960,
        'Stars over a ridge',
        'Saturday',
        'Mount Cook'
    ),
    photo(
        'meadow',
        '1472214103451-9374bd1c798e',
        960,
        720,
        'Green meadow',
        'Saturday'
    ),
    photo(
        'ridge',
        '1426604966848-d7adac402bff',
        960,
        640,
        'Mountain ridge',
        '12 Nov'
    ),
    photo(
        'tulips',
        '1490750967868-88aa4486c946',
        720,
        960,
        'Tulips',
        '12 Nov',
        'Keukenhof'
    ),
    photo(
        'beach',
        '1507525428034-b723cf961d3e',
        960,
        640,
        'Turquoise beach',
        '9 Nov',
        'Maldives'
    ),
    photo(
        'falls',
        '1433086966358-54859d0ed716',
        720,
        1080,
        'Waterfall',
        '9 Nov',
        'Iceland'
    ),
    photo(
        'field',
        '1465146344425-f00d5f5c8f07',
        960,
        720,
        'Wildflower field',
        '8 Nov'
    ),
    photo('tree', '1502082553048-f009c37129b9', 720, 960, 'Lone tree', '8 Nov'),
    photo(
        'cat',
        '1514888286974-6c03e2ca1dba',
        720,
        720,
        'Cat in the sun',
        '2 Nov'
    ),
    photo('dog', '1543466835-00a7907e9de1', 720, 960, 'Dog portrait', '2 Nov'),
    photo(
        'kitten',
        '1518791841217-8f162f1e1131',
        960,
        720,
        'Curious kitten',
        '1 Nov'
    ),
    photo(
        'city',
        '1477959858617-67f85cf4f1df',
        960,
        640,
        'City at dusk',
        '28 Oct',
        'Chicago'
    ),
    photo(
        'skyline',
        '1480714378408-67cf0d13bc1b',
        720,
        1080,
        'Skyline',
        '28 Oct',
        'New York'
    ),
    photo(
        'street',
        '1449824913935-59a10b8d2000',
        960,
        720,
        'Street from above',
        '27 Oct'
    ),
    photo(
        'coffee',
        '1495474472287-4d71bcdd2085',
        720,
        960,
        'Morning coffee',
        '26 Oct'
    ),
    photo(
        'table',
        '1504674900247-0877df9cc836',
        960,
        720,
        'Dinner table',
        '25 Oct'
    ),
]

/** Zoom spring: perceptual 0.42 s with a hint of bounce, like the native photo zoom. */
const ZOOM: LayoutMotion = { type: 'spring', duration: 0.42, bounce: 0.12 }
const DIM_SPRING = { duration: 0.42, bounce: 0 }
/** Follower tolerance of the viewer's dim and zoom (opacity and scale units). */
const FINE = { position: 0.001, speed: 0.001 }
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
    exit: ani({ to: { opacity: 0 }, duration: 0.24, timing: timing.easeOut() }),
}

const CSS = `${BASE_CSS}
.ani-ios.ani-ios-photos{position:absolute;inset:0;background:#000;color:#fff;font-size:15px;container-type:size;user-select:none;-webkit-user-select:none}
.ani-ios-photos-scroll{position:absolute;inset:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;padding:112px 0 104px}
.ani-ios-photos-scroll::-webkit-scrollbar{display:none}
.ani-ios-photos-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px}
.ani-ios-photos-cell{position:relative;aspect-ratio:1;background:#111}
.ani-ios-photos-cell[data-active]{z-index:2}
.ani-ios-photos-thumb{position:absolute;inset:0;display:block;width:100%;height:100%;padding:0;border:0;margin:0;overflow:hidden;background:#1c1c1e;cursor:zoom-in}
.ani-ios-photos-thumb:focus-visible{outline-offset:-3px!important}
.ani-ios-photos-bitmap{position:absolute;display:block;max-width:none;user-select:none;-webkit-user-drag:none;pointer-events:none}
.ani-ios-photos-header{position:absolute;z-index:5;top:0;left:0;right:0;padding:56px 16px 16px;display:flex;align-items:flex-end;justify-content:space-between;background:linear-gradient(#000e 20%,#0000);pointer-events:none}
.ani-ios-photos-header h2{margin:0;font-size:30px;line-height:34px;font-weight:700;letter-spacing:-.6px}
.ani-ios-photos-header p{margin:2px 0 0;color:#ffffffa0;font-size:13px;font-weight:500}
.ani-ios-photos-pill{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px;border-radius:16px;background:#ffffff26;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);font-size:15px;font-weight:600;color:#fff}
.ani-ios-photos-footer{position:absolute;z-index:5;left:0;right:0;bottom:0;padding:16px 16px 34px;display:flex;align-items:center;justify-content:space-between;gap:10px;background:linear-gradient(#0000,#000d 55%);pointer-events:none}
.ani-ios-photos-segments{display:flex;padding:3px;border-radius:20px;background:#2c2c2ecc;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);font-size:13px;font-weight:600}
.ani-ios-photos-segments span{padding:7px 13px;border-radius:17px;color:#ffffffb0}
.ani-ios-photos-segments span[data-on]{background:#636366;color:#fff}
.ani-ios-photos-round{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#2c2c2ecc;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px)}
.ani-ios-photos-viewer{position:absolute;inset:0;z-index:10;outline:none}
.ani-ios-photos-viewer[data-exiting]{pointer-events:none}
.ani-ios-photos-viewer[data-exiting] *{pointer-events:none!important}
.ani-ios-photos-backdrop,.ani-ios-photos-dim{position:absolute;inset:0}
.ani-ios-photos-dim{background:#000}
.ani-ios-photos-stage{position:absolute;inset:0;cursor:grab}
.ani-ios-photos-stage:active{cursor:grabbing}
.ani-ios-photos-crop{--fit-w:min(100cqw,calc(100cqh * var(--a)));--fit-h:calc(var(--fit-w) / var(--a));position:absolute;left:calc(50% - var(--fit-w) * var(--drag-s,1) / 2);top:calc(50% - var(--fit-h) * var(--drag-s,1) / 2);width:calc(var(--fit-w) * var(--drag-s,1));height:calc(var(--fit-h) * var(--drag-s,1));overflow:hidden;background:#1c1c1e}
.ani-ios-photos-crop[data-zoomed]{overflow:visible;background:none}
.ani-ios-photos-crop .ani-ios-photos-bitmap{left:0;top:0;width:100%;height:100%;transform-origin:0 0}
.ani-ios-photos-chrome,.ani-ios-photos-chrome-inner{position:absolute;inset:0;pointer-events:none}
.ani-ios-photos-topbar,.ani-ios-photos-toolbar{pointer-events:auto}
.ani-ios-photos-topbar{position:absolute;left:0;right:0;top:0;padding:52px 12px 12px;display:grid;grid-template-columns:44px 1fr 44px;align-items:center;background:linear-gradient(#000c,#0000)}
.ani-ios-photos-topbar button,.ani-ios-photos-toolbar button{display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:22px;background:#ffffff1f;color:#fff;cursor:pointer;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
.ani-ios-photos-title{text-align:center;line-height:1.2}
.ani-ios-photos-title strong{display:block;font-size:15px;font-weight:600}
.ani-ios-photos-title span{font-size:12px;color:#ffffffa8}
.ani-ios-photos-toolbar{position:absolute;left:0;right:0;bottom:0;padding:14px 18px 36px;display:flex;justify-content:space-between;background:linear-gradient(#0000,#000c)}
@media (prefers-reduced-motion:reduce){.ani-ios-photos-stage{cursor:default}}
`

function coverStyle(photo: IosPhoto): CSSProperties {
    const a = photo.width / photo.height
    return a >= 1
        ? {
              height: '100%',
              width: `${a * 100}%`,
              top: 0,
              left: `${(1 - a) * 50}%`,
          }
        : {
              width: '100%',
              height: `${100 / a}%`,
              left: 0,
              top: `${(1 - 1 / a) * 50}%`,
          }
}

function Thumb({
    photo,
    onOpen,
    clock,
}: { photo: IosPhoto; onOpen: () => void } & IosMotionProps) {
    const hold = usePresence(HOLD, { clock })
    const crop = useLayout<HTMLButtonElement>({
        layoutId: `crop-${photo.id}`,
        radius: false,
        ref: hold.ref,
    })
    const bitmap = useLayout<HTMLImageElement>({
        layoutId: `bitmap-${photo.id}`,
        radius: false,
    })
    return (
        <button
            ref={crop}
            type="button"
            style={hold.style}
            className="ani-ios-photos-thumb"
            data-photo-thumb={photo.id}
            aria-label={`${photo.alt}, ${photo.date}`}
            onClick={onOpen}
        >
            <img
                ref={bitmap}
                className="ani-ios-photos-bitmap"
                src={photo.src}
                alt=""
                width={photo.width}
                height={photo.height}
                draggable={false}
                style={coverStyle(photo)}
            />
        </button>
    )
}

/** The zoom's settle: the viewer's 0.42 s, critically damped (UIScrollView's zoom bounce does not overshoot). */
const ZOOM_SPRING = { duration: ZOOM_SETTLE_SECONDS, bounce: 0 }

/** One `+` or `-` key press zooms by this factor. */
const KEY_ZOOM = 2
const VIEWER_KEYS: Readonly<Record<string, 'close' | 'in' | 'out' | 'fit'>> = {
    Escape: 'close',
    '+': 'in',
    '=': 'in',
    '-': 'out',
    '0': 'fit',
}

function rectOf(element: Element | null): DismissBox {
    const { left, top, width, height } = element
        ? element.getBoundingClientRect()
        : { left: 0, top: 0, width: 1, height: 1 }
    return { left, top, width, height }
}

function Viewer({
    photo,
    onClose,
    clock,
}: { photo: IosPhoto; onClose: () => void } & IosMotionProps) {
    // the bed's clock, explicitly: a bed nested in another group keeps it (§9.6)
    const options = { clock }
    const group = useLayoutGroup()
    const drive = useLayoutDrive()
    const hold = usePresence(HOLD, options)
    const backdrop = usePresence(FADE, options)
    const fade = usePresence(FADE, options)
    const stageEl = useRef<HTMLDivElement | null>(null)
    const cropEl = useRef<HTMLDivElement | null>(null)
    const follow = {
        clock,
        spring: DIM_SPRING,
        tolerance: FINE,
    }
    const dim = useFollow({ opacity: 1 }, follow)
    const chrome = useFollow({ opacity: 1 }, follow)
    const zoom = useFollow<ZoomValues>(zoomValues(IDENTITY), {
        clock,
        spring: ZOOM_SPRING,
        tolerance: FINE,
    })
    const bitmap = useLayout<HTMLImageElement>({
        layoutId: `bitmap-${photo.id}`,
        radius: false,
        ref: zoom.ref,
    })
    const chromeVisible = useRef(true)
    const closing = useRef(false)
    // the gesture outlives renders: it reads the latest drive, group and
    // followers (a Suspense reveal re-creates a follower)
    const live = useRef({ drive, group, zoom: zoom.follower, dim, clock })
    live.current = { drive, group, zoom: zoom.follower, dim, clock }
    const showChrome = (visible: boolean) => {
        chromeVisible.current = visible
        void chrome.follower.set({ opacity: visible ? 1 : 0 })
    }
    const showChromeRef = useRef(showChrome)
    showChromeRef.current = showChrome
    /**
     * One controller per mounted viewer: made in the commit and disposed at
     * unmount. Disposal is terminal, so a recognizer terminal that a deferred
     * detach delivers afterwards moves nothing; StrictMode's effect replay
     * makes a fresh controller.
     */
    const gesture = useRef<ViewerGesture | null>(null)
    useCommitEffect(() => {
        const controller = new ViewerGesture({
            measure: () => ({
                box: rectOf(cropEl.current),
                stage: rectOf(stageEl.current),
            }),
            hold: () => holdPhoto(),
            get zoom() {
                return live.current.zoom
            },
            zoomed: (on) => cropEl.current?.toggleAttribute('data-zoomed', on),
            get clock() {
                return live.current.clock ?? defaultClock
            },
        })
        gesture.current = controller
        return () => controller.dispose()
    }, [])
    const close = () => {
        if (closing.current) return
        closing.current = true
        // the photo flies home from its fitted box
        gesture.current?.reset()
        onClose()
    }
    const closeRef = useRef(close)
    closeRef.current = close
    /**
     * Holds the unzoomed photo for a dismiss drag: the drive keeps the box
     * under the grip while the drag shrinks its real CSS size, so the return
     * handoff starts from the box actually drawn, with the release velocity.
     * A refused take (for example under an unsupported ancestor) leaves the
     * photo where it is, and the press declines the Pan (D-G42).
     */
    function holdPhoto(): DismissHold | null {
        const element = cropEl.current
        if (!element) return null
        let handle: LayoutDriveHandle
        try {
            handle = live.current.drive.take(element)
        } catch {
            return null
        }
        let dragged = false
        return {
            place(frame) {
                if (!dragged) {
                    dragged = true
                    showChromeRef.current(false)
                }
                element.style.setProperty('--drag-s', frame.scale.toFixed(4))
                handle.move(frame.offset)
                live.current.dim.follower.jump({
                    opacity: 1 - DISMISS.dim * frame.progress,
                })
            },
            end(outcome, velocity) {
                if (outcome === 'abandon') {
                    handle.cancel()
                    return
                }
                if (outcome === 'dismiss') {
                    // The landing velocity enters once, through the drive;
                    // the layoutId handoff then carries the released node's
                    // motion.
                    handle.release(velocity)
                    closeRef.current()
                    return
                }
                // Not dismissed: the size returns through a layout flush, the
                // origin lands with the release velocity.
                if (element.style.getPropertyValue('--drag-s') !== '') {
                    void live.current.group.update(() =>
                        element.style.removeProperty('--drag-s')
                    )
                }
                if (velocity.x === 0 && velocity.y === 0) handle.cancel()
                else handle.release(velocity)
                void live.current.dim.follower.set({ opacity: 1 })
                showChromeRef.current(true)
            },
        }
    }
    // a closing viewer no longer takes the photo
    const receive = () => !closing.current
    const pinch = usePinch({
        shouldReceive: receive,
        onBegin: (event) => gesture.current?.pinchBegin(event),
        onChange: (event) => gesture.current?.pinchChange(event),
        onEnd: (event) => gesture.current?.pinchEnd(event),
        onCancel: () => gesture.current?.pinchCancel(),
    })
    const pan = usePan({
        simultaneousWith: [pinch],
        shouldReceive: receive,
        onPress() {
            // a photo that cannot be held declines the press: one 'owner'
            // failure, no capture, no click suppression (D-G42)
            if (gesture.current?.press() === false) pan.cancel()
        },
        onBegin: (event) => gesture.current?.panBegin(event),
        onChange: (event) => gesture.current?.panChange(event),
        onEnd: (event) => gesture.current?.panEnd(event),
        onCancel: () => gesture.current?.panCancel(),
        onFail: () => gesture.current?.panFail(),
    })
    const doubleTap = useTap({
        taps: 2,
        shouldReceive: receive,
        onRecognize: (event) => gesture.current?.doubleTap(event.point),
    })
    // a single tap toggles the chrome once it is not the first of a double
    const singleTap = useTap({
        requireFailureOf: [doubleTap],
        shouldReceive: receive,
        onRecognize: () => showChrome(!chromeVisible.current),
    })
    const stageRef = useCallback(
        (element: HTMLDivElement | null) => {
            stageEl.current = element
            pan.attach(element)
            pinch.attach(element)
            doubleTap.attach(element)
            singleTap.attach(element)
        },
        [pan, pinch, doubleTap, singleTap]
    )
    const cropRef = useCallback(
        (element: HTMLDivElement | null) => {
            cropEl.current = element
            hold.ref(element)
        },
        [hold.ref]
    )
    const crop = useLayout<HTMLDivElement>({
        layoutId: `crop-${photo.id}`,
        radius: false,
        ref: cropRef,
    })
    /** The non-drag path: Escape closes; `+` (or `=`), `-` and `0` zoom about the centre. */
    const onKeyDown = (event: ReactKeyboardEvent) => {
        const act = VIEWER_KEYS[event.key]
        if (!act) return
        event.preventDefault()
        if (act === 'close') {
            event.stopPropagation()
            close()
        } else if (act === 'fit') gesture.current?.fit()
        else gesture.current?.zoomBy(act === 'in' ? KEY_ZOOM : 1 / KEY_ZOOM)
    }
    const back = useRef<HTMLButtonElement | null>(null)
    // Focus enters the viewer in the opening commit, also when a closing
    // viewer is caught again: focus left inside the departing thumb would
    // keep the pair from animating (§8 of the layout contract).
    useCommitEffect(() => {
        if (!hold.isPresent) return
        closing.current = false
        back.current?.focus({ preventScroll: true })
    }, [hold.isPresent])
    return (
        <div
            className="ani-ios-photos-viewer"
            role="dialog"
            aria-modal="true"
            aria-label={photo.alt}
            data-photo-viewer={photo.id}
            // a closing viewer no longer takes input: the grid under it can
            // catch the flying photo again (an interruptible transition)
            data-exiting={hold.isPresent ? undefined : ''}
            onKeyDown={onKeyDown}
        >
            <div
                ref={backdrop.ref}
                style={backdrop.style}
                className="ani-ios-photos-backdrop"
            >
                <div
                    ref={dim.ref}
                    style={dim.style}
                    className="ani-ios-photos-dim"
                />
            </div>
            <div
                ref={stageRef}
                className="ani-ios-photos-stage"
                data-photo-stage=""
            >
                <div
                    ref={crop}
                    style={
                        {
                            ...hold.style,
                            '--a': photo.width / photo.height,
                        } as CSSProperties
                    }
                    className="ani-ios-photos-crop"
                    data-photo-crop={photo.id}
                >
                    <img
                        ref={bitmap}
                        style={zoom.style}
                        className="ani-ios-photos-bitmap"
                        src={photo.src}
                        alt={photo.alt}
                        width={photo.width}
                        height={photo.height}
                        decoding="sync"
                        draggable={false}
                    />
                </div>
            </div>
            <div
                ref={fade.ref}
                style={fade.style}
                className="ani-ios-photos-chrome"
            >
                <div
                    ref={chrome.ref}
                    style={chrome.style}
                    className="ani-ios-photos-chrome-inner"
                >
                    <div className="ani-ios-photos-topbar">
                        <button
                            ref={back}
                            type="button"
                            aria-label="Back to Recents"
                            onClick={close}
                        >
                            <Glyph
                                name="chevron-left"
                                size={22}
                                strokeWidth={2.4}
                            />
                        </button>
                        <div className="ani-ios-photos-title">
                            <strong>{photo.place ?? 'Recents'}</strong>
                            <span>{photo.date}</span>
                        </div>
                        <button type="button" aria-label="More">
                            <Glyph name="ellipsis" size={22} strokeWidth={3} />
                        </button>
                    </div>
                    <div className="ani-ios-photos-toolbar">
                        <button type="button" aria-label="Share">
                            <Glyph name="share" />
                        </button>
                        <button type="button" aria-label="Favourite">
                            <Glyph name="heart" />
                        </button>
                        <button type="button" aria-label="Info">
                            <Glyph name="info" />
                        </button>
                        <button type="button" aria-label="Delete">
                            <Glyph name="trash" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}

/**
 * Photos grid → viewer. One decoded bitmap per photo travels between a
 * square crop and its aspect-fit box (crop and bitmap are separate shared
 * participants). In the viewer, a full-screen stage takes the gestures
 * (`photo_gesture`): a pinch zooms about its focal, a zoomed photo pans with
 * UIScrollView's band and momentum, a double tap zooms toward the tapped
 * point, a single tap toggles the chrome, and a drag of the unzoomed photo
 * dismisses it: the drive holds the crop under the grip while the drag
 * shrinks its real CSS size, so the return handoff starts from the box
 * actually drawn, with the release velocity.
 */
export function IosPhotos({
    clock,
    className = '',
    photos = PHOTOS,
    onOpenChange,
}: IosPhotosProps) {
    if (
        photos.length === 0 ||
        new Set(photos.map((p) => p.id)).size !== photos.length
    )
        throw new TypeError('Photos need distinct ids and at least one photo.')
    const instance = useId()
    const [open, setOpen] = useState<string | null>(null)
    const [active, setActive] = useState<string | null>(null)
    const root = useRef<HTMLDivElement | null>(null)
    const current = photos.find((p) => p.id === open) ?? null
    const change = (id: string | null) => {
        setOpen(id)
        if (id) setActive(id)
        onOpenChange?.(id)
    }
    return (
        <LayoutGroup id={`ios-photos-${instance}`} clock={clock} motion={ZOOM}>
            <style>{CSS}</style>
            <IosDevice
                appearance="dark"
                background="#000"
                label="Photos"
                className={className}
            >
                <div
                    ref={root}
                    className="ani-ios ani-ios-photos"
                    data-ios-photos=""
                >
                    <div
                        className="ani-ios-photos-scroll"
                        inert={open !== null}
                    >
                        <div className="ani-ios-photos-grid">
                            {photos.map((p) => (
                                <div
                                    className="ani-ios-photos-cell"
                                    key={p.id}
                                    data-active={
                                        active === p.id ? '' : undefined
                                    }
                                >
                                    <AnimatePresence
                                        initial={false}
                                        mode="popLayout"
                                    >
                                        {open !== p.id && (
                                            <Thumb
                                                key={p.id}
                                                photo={p}
                                                clock={clock}
                                                onOpen={() => change(p.id)}
                                            />
                                        )}
                                    </AnimatePresence>
                                </div>
                            ))}
                        </div>
                    </div>
                    <header
                        className="ani-ios-photos-header"
                        inert={open !== null}
                    >
                        <div>
                            <h2>Recents</h2>
                            <p>{photos.length} Photos</p>
                        </div>
                        <span className="ani-ios-photos-pill">Select</span>
                    </header>
                    <footer
                        className="ani-ios-photos-footer"
                        inert={open !== null}
                        aria-hidden="true"
                    >
                        <span className="ani-ios-photos-round">
                            <Glyph name="search" size={20} />
                        </span>
                        <span className="ani-ios-photos-segments">
                            <span>Years</span>
                            <span>Months</span>
                            <span data-on="">All</span>
                        </span>
                        <span className="ani-ios-photos-round">
                            <Glyph name="ellipsis" size={20} strokeWidth={3} />
                        </span>
                    </footer>
                    <AnimatePresence
                        initial={false}
                        onExitComplete={(key) => {
                            setActive((value) => (value === key ? null : value))
                            root.current
                                ?.querySelector<HTMLElement>(
                                    `[data-photo-thumb="${key}"]`
                                )
                                ?.focus({ preventScroll: true })
                        }}
                    >
                        {current && (
                            <Viewer
                                key={current.id}
                                photo={current}
                                clock={clock}
                                onClose={() => change(null)}
                            />
                        )}
                    </AnimatePresence>
                </div>
            </IosDevice>
        </LayoutGroup>
    )
}
