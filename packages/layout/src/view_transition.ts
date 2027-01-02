import {
    BezierTimingFunction,
    noteOwnedWrite,
    type TimingFunction,
} from '@freestylejs/ani-core/adapter'
import { WARNINGS } from './dev/warnings'
import { cssEasing } from './easing'
import { DEV } from './env'
import {
    activeViewTransition,
    hasDOM,
    reducedLayoutMotion,
    supportsViewTransition,
} from './feature'
import { validateMotion, validateReducedMotion } from './motion'
import { warn } from './scope/ledger/diagnostics'
import type {
    ViewTransitionMotion,
    ViewTransitionOptions,
    ViewTransitionResult,
} from './types'

interface SavedName {
    readonly value: string
    readonly priority: string
}

interface ActiveTransition {
    readonly transition: { skipTransition?: () => void }
    interrupted: boolean
    /** Gives every name back; the update names nothing any more. */
    end(): void
}

const shared = new Map<string, Set<HTMLElement>>()
let current: ActiveTransition | null = null
const MAX_NAMES = 32

function defaultTiming(): TimingFunction {
    return new BezierTimingFunction({
        p2: { x: 0.2, y: 0 },
        p3: { x: 0, y: 1 },
    })
}

function hash(value: string): string {
    let hash = 5381
    for (let i = 0; i < value.length; i++) {
        hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0
    }
    return hash.toString(36)
}

function nameFor(id: string): string {
    const safe = id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40)
    return `ani-${safe}-${hash(id)}`.slice(0, 64)
}

function uniqueName(id: string, used: Set<string>): string {
    const base = nameFor(id)
    let name = base
    let counter = 1
    while (used.has(name)) {
        const suffix = `-${counter++}`
        name = `${base.slice(0, 64 - suffix.length)}${suffix}`
    }
    used.add(name)
    return name
}

function latest(id: string): HTMLElement | null {
    let candidate: HTMLElement | null = null
    for (const element of shared.get(id) ?? [])
        if (element.isConnected) candidate = element
    return candidate
}

function getSavedName(element: HTMLElement): SavedName {
    return {
        value: element.style.getPropertyValue('view-transition-name'),
        priority: element.style.getPropertyPriority('view-transition-name'),
    }
}

function setName(element: HTMLElement, value: string, priority = ''): void {
    if (value)
        element.style.setProperty('view-transition-name', value, priority)
    else element.style.removeProperty('view-transition-name')
    if (DEV) noteOwnedWrite(element, 'view-transition-name')
}

function restoreNames(saved: Map<HTMLElement, SavedName>): void {
    for (const [element, value] of saved) {
        setName(element, value.value, value.priority)
    }
    saved.clear()
}

/**
 * Registers a shared-element candidate. No name is written until a transition
 * actually shares `id`.
 */
export function shareElement(element: HTMLElement, id: string): () => void {
    const set = shared.get(id) ?? new Set()
    shared.set(id, set)
    set.add(element)
    return () => {
        set.delete(element)
        if (set.size === 0) shared.delete(id)
    }
}

/**
 * Runs a DOM update inside a View Transition when the browser supports it.
 * The update callback runs exactly once in every path.
 */
export async function viewTransition(
    update: () => void | Promise<void>,
    options: ViewTransitionOptions = {}
): Promise<ViewTransitionResult> {
    // Validate before naming elements, interrupting a run, or calling update,
    // including the unsupported-API fallback.
    validateMotion(options.motion)
    const policy = validateReducedMotion(options.reducedMotion, true)
    if (!supportsViewTransition()) {
        await update()
        return 'unsupported'
    }

    const reduced = reducedLayoutMotion(options.clock, policy)
    const maxDuration =
        reduced === 'clamp' && typeof policy === 'object'
            ? policy.maxDuration
            : null
    const skipForReduced = reduced === 'skip' || maxDuration === 0

    const active = activeViewTransition()
    const own = active === null || active === current?.transition
    if (current) {
        const last = current
        if (own) {
            last.interrupted = true
            try {
                last.transition.skipTransition?.()
            } catch {
                // already finished
            }
        }
        last.end()
    }
    if (skipForReduced || !own) {
        await update()
        return skipForReduced ? 'reduced' : 'yielded'
    }

    const ids = [...new Set(options.share ?? [])]
    const names: string[] = []
    const usedNames = new Set<string>()
    const saved = new Map<HTMLElement, SavedName>()
    const named = new Map<string, { element: HTMLElement; name: string }>()
    for (const id of ids) {
        if (names.length >= MAX_NAMES) {
            // the page-wide name registry is the subject: once per page
            if (DEV)
                warn(
                    'ANI_DEV_VIEW_TRANSITION_NAME_LIMIT',
                    shared,
                    WARNINGS.ANI_DEV_VIEW_TRANSITION_NAME_LIMIT(MAX_NAMES)
                )
            break
        }
        const element = latest(id)
        if (!element || saved.has(element)) continue
        const name = uniqueName(id, usedNames)
        names.push(name)
        saved.set(element, getSavedName(element))
        setName(element, name)
        named.set(id, { element, name })
    }

    let ran = false
    let closed = false
    let failed = false
    let updateError: unknown
    let skippedByReady = false
    const runUpdate = async (): Promise<void> => {
        if (ran) return
        ran = true
        const started = DEV ? performance.now() : 0
        try {
            await update()
            if (closed) return
            if (DEV && performance.now() - started > 100) {
                warn(
                    'ANI_DEV_VIEW_TRANSITION_SLOW_UPDATE',
                    update,
                    WARNINGS.ANI_DEV_VIEW_TRANSITION_SLOW_UPDATE()
                )
            }
            for (const id of ids) {
                const lead = latest(id)
                const previous = named.get(id)
                if (!lead || !previous || lead === previous.element) continue
                const usedByOther = [...named].some(
                    ([other, value]) => other !== id && value.element === lead
                )
                if (usedByOther) continue
                const was = saved.get(previous.element)!
                setName(previous.element, was.value, was.priority)
                saved.delete(previous.element)
                if (!saved.has(lead)) saved.set(lead, getSavedName(lead))
                setName(lead, previous.name)
                named.set(id, { element: lead, name: previous.name })
            }
        } catch (error) {
            failed = true
            updateError = error
            throw error
        }
    }

    let transition: {
        ready: Promise<unknown>
        finished: Promise<unknown>
        updateCallbackDone?: Promise<unknown>
        types?: { add: (value: string) => void }
        skipTransition: () => void
    }
    try {
        transition = (
            document as Document & {
                startViewTransition: (callback: () => Promise<void>) => never
            }
        ).startViewTransition(runUpdate) as never
    } catch (error) {
        try {
            if (!ran) await update()
        } catch (updateFailure) {
            failed = true
            updateError = updateFailure
        } finally {
            closed = true
            restoreNames(saved)
            current = null
        }
        if (failed) throw updateError
        throw error
    }

    const state: ActiveTransition = {
        transition,
        interrupted: false,
        end() {
            closed = true
            restoreNames(saved)
            if (current === state) current = null
        },
    }
    current = state
    // Observe rejection even when an earlier ready/retiming failure exits.
    const finishedResult = transition.finished.then(
        () => true,
        () => false
    )

    const updateDone = transition.updateCallbackDone?.catch(() => undefined)

    for (const type of options.types ?? []) {
        try {
            transition.types?.add(type)
        } catch {
            // optional per engine
        }
    }

    try {
        await transition.ready
    } catch {
        skippedByReady = true
    }
    if (skippedByReady && !ran) {
        try {
            await runUpdate()
        } catch {
            // failed is recorded by runUpdate; cleanup happens below
        }
    }
    if (failed) {
        state.end()
        throw updateError
    }

    let reducedFallback = false
    let finished = false
    try {
        if (
            !skippedByReady &&
            !closed &&
            (options.motion || maxDuration !== null)
        ) {
            const retimed = retimeEffects(
                options.motion ?? {},
                // The accessibility cap covers the root as well as shared names.
                maxDuration === null ? names : undefined,
                maxDuration
            )
            if (
                maxDuration !== null &&
                (!retimed.complete || retimed.count === 0)
            ) {
                // With no observable VT effects the cap is unproven, not a
                // successful cosmetic fallback. Ordinary retiming still may
                // return zero without skipping.
                // Do not claim a reduced fallback unless the native skip ran.
                // A throwing/incomplete native API still restores names below.
                transition.skipTransition()
                reducedFallback = true
            }
        }
        finished = await finishedResult
        if (finished && updateDone) await updateDone
    } finally {
        state.end()
    }

    if (failed) throw updateError
    if (state.interrupted) return 'interrupted'
    if (reducedFallback) return 'reduced'
    if (skippedByReady || !finished) return 'skipped'
    return 'finished'
}

/**
 * Retimes running ::view-transition-* animations to ANI timing.
 * Returns the number retimed; 0 is a cosmetic UA-timing fallback.
 */
export function retimeViewTransition(
    motion: ViewTransitionMotion,
    names?: readonly string[]
): number {
    validateMotion(motion)
    return retimeEffects(motion, names, null).count
}

/**
 * Makes the keyframes of a native effect linear, so that its timing alone says
 * the curve. CSS gives each of them the element's `animation-timing-function`,
 * and the browser's own say none: they would ease (`ease`) what is eased.
 */
function straighten(effect: KeyframeEffect, animation: Animation): void {
    const frames = effect.getKeyframes()
    if (frames.every(({ easing }) => easing === 'linear')) return
    const { animationName } = animation as Partial<CSSAnimation>
    // the browser's own group goes to where its element is by then, which no
    // keyframe says: one written down would hold it there
    const open =
        effect.pseudoElement?.startsWith('::view-transition-group') &&
        animationName?.startsWith('-ua-')
    effect.setKeyframes(
        frames
            .filter(({ computedOffset }) => !open || computedOffset < 1)
            .map(({ computedOffset: _, ...frame }) => ({
                ...frame,
                easing: 'linear',
            }))
    )
}

/** Retiming metadata stays local; no public spring fallback or second motion law. */
function retimeEffects(
    motion: ViewTransitionMotion,
    names: readonly string[] | undefined,
    maxDuration: number | null
): { count: number; complete: boolean } {
    if (!hasDOM() || typeof document.getAnimations !== 'function') {
        return { count: 0, complete: false }
    }
    const ordinary = Math.min(
        500,
        Math.max(100, (motion.duration ?? 0.35) * 1000)
    )
    const duration =
        maxDuration === null ? ordinary : Math.min(ordinary, maxDuration * 1000)
    const easing = cssEasing(motion.timing ?? defaultTiming())
    let count = 0
    let complete = true
    let animations: Animation[]
    try {
        animations = document.getAnimations()
    } catch {
        return { count: 0, complete: false }
    }
    for (const animation of animations) {
        const effect = animation.effect
        if (!effect) continue
        const pseudo = (
            effect as AnimationEffect & { pseudoElement?: string | null }
        ).pseudoElement
        if (!pseudo?.startsWith('::view-transition')) continue
        if (
            names?.length &&
            !names.some((name) => pseudo.includes(`(${name})`))
        ) {
            continue
        }
        try {
            effect.updateTiming({
                duration,
                easing,
                // A duration cap must not leave an authored delay or repeat
                // that can keep a native effect alive beyond that cap.
                ...(maxDuration !== null && {
                    delay: 0,
                    endDelay: 0,
                    iterations: 1,
                    iterationStart: 0,
                }),
            })
            straighten(effect as KeyframeEffect, animation)
            count++
        } catch {
            complete = false
        }
    }
    return { count, complete }
}
