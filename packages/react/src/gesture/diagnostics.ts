import type { AniDevWarningCode } from '@freestylejs/ani-core'
import { devKey, devWarn } from '@freestylejs/ani-core/adapter'
import { PointerTracker } from '@freestylejs/ani-gesture'
import { DEV } from '../layout/env'

const wired = new WeakSet<Document>()

type Detail = Readonly<Record<string, unknown>>

/**
 * The registry text of each gesture code (`packages/layout/spec/dev_warnings.json`).
 * A `DEV ? … : null` expression, not an early return: the production build
 * folds it to `null` and drops every string (the release dev-sentinel gate).
 */
const message: ((code: string, d: Detail) => string) | null = DEV
    ? (code, d) => {
          switch (code) {
              case 'ANI_DEV_GESTURE_DUPLICATE_COPY':
                  return `Two copies of @freestylejs/ani-gesture run on this page (${String(d.versions)}); their gestures do not arbitrate with each other.`
              case 'ANI_DEV_GESTURE_CAPTURE_REFUSED':
                  return `The browser refused pointer capture for a ${String(d.pointerType)} pointer (${String(d.error)}); the gesture continues without capture.`
              case 'ANI_DEV_GESTURE_TOUCH_ACTION':
                  return `${d.scroller ? `The scroll container ${String(d.scroller)} on the way to ${String(d.participant)}` : String(d.participant)}: touch-action ${String(d.declared)} is less restrictive than its gestures need (${String(d.needed)}); the browser can take the touch.`
              case 'ANI_DEV_GESTURE_BROWSER_CANCEL':
                  return `The browser took a touch from ${String(d.participant)} after ${Math.round(Number(d.movedPx))} px on an axis its touch-action (${String(d.touchAction)}) reserves to script.`
              case 'ANI_DEV_GESTURE_SLOP_ORDER':
                  return `For ${String(d.pointerType)} pointers a Tap slop (${String(d.tap)} px) is smaller than a Pan slop (${String(d.pan)} px) on one element; a small drag then fails both.`
              case 'ANI_DEV_GESTURE_NATIVE_UI':
                  return `A LongPress cannot suppress ${String(d.property)}: the author set it to ${String(d.value)}.`
              default:
                  return code
          }
      }
    : null

/** What a warning is printed once for, beside its document (the registry's subject). */
function subjectOf(code: string, d: Detail): string {
    return code === 'ANI_DEV_GESTURE_DUPLICATE_COPY'
        ? ''
        : String(d.participant ?? '')
}

/**
 * Routes `document`'s gesture diagnostics to Ani's development warning channel
 * (G-8.1), once per document; each warning prints once per code and subject.
 */
export function wireDiagnostics(document: Document): void {
    if (!DEV || wired.has(document)) return
    wired.add(document)
    PointerTracker.for(document).setDiagnostic((code, detail) => {
        devWarn(
            code as AniDevWarningCode,
            message ? message(code, detail) : '',
            devKey(document, `${code}:${subjectOf(code, detail)}`)
        )
    })
}
