/**
 * What each Track B scene must report, fixed here rather than read from the
 * report itself: which signal it moves, whether it moves at all, where its
 * main-thread block falls and whether it has a mark (the Q6 catch or its
 * baseline). The page checks its scenes against this table when it loads, and
 * the orchestrator fails a result that does not match it.
 */
export interface SceneShape {
    readonly signal: 'position' | 'luma'
    /** False for a scene that only samples the page (no motion window). */
    readonly motion: boolean
    /** `late`: after LEAD_FRAMES rAF callbacks of motion; `start`: inside the start call's first frame. */
    readonly block?: 'late' | 'start'
    /** A mark instant (Q6: the catch, or the same instant with no catch). */
    readonly mark?: boolean
}

const position: SceneShape = { signal: 'position', motion: true }
const late: SceneShape = { ...position, block: 'late' }
const atStart: SceneShape = { ...position, block: 'start' }
const marked: SceneShape = { ...late, mark: true }

/** The default session (A), in its run order. */
export const DEFAULT_SCENES = [
    'raw_animate_120',
    'raw_animate_60',
    'css_transition',
    'raf_timeline',
    'waapi_timeline',
    'follow_release',
    'follow_release_block',
    'raf_follow_block',
    'follow_late_block',
    'raf_follow_late_block',
    'waapi_timeline_late_block',
    'raf_timeline_late_block',
    'layout_waapi_late_block',
    'layout_raf_late_block',
    'follow_catch_block',
    'follow_mark_block',
    'layout_waapi',
    'follow_opacity',
    'mixed_paint',
    'mixed_layout',
    'vt_raw_default',
    'vt_raw_linear',
    'vt_raw_linearfn',
    'vt_ani',
    'raf_probe',
] as const

/** The layout diagnostics (session B). */
export const DIAGNOSTIC_SCENES = [
    'diag_transform_linear',
    'diag_translate_linear',
    'diag_transform_linearfn',
    'diag_translate_linearfn',
    'diag_transform_baked_curve',
    'diag_translate_baked_curve',
    'diag_transform_anchor',
    'diag_transform_paused',
    'diag_linearfn_block',
] as const

export const SCENE_SHAPES: Readonly<Record<string, SceneShape>> = {
    raw_animate_120: position,
    raw_animate_60: position,
    css_transition: position,
    raf_timeline: position,
    waapi_timeline: position,
    follow_release: position,
    follow_release_block: atStart,
    raf_follow_block: atStart,
    follow_late_block: late,
    raf_follow_late_block: late,
    waapi_timeline_late_block: late,
    raf_timeline_late_block: late,
    layout_waapi_late_block: late,
    layout_raf_late_block: late,
    follow_catch_block: marked,
    follow_mark_block: marked,
    layout_waapi: position,
    follow_opacity: { signal: 'luma', motion: true },
    mixed_paint: position,
    mixed_layout: position,
    vt_raw_default: position,
    vt_raw_linear: position,
    vt_raw_linearfn: position,
    vt_ani: position,
    raf_probe: { signal: 'position', motion: false },
    diag_transform_linear: position,
    diag_translate_linear: position,
    diag_transform_linearfn: position,
    diag_translate_linearfn: position,
    diag_transform_baked_curve: position,
    diag_translate_baked_curve: position,
    diag_transform_anchor: position,
    diag_transform_paused: position,
    diag_linearfn_block: atStart,
}

/** A report's fields against its scene's shape; empty when they agree. */
export function shapeProblems(report: {
    readonly scene?: unknown
    readonly signal?: unknown
    readonly fastMs?: unknown
    readonly blockMs?: unknown
    readonly blockAt?: unknown
    readonly blockEpoch?: unknown
    readonly markEpoch?: unknown
    readonly fastAfterMarkMs?: unknown
}): string[] {
    const shape =
        typeof report.scene === 'string'
            ? SCENE_SHAPES[report.scene]
            : undefined
    if (!shape) return [`unknown scene ${String(report.scene)}`]
    const problems: string[] = []
    if (report.signal !== shape.signal)
        problems.push(`signal ${String(report.signal)}, not ${shape.signal}`)
    const moves = typeof report.fastMs === 'number' && report.fastMs > 0
    if (moves !== shape.motion)
        problems.push(
            shape.motion ? 'no motion window' : 'an unexpected motion window'
        )
    const blocks =
        typeof report.blockMs === 'number' &&
        Array.isArray(report.blockEpoch) &&
        report.blockEpoch.length === 2 &&
        report.blockEpoch.every(
            (v) => typeof v === 'number' && Number.isFinite(v)
        )
    if (Boolean(shape.block) !== blocks)
        problems.push(shape.block ? 'no block instants' : 'an unexpected block')
    if (
        shape.block &&
        (report.blockAt === 'start') !== (shape.block === 'start')
    )
        problems.push(
            `block at ${String(report.blockAt ?? 'late')}, not ${shape.block}`
        )
    const marks =
        typeof report.markEpoch === 'number' &&
        Number.isFinite(report.markEpoch) &&
        typeof report.fastAfterMarkMs === 'number'
    if (Boolean(shape.mark) !== marks)
        problems.push(shape.mark ? 'no mark instant' : 'an unexpected mark')
    return problems
}
