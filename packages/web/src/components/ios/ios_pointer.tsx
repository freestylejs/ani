'use client'

import { useTimeline } from '@freestylejs/ani-react'
import { useTap } from '@freestylejs/ani-react/gesture'
import { type PointerEvent, useCallback, useId, useRef, useState } from 'react'
import { clockOf } from './kit/clock_driven'
import { PointerEngine } from './pointer/pointer_engine'
import type {
    PointerEffect,
    PointerTarget,
    Rect,
} from './pointer/pointer_geometry'
import {
    ActionIcon,
    BASE_CSS,
    type IosMotionProps,
    useCommitEffect,
} from './shared'

export interface IosPointerProps extends IosMotionProps {
    /** The back button's title. */
    readonly label?: string | undefined
    /** The back button was activated (its click, never the press). */
    readonly onPress?: (() => void) | undefined
    readonly disabled?: boolean | undefined
}

const CSS = `${BASE_CSS}
.ani-ios-pointer-surface{position:relative;width:100%;height:100%;min-height:420px;overflow:hidden;background:#f2f2f7;color:#000;font-size:17px;letter-spacing:-.4px;user-select:none;-webkit-user-select:none}
.ani-ios-pointer-surface[data-custom-pointer],.ani-ios-pointer-surface[data-custom-pointer] *{cursor:none}
.ani-pointer-bar{position:relative;container-type:inline-size;display:flex;align-items:center;justify-content:center;height:52px;padding:0 12px;border-bottom:.5px solid #c6c6c8;background:#f9f9f9f0}
.ani-pointer-back{position:absolute;left:10px;top:50%;margin-top:-17px;height:34px;display:flex;align-items:center;gap:3px;border:0;background:none;padding:0 6px 0 2px;color:#007aff;font-size:17px;outline:none;transform-origin:center}
.ani-pointer-back svg{width:13px;height:21px;stroke-width:2.6}
.ani-pointer-back:focus-visible{outline:2px solid #007aff;outline-offset:2px;border-radius:8px}
.ani-pointer-title{font-weight:600}
.ani-pointer-back-short{display:none}
@container (max-width:480px){.ani-pointer-back-full{display:none}.ani-pointer-back-short{display:inline}}
.ani-pointer-body{max-width:640px;margin:0 auto;padding:22px 20px}
.ani-pointer-caption{margin:0 0 6px 16px;font-size:13px;letter-spacing:-.08px;color:#6d6d72;text-transform:uppercase}
.ani-pointer-group{background:#fff;border-radius:10px;margin-bottom:28px}
.ani-pointer-tiles{display:flex;justify-content:center;gap:56px;padding:20px 16px 16px}
.ani-pointer-tile{display:flex;flex-direction:column;align-items:center;gap:10px;border:0;background:#fff;padding:8px 12px;border-radius:12px;color:#000;font-size:15px;outline:none;transform-origin:center}
.ani-pointer-tile:focus-visible{outline:2px solid #007aff;outline-offset:2px}
.ani-pointer-preview{position:relative;width:62px;height:124px;border-radius:12px;border:2px solid #d1d1d6;overflow:hidden}
.ani-pointer-preview i{position:absolute;left:8px;right:8px;height:6px;border-radius:3px}
.ani-pointer-radio{width:22px;height:22px;border-radius:50%;border:1.5px solid #c7c7cc;display:grid;place-items:center}
.ani-pointer-tile[aria-checked="true"] .ani-pointer-radio{background:#007aff;border-color:#007aff}
.ani-pointer-tile[aria-checked="true"] .ani-pointer-radio::after{content:"";width:8px;height:8px;border-radius:50%;background:#fff}
.ani-pointer-row{display:flex;align-items:center;gap:12px;min-height:44px;padding:0 16px}
.ani-pointer-row label{flex:none}
.ani-pointer-row input{flex:1;min-width:0;border:0;outline:none;background:none;font:inherit;color:#8e8e93;text-align:right;line-height:22px;padding:11px 0}
.ani-pointer-row input:focus{color:#000}
.ani-pointer-dot{position:absolute;left:0;top:0;width:19px;height:19px;border-radius:9.5px;background:#5f6266;pointer-events:none;visibility:hidden;opacity:0;z-index:5;mix-blend-mode:multiply}
`

const PREVIEW = {
    light: { paint: '#ffffff', lines: '#e5e5ea' },
    dark: { paint: '#1c1c1e', lines: '#3a3a3c' },
} as const

/** A control's layout box in the surface (its offsets: what the engine's transforms do not move). */
function layoutBox(element: HTMLElement, surface: HTMLElement): Rect {
    let x = 0
    let y = 0
    let node: HTMLElement | null = element
    while (node && node !== surface) {
        x += node.offsetLeft
        y += node.offsetTop
        node = node.offsetParent as HTMLElement | null
    }
    return { x, y, w: element.offsetWidth, h: element.offsetHeight }
}

/**
 * The press phase of a Tap on a control: it sinks at touch-down and comes
 * back at any terminal; a native pan that takes the pointer also hides the
 * pointer. Activation stays the control's own click.
 */
function useControlPress(engine: PointerEngine, id: string, enabled: boolean) {
    return useTap({
        enabled,
        maxDuration: Number.POSITIVE_INFINITY,
        onPress: () => engine.press(id),
        onRecognize: () => engine.unpress(id),
        onFail: (reason) => {
            engine.unpress(id)
            if (reason === 'browser') engine.leave(true)
        },
    })
}

/**
 * The iPadOS pointer on a Settings page. Free, the pointer is a circle drawn
 * exactly at the cursor. Over the back button it becomes a platter behind
 * it (the highlight effect), over an appearance tile it fades into the tile
 * as the tile lifts (the lift effect), and over the name field it is an
 * I-beam on the line (`PointerEngine`). Every change of shape is a spring
 * morph that keeps its velocity. The pointer is local: the surface hides the
 * system cursor only while a mouse is over it, and never writes the
 * document's cursor. Touch and keyboard work the controls as usual; a press
 * (any input) sinks a control for the whole press.
 */
export function IosPointer({
    clock,
    className = '',
    label = 'Appearance',
    onPress,
    disabled = false,
}: IosPointerProps) {
    const engine = useTimeline(
        () => new PointerEngine({ clock: clockOf(clock) }),
        [clock]
    )
    const [appearance, setAppearance] = useState<'light' | 'dark'>('light')
    const surface = useRef<HTMLDivElement | null>(null)
    const dot = useRef<HTMLDivElement | null>(null)
    const origin = useRef({ x: 0, y: 0 })
    /** The controls and the surface's origin: read on entry, resize and scroll only. */
    const measure = useCallback(() => {
        const host = surface.current
        if (!host) return
        const box = host.getBoundingClientRect()
        origin.current = { x: box.left, y: box.top }
        const targets: PointerTarget[] = []
        for (const element of host.querySelectorAll<HTMLElement>(
            '[data-pointer-target]'
        )) {
            if ((element as HTMLButtonElement).disabled) continue
            const effect = element.dataset.pointerEffect as PointerEffect
            const style = getComputedStyle(element)
            const line =
                Number.parseFloat(style.lineHeight) ||
                Number.parseFloat(style.fontSize) * 1.2 ||
                20
            const box = layoutBox(element, host)
            // the text lines sit in the content box: the box less its
            // border and padding
            const inset = (side: 'Top' | 'Right' | 'Bottom' | 'Left') =>
                (Number.parseFloat(style[`padding${side}`]) || 0) +
                (Number.parseFloat(style[`border${side}Width`]) || 0)
            const text = {
                x: box.x + inset('Left'),
                y: box.y + inset('Top'),
                w: Math.max(0, box.w - inset('Left') - inset('Right')),
                h: Math.max(0, box.h - inset('Top') - inset('Bottom')),
            }
            targets.push({
                id: element.dataset.pointerTarget!,
                effect,
                box,
                radius: Number(element.dataset.pointerRadius ?? 10),
                line,
                text,
            })
        }
        engine.measure(targets)
    }, [engine])
    useCommitEffect(() => {
        const host = surface.current
        if (!host || !dot.current) return
        const controls = new Map<string, HTMLElement>()
        for (const element of host.querySelectorAll<HTMLElement>(
            '[data-pointer-target]'
        ))
            controls.set(element.dataset.pointerTarget!, element)
        engine.attach({ surface: host, pointer: dot.current, controls })
        measure()
        const observer =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(measure)
        observer?.observe(host)
        window.addEventListener('scroll', measure, {
            capture: true,
            passive: true,
        })
        return () => {
            observer?.disconnect()
            window.removeEventListener('scroll', measure, { capture: true })
            engine.detach()
        }
    }, [engine, measure, disabled])
    const move = (event: PointerEvent<HTMLDivElement>) => {
        // the pointer is the mouse's (and a trackpad's); a touch or a pen
        // works the controls without it
        if (event.pointerType !== 'mouse') {
            engine.leave(true)
            return
        }
        engine.move(
            event.clientX - origin.current.x,
            event.clientY - origin.current.y
        )
    }
    const enter = (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerType === 'mouse') measure()
        move(event)
    }
    const back = useControlPress(engine, 'back', !disabled)
    const light = useControlPress(engine, 'light', true)
    const dark = useControlPress(engine, 'dark', true)
    const tiles = { light, dark } as const
    const ids = useId()
    return (
        <div
            ref={surface}
            className={`ani-ios ani-ios-pointer-surface ${className}`}
            data-ios-pointer=""
            onPointerEnter={enter}
            onPointerMove={move}
            onPointerDown={move}
            onPointerLeave={() => engine.leave()}
        >
            <style>{CSS}</style>
            <div className="ani-pointer-bar">
                <button
                    ref={back.attach}
                    type="button"
                    disabled={disabled}
                    className="ani-pointer-back"
                    data-pointer-target="back"
                    data-pointer-effect="highlight"
                    data-pointer-radius="10"
                    aria-label={label}
                    onClick={onPress}
                >
                    <ActionIcon name="back" />
                    {/* UIKit: a back title that does not fit beside the
                        title becomes "Back" */}
                    <span className="ani-pointer-back-full">{label}</span>
                    <span className="ani-pointer-back-short">Back</span>
                </button>
                <span className="ani-pointer-title">
                    Display &amp; Brightness
                </span>
            </div>
            <div className="ani-pointer-body">
                <p className="ani-pointer-caption" id={`${ids}-appearance`}>
                    Appearance
                </p>
                <div
                    className="ani-pointer-group ani-pointer-tiles"
                    role="radiogroup"
                    aria-labelledby={`${ids}-appearance`}
                >
                    {(['light', 'dark'] as const).map((mode) => (
                        <button
                            key={mode}
                            ref={tiles[mode].attach}
                            type="button"
                            role="radio"
                            aria-checked={appearance === mode}
                            className="ani-pointer-tile"
                            data-pointer-target={mode}
                            data-pointer-effect="lift"
                            data-pointer-radius="12"
                            onClick={() => setAppearance(mode)}
                        >
                            <span
                                className="ani-pointer-preview"
                                style={{ background: PREVIEW[mode].paint }}
                                aria-hidden="true"
                            >
                                {[16, 30, 44, 58].map((top) => (
                                    <i
                                        key={top}
                                        style={{
                                            top,
                                            background: PREVIEW[mode].lines,
                                        }}
                                    />
                                ))}
                            </span>
                            {mode === 'light' ? 'Light' : 'Dark'}
                            <span
                                className="ani-pointer-radio"
                                aria-hidden="true"
                            />
                        </button>
                    ))}
                </div>
                <div className="ani-pointer-group">
                    <div className="ani-pointer-row">
                        <label htmlFor={`${ids}-name`}>Name</label>
                        <input
                            id={`${ids}-name`}
                            defaultValue="iPad"
                            data-pointer-target="name"
                            data-pointer-effect="beam"
                            spellCheck={false}
                        />
                    </div>
                </div>
            </div>
            <div ref={dot} className="ani-pointer-dot" aria-hidden="true" />
        </div>
    )
}
