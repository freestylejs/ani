'use client'

import { ani } from '@freestylejs/ani-core/next'
import { finiteClamp } from '@freestylejs/ani-gesture'
import { type GestureEvent, usePan } from '@freestylejs/ani-react/gesture'
import { useAni } from '@freestylejs/ani-react/next'
import { type KeyboardEvent, useCallback, useRef } from 'react'
import { sliderPose } from './interaction_math'
import {
    BASE_CSS,
    DRAWN_FOCUS,
    type NumericControlProps,
    SunIcon,
    useCommitEffect,
    useNumericControl,
} from './shared'

const CSS = `${BASE_CSS}
.ani-ios-slider{width:100px;height:225px;border-radius:38px;background:#7676803d;-webkit-backdrop-filter:blur(30px) saturate(1.8);backdrop-filter:blur(30px) saturate(1.8);position:relative;touch-action:none;user-select:none;cursor:ns-resize;outline:none;will-change:transform}
.ani-ios-slider:focus-visible{box-shadow:0 0 0 3px #ffffffb3}
.ani-ios-slider[aria-disabled="true"]{cursor:default;opacity:.5}
.ani-ios-slider-clip{position:absolute;inset:0;border-radius:inherit;overflow:hidden}
.ani-ios-slider-fill{position:absolute;left:0;right:0;bottom:0;height:var(--ani-level,50%);background:#fff;overflow:hidden}
.ani-ios-slider svg{position:absolute;width:34px;height:34px;left:33px;bottom:27px;pointer-events:none}
.ani-ios-slider-glyph{color:#fff}
.ani-ios-slider-fill svg{color:#1c1c1e}
`

/** Brightness: semantic 0..1, 1:1 input, separate bounded elastic presentation. */
export function IosSlider(props: NumericControlProps) {
    const {
        clock,
        className = '',
        disabled = false,
        label = 'Brightness',
    } = props
    const control = useNumericControl(props, 0.5, 0, 1)
    const element = useRef<HTMLDivElement | null>(null)
    const start = useRef({
        value: control.current.current,
        accepted: control.current.current,
        height: 225,
        top: 0,
        pressY: 0,
    })
    const pressed = useRef(false)
    const pendingPose = useRef<ReturnType<typeof sliderPose> | null>(null)
    const motion = useAni(
        { value: control.current.current, translateY: 0, scaleX: 1, scaleY: 1 },
        {
            ...(clock !== undefined && { clock }),
            // UIKit-like critically over-damped thumb (ζ ≈ 2.12)
            transition: ani.spring({ duration: 0.4443, bounce: -0.5286 }),
            tolerance: { position: 0.001, speed: 0.001 },
            render: ({ value, translateY, scaleX, scaleY }) => ({
                '--ani-level': `${finiteClamp(value, 0, 1) * 100}%`,
                transform: `translateY(${translateY}px) scaleX(${scaleX}) scaleY(${scaleY})`,
            }),
        }
    )
    const announce = () =>
        element.current?.setAttribute(
            'aria-valuenow',
            String(Number(control.current.current.toFixed(4)))
        )
    const recover = () => {
        element.current?.removeAttribute('data-dragging')
        void motion.to({
            value: control.current.current,
            translateY: 0,
            scaleX: 1,
            scaleY: 1,
        })
        announce()
    }
    // `event.travel` is the travel from the recognizer's begin: the slop it
    // consumed never steps the level
    const move = (event: GestureEvent) => {
        const pose = sliderPose(
            start.current.value - event.travel.y / start.current.height,
            start.current.height
        )
        pendingPose.current = pose
        const value = control.request(pose.value)
        const apply = props.value === undefined || value === pose.value
        motion.set({
            value,
            translateY: apply ? pose.pull : 0,
            scaleX: apply ? pose.sx : 1,
            scaleY: apply ? pose.sy : 1,
        })
        announce()
    }
    const release = (raw: number) => {
        pressed.current = false
        const requested = finiteClamp(raw, 0, 1)
        pendingPose.current = null
        control.request(requested)
        recover()
        control.commit(requested)
    }
    /** The drag ended without committing: the accepted value returns. */
    const abandon = (restore: boolean) => {
        pressed.current = false
        pendingPose.current = null
        if (restore) control.request(start.current.accepted)
        recover()
    }
    const pan = usePan({
        enabled: !disabled,
        axis: 'y',
        onPress({ press }) {
            const target = element.current
            if (!target) return
            pressed.current = true
            target.focus({ preventScroll: true })
            const rect = target.getBoundingClientRect()
            const height = target.offsetHeight || rect.height || 225
            const drawn = motion.value
            // Invert only the bounded product rubber band. Ani still owns the
            // spring and velocity; re-catching must preserve the displayed pose.
            const pull = finiteClamp(drawn.translateY, -19.999999, 19.999999)
            const distance = (pull * 20) / (20 - Math.abs(pull))
            start.current = {
                value: drawn.value - distance / height,
                accepted: control.current.current,
                height,
                top: rect.top,
                pressY: press.y,
            }
            pendingPose.current = null
            target.setAttribute('data-dragging', '')
            motion.set(drawn)
        },
        onBegin: move,
        onChange: move,
        onEnd(event) {
            release(start.current.value - event.travel.y / start.current.height)
        },
        onCancel(_event, reason) {
            if (reason !== 'unmount') abandon(true)
        },
        onFail(reason) {
            if (!pressed.current || reason === 'unmount') return
            // A lift inside the slop is a tap: the level jumps to the press.
            if (reason === 'lifted')
                release(
                    1 -
                        (start.current.pressY - start.current.top) /
                            start.current.height
                )
            // No move reached the value before recognition: nothing to restore.
            else abandon(false)
        },
    })
    const ref = useCallback(
        (next: HTMLDivElement | null) => {
            element.current = next
            motion.ref(next)
            pan.attach(next)
        },
        [motion.ref, pan]
    )
    useCommitEffect(() => {
        if (!pressed.current) {
            recover()
            return
        }
        const pose = pendingPose.current
        const apply = pose?.value === control.current.current
        motion.set({
            value: control.current.current,
            translateY: apply ? pose.pull : 0,
            scaleX: apply ? pose.sx : 1,
            scaleY: apply ? pose.sy : 1,
        })
        announce()
    }, [props.value, motion])

    const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (disabled) return
        const value = control.current.current
        const next =
            event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? 1
                  : event.key === 'ArrowUp' || event.key === 'ArrowRight'
                    ? value + 0.05
                    : event.key === 'ArrowDown' || event.key === 'ArrowLeft'
                      ? value - 0.05
                      : event.key === 'PageUp'
                        ? value + 0.1
                        : event.key === 'PageDown'
                          ? value - 0.1
                          : null
        if (event.key === 'Escape') {
            pan.cancel()
            return
        }
        if (next === null) return
        event.preventDefault()
        pan.cancel()
        const requested = finiteClamp(next, 0, 1)
        control.request(requested)
        recover()
        control.commit(requested)
    }
    return (
        <>
            <style>{CSS}</style>
            <div
                ref={ref}
                className={`ani-ios ani-ios-slider ${className}`}
                style={motion.style}
                role="slider"
                tabIndex={disabled ? -1 : 0}
                aria-label={label}
                aria-orientation="vertical"
                aria-valuemin={0}
                aria-valuemax={1}
                aria-valuenow={control.current.current}
                aria-disabled={disabled}
                data-ios-slider=""
                {...DRAWN_FOCUS}
                onKeyDown={keyDown}
            >
                {/* the glyph is drawn twice: light over the glass and dark
                    inside the fill, so its colour flips exactly at the level */}
                <div className="ani-ios-slider-clip">
                    <SunIcon className="ani-ios-slider-glyph" />
                    <div className="ani-ios-slider-fill">
                        <SunIcon />
                    </div>
                </div>
            </div>
        </>
    )
}
