---
"@freestylejs/ani-react": minor
---

- The optional layout entry requires the matching `@freestylejs/ani-layout` and calls its typed `captureAdded` lifecycle directly. Upgrade the pair together; the symbol fallback is removed. The base React entry still does not require layout.
- Uses core's immutable input containers. LayoutDrive showcase integration demonstrates pointer identity/capture, timestamped release velocity, cancellation and keyboard reorder without a competing authored-transform drag path.
