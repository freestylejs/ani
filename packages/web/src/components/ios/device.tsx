'use client'

import type { CSSProperties, ReactNode } from 'react'

/**
 * A plain device bezel for the phone-sized studies. It never transforms: a
 * `scale()` on an ancestor of layout participants is unsupported geometry, so
 * the frame keeps fixed CSS pixels and becomes the full viewport on a phone.
 */
export interface IosDeviceProps {
    readonly children?: ReactNode
    /** Status-bar and home-indicator ink. */
    readonly appearance?: 'light' | 'dark' | undefined
    readonly background?: string | undefined
    /** Draws the static sensor housing. The Dynamic Island study draws its own. */
    readonly island?: boolean | undefined
    readonly className?: string | undefined
    readonly style?: CSSProperties | undefined
    readonly label?: string | undefined
}

export const DEVICE_CSS = `
.ani-ios-device{--device-w:375px;--device-h:780px;position:relative;width:var(--device-w);height:var(--device-h);flex:none;border-radius:56px;padding:11px;background:linear-gradient(145deg,#2b2d31,#0d0e10 45%,#1d1f22);box-shadow:0 0 0 1px #3a3c40,0 30px 80px -20px #0009,inset 0 0 0 2px #000}
.ani-ios-device-screen{position:relative;width:100%;height:100%;border-radius:45px;overflow:hidden;isolation:isolate;background:var(--device-bg,#fff);contain:paint}
.ani-ios-statusbar{position:absolute;z-index:40;left:0;right:0;top:0;height:50px;display:flex;align-items:center;justify-content:space-between;padding:6px 28px 0 38px;font-size:16px;font-weight:600;letter-spacing:-.3px;pointer-events:none;color:var(--device-ink,#000)}
.ani-ios-statusbar-icons{display:flex;gap:6px;align-items:center}
.ani-ios-statusbar svg{display:block;fill:currentColor}
.ani-ios-device-island{position:absolute;z-index:41;top:11px;left:50%;width:120px;height:35px;margin-left:-60px;border-radius:20px;background:#000;pointer-events:none}
.ani-ios-home-indicator{position:absolute;z-index:40;left:50%;bottom:8px;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:var(--device-ink,#000);opacity:.9;pointer-events:none}
@media (max-width:500px){
 .ani-ios-device{--device-w:100vw;--device-h:100dvh;border-radius:0;padding:0;box-shadow:none;background:none}
 .ani-ios-device-screen{border-radius:0}
 .ani-ios-device-island{display:none}
}
`

export function IosDevice({
    children,
    appearance = 'light',
    background,
    island = true,
    className = '',
    style,
    label,
}: IosDeviceProps) {
    const ink = appearance === 'dark' ? '#fff' : '#000'
    return (
        <div
            className={`ani-ios-device ${className}`}
            style={style}
            data-ios-device={appearance}
            role={label ? 'group' : undefined}
            aria-label={label}
        >
            <style>{DEVICE_CSS}</style>
            <div
                className="ani-ios-device-screen"
                style={
                    {
                        '--device-ink': ink,
                        ...(background && { '--device-bg': background }),
                    } as CSSProperties
                }
            >
                {children}
                <StatusBar />
                {island && <div className="ani-ios-device-island" />}
                <div className="ani-ios-home-indicator" />
            </div>
        </div>
    )
}

export function StatusBar() {
    return (
        <div className="ani-ios-statusbar" aria-hidden="true">
            <span>9:41</span>
            <span className="ani-ios-statusbar-icons">
                <svg width="18" height="12" viewBox="0 0 18 12">
                    <rect x="0" y="8" width="3" height="4" rx="1" />
                    <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
                    <rect x="10" y="3" width="3" height="9" rx="1" />
                    <rect x="15" y="0" width="3" height="12" rx="1" />
                </svg>
                <svg width="16" height="12" viewBox="0 0 16 12">
                    <path d="M8 2.4c2.3 0 4.4.9 6 2.4l1.2-1.3A10.3 10.3 0 0 0 8 .6 10.3 10.3 0 0 0 .8 3.5L2 4.8a8.5 8.5 0 0 1 6-2.4Z" />
                    <path d="M8 6c1.3 0 2.5.5 3.4 1.3l1.2-1.3A6.8 6.8 0 0 0 8 4.2 6.8 6.8 0 0 0 3.4 6l1.2 1.3C5.5 6.5 6.7 6 8 6Z" />
                    <path d="m8 11.6 2.2-2.4A3.3 3.3 0 0 0 8 8.3c-.8 0-1.6.3-2.2.9L8 11.6Z" />
                </svg>
                <svg width="27" height="13" viewBox="0 0 27 13">
                    <rect
                        x=".5"
                        y=".5"
                        width="23"
                        height="12"
                        rx="3.6"
                        fill="none"
                        stroke="currentColor"
                        opacity=".4"
                    />
                    <rect x="2" y="2" width="20" height="9" rx="2.2" />
                    <path
                        d="M25 4.4v4.2c.8-.3 1.4-1.2 1.4-2.1s-.6-1.8-1.4-2.1Z"
                        opacity=".45"
                    />
                </svg>
            </span>
        </div>
    )
}

/** SF-Symbols-like glyphs drawn for this lab. Stroke icons inherit `currentColor`. */
export type GlyphName =
    | 'chevron-left'
    | 'chevron-right'
    | 'share'
    | 'heart'
    | 'info'
    | 'trash'
    | 'search'
    | 'ellipsis'
    | 'play'
    | 'pause'
    | 'forward'
    | 'backward'
    | 'phone'
    | 'mic'
    | 'timer'
    | 'location'
    | 'car'
    | 'walk'
    | 'star'
    | 'reply'
    | 'copy'
    | 'pin'
    | 'flag'
    | 'archive'
    | 'envelope'
    | 'bell'
    | 'plus'
    | 'xmark'
    | 'airpods'

const GLYPHS: Record<GlyphName, string> = {
    'chevron-left': 'M15 4 7 12l8 8',
    'chevron-right': 'm9 4 8 8-8 8',
    share: 'M12 3v12M7.5 7.5 12 3l4.5 4.5M7 10H5v11h14V10h-2',
    heart: 'M12 20s-7.5-4.6-9-9.4C2 7.3 4.4 4.5 7.4 4.5c2 0 3.6 1.2 4.6 2.8 1-1.6 2.6-2.8 4.6-2.8 3 0 5.4 2.8 4.4 6.1C19.5 15.4 12 20 12 20Z',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v6m0-9.5v.5',
    trash: 'M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 14h9l1-14M10 10.5v6.5M14 10.5v6.5',
    search: 'M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20.5 20.5l-5-5',
    ellipsis: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
    play: 'M7 4.5v15l12.5-7.5L7 4.5Z',
    pause: 'M7.5 4.5v15M16.5 4.5v15',
    forward: 'M3.5 6v12l8-6-8-6Zm9 0v12l8-6-8-6Z',
    backward: 'M20.5 6v12l-8-6 8-6Zm-9 0v12l-8-6 8-6Z',
    phone: 'M6.6 3.5 9 3l2 4.8-2.3 1.6a12 12 0 0 0 5.9 5.9l1.6-2.3L21 15l-.5 2.4c-.2 1.2-1.3 2.1-2.5 2A16.5 16.5 0 0 1 4.6 6c-.1-1.2.8-2.3 2-2.5Z',
    mic: 'M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 0 0-7 0v5A3.5 3.5 0 0 0 12 15Zm-6.5-4a6.5 6.5 0 0 0 13 0M12 17.5V21',
    timer: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-12.5V13l3 2M9.5 2.5h5',
    location:
        'M12 21s6.5-6 6.5-11.2a6.5 6.5 0 0 0-13 0C5.5 15 12 21 12 21Zm0-8.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2Z',
    car: 'M5 16.5V11l2-5h10l2 5v5.5M5 16.5h14M5 16.5V19M19 16.5V19M5 11h14M7.5 13.6h.01M16.5 13.6h.01',
    walk: 'M13 4.2a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0ZM9 21l2.3-6.5L14 17v4M8.5 11l2-4h3l2.2 3.7 2.3 1M11.3 14.5 12.5 7',
    star: 'm12 3.5 2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.8l6-.7L12 3.5Z',
    reply: 'M9.5 5.5 3.5 11l6 5.5M4 11h9.5c3.6 0 6.5 2.9 6.5 6.5v1',
    copy: 'M8.5 8.5V4h11.5v11.5h-4.5M4 8.5h11.5V20H4z',
    pin: 'm14.5 3.5 6 6-3 1.5-3.5 3.5.5 4-2 2-3.5-3.5L4 21l4-5L4.5 12.5l2-2 4 .5L14 7.5l.5-4Z',
    flag: 'M5 21V4m0 0c4.5-2.5 9.5 2.5 14 0v9c-4.5 2.5-9.5-2.5-14 0',
    archive: 'M3.5 4.5h17v4h-17zM5 8.5v11h14v-11M10 12.5h4',
    envelope: 'M3.5 5.5h17v13h-17zM3.5 6l8.5 7 8.5-7',
    bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4a2 2 0 0 0 4 0',
    plus: 'M12 5v14M5 12h14',
    xmark: 'M6 6l12 12M18 6 6 18',
    airpods:
        'M7.5 4a3.5 3.5 0 0 0-1 6.9V19a1.5 1.5 0 0 0 3 0v-9A3.5 3.5 0 0 0 7.5 4Zm9 0a3.5 3.5 0 0 1 1 6.9V19a1.5 1.5 0 0 1-3 0v-9A3.5 3.5 0 0 1 16.5 4Z',
}
const FILLED: ReadonlySet<GlyphName> = new Set(['play', 'forward', 'backward'])

export function Glyph({
    name,
    size = 22,
    strokeWidth = 1.9,
    filled,
    className,
    style,
}: {
    name: GlyphName
    size?: number
    strokeWidth?: number
    filled?: boolean
    className?: string
    style?: CSSProperties
}) {
    const fill = filled ?? FILLED.has(name)
    return (
        <svg
            className={className}
            style={style}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill={fill ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth={fill ? 0 : strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d={GLYPHS[name]} />
        </svg>
    )
}

/** Spring constants of a layout `{ duration, bounce }` spring (Apple's model, mass 1). */
export function springConstants(duration: number, bounce = 0) {
    const omega = (2 * Math.PI) / duration
    const zeta = bounce >= 0 ? 1 - bounce : 1 / (1 + bounce)
    return { m: 1, k: omega * omega, c: 2 * zeta * omega }
}
