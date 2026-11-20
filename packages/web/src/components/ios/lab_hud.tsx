'use client'

import { useEffect, useRef, useState } from 'react'
import {
    domRecorderHost,
    HUD_ATTRIBUTE,
    insideHud,
} from './lab_instruments/dom_reader'
import {
    HudMeter,
    type MeterSnapshot,
    toTraceHud,
} from './lab_instruments/meter'
import { TraceRecorder } from './lab_instruments/recorder'
import { FRAME_BUCKET_LABELS } from './lab_instruments/stats'
import {
    EMPTY_OWNER,
    type TraceHud,
    type TraceOwner,
} from './lab_instruments/trace_format'

export interface LabHudProps {
    /** The bed on screen (the lab's selected example id). */
    readonly bed: string
    /**
     * The server runs with `ANI_LAB_RECORD=1` (D-G7): only then does the HUD
     * create a recorder and offer Record, Send and (after a refused send)
     * Download. Otherwise it only measures.
     */
    readonly canRecord: boolean
    /** The page build or revision, when the server exposes one. */
    readonly revision: string | null
}

type Phase = 'idle' | 'recording' | 'stopped'

/** The refresh of the readout (ms); the measurement itself runs every frame. */
const READOUT_MS = 250

const CSS = `
.ani-hud{position:fixed;z-index:2147483000;left:max(6px,env(safe-area-inset-left));top:max(6px,env(safe-area-inset-top));max-width:min(290px,calc(100vw - 12px));padding:6px 8px;border-radius:8px;background:#000000b8;color:#d8ffe0;font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;pointer-events:none;-webkit-user-select:none;user-select:none}
.ani-hud *{box-sizing:border-box}
.ani-hud-row{display:flex;gap:10px;flex-wrap:wrap;white-space:nowrap}
.ani-hud-bars{display:flex;gap:6px;margin-top:2px}
.ani-hud-ctl{display:flex;gap:6px;margin-top:6px;pointer-events:auto}
.ani-hud button{pointer-events:auto;touch-action:manipulation;min-height:28px;padding:0 10px;border:1px solid #ffffff55;border-radius:6px;background:#ffffff1f;color:#fff;font:inherit}
.ani-hud button:disabled{opacity:.4}
.ani-hud button[data-rec="on"]{background:#d70015;border-color:#ff6b7a}
.ani-hud-form{display:grid;gap:4px;margin-top:6px;pointer-events:auto}
.ani-hud-form label{display:grid;gap:1px;color:#aee8bb}
.ani-hud-form input,.ani-hud-form select{width:100%;min-height:30px;padding:0 6px;border:1px solid #ffffff55;border-radius:6px;background:#000;color:#fff;font:16px/1.2 -apple-system,system-ui,sans-serif}
.ani-hud-msg{margin-top:4px;color:#ffd479;pointer-events:none;word-break:break-all}
`

const fixed = (value: number | null, digits: number): string =>
    value === null ? '--' : value.toFixed(digits)

/** A small select over an owner field whose answer is a fixed set. */
const CHOICES = ['', 'on', 'off', 'unknown'] as const
const THERMAL = [
    '',
    'nominal',
    'fair',
    'serious',
    'critical',
    'unknown',
] as const

function Field({
    label,
    value,
    onChange,
    choices,
    placeholder,
}: {
    label: string
    value: string
    onChange: (value: string) => void
    choices?: readonly string[]
    placeholder?: string
}) {
    return (
        <label>
            {label}
            {choices ? (
                <select
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                >
                    {choices.map((choice) => (
                        <option key={choice} value={choice}>
                            {choice === '' ? '(choose)' : choice}
                        </option>
                    ))}
                </select>
            ) : (
                <input
                    value={value}
                    maxLength={120}
                    placeholder={placeholder}
                    autoCapitalize="off"
                    autoCorrect="off"
                    onChange={(event) => onChange(event.target.value)}
                />
            )}
        </label>
    )
}

function download(name: string, text: string): void {
    const url = URL.createObjectURL(
        new Blob([text], { type: 'application/json' })
    )
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * The lab's instrument overlay, mounted only for `?hud=1`: live frame rate,
 * frame-delta histogram, long frames and input-to-update latency, and a
 * recorder of the pointer stream. All logic is in `lab_instruments/`; this is
 * the thin view. It listens and animates nothing until mounted.
 */
export function LabHud({ bed, canRecord, revision }: LabHudProps) {
    const instruments = useRef<{
        meter: HudMeter
        recorder: TraceRecorder | null
    } | null>(null)
    const bedRef = useRef(bed)
    bedRef.current = bed
    const stopped = useRef<TraceHud | null>(null)
    const [snapshot, setSnapshot] = useState<MeterSnapshot | null>(null)
    const [phase, setPhase] = useState<Phase>('idle')
    const [owner, setOwner] = useState<TraceOwner>(EMPTY_OWNER)
    const [message, setMessage] = useState('')
    const [sendFailed, setSendFailed] = useState(false)
    const [events, setEvents] = useState(0)

    useEffect(() => {
        const meter = new HudMeter({
            requestFrame: (callback) => requestAnimationFrame(callback),
            cancelFrame: (handle) => cancelAnimationFrame(handle),
            target: document,
            ignore: insideHud,
        })
        const recorder = canRecord
            ? new TraceRecorder(domRecorderHost(document, window, revision))
            : null
        const off = recorder
            ? meter.subscribeFrames((time) => recorder.recordFrame(time))
            : null
        instruments.current = { meter, recorder }
        meter.start()
        const id = setInterval(() => {
            setSnapshot(meter.snapshot())
            if (recorder) setEvents(recorder.eventCount)
        }, READOUT_MS)
        return () => {
            clearInterval(id)
            off?.()
            recorder?.stop()
            meter.stop()
            instruments.current = null
        }
    }, [revision, canRecord])

    const record = () => {
        const current = instruments.current
        if (!current?.recorder) return
        current.meter.reset()
        current.recorder.start(bedRef.current, new Date())
        stopped.current = null
        setMessage('')
        setSendFailed(false)
        setPhase('recording')
    }
    const stop = () => {
        const current = instruments.current
        if (!current?.recorder) return
        current.recorder.stop()
        stopped.current = toTraceHud(current.meter.snapshot())
        setEvents(current.recorder.eventCount)
        setPhase('stopped')
    }
    // a recording is a fixture only with its device identity (D-G7, NATIVE_QUALITY)
    const identified =
        owner.deviceModel.trim() !== '' && owner.osVersion.trim() !== ''
    const build = () => {
        const current = instruments.current
        const hud = stopped.current
        return current?.recorder && hud && identified
            ? current.recorder.build(owner, hud)
            : null
    }
    const save = () => {
        const trace = build()
        if (!trace) return
        download(
            `ani-device-trace-${trace.startedAt.replace(/:/g, '-')}-${trace.bed}.json`,
            JSON.stringify(trace)
        )
        setMessage('downloaded')
    }
    const send = async () => {
        const trace = build()
        if (!trace) return
        setMessage('sending...')
        try {
            const response = await fetch('/api/lab-trace', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(trace),
            })
            const body = (await response.json().catch(() => ({}))) as {
                file?: string
                error?: string
            }
            if (response.ok) {
                setSendFailed(false)
                setMessage(`sent: ${body.file ?? ''}`)
            } else {
                setSendFailed(true)
                setMessage(`not sent (${response.status}): ${body.error ?? ''}`)
            }
        } catch (error) {
            setSendFailed(true)
            setMessage(`not sent: ${String(error)}`)
        }
    }
    const field = (key: keyof TraceOwner) => (value: string) =>
        setOwner((current) => ({ ...current, [key]: value }))

    const frame = snapshot?.frame
    const latency = snapshot?.latency
    const offerDownload = sendFailed
    return (
        <aside
            className="ani-hud"
            {...{ [HUD_ATTRIBUTE]: '' }}
            aria-label="Lab HUD"
        >
            <style>{CSS}</style>
            <div className="ani-hud-row">
                <span>{fixed(frame?.hz ?? null, 1)} Hz</span>
                <span>long {frame?.longFrames ?? 0}</span>
                <span>
                    lat {fixed(latency?.median ?? null, 1)}/
                    {fixed(latency?.p95 ?? null, 1)} ms (n {latency?.count ?? 0}
                    )
                </span>
            </div>
            <div className="ani-hud-bars">
                {FRAME_BUCKET_LABELS.map((label, index) => (
                    <span key={label}>
                        {label}:{frame?.histogram[index] ?? 0}
                    </span>
                ))}
            </div>
            {!canRecord && (
                <div className="ani-hud-msg">
                    measuring only (recording needs ANI_LAB_RECORD=1)
                </div>
            )}
            <div className="ani-hud-ctl" hidden={!canRecord}>
                <button
                    type="button"
                    data-rec={phase === 'recording' ? 'on' : 'off'}
                    disabled={phase === 'recording'}
                    onClick={record}
                >
                    Record
                </button>
                <button
                    type="button"
                    disabled={phase !== 'recording'}
                    onClick={stop}
                >
                    Stop
                </button>
                {phase === 'stopped' && (
                    <button type="button" disabled={!identified} onClick={send}>
                        Send
                    </button>
                )}
                {phase === 'stopped' && offerDownload && (
                    <button type="button" disabled={!identified} onClick={save}>
                        Download JSON
                    </button>
                )}
            </div>
            {phase === 'recording' && (
                <div className="ani-hud-msg">recording {events} events</div>
            )}
            {phase === 'stopped' && (
                <div className="ani-hud-form">
                    <Field
                        label="Device model"
                        value={owner.deviceModel}
                        onChange={field('deviceModel')}
                        placeholder="iPad Pro 12.9 (6th gen)"
                    />
                    <Field
                        label="iPadOS / Safari version"
                        value={owner.osVersion}
                        onChange={field('osVersion')}
                    />
                    <Field
                        label="Prefer Page Rendering Updates near 60fps"
                        value={owner.fps60Flag}
                        onChange={field('fps60Flag')}
                        choices={CHOICES}
                    />
                    <Field
                        label="Low Power Mode"
                        value={owner.lowPowerMode}
                        onChange={field('lowPowerMode')}
                        choices={CHOICES}
                    />
                    <Field
                        label="Thermal state"
                        value={owner.thermalState}
                        onChange={field('thermalState')}
                        choices={THERMAL}
                    />
                    <Field
                        label="Notes (what you did)"
                        value={owner.notes}
                        onChange={field('notes')}
                    />
                    <div>{events} events recorded</div>
                    {!identified && (
                        <div>device model and OS version are required</div>
                    )}
                </div>
            )}
            {message !== '' && <div className="ani-hud-msg">{message}</div>}
        </aside>
    )
}
