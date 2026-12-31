import '../env'

declare const __ANI_DEV__: boolean

/**
 * Identifies a misuse error so callers can react to it programmatically.
 */
export type AniErrorCode =
    | 'ANI_INVALID_NODE'
    | 'ANI_UNREACHABLE_NODE'
    | 'ANI_INVALID_CONFIG'
    | 'ANI_INVALID_OPTIONS'
    | 'ANI_CODEC_MISMATCH'
    | 'ANI_SUBSCRIBER_QUARANTINED'

/**
 * Codes of the development-only warnings (`devWarn`) of every package, named `ANI_DEV_<AREA>_<WHAT>`. They are never thrown:
 * production builds carry no warning code at all. This union is the one list of
 * them (ARCHITECTURE C-9.1): every member has its words in the package that
 * prints it and its section on the error reference page (`docsFor`).
 */
export type AniDevWarningCode =
    | 'ANI_DEV_CONFLICTING_WRITERS'
    | 'ANI_DEV_DISPOSED_USE'
    | 'ANI_DEV_LAYOUT_UNCAPTURED'
    | 'ANI_DEV_LAYOUT_OWNED_WRITE'
    | 'ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM'
    | 'ANI_DEV_LAYOUT_FIXED_DESCENDANT'
    | 'ANI_DEV_LAYOUT_IN_FRAME_CAPTURE'
    | 'ANI_DEV_LAYOUT_STALE'
    | 'ANI_DEV_LAYOUT_UNSUPPORTED'
    | 'ANI_DEV_LAYOUT_SPRING_TIMEOUT'
    | 'ANI_DEV_LAYOUT_MOVER_CAP'
    | 'ANI_DEV_LAYOUT_MOVER_HEADROOM'
    | 'ANI_DEV_LAYOUT_PARTICIPANT_CAP'
    | 'ANI_DEV_LAYOUT_DUPLICATE_ID'
    | 'ANI_DEV_LAYOUT_PRESENCE_OPACITY'
    | 'ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER'
    | 'ANI_DEV_LAYOUT_REDUCED_NO_FIT'
    | 'ANI_DEV_LAYOUT_NESTED_GROUP_OPTION'
    | 'ANI_DEV_DRIVE_FOLLOWER_TAKE'
    | 'ANI_DEV_DRIVE_TERMINAL_MOVE'
    | 'ANI_DEV_DRIVE_HOLD_UNSUPPORTED'
    | 'ANI_DEV_DRIVE_RELEASE_ORDER'
    | 'ANI_DEV_PRESENCE_NO_REGISTRANT'
    | 'ANI_DEV_GESTURE_DUPLICATE_COPY'
    | 'ANI_DEV_GESTURE_CAPTURE_REFUSED'
    | 'ANI_DEV_GESTURE_TOUCH_ACTION'
    | 'ANI_DEV_GESTURE_BROWSER_CANCEL'
    | 'ANI_DEV_GESTURE_SLOP_ORDER'
    | 'ANI_DEV_GESTURE_NATIVE_UI'
    | 'ANI_DEV_VIEW_TRANSITION_NAME_LIMIT'
    | 'ANI_DEV_VIEW_TRANSITION_SLOW_UPDATE'
    | 'ANI_DEV_NO_FRAMES'
    | 'ANI_DEV_LATE_FRAME_READ'
    | 'ANI_DEV_FRAME_BACK'

const CODES: ReadonlySet<string> = /*@__PURE__*/ new Set<AniErrorCode>([
    'ANI_INVALID_NODE',
    'ANI_UNREACHABLE_NODE',
    'ANI_INVALID_CONFIG',
    'ANI_INVALID_OPTIONS',
    'ANI_CODEC_MISMATCH',
    'ANI_SUBSCRIBER_QUARANTINED',
])

const DOCS_URL = 'https://ani.freestylejs.dev/docs/errors#'

/** Docs URL of an error or development-warning code. */
export function docsFor(code: AniErrorCode | AniDevWarningCode): string {
    return `${DOCS_URL}${code.toLowerCase()}`
}

/**
 * True for every error ani throws or reports: an `AniError` or an error made
 * by `createAniError`. Narrows to an `Error` with a known `code` and `docs`.
 */
export function isAniError(
    value: unknown
): value is Error & { code: AniErrorCode; docs: string } {
    if (!(value instanceof Error)) return false
    const { code, docs } = value as { code?: unknown; docs?: unknown }
    return (
        typeof code === 'string' &&
        CODES.has(code) &&
        docs === docsFor(code as AniErrorCode)
    )
}

/**
 * Error thrown by ani helpers for loud, synchronous misuse.
 *
 * `code` identifies the failure class and `docs` points at the reference page
 * for it. `message` starts with `[CODE] ` for log-greppability.
 * `instanceof AniError` is true for every ani error, including the native
 * `TypeError` / `RangeError` instances made by `createAniError`.
 *
 * In a production build the long human text is dropped: the message is
 * `[CODE] <docs url>` and the docs URL carries the explanation.
 */
export class AniError extends Error {
    readonly code: AniErrorCode
    readonly docs: string

    constructor(code: AniErrorCode, message: string, options?: ErrorOptions) {
        super(`[${code}] ${__ANI_DEV__ ? message : docsFor(code)}`, options)
        this.name = 'AniError'
        this.code = code
        this.docs = docsFor(code)
    }

    static override [Symbol.hasInstance](value: unknown): boolean {
        return isAniError(value)
    }
}

/**
 * Creates a native `TypeError` / `RangeError` / `Error` that carries an ani
 * `code` and `docs` URL, so `isAniError` and `instanceof AniError` hold while
 * `instanceof TypeError` / `RangeError` keep working. For binding authors.
 *
 * `message` should be handed over as `DEV ? \`...\` : ''`, with the caller
 * package's own development flag, so its production build removes the long
 * text; the message then is `[CODE] <docs url>`. Core sources read the
 * build-time `__ANI_DEV__` flag directly.
 */
export function createAniError<E extends Error>(
    Kind: new (message?: string, options?: ErrorOptions) => E,
    code: AniErrorCode,
    message: string,
    options?: ErrorOptions
): E & { code: AniErrorCode; docs: string } {
    const error = new Kind(
        `[${code}] ${__ANI_DEV__ ? message : docsFor(code)}`,
        options
    )
    Object.defineProperties(error, {
        // neither shows when the error is listed
        code: { value: code },
        docs: { value: docsFor(code) },
    })
    return error as E & { code: AniErrorCode; docs: string }
}
