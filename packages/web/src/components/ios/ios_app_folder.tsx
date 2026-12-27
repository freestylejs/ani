'use client'

import { useTap } from '@freestylejs/ani-react/gesture'
import { useAniEngine } from '@freestylejs/ani-react/next'
import {
    type CSSProperties,
    type KeyboardEvent,
    type ReactNode,
    useCallback,
    useRef,
    useState,
} from 'react'
import { Glyph, type GlyphName } from './device'
import { FolderEngine } from './folder/folder_engine'
import {
    COLUMNS,
    LABEL_GAP,
    LABEL_HEIGHT,
    PAGE,
} from './folder/folder_geometry'
import { BASE_CSS, type IosMotionProps, useCommitEffect } from './shared'

export interface IosFolderItem {
    readonly id: string
    readonly label: string
    readonly iconSrc?: string | undefined
    readonly icon?: ReactNode
}
export interface IosAppFolderProps extends IosMotionProps {
    readonly title?: string | undefined
    readonly items?: readonly IosFolderItem[] | undefined
    readonly open?: boolean | undefined
    readonly defaultOpen?: boolean | undefined
    readonly onOpenChange?: ((open: boolean) => void) | undefined
    readonly onSelect?: ((item: IosFolderItem) => void) | undefined
}
const APPLE = 'https://cdsassets.apple.com/live/7WUAS350/images/pro-apps/'
const PRODUCTIVITY =
    'https://www.apple.com/v/apple-creator-studio/a/images/overview/productivity/icon_productivity_apps__b2b3py4v9vpy_large_2x.png'
function ProductivityIcon({ x }: { x: number }) {
    return (
        <svg viewBox={`${x} 0 108 108`} aria-hidden="true">
            <image href={PRODUCTIVITY} width="480" height="108" />
        </svg>
    )
}
export const CREATOR_APPS: readonly IosFolderItem[] = [
    {
        id: 'pixelmator',
        label: 'Pixelmator Pro',
        iconSrc: `${APPLE}creator-studio-pixelmator-pro-4-4-app-icon.png`,
    },
    {
        id: 'final-cut',
        label: 'Final Cut Pro',
        iconSrc: `${APPLE}creator-studio-final-cut-pro-12-4-app-icon.png`,
    },
    {
        id: 'logic',
        label: 'Logic Pro',
        iconSrc: `${APPLE}creator-studio-logic-pro-12-4-app-icon.png`,
    },
    { id: 'pages', label: 'Pages', icon: <ProductivityIcon x={124} /> },
    { id: 'keynote', label: 'Keynote', icon: <ProductivityIcon x={0} /> },
    {
        id: 'compressor',
        label: 'Compressor',
        iconSrc: `${APPLE}creator-studio-compressor-5-4-app-icon.png`,
    },
    { id: 'freeform', label: 'Freeform', icon: <ProductivityIcon x={372} /> },
    { id: 'numbers', label: 'Numbers', icon: <ProductivityIcon x={248} /> },
]
/** A Home Screen app around the folder: decoration, drawn as an iOS icon. */
interface HomeApp {
    readonly label: string
    readonly glyph: GlyphName
    readonly ink: string
    readonly paint: string
}
const HOME: readonly HomeApp[] = [
    {
        label: 'Mail',
        glyph: 'envelope',
        ink: '#fff',
        paint: 'linear-gradient(#1ea1ff,#0a5bdc)',
    },
    {
        label: 'Clock',
        glyph: 'timer',
        ink: '#fff',
        paint: 'linear-gradient(#2b2b2e,#0b0b0c)',
    },
    {
        label: 'Maps',
        glyph: 'location',
        ink: '#fff',
        paint: 'linear-gradient(#5fd27a,#1f9d57)',
    },
    {
        label: 'Health',
        glyph: 'heart',
        ink: '#ff2d55',
        paint: 'linear-gradient(#fff,#f1f1f4)',
    },
    {
        label: 'Reminders',
        glyph: 'bell',
        ink: '#ff9500',
        paint: 'linear-gradient(#fff,#f1f1f4)',
    },
    {
        label: 'Voice Memos',
        glyph: 'mic',
        ink: '#ff3b30',
        paint: 'linear-gradient(#2b2b2e,#0b0b0c)',
    },
    {
        label: 'Tips',
        glyph: 'star',
        ink: '#fff',
        paint: 'linear-gradient(#ffd84d,#ff9f0a)',
    },
    {
        label: 'Fitness',
        glyph: 'walk',
        ink: '#a6ff00',
        paint: 'linear-gradient(#2b2b2e,#0b0b0c)',
    },
    {
        label: 'Magnifier',
        glyph: 'search',
        ink: '#fff',
        paint: 'linear-gradient(#5ac8fa,#007aff)',
    },
    {
        label: 'Files',
        glyph: 'copy',
        ink: '#fff',
        paint: 'linear-gradient(#4fb3ff,#1877f2)',
    },
]
/** The folder's cell among the Home Screen apps. */
const FOLDER_AT = 7
const DOCK: readonly HomeApp[] = [
    {
        label: 'Phone',
        glyph: 'phone',
        ink: '#fff',
        paint: 'linear-gradient(#6be37f,#21b14a)',
    },
    {
        label: 'Music',
        glyph: 'play',
        ink: '#fff',
        paint: 'linear-gradient(#ff6a7d,#fa233b)',
    },
    {
        label: 'Podcasts',
        glyph: 'mic',
        ink: '#fff',
        paint: 'linear-gradient(#d68cff,#8a3ffc)',
    },
    {
        label: 'Search',
        glyph: 'search',
        ink: '#fff',
        paint: 'linear-gradient(#8e8e93,#48484a)',
    },
]

const CSS = `${BASE_CSS}
.ani-ios-home{width:100%;height:100%;min-height:560px;overflow:hidden;container-type:inline-size;color:#fff;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.ani-home-wallpaper{position:absolute;inset:0;background:radial-gradient(120% 80% at 12% 8%,#ffb36b 0%,transparent 55%),radial-gradient(110% 90% at 92% 18%,#ff6fa5 0%,transparent 58%),radial-gradient(120% 90% at 30% 100%,#5b6cff 0%,transparent 62%),linear-gradient(160deg,#ff8f6b,#a45cff 55%,#3a59f5)}
.ani-home-grid{position:relative;display:grid;grid-template-columns:repeat(4,64px);justify-content:space-between;row-gap:26px;padding:64px 26px 0}
.ani-home-app,.ani-home-cell{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}
.ani-home-icon{width:60px;height:60px;border-radius:22.37%;display:grid;place-items:center;box-shadow:0 1px 2px #0000001f}
.ani-home-icon svg{width:52%;height:52%}
.ani-home-app:active .ani-home-icon{filter:brightness(.72)}
.ani-home-label{font-size:12px;line-height:14px;letter-spacing:-.1px;white-space:nowrap;text-shadow:0 1px 3px #00000040}
.ani-home-folder{position:relative;display:block;width:60px;height:60px;padding:0;border:0;border-radius:22.37%;background:transparent;cursor:pointer;outline:none}
.ani-home-folder:focus-visible{outline:3px solid #fff;outline-offset:3px}
.ani-home-dock{position:absolute;left:10px;right:10px;bottom:12px;height:90px;border-radius:32px;display:flex;align-items:center;justify-content:space-around;padding:0 14px;background:#ffffff40;-webkit-backdrop-filter:blur(30px) saturate(1.8);backdrop-filter:blur(30px) saturate(1.8)}
.ani-home-dock .ani-home-label{display:none}
@container (min-width: 700px){
.ani-home-grid{grid-template-columns:repeat(6,84px);justify-content:space-evenly;row-gap:34px;padding:76px 7% 0}
.ani-home-icon,.ani-home-folder{width:72px;height:72px}
.ani-home-label{font-size:13px;line-height:16px}
.ani-home-dock{left:50%;right:auto;transform:translateX(-50%);height:96px;border-radius:30px;gap:22px;padding:0 18px}
}
.ani-folder-dim{position:absolute;inset:0;z-index:2;visibility:hidden;opacity:0;pointer-events:none;background:#1c1c3014;-webkit-backdrop-filter:blur(26px) saturate(1.5);backdrop-filter:blur(26px) saturate(1.5)}
.ani-folder-surface{position:absolute;inset:0 auto auto 0;z-index:3;display:block;margin:0;padding:0;border:0;max-width:none;max-height:none;overflow:visible;color:#fff;width:var(--side,300px);height:var(--side,300px);transform-origin:0 0;visibility:hidden;outline:none;background:#ffffff3d;-webkit-backdrop-filter:blur(30px) saturate(1.8);backdrop-filter:blur(30px) saturate(1.8)}
.ani-folder-surface:not([data-open]){pointer-events:none}
.ani-ios-home:has(.ani-home-folder:active) .ani-folder-surface:not([data-open])::after{content:"";position:absolute;inset:0;border-radius:inherit;background:#00000047;pointer-events:none}
.ani-folder-surface:modal{position:fixed}
.ani-folder-surface::backdrop{background:transparent}
.ani-folder-title{position:absolute;left:-50%;right:-50%;bottom:100%;margin:0 0 22px;text-align:center;font-size:30px;line-height:36px;font-weight:700;letter-spacing:-.5px;opacity:0;pointer-events:none;text-shadow:0 1px 6px #00000033}
.ani-folder-app{position:absolute;left:calc(var(--pad) + var(--col) * var(--pitch));top:calc(var(--pad) + var(--row) * var(--pitch));width:var(--pitch);height:var(--pitch);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${LABEL_GAP}px;padding:0;border:0;background:none;color:#fff;cursor:pointer;outline:none}
.ani-folder-icon{display:block;width:var(--icon);height:var(--icon);flex:none;border-radius:22.37%;overflow:hidden}
.ani-folder-icon img,.ani-folder-icon svg{display:block;width:100%;height:100%;object-fit:cover}
.ani-folder-app:active .ani-folder-icon{filter:brightness(.72)}
.ani-folder-app:focus-visible .ani-folder-icon{outline:3px solid #fff;outline-offset:3px}
.ani-folder-label{display:block;max-width:100%;height:${LABEL_HEIGHT}px;font-size:12px;line-height:${LABEL_HEIGHT}px;letter-spacing:-.1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0;text-shadow:0 1px 3px #00000040}
.ani-folder-fallback{display:grid;place-items:center;width:100%;height:100%;background:#26333d;color:#fff;font-weight:600}
`

function HomeIcon({ app }: { app: HomeApp }) {
    return (
        <span className="ani-home-app">
            <span
                className="ani-home-icon"
                style={{ background: app.paint, color: app.ink }}
            >
                <Glyph name={app.glyph} size={30} strokeWidth={2} />
            </span>
            <span className="ani-home-label">{app.label}</span>
        </span>
    )
}

function AppIcon({ item }: { item: IosFolderItem }) {
    return (
        <span className="ani-folder-icon" data-folder-icon={item.id}>
            {item.icon ??
                (item.iconSrc ? (
                    <img
                        src={item.iconSrc}
                        alt=""
                        width={72}
                        height={72}
                        draggable={false}
                    />
                ) : (
                    <span className="ani-folder-fallback">
                        {item.label.slice(0, 1)}
                    </span>
                ))}
        </span>
    )
}

/**
 * A Home Screen folder (iOS). The folder icon is the open folder seen from
 * far away, so the folder opens as one surface zooming from its icon to the
 * open box (`FolderEngine`), while the Home Screen blurs under it and the
 * labels and title fade in. A tap outside, Escape or an app closes it, and
 * a close turns around an opening folder with its velocity (and the other
 * way round). Open, it is the page's native modal dialog (`showModal`, the
 * top layer): the rest of the page takes no input, focus moves into it at the
 * change, and the focus goes back to the folder's icon when it closes. The
 * modal session starts and ends with the change, not the motion; the
 * closing zoom draws on the stage again.
 */
export function IosAppFolder({
    clock,
    className = '',
    title = 'Creator Studio',
    items = CREATOR_APPS,
    open: controlled,
    defaultOpen = false,
    onOpenChange,
    onSelect,
}: IosAppFolderProps) {
    if (
        items.length === 0 ||
        items.length > PAGE ||
        new Set(items.map((item) => item.id)).size !== items.length
    )
        throw new TypeError(
            `A folder holds one page of 1 to ${PAGE} apps with distinct ids.`
        )
    const [local, setLocal] = useState(defaultOpen)
    const open = controlled ?? local
    const latest = useRef({ controlled, onOpenChange })
    latest.current = { controlled, onOpenChange }
    const change = useCallback((value: boolean) => {
        if (latest.current.controlled === undefined) setLocal(value)
        latest.current.onOpenChange?.(value)
    }, [])
    const engine = useAniEngine(() => new FolderEngine({ clock }), [clock])
    const stage = useRef<HTMLDivElement | null>(null)
    const cell = useRef<HTMLButtonElement | null>(null)
    const surface = useRef<HTMLDialogElement | null>(null)
    const dim = useRef<HTMLDivElement | null>(null)
    const caption = useRef<HTMLSpanElement | null>(null)
    // A tap on the modal's ::backdrop (it targets the dialog itself, outside
    // the drawn folder) closes it; the folder's own padding does not.
    const outside = useTap({
        enabled: open,
        shouldReceive: (target) => target === surface.current,
        onRecognize({ press }) {
            const r = surface.current?.getBoundingClientRect()
            if (
                r &&
                (press.x < r.left ||
                    press.x > r.right ||
                    press.y < r.top ||
                    press.y > r.bottom)
            )
                change(false)
        },
    })
    const surfaceRef = useCallback(
        (element: HTMLDialogElement | null) => {
            surface.current = element
            outside.attach(element)
        },
        [outside]
    )
    /** The stage's viewport position, while the folder is a top-layer modal. */
    const place = useCallback(() => {
        const dialog = surface.current
        const box = stage.current?.getBoundingClientRect()
        if (dialog?.open && box) engine.setOrigin(box.left, box.top)
        else engine.setOrigin(0, 0)
    }, [engine])
    /** Hands the engine what it draws (at attach, and when the apps change). */
    const attach = useCallback(() => {
        const box = surface.current
        if (!box || !dim.current || !caption.current) return
        engine.attach({
            surface: box,
            title: box.querySelector<HTMLElement>('.ani-folder-title')!,
            labels: [...box.querySelectorAll<HTMLElement>('.ani-folder-label')],
            dim: dim.current,
            caption: caption.current,
        })
    }, [engine])
    // measure the stage and the folder's cell: at attach and on resize only
    useCommitEffect(() => {
        const host = stage.current
        if (!host || !surface.current || !dim.current || !caption.current)
            return
        const measure = () => {
            const box = host.getBoundingClientRect()
            const icon = cell.current?.getBoundingClientRect()
            if (!icon) return
            engine.resize({
                stage: { width: box.width, height: box.height },
                cell: {
                    x: icon.left - box.left,
                    y: icon.top - box.top,
                    size: icon.width,
                },
            })
            const layout = engine.layout
            if (!layout || !surface.current) return
            const style = surface.current.style
            style.setProperty('--side', `${layout.box.size}px`)
            style.setProperty('--pad', `${layout.padding}px`)
            style.setProperty('--pitch', `${layout.pitch}px`)
            style.setProperty('--icon', `${layout.icon}px`)
            place()
        }
        attach()
        engine.place(open)
        measure()
        const observer =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(measure)
        observer?.observe(host)
        // a page scrolled under a modal folder: it stays on its stage
        window.addEventListener('scroll', place, {
            capture: true,
            passive: true,
        })
        return () => {
            observer?.disconnect()
            window.removeEventListener('scroll', place, { capture: true })
            engine.detach()
            if (surface.current?.open) surface.current.close()
        }
    }, [engine, place, attach])
    // the apps' labels are drawn by the engine: new apps, new labels
    const appKeys = items.map((item) => item.id).join('\n')
    useCommitEffect(() => {
        if (engine.attached) attach()
    }, [engine, attach, appKeys])
    const previous = useRef(open)
    useCommitEffect(() => {
        // the modal session follows the change at once: open, the folder is
        // the page's top layer; closing, it is back on its stage
        const dialog = surface.current
        if (dialog && open && !dialog.open) dialog.showModal()
        else if (dialog && !open && dialog.open) dialog.close()
        place()
        if (open) engine.show()
        else engine.hide()
        if (previous.current === open) return
        previous.current = open
        // the focus follows the change at once, not the motion
        if (open) surface.current?.focus({ preventScroll: true })
        else if (
            !document.activeElement ||
            document.activeElement === document.body ||
            surface.current?.contains(document.activeElement)
        )
            cell.current?.focus({ preventScroll: true })
    }, [open, engine, place])
    const keyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
        if (!open || event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        change(false)
    }
    const home = HOME.map((app) => <HomeIcon key={app.label} app={app} />)
    home.splice(
        FOLDER_AT,
        0,
        <span key="folder" className="ani-home-cell" data-folder-cell="">
            <button
                ref={cell}
                type="button"
                className="ani-home-folder"
                data-folder-open=""
                aria-label={`${title}, folder`}
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => change(true)}
            />
            <span ref={caption} className="ani-home-label" aria-hidden="true">
                {title}
            </span>
        </span>
    )
    return (
        <div
            ref={stage}
            className={`ani-ios ani-ios-home ${className}`}
            data-ios-folder=""
        >
            <style>{CSS}</style>
            <div className="ani-home-wallpaper" aria-hidden="true" />
            <div className="ani-home-grid" inert={open}>
                {home}
            </div>
            <div className="ani-home-dock" aria-hidden="true" inert={open}>
                {DOCK.map((app) => (
                    <HomeIcon key={app.label} app={app} />
                ))}
            </div>
            <div
                ref={dim}
                className="ani-folder-dim"
                data-folder-dim=""
                aria-hidden="true"
            />
            <dialog
                ref={surfaceRef}
                className="ani-folder-surface"
                data-folder-surface=""
                data-open={open ? '' : undefined}
                data-expanded={open}
                role={open ? 'dialog' : undefined}
                aria-modal={open ? true : undefined}
                aria-label={open ? title : undefined}
                aria-hidden={open ? undefined : true}
                inert={!open}
                tabIndex={-1}
                // a press on the dialog itself (its ::backdrop or the
                // folder's padding) never moves the focus. A touch's
                // compatibility mouse events would land after the tap closed
                // the folder (on the stage under it) and drop the focus the
                // close gave the icon: a mouse press keeps its default off
                // (pointerdown), a touch ends with no compatibility events
                // (touchend, which every touch engine honours)
                onPointerDown={(event) => {
                    if (event.target === event.currentTarget)
                        event.preventDefault()
                }}
                onTouchEnd={(event) => {
                    if (event.target === event.currentTarget)
                        event.preventDefault()
                }}
                onKeyDown={keyDown}
                onCancel={(event) => {
                    event.preventDefault()
                    change(false)
                }}
            >
                <h2 className="ani-folder-title">{title}</h2>
                {items.map((item, index) => (
                    <button
                        key={item.id}
                        type="button"
                        className="ani-folder-app"
                        data-folder-app={item.id}
                        style={
                            {
                                '--col': index % COLUMNS,
                                '--row': Math.floor(index / COLUMNS),
                            } as CSSProperties
                        }
                        onClick={() => {
                            onSelect?.(item)
                            change(false)
                        }}
                    >
                        <AppIcon item={item} />
                        <span className="ani-folder-label">{item.label}</span>
                    </button>
                ))}
            </dialog>
        </div>
    )
}
