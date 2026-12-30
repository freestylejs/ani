/**
 * The package's one print site (G-8.1): the development build prints each
 * coded diagnostic once per document, code and subject, as
 * `[ANI_DEV_GESTURE_<WHAT>] message <docs url>`, the format of core's channel.
 * It owns the warning texts, so a Vue, Svelte, Solid or vanilla page gets them
 * with no setup. The production build prints nothing and carries none of the
 * texts: every string below sits behind `DEV ? … : null`, which the production
 * build folds away. This is the only file in the package that touches the
 * console; the repository's "no raw console" test lists it by name.
 */
import { DEV } from './env'

type Detail = Readonly<Record<string, unknown>>

const DOCS_URL = 'https://ani.freestylejs.dev/docs/errors#'

/**
 * The words of each code, here and nowhere else; `null` in the production
 * build. The codes are its keys, so none is without its words.
 */
const WORDS = DEV
    ? {
          ANI_DEV_GESTURE_DUPLICATE_COPY: (d: Detail) =>
              `Two copies of @freestylejs/ani-gesture run on this page (${String(d.versions)}); their gestures do not arbitrate with each other.`,
          ANI_DEV_GESTURE_CAPTURE_REFUSED: (d: Detail) =>
              `The browser refused pointer capture for a ${String(d.pointerType)} pointer (${String(d.error)}); the gesture continues without capture.`,
          ANI_DEV_GESTURE_TOUCH_ACTION: (d: Detail) =>
              `${d.scroller ? `The scroll container ${String(d.scroller)} on the way to ${String(d.participant)}` : String(d.participant)}: touch-action ${String(d.declared)} is less restrictive than its gestures need (${String(d.needed)}); the browser can take the touch.`,
          ANI_DEV_GESTURE_BROWSER_CANCEL: (d: Detail) =>
              `The browser took a touch from ${String(d.participant)} after ${Math.round(Number(d.movedPx))} px on an axis its touch-action (${String(d.touchAction)}) reserves to script.`,
          ANI_DEV_GESTURE_SLOP_ORDER: (d: Detail) =>
              `For ${String(d.pointerType)} pointers a Tap slop (${String(d.tap)} px) is smaller than a Pan slop (${String(d.pan)} px) on one element; a small drag then fails both.`,
          ANI_DEV_GESTURE_NATIVE_UI: (d: Detail) =>
              `A LongPress cannot suppress ${String(d.property)}: the author set it to ${String(d.value)}.`,
      }
    : null

/** The development diagnostic codes (§8). */
export type DiagnosticCode = keyof NonNullable<typeof WORDS>

const printed = new WeakMap<Document, Set<string>>()

/** What a warning is printed once for, beside its document (the subject). */
function subjectOf(code: DiagnosticCode, detail: Detail): string {
    return code === 'ANI_DEV_GESTURE_DUPLICATE_COPY'
        ? ''
        : String(detail.participant ?? '')
}

/** Prints one diagnostic in a development build; a no-op in production. */
export function printDiagnostic(
    document: Document,
    code: DiagnosticCode,
    detail: Detail
): void {
    if (!DEV || WORDS === null) return
    let seen = printed.get(document)
    if (!seen) {
        seen = new Set()
        printed.set(document, seen)
    }
    const key = `${code}:${subjectOf(code, detail)}`
    if (seen.has(key)) return
    seen.add(key)
    // biome-ignore lint/suspicious/noConsole: the package's one print site (G-8.1)
    console.warn(
        `[${code}] ${WORDS[code](detail)} ${DOCS_URL}${code.toLowerCase()}`
    )
}
