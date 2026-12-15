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
    /**
     * `late`: after presented motion (LEAD_FRAMES rAF callbacks of it, or a
     * retarget scene's 150 ms); `start`: inside the start call's first frame.
     */
    readonly block?: 'late' | 'start'
    /**
     * A mark instant (Q6: the catch, or the same instant with no catch; a
     * retarget scene: the end of the retarget's task, its block included).
     */
    readonly mark?: boolean
    /**
     * The page's frame probe: per frame its `requestAnimationFrame` stamp, the
     * script time before the probe (the frame's last callback) and the
     * main-thread time to the task after the frame's rendering update, with
     * the command's instant and the start of the steady window.
     */
    readonly probe?: boolean
    /**
     * Each round starts in a freshly loaded page whose script text it has
     * never parsed; its first run is the cold (pre-JIT) run, reported apart
     * from the warm runs that follow it in the same page.
     */
    readonly cold?: boolean
    /** A bundle's parse and first-run times (R4), no motion. */
    readonly parse?: boolean
}

const position: SceneShape = { signal: 'position', motion: true }
const late: SceneShape = { ...position, block: 'late' }
const atStart: SceneShape = { ...position, block: 'start' }
const marked: SceneShape = { ...late, mark: true }
/** The optimization gate's motion scenes: probed, cold then warm. */
const gated: SceneShape = { ...position, probe: true, cold: true }
/** The gate's retarget scenes with no block: marked at the retarget's end. */
const retargeted: SceneShape = { ...gated, mark: true }
/** The gate's retarget scenes blocked right after the retarget. */
const retargetBlocked: SceneShape = { ...retargeted, block: 'late' }
/** The optimization gate's bundle parse scenes (R4). */
const parsed: SceneShape = {
    signal: 'position',
    motion: false,
    cold: true,
    parse: true,
}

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

/**
 * The bundles whose parse and first run the gate measures (R4), by their
 * `bench/size` scenario names, with the scene that measures each.
 */
export const PARSE_BUNDLES = {
    opt_parse_layout: 'layout',
    opt_parse_core_raf_minimal: 'core-raf-minimal',
} as const

/**
 * The optimization device gate (session C, plan item 6): the scenes that
 * re-measure the optimization on a device, head against its merge base.
 * `raf_probe` reads the page's own frame rate, the period dropped frames are
 * counted at. Each block's `'replace'` and `'compose'` retarget scenes run
 * back to back, so a drift of the device falls on both.
 */
export const OPTIMIZATION_SCENES = [
    'raf_probe',
    'opt_follow_drag_n1_b0',
    'opt_follow_drag_n1_b20',
    'opt_follow_drag_n50_b0',
    'opt_follow_drag_n50_b20',
    'opt_follow_drag_n300_b0',
    'opt_follow_drag_n300_b20',
    'opt_follow_retarget_replace_block0',
    'opt_follow_retarget_compose_block0',
    'opt_follow_retarget_replace_block50',
    'opt_follow_retarget_compose_block50',
    'opt_follow_retarget_replace_block120',
    'opt_follow_retarget_compose_block120',
    'opt_layout_shuffle_n300',
    'opt_raf_timeline_n300',
    'opt_layout_settled_n2000',
    'opt_parse_layout',
    'opt_parse_core_raf_minimal',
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
    opt_follow_drag_n1_b0: gated,
    opt_follow_drag_n1_b20: gated,
    opt_follow_drag_n50_b0: gated,
    opt_follow_drag_n50_b20: gated,
    opt_follow_drag_n300_b0: gated,
    opt_follow_drag_n300_b20: gated,
    opt_follow_retarget_replace_block0: retargeted,
    opt_follow_retarget_compose_block0: retargeted,
    opt_follow_retarget_replace_block50: retargetBlocked,
    opt_follow_retarget_compose_block50: retargetBlocked,
    opt_follow_retarget_replace_block120: retargetBlocked,
    opt_follow_retarget_compose_block120: retargetBlocked,
    opt_layout_shuffle_n300: gated,
    opt_raf_timeline_n300: gated,
    opt_layout_settled_n2000: gated,
    opt_parse_layout: parsed,
    opt_parse_core_raf_minimal: parsed,
}

/** The sessions `run.ts --session` names, each in its run order. */
export const SESSIONS = {
    default: DEFAULT_SCENES,
    diagnostic: DIAGNOSTIC_SCENES,
    optimization: OPTIMIZATION_SCENES,
} as const satisfies Readonly<Record<string, readonly string[]>>

export type SessionName = keyof typeof SESSIONS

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
    readonly frames?: unknown
    readonly steadyFromMs?: unknown
    readonly parse?: unknown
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
    const probed = probeProblem(report.frames, report.steadyFromMs)
    if (shape.probe && probed !== null) problems.push(probed)
    if (!shape.probe && report.frames !== undefined)
        problems.push('an unexpected frame probe')
    const parsed = isParse(report.parse)
    if (Boolean(shape.parse) !== parsed)
        problems.push(shape.parse ? 'no parse times' : 'unexpected parse times')
    return problems
}

const finiteList = (value: unknown): value is number[] =>
    Array.isArray(value) &&
    value.every((v) => typeof v === 'number' && Number.isFinite(v))

/** What is wrong with a frame probe record, or null. */
function probeProblem(frames: unknown, steadyFromMs: unknown): string | null {
    if (typeof frames !== 'object' || frames === null) return 'no frame probe'
    const { raf, script, main, input } = frames as Record<string, unknown>
    if (!finiteList(raf) || !finiteList(script) || !finiteList(main))
        return 'a frame probe without its per-frame lists'
    if (raf.length < 2) return 'a frame probe with fewer than two frames'
    if (script.length !== raf.length || main.length !== raf.length)
        return 'a frame probe whose lists differ in length'
    if (typeof input !== 'number' || !Number.isFinite(input))
        return 'a frame probe without its command instant'
    if (typeof steadyFromMs !== 'number' || !(steadyFromMs >= 0))
        return 'a frame probe without its steady window'
    return null
}

function isParse(value: unknown): boolean {
    if (typeof value !== 'object' || value === null) return false
    const { bundle, bytes, constructMs, firstCallMs } = value as Record<
        string,
        unknown
    >
    return (
        typeof bundle === 'string' &&
        typeof bytes === 'number' &&
        bytes > 0 &&
        finiteList([constructMs, firstCallMs])
    )
}
