---
"@freestylejs/ani-core": minor
"@freestylejs/ani-layout": minor
"@freestylejs/ani-react": minor
---

- Every development warning of core, layout and the React adapter is now printed by one coded channel: `[ANI_DEV_<AREA>_<WHAT>] message <docs url>`, once per (code, subject), development builds only. Each code has a heading on the error reference page, and a test fails on any raw `console` call in package sources. New type `AniDevWarningCode`.
- Behaviour change: the `AnimatePresence` "no registrant" warning and the View Transition name-limit and slow-update warnings no longer print in production builds, and now carry the codes `ANI_DEV_PRESENCE_NO_REGISTRANT`, `ANI_DEV_VIEW_TRANSITION_NAME_LIMIT` and `ANI_DEV_VIEW_TRANSITION_SLOW_UPDATE`. A layout warning that used to appear once per scope can now appear again for a different element.
- Core's `@freestylejs/ani-core/adapter` entry exports `devWarn` and `devKey` for Ani's own packages; they are not an application API and are stable only within one release of the version group.
