---
"@freestylejs/ani-layout": minor
"@freestylejs/ani-core": minor
---

- A drive handle's `release()` and `cancel()` return one completion promise per handle, `Promise<LayoutDriveResult>` (`'ended' | 'interrupted' | 'invalidated' | 'disposed'`). It resolves once and never rejects; a repeated or terminal call returns the same promise. `'ended'`: the landing settled at the layout, or landed at once. `'interrupted'`: a later flush retargeted the landing, or a new `take()` caught it. `'invalidated'`: the hold ended without landing (removal, `finish()`, the kill switch, unsupported geometry, a cap or an abort). `'disposed'`: the group was disposed. New type `LayoutDriveResult`.
- Development builds warn `ANI_DEV_DRIVE_RELEASE_ORDER` once per handle when `release()`/`cancel()` runs while a capture is open and not flushed (commit first, then release).
- A cancelled landing follows a later flush like a released one: it is retargeted to the new layout and lands there (it used to keep aiming at the old layout and never finished), and a reduced-motion `'jump'` policy change lands it at once.
